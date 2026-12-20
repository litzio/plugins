import assert from 'node:assert/strict';
import test from 'node:test';
import { authoringFor, checkSaved, fixedSignature, keptOnSave, planSave, readBlocks, savedContent } from '../document-model.mjs';
import { createDraft, insertAfter, move, remove, rows, saveBlocks, setText, snapshot } from '../draft.mjs';

const text = (value) => [{ kind: 'text', text: value }];

// 공개 machineNodes가 돌려주는 꼴. 캡션 없는 그림은 보조 caption 노드가 같은 최상위 path [2]를 쓴다.
const NODES = [
  { path: [1], type: 'heading', level: 1, editable: true, text: '탱크', content: text('탱크'), section: { start: 1, end: 6 } },
  { path: [2], type: 'figure', editable: true, label: '', contentKind: 'image', imageUrl: './reference.png', imageAlt: 'Reference', numbers: { figure: 1 } },
  { path: [2], type: 'caption', editable: true, text: '', content: [] },
  { path: [3], type: 'code', language: 'calc', code: 'a := 1\nb := 2' },
  { path: [4], type: 'figure', editable: true, label: 'fig-b', contentKind: 'image', imageUrl: './b.png', imageAlt: '단면', numbers: { figure: 2 } },
  { path: [4, 1], type: 'caption', editable: true, text: '그림 설명', content: text('그림 설명') },
  { path: [5], type: 'target', label: 'lab' },
  { path: [6], type: 'heading', level: 2, editable: true, text: '이름표 제목', content: text('이름표 제목') },
  { path: [7], type: 'paragraph', editable: true, text: '첫 줄 둘째 줄', content: [{ kind: 'text', text: '첫 줄\n이어짐' }, { kind: 'break' }, { kind: 'text', text: '둘째 줄' }] },
  { path: [8], type: 'footnote', label: 'n', text: '각주', content: text('각주') },
];

test('캡션 없는 그림의 보조 노드는 따로 블록이 되지 않고, 그림 블록은 한 번만 읽힌다', () => {
  const blocks = readBlocks(NODES, 8);
  assert.deepEqual(blocks.map((block) => [block.origin, block.kind, block.label ?? null]), [
    [1, 'heading', null], [2, 'fixed', '그림'], [3, 'calc', null], [4, 'fixed', '그림'], [5, 'fixed', '이름표'], [6, 'fixed', '제목'], [7, 'paragraph', null],
  ]);
  assert.equal(blocks[1].text, 'Reference');
  assert.equal(blocks[3].text, '그림 설명');
  assert.equal(blocks[6].text, '첫 줄 이어짐\n둘째 줄');
  // 서명에는 보조 caption 노드가 들어 있어 캡션이 바뀌면 알아챈다.
  assert.match(fixedSignature(NODES, 2), /"caption"/u);

  let draft = createDraft({ title: '', blocks });
  draft = setText(draft, rows(draft).find((row) => row.text === 'b := 2').key, 'b := 3');
  const plan = planSave({ original: blocks, draft: saveBlocks(draft) });
  assert.deepEqual(plan.operations, [{ op: 'update-code', index: 3, code: 'a := 1\nb := 3' }]);
});

test('저장 계획: 제자리 블록은 고치고, 고정 블록을 넘어 옮긴 블록은 지운 뒤 새 자리에 넣는다', () => {
  const blocks = readBlocks(NODES, 8);
  let draft = createDraft({ title: '', blocks });
  draft = move(draft, rows(draft).find((row) => row.text === 'a := 1').key, -1);
  draft = move(draft, rows(draft).find((row) => row.text === 'a := 1').key, -1);
  const saved = saveBlocks(draft);
  assert.deepEqual(saved.map((block) => [block.origin, block.kind]), [
    [null, 'calc'], [1, 'heading'], [2, 'fixed'], [3, 'calc'], [4, 'fixed'], [5, 'fixed'], [6, 'fixed'], [7, 'paragraph'],
  ]);
  const plan = planSave({ original: blocks, draft: saved });
  assert.deepEqual(plan.operations, [
    { op: 'update-code', index: 3, code: 'b := 2' },
    { op: 'insert-code', index: 1, code: 'a := 1', language: 'calc' },
  ]);
});

test('저장 계획: 비운 설명·제목은 빠지고, 제목을 보내지 않으면 문서 제목은 그대로다', () => {
  const blocks = readBlocks(NODES, 8);
  const draft = saveBlocks(createDraft({ title: '', blocks })).map((block) => (block.kind === 'paragraph' ? { ...block, text: ' \n ' } : block));
  const plan = planSave({ original: blocks, originalTitle: '문서', draft });
  assert.deepEqual(plan.operations, [{ op: 'remove', index: 7 }]);
  assert.equal(plan.title, '문서');
  const renamed = planSave({ original: blocks, originalTitle: '문서', draft: saveBlocks(createDraft({ blocks })), title: '  새 제목 ' });
  assert.deepEqual(renamed.operations, [{ op: 'title', title: '새 제목' }]);
  const cleared = planSave({ original: blocks, originalTitle: '문서', draft: saveBlocks(createDraft({ blocks })), title: '' });
  assert.deepEqual(cleared.operations, [{ op: 'title', title: null }]);
});

test('저장 계획: 고정 블록을 빼거나 겹치거나 종류를 바꾼 초안은 거절한다', () => {
  const blocks = readBlocks(NODES, 8);
  const saved = saveBlocks(createDraft({ blocks }));
  const refused = (draft) => assert.throws(() => planSave({ original: blocks, draft }), (error) => error.code === 'invalid_draft');
  refused(saved.filter((block) => block.origin !== 2));
  refused([...saved, saved[2]]);
  refused(saved.map((block) => (block.origin === 3 ? { ...block, kind: 'paragraph', text: 'x' } : block)));
  refused([...saved, { origin: null, kind: 'fixed' }]);
  refused([...saved, { origin: null, kind: 'heading', level: 9, text: 'x' }]);
});

test('저장 확인: 다시 읽은 블록이 계획과 다르면 이유를 돌려준다', () => {
  const same = () => 'a';
  const expected = [{ kind: 'paragraph', text: 'x' }, { kind: 'fixed', origin: 2 }];
  assert.equal(checkSaved({ expected, title: null, saved: [{ kind: 'paragraph', text: 'x' }, { kind: 'fixed', origin: 2, label: '그림' }], savedTitle: null, fixedBefore: same, fixedAfter: same }), null);
  assert.match(checkSaved({ expected, title: null, saved: [{ kind: 'paragraph', text: 'y' }, { kind: 'fixed', origin: 2 }], savedTitle: null, fixedBefore: same, fixedAfter: same }), /설명/u);
  assert.match(checkSaved({ expected, title: null, saved: [{ kind: 'paragraph', text: 'x' }, { kind: 'fixed', origin: 2, label: '그림' }], savedTitle: null, fixedBefore: () => 'a', fixedAfter: () => 'b' }), /그림/u);
});

test('초안: 계산식 줄 더하기·나누기·지우기·옮기기', () => {
  const blocks = readBlocks(NODES, 8);
  let draft = createDraft({ blocks });
  const keyOf = (value) => rows(draft).find((row) => row.text === value || row.block?.text === value).key;

  // 계산식 줄 가운데에 설명을 넣으면 블록이 둘로 나뉜다.
  let step = insertAfter(draft, keyOf('a := 1'), 'paragraph');
  draft = setText(step.draft, step.focus, '사이 설명');
  assert.deepEqual(saveBlocks(draft).slice(1, 5).map((block) => [block.origin, block.kind, block.code ?? block.text ?? null]), [
    [2, 'fixed', null], [3, 'calc', 'a := 1'], [null, 'paragraph', '사이 설명'], [null, 'calc', 'b := 2'],
  ]);
  // 제목 아래 계산식을 더하면 다음 계산식 블록이 아니라 새 블록이 된다(사이에 그림이 있다).
  step = insertAfter(draft, keyOf('탱크'), 'calc');
  assert.equal(saveBlocks(step.draft)[1].kind, 'calc');
  // 계산식 블록 바로 앞 설명 아래에 계산식을 더하면 그 블록의 첫 줄이 된다.
  step = insertAfter(draft, keyOf('사이 설명'), 'calc');
  draft = setText(step.draft, step.focus, 'c := 0');
  assert.equal(saveBlocks(draft)[4].code, 'c := 0\nb := 2');
  // 줄을 지우면 앞 행으로 초점이 간다. 고정 블록은 지우지 않는다.
  const removed = remove(draft, keyOf('c := 0'));
  assert.equal(removed.focus, keyOf('사이 설명'));
  assert.equal(remove(draft, rows(draft)[1].key).draft, draft);
  // 옮길 수 없는 곳이면 null, 고정 블록은 옮기지 않는다.
  assert.equal(move(draft, rows(draft)[0].key, -1), null);
  assert.equal(move(draft, rows(draft)[1].key, 1), null);
  // 설명이 여러 줄 계산식을 한 줄씩 지나고, 지나간 줄은 너머의 계산식 블록에 붙는다.
  const passed = move(draft, keyOf('사이 설명'), 1);
  assert.deepEqual(saveBlocks(passed).slice(2, 5).map((block) => block.code ?? block.text), ['a := 1\nc := 0', '사이 설명', 'b := 2']);
  // 계산식 줄이 설명을 지나면 너머의 계산식 블록에 붙고, 빈 블록은 남지 않는다.
  const back = move(passed, rows(passed).find((row) => row.text === 'c := 0').key, 1);
  assert.deepEqual(saveBlocks(back).slice(2, 5).map((block) => block.code ?? block.text), ['a := 1', '사이 설명', 'c := 0\nb := 2']);
  const alone = move(back, rows(back).find((row) => row.text === 'b := 2').key, 1);
  assert.deepEqual(saveBlocks(alone).slice(4, 6).map((block) => [block.origin, block.code ?? null]), [[null, 'c := 0'], [4, null]]);
  assert.deepEqual(saveBlocks(alone).slice(6, 7).map((block) => block.code), ['b := 2']);
});

test('초안: 끝 빈 줄과 메타는 그대로 돌려보내 고친 것이 없으면 계획이 비어 있다', () => {
  const blocks = [{ origin: 1, kind: 'calc', code: 'x := 1\n\n', meta: ' title="t"' }];
  const draft = createDraft({ blocks });
  assert.equal(rows(draft).length, 1);
  assert.deepEqual(saveBlocks(draft), [{ origin: 1, kind: 'calc', code: 'x := 1\n\n', meta: ' title="t"' }]);
  assert.deepEqual(planSave({ original: blocks, draft: saveBlocks(draft) }).operations, []);
  const changed = setText(draft, rows(draft)[0].key, 'x := 2');
  assert.notEqual(snapshot(changed), snapshot(draft));
  assert.deepEqual(planSave({ original: blocks, draft: saveBlocks(changed) }).operations, [{ op: 'update-code', index: 1, code: 'x := 2' }]);
});

test('새 계산서의 공식 작성 입력은 빈 블록을 빼고 설명 줄바꿈을 강제 줄바꿈으로 쓴다', () => {
  const input = authoringFor({ title: ' 속력 ', blocks: [
    { kind: 'heading', level: 1, text: '거리' },
    { kind: 'paragraph', text: '한 줄\n둘째 줄' },
    { kind: 'calc', code: '' },
    { kind: 'calc', code: 'd := 1 m\n' },
  ] });
  assert.deepEqual(input, { title: '속력', inputs: [{ key: 'body', blocks: [
    { kind: 'heading', level: 1, text: '거리' },
    { kind: 'paragraph', content: [{ kind: 'text', text: '한 줄' }, { kind: 'break' }, { kind: 'text', text: '둘째 줄' }] },
    { kind: 'code', language: 'calc', code: 'd := 1 m' },
  ] }] });
});

test('손대지 않은 문서의 빈 calc 블록과 메타는 다른 블록을 고쳐 저장해도 남고, 지우면 빠진다', () => {
  const original = [
    { origin: 1, kind: 'calc', code: '', meta: ' title="나중에 쓸 값"' },
    { origin: 2, kind: 'calc', code: '   ' },
    { origin: 3, kind: 'paragraph', text: '설명' },
    { origin: 4, kind: 'calc', code: '시간 := 6 s' },
  ];
  let draft = createDraft({ blocks: original });
  draft = setText(draft, rows(draft).find((row) => row.text === '시간 := 6 s').key, '시간 := 7 s');
  const plan = planSave({ original, draft: saveBlocks(draft) });
  assert.deepEqual(plan.operations, [{ op: 'update-code', index: 4, code: '시간 := 7 s' }]);
  assert.deepEqual(plan.expected.slice(0, 2), [{ origin: 1, kind: 'calc', code: '', meta: ' title="나중에 쓸 값"' }, { origin: 2, kind: 'calc', code: '   ' }]);
  assert.ok(keptOnSave(saveBlocks(draft)[0], original[0]));
  assert.ok(!keptOnSave(saveBlocks(draft)[0], null));

  // 빈 블록의 줄을 지우면 블록이 빠지고, 그것만으로도 저장할 변경이다.
  const baseline = savedContent({ blocks: original });
  const removed = remove(draft, rows(draft)[0].key).draft;
  assert.notEqual(savedContent({ blocks: saveBlocks(removed) }), baseline);
  assert.deepEqual(planSave({ original, draft: saveBlocks(removed) }).operations.filter((op) => op.op === 'remove'), [{ op: 'remove', index: 1 }]);
  // 처음 그대로면 변경이 아니고, 있던 블록을 비우면 변경이며 저장할 때 빠진다.
  assert.equal(savedContent({ blocks: saveBlocks(createDraft({ blocks: original })) }), baseline);
  const clearedDraft = setText(draft, rows(draft).at(-1).key, '');
  assert.notEqual(savedContent({ blocks: saveBlocks(clearedDraft) }), baseline);
  assert.deepEqual(planSave({ original, draft: saveBlocks(clearedDraft) }).operations, [{ op: 'remove', index: 4 }]);
});

test('지우고 저장한 빈 calc 블록을 되돌리면(문서 자리 없음, 메타 있음) 저장할 변경이 되고 메타와 함께 다시 들어간다', () => {
  const original = [
    { origin: 1, kind: 'calc', code: '', meta: ' title="비워 둔 칸"' },
    { origin: 2, kind: 'calc', code: '   ' },
    { origin: 3, kind: 'calc', code: '시간 := 6 s' },
  ];
  const before = createDraft({ blocks: original });
  // 빈 두 블록을 지우고 저장하면 남은 블록만 문서 자리를 새로 받는다(화면의 저장 뒤 자리 맞춤과 같은 꼴).
  const afterSave = [{ origin: 1, kind: 'calc', code: '시간 := 6 s' }];
  const kept = new Map([[before.blocks[2].id, 1]]);
  const undone = { ...before, blocks: before.blocks.map((block) => ({ ...block, origin: kept.get(block.id) ?? null })) };
  const blocks = saveBlocks(undone);
  assert.deepEqual(blocks.slice(0, 2).map((block) => [block.origin, block.code, block.meta ?? null]), [[null, '', ' title="비워 둔 칸"'], [null, '   ', null]]);
  assert.notEqual(savedContent({ blocks }), savedContent({ blocks: afterSave }));
  assert.ok(keptOnSave(blocks[0], null));
  // 메타 없는 빈 블록은 새 빈 줄과 같아 다시 넣지 않는다.
  assert.ok(!keptOnSave(blocks[1], null));
  assert.deepEqual(planSave({ original: afterSave, draft: blocks }).operations, [{ op: 'insert-code', index: 1, code: '', language: 'calc', meta: ' title="비워 둔 칸"' }]);
  // 새로 만든 빈 행은 여전히 변경이 아니다.
  const fresh = insertAfter(createDraft({ blocks: afterSave }), rows(createDraft({ blocks: afterSave }))[0].key, 'calc');
  assert.equal(savedContent({ blocks: saveBlocks(fresh.draft) }), savedContent({ blocks: afterSave }));
});

test('제목을 고치지 않았으면 연속 공백을 그대로 두고, 고치면 한 칸으로 맞춘다', () => {
  const original = [{ origin: 1, kind: 'calc', code: 'a := 1' }];
  const draft = saveBlocks(createDraft({ blocks: original }));
  assert.deepEqual(planSave({ original, originalTitle: '물탱크  채우기 ', draft, title: '물탱크  채우기 ' }).operations, []);
  assert.deepEqual(planSave({ original, originalTitle: '물탱크  채우기 ', draft, title: '물탱크  채우는 시간' }).operations, [{ op: 'title', title: '물탱크 채우는 시간' }]);
});

test('메타가 있는 원래 calc 블록을 나눠도 메타는 앞 블록에만 남고 복제되지 않는다', () => {
  const original = [{ origin: 1, kind: 'calc', code: 'a := 1\nb := 2\nc := 3', meta: ' title="값"' }];
  let draft = createDraft({ blocks: original });
  const step = insertAfter(draft, rows(draft)[0].key, 'heading');
  draft = setText(step.draft, step.focus, '가운데 제목');
  const blocks = saveBlocks(draft);
  assert.deepEqual(blocks, [
    { origin: 1, kind: 'calc', code: 'a := 1', meta: ' title="값"' },
    { origin: null, kind: 'heading', level: 1, text: '가운데 제목' },
    { origin: null, kind: 'calc', code: 'b := 2\nc := 3' },
  ]);
  const whole = createDraft({ blocks: original });
  const moved = move(whole, rows(whole)[0].key, 1);
  assert.deepEqual(saveBlocks(moved), [{ origin: 1, kind: 'calc', code: 'b := 2\na := 1\nc := 3', meta: ' title="값"' }]);
});

test('계산 표: 이름만 있는 열·모든 칸을 비운 표·행을 모두 지운 표도 계산이 멈추지 않고, 저장 뒤 다시 열어도 같다', async () => {
  const { insertTableRow, removeTableRow, setCell, setColumn, sheetItems, tableItem } = await import('../draft.mjs');
  const { evaluateSheet } = await import('../calc/evaluate.mjs');
  let draft = createDraft({ blocks: [{ origin: null, kind: 'calc', code: '한도 := 2 W' }] });
  draft = insertAfter(draft, rows(draft)[0].key, 'table').draft;
  const table = () => draft.blocks.find((block) => block.kind === 'table');
  draft = setColumn(draft, table().id, table().columns[0].id, 'name', '전압');
  draft = insertAfter(draft, table().id, 'calc').draft;
  draft = setText(draft, rows(draft).at(-1).key, 'P := 전압 * 2 A');
  const statusOf = () => {
    const results = evaluateSheet(sheetItems(draft).map((item) => (item.kind === 'table' ? tableItem(item.block) : item.text)));
    return { table: results[1].columns.map((column) => column.status), line: results[2].status, message: results[2].message };
  };
  assert.deepEqual(statusOf().table, ['pending', 'empty']);
  assert.equal(statusOf().line, 'error');
  assert.match(statusOf().message, /아직 값이 없어/u);

  // 마지막 행까지 지운 뒤 행을 더해 값을 쓴다.
  for (const row of table().rows) draft = removeTableRow(draft, table().id, row.id);
  assert.equal(table().rows.length, 0);
  assert.deepEqual(statusOf().table, ['pending', 'empty']);
  const added = insertTableRow(draft, table().id, 0);
  draft = setCell(added.draft, table().id, added.rowId, table().columns[0].id, '5 V');
  assert.deepEqual(statusOf().table, ['ok', 'empty']);
  assert.equal(statusOf().line, 'ok');

  // 칸을 비우고 저장한 글자를 다시 읽어도 이름은 남고 계산은 아직 하지 않은 상태다.
  draft = setCell(draft, table().id, added.rowId, table().columns[0].id, '');
  const saved = saveBlocks(draft).find((block) => block.kind === 'table');
  assert.ok(saved.code.includes('전압'), saved.code);
  draft = createDraft({ blocks: saveBlocks(draft) });
  assert.equal(table().columns[0].name, '전압');
  assert.deepEqual(statusOf().table, ['pending', 'empty']);
});
