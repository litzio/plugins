import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSheet } from '../calc/evaluate.mjs';
import { createDraft, rows, setText } from '../draft.mjs';
import { BLOCK_CHOICES, asDefinition, blockChoices, repair, suggestions } from '../entry.mjs';
import { CHAPTERS, GUIDE, LESSON_SHEET, STEPS, lessonBase, lessonReady, lessonState } from '../lesson.mjs';

const firstStep = (text, active = false) => {
  const empty = createDraft(LESSON_SHEET);
  const [{ key }] = rows(empty);
  return STEPS[0].tasks[0].check(lessonState(setText(empty, key, text), { active: active ? key : null }));
};

test('튜토리얼: 줄을 떠나야 끝난 것으로 보고, 틀리게 쓰면 고칠 점을 알린다', () => {
  assert.deepEqual(firstStep(''), { done: false });
  assert.deepEqual(firstStep('R_1 := 10 kΩ'), { done: true });
  assert.deepEqual(firstStep('R_1 := 10000 ohm'), { done: true });
  assert.match(firstStep('R_1 := 10 kΩ', true).hint, /Enter/u);
  assert.match(firstStep('R_1 := 10').hint, /단위/u);
  assert.equal(firstStep('R_1 := 10', true).hint, null, '치는 도중에는 나무라지 않는다');
  assert.match(firstStep('R_1 := 10 +').hint, /고쳐/u);
  const wrong = (id, line, text) => {
    const at = STEPS.findIndex((step) => step.id === id);
    const written = STEPS[at].fill(lessonReady(createDraft(LESSON_SHEET), at));
    const row = rows(written).find((item) => item.text?.startsWith(line));
    return STEPS[at].tasks.map((task) => task.check(lessonState(setText(written, row.key, text)))).find((check) => !check.done)?.hint;
  };
  assert.match(wrong('formula', 't_d', 't_d := 0.0092 s'), /R_1/u, '이름 대신 숫자를 쓰면 알린다');
  assert.match(wrong('vec', 't_wc', 't_wc := t_d * k_R * k_C'), /vec/u, '세 값이 하나로 합쳐지면 알린다');
  assert.match(wrong('vector', 'k_R', 'k_R := 0.95'), /대괄호/u, '묶지 않으면 알린다');
});

test('튜토리얼: 화면에 치라고 적은 글자를 그대로 넣으면 그 할 일이 끝난다', () => {
  let draft = createDraft(LESSON_SHEET);
  for (const step of STEPS.filter((item) => item.fill)) {
    const base = lessonBase(lessonState(draft));
    assert.ok(!step.tasks.every((task) => task.check(lessonState(draft, { base })).done), step.id);
    draft = step.fill(draft, base);
    for (const task of step.tasks) {
      assert.equal(task.check(lessonState(draft, { base })).done, true, `${step.id}: ${task.code ?? task.label}`);
      if (task.code && !task.code.startsWith('#')) assert.ok(rows(draft).some((row) => row.text === asDefinition(task.code)), task.code);
    }
    for (const [key, result] of lessonState(draft).results) assert.ok(result.status !== 'error' && !result.errors, `${step.id}: ${key} ${result.message}`);
  }
  assert.equal(draft.blocks.filter((block) => block.kind === 'table').length, 1);
});

// 천천히 읽고(분당 400자) 낯선 기호를 찾아 치고(분당 60타) 단계마다 화면을 찾는(8초) 사람으로 어림한다.
test('튜토리얼: 처음 쓰는 사람이 5~10분에 마칠 분량이다', () => {
  const minutes = STEPS.reduce((sum, { body, after, tasks }) => sum
    + (body.length + after.length + tasks.reduce((all, task) => all + (task.label ?? '').length, 0)) / 400
    + tasks.reduce((all, task) => all + (task.code ?? [...(task.label ?? '').matchAll(/`([^`]+)`/gu)].map(([, text]) => text).join(' ')).length, 0) / 60
    + 8 / 60, 0);
  assert.ok(minutes >= 5 && minutes <= 10, `${minutes.toFixed(1)}분`);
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
  assert.deepEqual(labels('판정 = if'), ['if'], '이름이 다 맞아도 괄호를 채울 수 있게 보인다');
});

test('넣기 목록: 보이는 이름을 띄어쓰기까지 그대로 쳐도 찾는다', () => {
  for (const { id, label } of BLOCK_CHOICES) assert.equal(blockChoices(`/${label}`)?.[0].id, id, label);
});

test('튜토리얼: 어느 장, 어느 단계로 바로 가도 앞에서 필요한 줄이 채워지고, 이미 쓴 것은 건드리지 않는다', () => {
  for (const [at, step] of STEPS.entries()) {
    const ready = lessonReady(createDraft(LESSON_SHEET), at);
    const base = lessonBase(lessonState(ready));
    if (step.fill) assert.ok(step.tasks.every((task) => task.check(lessonState(step.fill(ready, base), { base })).done), step.id);
    if (step.point?.name) assert.ok(rows(ready).some((row) => row.text?.startsWith(step.point.name)), step.id);
    assert.equal(lessonReady(ready, at), ready, `${step.id}: 두 번 채우지 않는다`);
  }
  assert.deepEqual([...new Set(STEPS.map((step) => step.chapter))], CHAPTERS.map((chapter) => chapter.id));
  const mine = setText(createDraft(LESSON_SHEET), rows(createDraft(LESSON_SHEET))[0].key, '');
  const own = lessonReady(STEPS[0].fill(mine), 2);
  const changed = setText(own, rows(own)[0].key, 'R_1 := 22 kΩ');
  assert.equal(rows(lessonReady(changed, STEPS.length))[0].text, 'R_1 := 22 kΩ');
});

test('흔한 실수: 뜻이 하나로 읽히는 줄만 고친 꼴을 권한다', () => {
  const fixed = (text) => repair(text)?.lines ?? null;
  assert.deepEqual(fixed('거리 120 m'), ['거리 = 120 m']);
  assert.deepEqual(fixed('거리 : 120 m'), ['거리 = 120 m']);
  assert.deepEqual(fixed('거리 = 120 ㅡ'), ['거리 = 120 m']);
  assert.deepEqual(fixed('시간 = 15ㄴ'), ['시간 = 15s']);
  assert.deepEqual(fixed('v = 30 ㅏㅡ/ㅗ'), ['v = 30 km/h']);
  assert.deepEqual(fixed('전압 = 24 ㅍ'), ['전압 = 24 V']);
  assert.deepEqual(fixed('판정 = ㅑㄹ(3 <= 4, "적합", "초과")'), ['판정 = if(3 <= 4, "적합", "초과")']);
  assert.deepEqual(fixed('저항 = 10 ㅏㅐㅗㅡ'), ['저항 = 10 kohm']);
  assert.deepEqual(fixed('거리 = 120 미터'), ['거리 = 120 m']);
  assert.deepEqual(fixed('거리 120 미터'), ['거리 = 120 m']);
  assert.deepEqual(fixed('거리 = 120 m, 시간 = 15 s'), ['거리 = 120 m', '시간 = 15 s']);
  assert.deepEqual(fixed('k = 1 - 5 %, 1, 1 + 5 %'), ['k = [1 - 5 %, 1, 1 + 5 %]']);
  assert.deepEqual(fixed('k = [0.9 1 1.1]'), ['k = [0.9, 1, 1.1]']);
  for (const text of ['', 'k = [a b]', 'x = max(3, 4', '거리 = 120 m', '거리 / 시간', '거리 = 120 +', '판정 = if(', '이것은 설명이다', 'ㅌ = 3']) assert.equal(fixed(text), null, text);
});
