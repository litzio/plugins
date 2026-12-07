import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, rmdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extract } from '../extract.mjs';
import { convert, suggestExcludedPages } from '../rules.mjs';
import { assertMapping, snapshotNodes } from '../corrections.mjs';
import { blockActions } from '../block-actions.mjs';
import { reviewProgress } from '../../shared/review-progress.mjs';

const cli = process.env.PDF_IMPORT_TEST_CLI_ARGS;
test('T-09 SDK integration: LSR figure preview, replacement, references and byte-exact undo', {skip:!cli}, async t => {
  const {parse,serialize} = await import('@litzio/plugin-sdk');
  const {inspectDocument} = await import('../document-io.mjs');
  const {correctionHandler} = await import('../correct-host.mjs');
  const raw = await extract(new URL('./fixtures/LSR-1.1-standards.pdf',import.meta.url));
  const result = convert(raw,suggestExcludedPages(raw));
  const source = result.blocks.filter(b=>b.formula);
  assert.deepEqual(source.map(b=>[b.page+1,b.formulaNumber]),[[8,'1'],[8,'2'],[11,'3']]);
  const dir = await mkdtemp(join(tmpdir(),'pdf-equation-'));
  const document = join(dir,'lsr.md'), side = join(dir,'lsr.pdf-source.json'), image = join(dir,'crop.png');
  t.after(async () => {
    for (const file of [document,side,image,join(dir,'lsr.pdf-review.json'),join(dir,'outside.json')]) await rm(file,{force:true});
    await rmdir(dir);
  });
  await writeFile(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR0sAAAAASUVORK5CYII=','base64'));
  const initial = serialize(parse([
    'See {numref}\x60eq-3\x60 and [(3)](#eq-3).',
    ':::{figure} crop.png\n:enumerated: false\n:alt: Formula\n:::',
    ':::{figure} crop.png\n:enumerated: false\n:alt: Formula\n:::',
    ':::{figure} crop.png\n:name: eq-3\n:enumerator: 3\n:alt: Formula\n\n**Given** conditions.\n:::',
  ].join('\n\n')));
  await writeFile(document,initial);
  const snapshot = inspectDocument(document);
  const initialBlocks = [
    {id:'intro',path:[1],kind:'paragraph',documentKind:'paragraph',boxes:[]},
    ...source.map((b,i)=>({...b,path:[i+2],documentKind:'figure'})),
    {id:'caption',path:[4],kind:'caption',documentKind:'figure',boxes:[{page:10,x0:30,x1:60,top:100,bottom:110}]},
  ];
  let mapping = {revision:snapshot.revision,blocks:initialBlocks,snapshotNodes:snapshotNodes(snapshot),pages:result.pages,excluded:[]};
  await writeFile(side,JSON.stringify(mapping));
  const correct = correctionHandler();
  assert.equal(blockActions([initialBlocks[3]],initialBlocks,mapping.snapshotNodes).find(a=>a.id==='equation').disabled,false);
  assert.ok(!blockActions(initialBlocks.slice(1,4),initialBlocks).some(a=>a.id==='equation'));
  for (const [i,b] of source.entries()) {
    const at = i+2, latex = 'x_' + b.formulaNumber + ' = y';
    const input = {document,revision:mapping.revision,action:'equation',ids:[b.id],latex,historyId:'screen'};
    const markReviewed = async revision => {
      const {token} = await reviewProgress(side);
      await reviewProgress(side,{token,revision,pages:[0,b.page],checks:[]});
    };
    await markReviewed(mapping.revision);
    const sideBefore = await readFile(side,'utf8');
    await assert.rejects(correct({...input,previewOnly:true,latex:'  '}),/LaTeX를 입력/);
    const preview = await correct({...input,previewOnly:true});
    assert.equal(preview.change.blocks[0].latex,latex);
    assert.equal(preview.change.blocks[0].enumerator,b.formulaNumber);
    assert.equal(await readFile(document,'utf8'),initial);
    assert.equal(await readFile(side,'utf8'),sideBefore);
    assert.deepEqual((await reviewProgress(side)).pages,[0,b.page]);
    const applied = await correct(input);
    assert.deepEqual(applied.reviewChange.removedPages,[b.page]);
    assert.deepEqual((await reviewProgress(side)).pages,[0]);
    const saved = inspectDocument(document);
    assert.equal(applied.undoCount,1);
    assertMapping(applied.mapping,saved);
    const linked = applied.mapping.blocks.find(x=>x.id===b.id);
    assert.deepEqual([linked.path,linked.kind,linked.boxes,linked.warning],[[at],'equation',b.boxes,undefined]);
    const math = saved.nodes.find(n=>n.path.length===1 && n.path[0]===at);
    assert.deepEqual([math.type,math.latex,math.enumerator],['equation',latex,b.formulaNumber]);
    if (at === 4) {
      assert.equal(math.label,'eq-3');
      assert.equal(math.referenceText,'(3)');
      assert.deepEqual(saved.nodes[0].content,snapshot.nodes[0].content);
      assert.deepEqual(saved.nodes.find(n=>n.path[0]===5).content,snapshot.nodes.find(n=>n.type==='caption' && n.path[0]===4).content);
      assert.deepEqual(applied.mapping.blocks.find(x=>x.id==='caption').path,[5]);
      const {stdout} = await promisify(execFile)(process.execPath,[...JSON.parse(cli),'check',document,'--format','json']);
      const report = JSON.parse(stdout);
      assert.equal(report.validation.valid,true);
      assert.equal(report.writeability.writable,true);
      assert.deepEqual(report.references.unresolved,[]);
    }
    await markReviewed(applied.mapping.revision);
    const undone = await correct({...input,revision:applied.mapping.revision,action:'undo',ids:[]});
    assert.deepEqual(undone.reviewChange.removedPages,[b.page]);
    assert.equal(await readFile(document,'utf8'),initial);
    assert.equal(undone.undoCount,0);
    assert.deepEqual(undone.mapping.blocks.map(({edited,...x})=>x),initialBlocks);
    mapping = undone.mapping;
  }
  // The CLI changes the saved document while the comparison is still at its old revision.
  const {token} = await reviewProgress(side);
  await reviewProgress(side,{token,revision:mapping.revision,pages:[0,source[0].page],checks:[]});
  const operations = join(dir,'outside.json');
  await writeFile(operations, JSON.stringify([
    {command:'remove-block',at:2}, {command:'insert-equation',at:2,latex:'x = y'},
  ]));
  const {stdout} = await promisify(execFile)(process.execPath,[...JSON.parse(cli),'apply-batch',document,
    '--operations',operations,'--if-revision',mapping.revision,'--format','json']);
  const followed = await correct.follow({document,revision:mapping.revision,historyId:'screen'});
  assert.equal(followed.revision,JSON.parse(stdout).revision);
  assertMapping(followed.mapping,inspectDocument(document));
  const relinked = followed.mapping.blocks.find(b=>b.path[0]===2);
  assert.deepEqual([relinked.kind,relinked.boxes,relinked.warning?.code],['equation',source[0].boxes,'outside-relinked']);
  assert.deepEqual(followed.reviewChange.removedPages,[source[0].page]);
  assert.deepEqual((await reviewProgress(side)).pages,[0]);
});
