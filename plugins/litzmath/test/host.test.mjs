import assert from 'node:assert/strict';
import fs from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { authoringFor } from '../document-model.mjs';
import { createDraft, insertAfter, move, remove, rows, saveBlocks, setText, setTitle } from '../draft.mjs';

// 리치오 공개 SDK(@litzio/plugin-sdk와 /node)가 있어야 도는 검사다. 없으면 건너뛴다.
let sdk = null;
try {
  sdk = { core: await import('@litzio/plugin-sdk'), node: await import('@litzio/plugin-sdk/node') };
} catch {
  sdk = null;
}
const skip = sdk ? false : '@litzio/plugin-sdk가 없어 SDK 검사를 건너뜁니다.';
const host = sdk ? await import('../host.mjs') : null;

async function setup(name = 'rich.md') {
  const folder = await mkdtemp(join(tmpdir(), 'litzmath-host-'));
  const path = join(folder, '물탱크.md');
  await copyFile(new URL(`./fixtures/${name}`, import.meta.url), path);
  return { folder, path };
}

const open = (path) => host.openWorksheet({ path });
const save = (opened, draft) => host.saveWorksheet({ path: opened.path, revision: opened.revision, title: draft.title, blocks: saveBlocks(draft) });
const keyOf = (draft, text) => rows(draft).find((row) => row.text === text || row.block?.text === text).key;

function refusal(code) {
  return (error) => error?.code === code;
}

test('SDK: 여러 블록이 섞인 문서를 열면 블록마다 한 번씩 읽고 캡션 없는 그림도 한 블록이다', { skip }, async () => {
  const { folder, path } = await setup();
  try {
    const opened = open(path);
    assert.equal(opened.title, '물탱크 채우기');
    assert.equal(opened.name, '물탱크.md');
    assert.deepEqual(opened.blocks.map((block) => block.origin), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    assert.deepEqual(opened.blocks.map((block) => (block.kind === 'fixed' ? block.label : block.kind)), [
      'heading', '서식 있는 문단', '그림', 'calc', '그림', '표', '코드 · python', 'calc', '목록', '수식', '숨은 주석', '이름표', '제목', 'paragraph',
    ]);
    assert.equal(opened.blocks[2].text, 'Reference');
    assert.equal(opened.blocks[4].text, '펌프 단면');
    assert.equal(opened.blocks[5].text, '3행 2열');
    assert.equal(opened.blocks[7].meta, ' title="여유"');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 그림이 있는 문서에서 계산식 한 줄만 고치면 그 줄만 바뀌고 다시 열어도 같다', { skip }, async () => {
  const { folder, path } = await setup();
  try {
    const before = await readFile(path, 'utf8');
    const opened = open(path);
    let draft = createDraft(opened);
    draft = setText(draft, keyOf(draft, '유량 := 40 L/min'), '유량 := 50 L/min');
    const saved = save(opened, draft);
    assert.equal(saved.changed, true);
    assert.notEqual(saved.revision, opened.revision);
    const after = await readFile(path, 'utf8');
    assert.equal(after, before.replace('유량 := 40 L/min', '유량 := 50 L/min'));
    const reopened = open(path);
    assert.equal(reopened.revision, saved.revision);
    assert.deepEqual(reopened.blocks, saved.blocks);
    assert.equal(reopened.blocks[3].code, '부피 := 2.4 m^3\n유량 := 50 L/min\n시간 := 부피 / 유량 = ? min');

    // 고친 것이 없으면 쓰지 않는다.
    const again = save(reopened, createDraft(reopened));
    assert.equal(again.changed, false);
    assert.equal(await readFile(path, 'utf8'), after);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 줄 더하기·옮기기·지우기와 제목 바꾸기가 그림·표·주석·메타·frontmatter를 지킨다', { skip }, async () => {
  const { folder, path } = await setup();
  try {
    const before = await readFile(path, 'utf8');
    const opened = open(path);
    let draft = createDraft(opened);
    draft = setTitle(draft, '물탱크 채우는 시간');
    // 첫 계산식 블록 끝에 줄을 더하고, 제목 아래에 설명을 넣는다.
    let step = insertAfter(draft, keyOf(draft, '시간 := 부피 / 유량 = ? min'), 'calc');
    draft = setText(step.draft, step.focus, '시간 = ? h');
    step = insertAfter(draft, keyOf(draft, '탱크와 펌프'), 'paragraph');
    draft = setText(step.draft, step.focus, '부피는 2.4 m³이다.\n유량은 분당 40 L다.');
    // 메타가 있는 계산식 블록을 표와 그림 위로 옮긴다(고정 블록을 넘는다).
    for (let count = 0; count < 3; count += 1) draft = move(draft, keyOf(draft, '여유 := 10 %'), -1);
    // 끝 문단을 지운다.
    draft = remove(draft, keyOf(draft, '끝 문단.')).draft;

    const saved = save(opened, draft);
    const after = await readFile(path, 'utf8');
    assert.match(after, /^---\ntitle: 물탱크 채우는 시간\nowner: 시험용\n---\n/u);
    assert.ok(after.includes('![Reference](./reference.png)'));
    assert.ok(after.includes(':::{figure} ./pump.png\n:name: fig-pump\n:alt: 펌프 단면\n\n펌프 단면\n:::'));
    assert.ok(after.includes('| 유량 | 40 L/min |'));
    assert.ok(after.includes('```python title="check.py"\nprint(2.4 / 0.04)\n```'));
    assert.ok(after.includes('```calc title="여유"\n여유 := 10 %\n```'));
    assert.ok(after.includes('<!-- 검토 메모 -->'));
    assert.ok(after.includes('(sec-end)=\n\n## 마무리'));
    assert.ok(after.includes('[^note]: 합성 예제다.'));
    assert.ok(!after.includes('끝 문단.'));
    assert.ok(after.indexOf('여유 := 10 %') < after.indexOf(':::{figure} ./pump.png'));
    assert.ok(before.indexOf('여유 := 10 %') > before.indexOf(':::{figure} ./pump.png'));

    const reopened = open(path);
    assert.equal(reopened.title, '물탱크 채우는 시간');
    assert.deepEqual(reopened.blocks, saved.blocks);
    assert.deepEqual(reopened.blocks.map((block) => (block.kind === 'fixed' ? block.label : block.kind)), [
      'heading', 'paragraph', '서식 있는 문단', '그림', 'calc', 'calc', '그림', '표', '코드 · python', '목록', '수식', '숨은 주석', '이름표', '제목',
    ]);
    assert.equal(reopened.blocks[1].text, '부피는 2.4 m³이다.\n유량은 분당 40 L다.');
    assert.equal(reopened.blocks[4].code, '부피 := 2.4 m^3\n유량 := 40 L/min\n시간 := 부피 / 유량 = ? min\n시간 = ? h');
    assert.equal(reopened.blocks[5].meta, ' title="여유"');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 연 뒤 다른 곳에서 바뀐 문서에는 쓰지 않고, 다시 열면 바뀐 내용으로 이어 고칠 수 있다', { skip }, async () => {
  const { folder, path } = await setup();
  try {
    const opened = open(path);
    let draft = createDraft(opened);
    draft = setText(draft, keyOf(draft, '부피 := 2.4 m^3'), '부피 := 3 m^3');
    const outside = (await readFile(path, 'utf8')).replace('끝 문단.', '다른 곳에서 고친 끝 문단.');
    await writeFile(path, outside);
    assert.throws(() => save(opened, draft), refusal('document_changed'));
    assert.equal(await readFile(path, 'utf8'), outside);

    const reopened = open(path);
    let next = createDraft(reopened);
    next = setText(next, keyOf(next, '부피 := 2.4 m^3'), '부피 := 3 m^3');
    save(reopened, next);
    const after = await readFile(path, 'utf8');
    assert.ok(after.includes('다른 곳에서 고친 끝 문단.'));
    assert.ok(after.includes('부피 := 3 m^3'));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 마크다운 기호가 든 설명과 백틱이 든 계산식도 글자 그대로 저장된다', { skip }, async () => {
  const { folder, path } = await setup();
  try {
    const opened = open(path);
    let draft = createDraft(opened);
    const tricky = ['# 샵으로 시작', '1. 숫자 목록처럼', '*별표* _밑줄_ [괄호](x) $5와 $10', '<b>꺾쇠</b> | 세로줄 \\ 역빗금', '- 빼기로 시작', '> 인용처럼', '---'];
    let step = insertAfter(draft, keyOf(draft, '탱크와 펌프'), 'paragraph');
    draft = setText(step.draft, step.focus, tricky.join('\n'));
    step = insertAfter(draft, keyOf(draft, '여유 := 10 %'), 'calc');
    draft = setText(step.draft, step.focus, '```');
    step = insertAfter(draft, keyOf(draft, '끝 문단.'), 'heading');
    draft = setText(step.draft, step.focus, '# 샵이 든 *제목*');
    save(opened, draft);
    const reopened = open(path);
    assert.equal(reopened.blocks[1].kind, 'paragraph');
    assert.equal(reopened.blocks[1].text, tricky.join('\n'));
    assert.equal(reopened.blocks.find((block) => block.meta === ' title="여유"').code, '여유 := 10 %\n```');
    assert.deepEqual(reopened.blocks.at(-1), { origin: 16, kind: 'heading', level: 2, text: '# 샵이 든 *제목*' });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 고정 블록의 순서를 바꾼 초안과 잘못된 경로는 거절하고 파일을 건드리지 않는다', { skip }, async () => {
  const { folder, path } = await setup();
  try {
    const before = await readFile(path, 'utf8');
    const opened = open(path);
    const blocks = saveBlocks(createDraft(opened));
    const swapped = [...blocks];
    [swapped[2], swapped[4]] = [swapped[4], swapped[2]];
    assert.throws(() => host.saveWorksheet({ path, revision: opened.revision, blocks: swapped }), refusal('invalid_draft'));
    const doubled = [...blocks, blocks[3]];
    assert.throws(() => host.saveWorksheet({ path, revision: opened.revision, blocks: doubled }), refusal('invalid_draft'));
    assert.throws(() => host.openWorksheet({ path: '물탱크.md' }), refusal('invalid_path'));
    assert.throws(() => host.openWorksheet({ path: join(folder, '없는 문서.md') }), refusal('document_unreadable'));
    assert.equal(await readFile(path, 'utf8'), before);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 새 계산서의 공식 작성 입력이 문서가 되고 다시 읽으면 같은 블록이다', { skip }, async () => {
  const blocks = [
    { origin: null, kind: 'heading', level: 1, text: '거리와 시간' },
    { origin: null, kind: 'paragraph', text: '합성 예제.\n둘째 줄' },
    { origin: null, kind: 'calc', code: '거리 := 1500 m\n시간 := 300 s\nv := 거리 / 시간 = ? km/h' },
    { origin: null, kind: 'paragraph', text: '   ' },
  ];
  const authored = await sdk.core.authorDocument(authoringFor({ title: '속력', blocks }));
  const folder = await mkdtemp(join(tmpdir(), 'litzmath-host-'));
  try {
    const path = join(folder, '속력.md');
    await writeFile(path, authored.source);
    const opened = open(path);
    assert.equal(opened.title, '속력');
    assert.deepEqual(opened.blocks.map(({ origin, ...block }) => block), blocks.slice(0, 3).map(({ origin, ...block }) => block));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

async function setupText(text) {
  const folder = await mkdtemp(join(tmpdir(), 'litzmath-host-'));
  const path = join(folder, '계산.md');
  await writeFile(path, text);
  return { folder, path };
}

test('SDK: 손대지 않은 빈 calc 블록과 메타는 다른 블록을 고쳐 저장해도 남고, 지운 뒤 저장하면 빠진다', { skip }, async () => {
  const source = '```calc title="나중에 쓸 값"\n\n```\n\n```calc\n   \n```\n\n시간을 적는다.\n\n```calc\n시간 := 6 s\n```\n';
  const { folder, path } = await setupText(source);
  try {
    const opened = open(path);
    assert.deepEqual(opened.blocks.map((block) => [block.kind, block.code ?? block.text, block.meta ?? null]), [
      ['calc', '', ' title="나중에 쓸 값"'], ['calc', '   ', null], ['paragraph', '시간을 적는다.', null], ['calc', '시간 := 6 s', null],
    ]);
    let draft = createDraft(opened);
    draft = setText(draft, keyOf(draft, '시간 := 6 s'), '시간 := 7 s');
    const saved = save(opened, draft);
    // 빈 펜스 안의 빈 줄은 공개 SDK의 정규 꼴(빈 줄 없음)로 쓰인다. 블록과 메타, 공백만 있는 블록은 남는다.
    assert.equal(await readFile(path, 'utf8'), source.replace('시간 := 6 s', '시간 := 7 s').replace('"나중에 쓸 값"\n\n```', '"나중에 쓸 값"\n```'));
    assert.deepEqual(open(path).blocks, saved.blocks);

    // 다시 열어 빈 블록 둘을 지우고 저장하면 그 블록만 빠진다.
    const reopened = open(path);
    let next = createDraft(reopened);
    const before = createDraft(reopened);
    next = remove(before, rows(before)[0].key).draft;
    next = remove(next, rows(next)[0].key).draft;
    const removedSave = save(reopened, next);
    assert.equal(await readFile(path, 'utf8'), '시간을 적는다.\n\n```calc\n시간 := 7 s\n```\n');
    assert.deepEqual(open(path).blocks.map((block) => block.kind), ['paragraph', 'calc']);

    // 저장 직후 되돌리면(화면처럼 남은 블록만 새 자리를 받고 되돌린 블록은 자리 없음) 메타 있는 빈 블록이 다시 저장된다.
    const kept = new Map(next.blocks.map((block, index) => [block.id, removedSave.blocks[index].origin]));
    const undone = { ...before, blocks: before.blocks.map((block) => ({ ...block, origin: kept.get(block.id) ?? null })) };
    const current = open(path);
    const restored = save(current, undone);
    assert.equal(await readFile(path, 'utf8'), '```calc title="나중에 쓸 값"\n```\n\n시간을 적는다.\n\n```calc\n시간 := 7 s\n```\n');
    assert.deepEqual(open(path).blocks, restored.blocks);
    assert.deepEqual(restored.blocks[0], { ...restored.blocks[0], kind: 'calc', code: '', meta: ' title="나중에 쓸 값"' });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: CRLF 문서는 줄바꿈이 LF로 바뀌지만(공개 SDK 정규화) 고친 줄 밖의 내용과 고정 블록은 그대로다', { skip }, async () => {
  const lf = await readFile(new URL('./fixtures/rich.md', import.meta.url), 'utf8');
  const { folder, path } = await setupText(lf.replace(/\n/gu, '\r\n'));
  try {
    const opened = open(path);
    const fixedBefore = opened.blocks.filter((block) => block.kind === 'fixed');
    let draft = createDraft(opened);
    draft = setText(draft, keyOf(draft, '유량 := 40 L/min'), '유량 := 50 L/min');
    const saved = save(opened, draft);
    assert.equal(await readFile(path, 'utf8'), lf.replace('유량 := 40 L/min', '유량 := 50 L/min'));
    assert.deepEqual(saved.blocks.filter((block) => block.kind === 'fixed'), fixedBefore);
    assert.equal(open(path).title, '물탱크 채우기');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 고치지 않은 frontmatter 제목의 연속 공백은 저장해도 그대로다', { skip }, async () => {
  const source = '---\ntitle: 물탱크  채우기\n---\n\n```calc\na := 1\n```\n';
  const { folder, path } = await setupText(source);
  try {
    const opened = open(path);
    assert.equal(opened.title, '물탱크  채우기');
    let draft = createDraft(opened);
    draft = setText(draft, keyOf(draft, 'a := 1'), 'a := 2');
    save(opened, draft);
    assert.equal(await readFile(path, 'utf8'), source.replace('a := 1', 'a := 2'));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 계산 표의 칸을 고치면 그 표만 바뀌고, 처음부터 빈 표와 읽지 못한 표·일반 표·메타는 그대로다', { skip }, async () => {
  const { folder, path } = await setup('tables.md');
  try {
    const { setCell, insertTableRow } = await import('../draft.mjs');
    const before = await readFile(path, 'utf8');
    const opened = open(path);
    assert.deepEqual(opened.blocks.map((block) => (block.kind === 'fixed' ? block.label : block.kind)), ['heading', 'paragraph', '표', 'calc', 'table', 'table', 'table']);
    let draft = createDraft(opened);
    const [timeTable, emptyTable, brokenTable] = draft.blocks.filter((block) => block.kind === 'table');
    assert.equal(timeTable.meta, ' title="시간"');
    assert.equal(emptyTable.rows.length, 0);
    assert.match(brokenTable.broken, /수식 열 ‘분’에 값이 적혀 있습니다/u);

    draft = setCell(draft, timeTable.id, timeTable.rows[1].id, timeTable.columns[1].id, '15');
    const added = insertTableRow(draft, timeTable.id, 2);
    draft = setCell(added.draft, timeTable.id, added.rowId, timeTable.columns[0].id, '셋째');
    draft = setCell(draft, timeTable.id, added.rowId, timeTable.columns[1].id, '= 0.5 min');
    const saved = save(opened, draft);
    assert.equal(saved.changed, true);
    const after = await readFile(path, 'utf8');
    assert.equal(after, before.replace('| 둘째 | 24 | |', '| 둘째 | 15 | |\n| 셋째 | = 0.5 min | |'));

    // 다시 열어도 같고, 고친 것이 없으면 쓰지 않는다.
    const reopened = open(path);
    assert.deepEqual(reopened.blocks, saved.blocks);
    const again = save(reopened, createDraft(reopened));
    assert.equal(again.changed, false);
    assert.equal(await readFile(path, 'utf8'), after);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: MCDX 가져오기는 원본을 읽기만 하고, 그림이 든 새 계산서의 작성 요청은 공개 SDK의 요청 형식을 통과한다', { skip }, async () => {
  const { greenhouse } = await import('./mcdx-synth.mjs');
  const { authoringImages } = await import('../document-model.mjs');
  const folder = await mkdtemp(join(tmpdir(), 'litzmath-host-'));
  try {
    const path = join(folder, '환기 팬.mcdx');
    const bytes = greenhouse();
    await writeFile(path, bytes);
    const result = host.importWorksheet({ path });
    assert.equal(result.name, '환기 팬.mcdx');
    assert.deepEqual(new Uint8Array(await readFile(path)), bytes, '원본은 그대로');
    const blocks = saveBlocks(createDraft({ title: result.title, blocks: result.blocks }));
    const request = { authoring: authoringFor({ title: result.title, blocks }), images: authoringImages(blocks) };
    const parsed = sdk.core.authoredDocumentRequestSchema.safeParse(request);
    assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
    assert.throws(() => host.importWorksheet({ path: join(folder, '없음.md') }), refusal('invalid_path'));
    assert.throws(() => host.importWorksheet({ path: '환기 팬.mcdx' }), refusal('invalid_path'));
    await writeFile(join(folder, '깨짐.mcdx'), 'zip이 아님');
    assert.throws(() => host.importWorksheet({ path: join(folder, '깨짐.mcdx') }), refusal('not_mcdx'));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK: 고치지 않는 블록은 문서에서 보이는 모습을 함께 돌려주고, 웹 주소나 없는 그림은 이름만 돌려준다', { skip }, async () => {
  const { folder, path } = await setup();
  try {
    const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    await writeFile(join(folder, 'reference.png'), Buffer.from(pixel, 'base64'));
    const { blocks } = open(path);
    const views = new Map(blocks.filter((block) => block.view).map((block) => [block.view.type, block.view]));
    assert.equal(blocks[2].view.src, `data:image/png;base64,${pixel}`);
    assert.equal(blocks[4].view, undefined, '없는 그림은 이름만 보인다');
    assert.ok(views.get('equation').latex);
    assert.equal(views.get('table').rows.length, 3);
    assert.ok(views.get('list').items.length);
    assert.ok(blocks.every((block) => block.kind === 'fixed' || !block.view));
    // 보이는 모습은 저장으로 보내지 않는다.
    assert.ok(saveBlocks(createDraft({ title: '', blocks })).every((block) => !block.view));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

// 파일 함수를 가로채 부른 경로를 적는다. 시험 폴더 밖의 경로는 실제로 부르지 않고 없는 파일로 답한다(원격 접속이 나가지 않는다).
function watchFiles(folder) {
  const names = ['statSync', 'lstatSync', 'readFileSync', 'readlinkSync', 'realpathSync', 'existsSync', 'openSync', 'accessSync'];
  const saved = Object.fromEntries(names.map((name) => [name, fs[name]]));
  const outside = [];
  for (const name of names) {
    fs[name] = Object.assign((path, ...rest) => {
      const text = String(path);
      if (text.startsWith(folder)) return saved[name](path, ...rest);
      outside.push(`${name} ${text}`);
      if (name === 'existsSync') return false;
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    }, saved[name]);
  }
  syncBuiltinESMExports();
  return { outside, restore: () => { Object.assign(fs, saved); syncBuiltinESMExports(); } };
}

test('SDK: 문서 폴더 밖과 네트워크를 가리키는 그림 주소는 파일을 찾아보지도 않고, 문서 내용은 그대로 둔다', { skip }, async () => {
  const base = await mkdtemp(join(tmpdir(), 'litzmath-image-'));
  const folder = join(base, '문서');
  const path = join(folder, '메모.md');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const encode = (text) => encodeURIComponent(text);
  try {
    await mkdir(join(folder, '그림'), { recursive: true });
    await mkdir(join(base, '바깥'));
    await writeFile(join(folder, '그림', 'a b.png'), png);
    await writeFile(join(base, '바깥', 'secret.png'), png);
    await symlink(join(base, '바깥'), join(folder, '연결'), 'junction');
    await symlink(join(folder, '그림'), join(folder, '안쪽'), 'junction');
    const secret = join(base, '바깥', 'secret.png');
    const refused = [
      '%5C%5Cfiles.example.invalid%5Cshare%5Ca.png', '%2F%2Ffiles.example.invalid%2Fshare%2Fa.png', '%5C%2Ffiles.example.invalid%5Cshare%5Ca.png',
      '%255C%255Cfiles.example.invalid%255Cshare%255Ca.png', `%5C%5C%3F%5C${encode(secret)}`, `%2F%2F%3F%2F${encode(secret)}`, encode(secret),
      '../바깥/secret.png', '%2E%2E/바깥/secret.png', '..%5C바깥%5Csecret.png', '그림/../../바깥/secret.png', '연결/secret.png',
    ];
    const accepted = ['그림/a%20b.png', './그림/a%20b.png', '안쪽/a%20b.png'];
    const source = `---\nlitzio: 1\ntitle: 메모\n---\n\n${[...refused, ...accepted].map((url) => `![x](${url.replace(/[^\x00-\x7f]+/gu, encode)})`).join('\n\n')}\n\n\`\`\`calc\na := 1 m\n\`\`\`\n`;
    await writeFile(path, source);
    // 읽기 전에 한 번 열어 SDK가 늦게 읽는 자료를 채운다. 그림이 없는 문서라 그림 경로는 부르지 않는다.
    const plain = join(folder, '빈 문서.md');
    await writeFile(plain, '---\nlitzio: 1\ntitle: 빈 문서\n---\n\n글\n');
    open(plain);
    const files = watchFiles(folder);
    let opened;
    try {
      opened = open(path);
    } finally {
      files.restore();
    }
    assert.deepEqual(files.outside, [], '문서 폴더 밖은 존재 확인도 하지 않는다');
    const figures = opened.blocks.filter((block) => block.kind === 'fixed' && block.label === '그림');
    assert.equal(figures.length, refused.length + accepted.length);
    assert.deepEqual(figures.map((block) => Boolean(block.view?.src)), [...refused.map(() => false), ...accepted.map(() => true)]);
    // 그림을 보이지 않아도 저장하면 고친 줄만 바뀐다.
    const draft = createDraft(opened);
    save(opened, setText(draft, keyOf(draft, 'a := 1 m'), 'a := 2 m'));
    assert.equal(await readFile(path, 'utf8'), source.replace('a := 1 m', 'a := 2 m'));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
