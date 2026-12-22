import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSheet } from '../calc/evaluate.mjs';
import { createDraft, rows, setText, sheetItems, tableItem } from '../draft.mjs';
import { BLOCK_CHOICES, asDefinition, blockChoices, suggestions } from '../entry.mjs';
import { GUIDE, LESSON_SHEET, STEPS } from '../lesson.mjs';

const stateOf = (draft, extra = {}) => {
  const items = sheetItems(draft);
  const results = evaluateSheet(items.map((item) => (item.kind === 'calc' ? item.text : tableItem(item.block))));
  return { rows: rows(draft), results: new Map(items.map((item, at) => [item.key, results[at]])), active: null, path: null, base: null, ...extra };
};
const firstStep = (text, active = false) => {
  const empty = createDraft(LESSON_SHEET);
  const [{ key }] = rows(empty);
  return STEPS[0].tasks[0].check(stateOf(setText(empty, key, text), { active: active ? key : null }));
};

test('튜토리얼: 줄을 떠나야 끝난 것으로 보고, 틀리게 쓰면 고칠 점을 알린다', () => {
  assert.deepEqual(firstStep(''), { done: false });
  assert.deepEqual(firstStep('거리 := 120 m'), { done: true });
  assert.deepEqual(firstStep('거리 := 0.12 km'), { done: true });
  assert.match(firstStep('거리 := 120 m', true).hint, /Enter/u);
  assert.match(firstStep('거리 := 120').hint, /단위/u);
  assert.equal(firstStep('거리 := 120', true).hint, null, '치는 도중에는 나무라지 않는다');
  assert.match(firstStep('거리 := 120 +').hint, /고쳐/u);
  const draft = STEPS[0].fill(createDraft(LESSON_SHEET));
  const typed = STEPS[1].fill(draft);
  const number = setText(typed, rows(typed).at(-1).key, '속력 := 8 m/s');
  assert.match(STEPS[1].tasks[0].check(stateOf(number)).hint, /거리/u);
});

test('튜토리얼: 화면에 치라고 적은 글자를 그대로 넣으면 그 할 일이 끝난다', () => {
  let draft = createDraft(LESSON_SHEET);
  for (const step of STEPS.filter((item) => item.fill)) {
    const base = 120;
    assert.ok(!step.tasks.every((task) => task.check(stateOf(draft, { base })).done), step.id);
    draft = step.fill(draft, base);
    for (const task of step.tasks) {
      assert.equal(task.check(stateOf(draft, { base })).done, true, `${step.id}: ${task.code ?? task.label}`);
      if (task.code && !task.code.startsWith('#')) assert.ok(rows(draft).some((row) => row.text === asDefinition(task.code)), task.code);
    }
  }
  assert.equal(draft.blocks.filter((block) => block.kind === 'table').length, 1);
});

test('쓰는 법: 모든 보기가 구문 오류 없이 읽힌다', () => {
  for (const { text } of GUIDE.filter((group) => !group.plain).flatMap((group) => group.rows)) {
    const [{ parsed }] = evaluateSheet([asDefinition(text)]);
    assert.ok(parsed.kind === 'def' || parsed.kind === 'fn', `${text}: ${JSON.stringify(parsed)}`);
  }
});

test('자동 완성: 그리스 글자를 영문 이름으로 권하고, 이미 정의한 이름을 먼저 권한다', () => {
  const labels = (text, names = []) => suggestions(text, text.length, names.map((name) => ({ name, hint: '' })))?.items.map((item) => item.label) ?? [];
  assert.deepEqual(labels('rho'), ['ρ']);
  assert.deepEqual(labels('Delta'), ['Δ']);
  assert.deepEqual(labels('a'), [], '한 글자 이름에는 권하지 않는다');
  assert.deepEqual(labels('거리'), []);
  assert.deepEqual(labels('x = 2 * rho', ['ρ_20']), ['ρ_20', 'ρ']);
  assert.deepEqual(labels('x = 3 ohm'), ['Ω']);
});

test('넣기 목록: 보이는 이름을 띄어쓰기까지 그대로 쳐도 찾는다', () => {
  for (const { id, label } of BLOCK_CHOICES) assert.equal(blockChoices(`/${label}`)?.[0].id, id, label);
});
