import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import os from 'node:os';
import path from 'node:path';

const args = process.env.PDF_IMPORT_TEST_CLI_ARGS;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const initialPdf = new URL('./fixtures/notes-lists.pdf', import.meta.url);
const revisedPdf = new URL('./fixtures/clause-links.pdf', import.meta.url);

async function setup(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'document-import-file-safety-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const folder = path.join(root, 'sample');
  const pdf = path.join(root, 'sample.pdf'), word = path.join(root, 'sample.docx');
  const doc = path.join(folder, 'sample.md');
  const pdfSide = path.join(folder, 'sample.pdf-source.json');
  const wordSide = path.join(folder, 'sample.word-source.json');
  await mkdir(folder);
  const bytes = await readFile(initialPdf);
  await writeFile(pdf, bytes);
  await writeFile(word, 'synthetic Word input');
  return {root, folder, pdf, word, doc, pdfSide, wordSide, bytes};
}

async function createDocument(files, authoring) {
  const input = path.join(files.root, 'authoring.json');
  await writeFile(input, JSON.stringify({authoring}));
  await promisify(execFile)(process.execPath, [...JSON.parse(args), 'create', files.doc, '--input', input, '--format', 'json'], {windowsHide:true});
}

async function savedPdf(files, {legacy = false} = {}) {
  await createDocument(files, {inputs:[{key:'sample', blocks:[{kind:'paragraph', text:'Corrected text.'}]}]});
  const {inspectDocument} = await import('../document-io.mjs');
  const {snapshotNodes} = await import('../corrections.mjs');
  const current = inspectDocument(files.doc);
  const nodes = snapshotNodes(current);
  const mapping = {
    pdf:{name:'sample.pdf', sha256:sha(files.bytes)},
    revision:current.revision,
    blocks:nodes.filter(n => n.type !== 'target').map(n => ({path:n.path, documentKind:n.type})),
    snapshotNodes:nodes,
    pages:[{}], excludedPages:[],
  };
  if (!legacy) mapping.convertedAt = '2024-02-15T03:04:05Z';
  await writeFile(files.pdfSide, JSON.stringify(mapping));
  return mapping;
}

for (const original of ['PDF', 'Word']) {
  test(`O-02 a same-name ${original} import keeps its edits, correspondence, picture and recovery copy`, {skip:!args}, async t => {
    const files = await setup(t);
    const convertingWord = original === 'PDF';
    const side = convertingWord ? files.pdfSide : files.wordSide;
    const asset = path.join(files.folder, 'assets', 'figure-001.png');
    const recovery = path.join(files.folder, 'sample.previous-1.md');
    const picture = Buffer.from('synthetic picture');
    await mkdir(path.dirname(asset));
    const source = convertingWord ? {pdf:{name:'sample.pdf', sha256:sha(files.bytes)}} : {word:{name:'sample.docx'}};
    const saved = [[files.doc, 'Corrected text.'], [side, JSON.stringify({
      ...source, ownedImages:[{name:'figure-001.png', sha256:sha(picture)}],
    })], [asset, picture], [recovery, 'Earlier recovery copy.']];
    for (const [file, data] of saved) await writeFile(file, data);
    const names = (await readdir(files.folder)).sort();
    const {activate} = await (convertingWord ? import('../../word/host.mjs') : import('../host.mjs'));
    const host = activate();
    t.after(() => host.dispose());
    const {id} = await host.operations.load({path:convertingWord ? files.word : files.pdf});
    const conflict = convertingWord ? /sample\.pdf/ : /sample\.docx/;
    await assert.rejects(host.operations.backup({id}), conflict);
    await assert.rejects(host.operations.convert({id}), conflict);
    for (const [file, data] of saved) assert.deepEqual(await readFile(file), Buffer.from(data));
    assert.deepEqual((await readdir(files.folder)).sort(), names);
  });
}

test('O-03 a stale PDF selection refuses conversion and backup, even after opening the new version', {skip:!args}, async t => {
  const files = await setup(t);
  await savedPdf(files);
  const {activate} = await import('../host.mjs');
  const host = activate();
  t.after(() => host.dispose());
  const a = await host.operations.load({path:files.pdf, cachedOnly:true});
  const before = await readFile(files.doc);
  await writeFile(files.pdf, await readFile(revisedPdf));
  await assert.rejects(host.operations.convert({id:a.id}), /PDF를 다시 골라/);
  await assert.rejects(host.operations.backup({id:a.id}), /PDF를 다시 골라/);
  const b = await host.operations.load({path:files.pdf});
  assert.notEqual(a.id, b.id);
  await host.operations.suggest({id:b.id});
  await assert.rejects(host.operations.backup({id:a.id}), /PDF를 다시 골라/);
  await writeFile(files.pdf, files.bytes);
  await assert.rejects(host.operations.convert({id:b.id}), /PDF를 다시 골라/);
  assert.deepEqual(await readFile(files.doc), before);
});

test('O-04 a freshly chosen PDF revision can replace the existing result after confirmation', {skip:!args}, async t => {
  const files = await setup(t);
  await savedPdf(files);
  const before = await readFile(files.doc);
  const bytes = await readFile(revisedPdf);
  await writeFile(files.pdf, bytes);
  const {activate} = await import('../host.mjs');
  const {authoring} = await import('../authoring.mjs');
  const host = activate();
  t.after(() => host.dispose());
  await assert.rejects(host.operations.load({path:files.pdf, cachedOnly:true}), /PDF를 다시 골라/);
  const loaded = await host.operations.load({path:files.pdf});
  assert.equal(loaded.cached, null);
  assert.equal(loaded.missingMapping, false);
  assert.equal(loaded.hasDocument, true);
  const result = await host.operations.convert({id:loaded.id});
  const plan = authoring(result, loaded.limits, loaded.sourceEndnotes);
  await host.operations.backup({id:loaded.id});
  const recovery = (await readdir(files.folder)).find(name => /^sample\.previous-\d+\.md$/.test(name));
  assert.deepEqual(await readFile(path.join(files.folder, recovery)), before);
  await createDocument(files, plan.authoring);
  const mapping = await host.operations.mapping({id:loaded.id, units:plan.units});
  assert.equal(mapping.pdf.sha256, sha(bytes));
  assert.notDeepEqual(await readFile(files.doc), before);
  assert.deepEqual((await readdir(files.folder)).sort(), ['sample.md', 'sample.pdf-source.json']);
});

test('O-05 loading a read-only legacy correspondence does not rewrite it or change its list time', {skip:!args}, async t => {
  const files = await setup(t);
  await savedPdf(files, {legacy:true});
  const oldTime = new Date('2024-02-15T03:04:05Z');
  await utimes(files.pdfSide, oldTime, oldTime);
  await chmod(files.pdfSide, 0o444);
  try {
    const {activate} = await import('../host.mjs');
    const host = activate();
    t.after(() => host.dispose());
    const before = await readFile(files.pdfSide);
    const listBefore = await host.operations.recent({folders:[files.root]});
    assert.equal((await host.operations.load({path:files.pdf, cachedOnly:true})).cached.stale, false);
    assert.deepEqual(await readFile(files.pdfSide), before);
    assert.equal((await stat(files.pdfSide)).mtimeMs, oldTime.getTime());
    assert.equal(listBefore.rows.length, 1);
    assert.deepEqual(await host.operations.recent({folders:[files.root]}), listBefore);
  } finally {
    await chmod(files.pdfSide, 0o644);
  }
  const {activate} = await import('../host.mjs');
  const host = activate();
  t.after(() => host.dispose());
  const legacy = JSON.parse(await readFile(files.pdfSide, 'utf8'));
  delete legacy.snapshotNodes;
  await writeFile(files.pdfSide, JSON.stringify(legacy));
  await utimes(files.pdfSide, oldTime, oldTime);
  const migrated = await host.operations.load({path:files.pdf, cachedOnly:true});
  const after = JSON.parse(await readFile(files.pdfSide, 'utf8'));
  assert.deepEqual(after.snapshotNodes, migrated.cached.snapshotNodes);
  assert.equal((await stat(files.pdfSide)).mtimeMs, oldTime.getTime());
});
