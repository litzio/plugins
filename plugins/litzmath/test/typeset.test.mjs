import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSheet, resultText } from '../calc/evaluate.mjs';
import { expressionTree, nameTree, valueTree } from '../calc/mathml.mjs';
import { parseExpression, parseLine } from '../calc/parse.mjs';
import { asDefinition, blockChoices, computedJudgements, literalSpan, overallVerdict, scrubbed, suggestions, unitChoices, verdictTone, withResultUnit } from '../entry.mjs';
import { treeTex, typeset } from '../typeset.mjs';

const tex = (text, mode) => treeTex(expressionTree(parseExpression(text)), mode);
const one = (...lines) => evaluateSheet(lines).at(-1);

test('조판: 식을 TeX로 옮겨도 묶음과 계산 순서가 그대로다', () => {
  assert.match(tex('(a + b) / c'), /^\\dfrac\{.*a\+b.*\}\{c\}$/u);
  assert.equal(tex('a - (b - c)'), 'a-(b-c)');
  assert.match(tex('sqrt(x^2 + 1)'), /^\\sqrt\{/u);
  // 표 머리의 한 줄 분수는 괄호로 묶음을 지킨다.
  assert.equal(tex('(a + b) / (c * d)', 'line'), '(a+b)\\,/\\,(c\\cdot d)');
  assert.equal(tex('a * b / c', 'line'), 'a\\cdot b\\,/\\,c');
  assert.equal(tex('a / (b / c)', 'line'), 'a\\,/\\,(b\\,/\\,c)');
  assert.equal(tex('a / (b - c)', 'line'), 'a\\,/\\,(b-c)');
});

test('조판: 이름·단위·값의 글꼴과 간격', () => {
  assert.equal(tex('R_par(a, b)'), `${treeTex(nameTree('R_par'))}(a,\\,b)`, '함수를 쓸 때도 정의와 같은 아래첨자로 그린다');
  assert.match(tex('[a / b, c]'), /\\\\\[1\.1em\]/u, '벡터 안의 분수는 행 사이를 벌린다');
  assert.doesNotMatch(tex('[a, b]'), /em\]/u);
  assert.equal(treeTex(nameTree('V_전원')), '{V}_{\\text{전원}}');
  assert.equal(treeTex(nameTree('거리')), '\\text{거리}');
  const inverse = one('a := 2 K^-1 * 3').implied;
  assert.match(treeTex(valueTree(inverse)), /6\\,.*K.*\^\{.*-.*1/u, '1/K은 수에 붙어 읽히지 않게 지수로 쓴다');
  assert.match(treeTex(valueTree(one('v := 120 m / (20 s)').implied)), /6\\,\\mathrm\{m\}.*\/.*\\mathrm\{s\}/u);
});

test('조판: 여러 꼴의 식이 오류 없이 그려지고 입력한 글자는 HTML로 해석되지 않는다', () => {
  for (const text of ['if(a <= b, "적합", "초과")', '[1, 2, 3] m', 'a[2] + b_1.2', 'max(a, b)^2', '25 °C', '3 μm * 2 kΩ', 'abs(-x) + ln(y) * π', '"<img src=x onerror=alert(1)> \\\\ $ % # {}"']) {
    const html = typeset(tex(text));
    assert.ok(html.includes('class="katex"'), text);
    assert.ok(!html.includes('katex-error'), text);
    assert.ok(!html.includes('<img'), text);
  }
});

test('결과: = ?를 쓰지 않은 식은 계산한 값을, 적어 넣은 값은 값만 따로 돌려준다', () => {
  const [first, second] = evaluateSheet(['거리 := 120 m', 'v := 거리 / (20 s)']);
  assert.ok(!first.implied);
  assert.equal(resultText(first.own), '120 m');
  assert.equal(resultText(second.implied), '6 m/s');
  assert.ok(!second.shown);
});

test('입력: 이름 = 식은 정의로 읽고, 값 보기와 비교는 그대로 둔다', () => {
  assert.equal(asDefinition('거리 = 120 m'), '거리 := 120 m');
  assert.equal(asDefinition('v = 거리 / t'), 'v := 거리 / t');
  for (const text of ['v = ? m/s', 'v =', 'v := 거리 / t = ? km/h', 'if(a == b, 1, 2)', 'a <= b', '']) assert.equal(asDefinition(text), text);
});

test('입력: 결과의 단위를 바꿔도 식과 값의 크기는 그대로다', () => {
  const start = 'v := 120 m / (20 s)';
  const { value } = one(start);
  const choices = unitChoices(value);
  assert.ok(choices.length > 1);
  for (const { unit, text } of choices) {
    const next = withResultUnit(start, unit);
    assert.ok(next.startsWith(start), next);
    const result = one(next);
    assert.equal(resultText(result.shown), text);
    assert.deepEqual(result.value.value ?? result.value.v, value.value ?? value.v);
  }
  assert.equal(withResultUnit('v := 120 m / (20 s) = ? km/h', 'm/s'), 'v := 120 m / (20 s) = ? m/s');
});

test('입력: 끌어서 바꾸는 수의 자리와 크기', () => {
  const text = '길이 := -12.5 mm';
  const span = literalSpan(text, parseLine(text));
  assert.equal(text.slice(span.start, span.end), '-12.5');
  assert.equal(literalSpan('v := a / 2', parseLine('v := a / 2')), null);
  assert.equal(scrubbed('24', 1), '25');
  assert.equal(scrubbed('0.75', -1), '0.74');
  assert.ok(Number(scrubbed('3', -500)) > 0, '양수는 0 아래로 내려가지 않는다');
});

test('입력: 끌면 원래 값에서 움직인 만큼만 바뀌고, 제자리에서는 쓴 글자 그대로다', () => {
  for (const raw of ['205', '125', '1234', '999', '8', '0', '0.75', '12.50', '0.0072', '-12.5', '100000', '1.5e3', '2E-6', '0.12345678901234567890']) {
    assert.equal(scrubbed(raw, 0), raw);
    for (const steps of [1, 7]) assert.equal(Number(scrubbed(scrubbed(raw, steps), 0)), Number(scrubbed(raw, steps)));
  }
  const table = { 205: ['215', '195'], 125: ['135', '115'], 1234: ['1334', '1134'], 999: ['1009', '989'], 8: ['8.1', '7.9'], 0.75: ['0.76', '0.74'], '12.50': ['12.51', '12.49'], 0.0072: ['0.0073', '0.0071'], '-12.5': ['-12.4', '-12.6'], '1.5e3': ['1.6e3', '1.4e3'], '2E-6': ['2.1E-6', '1.9E-6'], '0.12345678901234567890': ['0.12345678901234567891', '0.12345678901234567889'] };
  for (const [raw, [up, down]] of Object.entries(table)) assert.deepEqual([scrubbed(raw, 1), scrubbed(raw, -1)], [up, down], raw);
  assert.equal(scrubbed('205', -100), '5', '한 칸씩 내려 0보다 큰 마지막 값에서 멈춘다');
  assert.equal(scrubbed('200', -100), '10');
});

test('입력: 자동 완성은 위에서 정의한 이름·함수·단위를 자리에 맞게 권한다', () => {
  const names = [{ name: 'V_전원', hint: '24 V' }, { name: '길이', hint: '8 m' }];
  const at = (text) => suggestions(text, text.length, names)?.items.map((item) => item.label) ?? null;
  assert.deepEqual(at('P = V_'), ['V_전원']);
  assert.ok(at('x = 3 m').includes('mm'));
  assert.equal(at('길'), null, '새로 짓는 이름에는 권하지 않는다');
  assert.equal(at('판정 = if(a, "길'), null, '따옴표 안에는 권하지 않는다');
  assert.deepEqual(blockChoices('/표')?.map((item) => item.id) ?? blockChoices('/계산 표')?.map((item) => item.id), ['table']);
  assert.equal(blockChoices('a/b'), null);
});

test('판정: 분명히 통과로 아는 글자와 똑같을 때만 통과로 보인다', () => {
  const tone = (text) => verdictTone({ text });
  const negative = ['미충족', '불충분', '불안전', '미통과', '불통과', '비적합', '적합하지 않음', '만족하지 않음', '만족 못함', '기준 이내 아님', '정상 아님', 'NOT OK', 'NG', 'FAIL', 'not satisfied', 'NOK', '부적합', '불합격', '초과', '기준 초과', '미달',
    '안전율 부족', '강도 부족', '용량 초과', '사용 불가', '하한 미달', '탈락', 'N.G.', 'n.g'];
  assert.deepEqual(negative.filter((text) => tone(text) !== 'bad'), []);
  // 처음 보는 말은 낱말이 섞여 있어도 색을 두지 않는다.
  const unknown = ['적합 여부 미정', '적합성 검토', '충족한다고 보기 어려움', '통과 보류', '안전율', '정상 범위 밖', '초과 없음', '부족하지 않음', '불가피', '위험 없음', '안전율 충분', '모두 적합', 'OK.', 'OK?', 'not passed yet', 'okay-ish', '첫째', ''];
  assert.deepEqual(unknown.filter((text) => tone(text) !== null), []);
  assert.deepEqual(['적합', '합격', '통과', '만족', '충족', '정상', '양호', '기준 이내', ' OK ', 'ok', 'Pass', 'PASSED'].filter((text) => tone(text) !== 'ok'), []);
  assert.deepEqual([verdictTone({ bool: true }), verdictTone({ bool: false })], ['ok', 'bad']);
});

test('판정: 부정하는 말이 먼저고, 판정이 아닌 글자에는 색을 두지 않는다', () => {
  const tones = Object.fromEntries(['적합', '부적합', '합격', '불합격', '초과', 'OK', 'NG', '첫째'].map((text) => [text, verdictTone({ text })]));
  assert.deepEqual(tones, { 적합: 'ok', 부적합: 'bad', 합격: 'ok', 불합격: 'bad', 초과: 'bad', OK: 'ok', NG: 'bad', 첫째: null });
});

test('판정 모으기: 계산기가 내는 모든 꼴에서 계산으로 나온 글자와 참·거짓을 빠짐없이 모은다', () => {
  const list = (...lines) => computedJudgements(one('a := 3 m', 'v := [1, 3, 5] m', ...lines)).map((item) => item.text ?? item.bool);
  const table = (columns, rows) => ({ kind: 'table', columns: columns.map(([name, formula = null]) => ({ name, unit: '', formula })), rows });
  assert.deepEqual(list('if(a > 2 m, "OK", "NG")'), ['OK']);
  assert.deepEqual(list('p := if(a > 2 m, "OK", "NG") = ?'), ['OK']);
  assert.deepEqual(list('a > 5 m'), [false]);
  assert.deepEqual(list('p := vec(if(v > 2 m, "OK", "NOK"))'), ['NOK', 'OK', 'OK']);
  assert.deepEqual(list('p := vec(v > 2 m)'), [false, true, true]);
  assert.deepEqual(list('p := [if(a > 2 m, "OK", "NG"), "보류", a]'), ['OK', '보류'], '수가 섞인 벡터');
  assert.deepEqual(list(table([['x'], ['판정', 'if(x > 1, "OK", "보류")']], [['1', ''], ['2', '']])), ['보류', 'OK'], '수식 열');
  assert.deepEqual(list(table([['판정', 'if(v > 2 m, "OK", "NOK")']], [])), ['NOK', 'OK', 'OK'], '값 열이 없는 판정 표');
  assert.deepEqual(list(table([['품번'], ['판정']], [['"A"', '= if(a > 2 m, "OK", "NG")'], ['"B"', '= if(a > 5 m, "OK", "보류")']])), ['OK', '보류'], '칸 수식');
  // 앞의 판정을 이름으로 다시 보거나 꺼내 써도 계산한 글자다.
  assert.deepEqual(list('p := vec(if(v > 2 m, "OK", "NOK"))', 'p[1]'), ['NOK']);
  // 적어 넣은 글자는 빼되, 벗어남으로 아는 글자는 둔다.
  assert.deepEqual(list('재질 := "구리" = ?'), []);
  assert.deepEqual(list('목록 := ["OK", "보류"] = ?'), []);
  assert.deepEqual(list(table([['판정']], [['"OK"'], ['"NG"'], ['"보류"']])), ['NG']);
  // 글자가 없는 결과: 수, 빈 줄, 오류, 함수 정의, 읽지 못한 표
  assert.deepEqual([list('a * 2'), list(''), list('a + 1 s'), list('f(x) := if(x > 1, "OK", "NG")'), list({ kind: 'table', broken: '읽지 못함', names: [] })], [[], [], [], [], []]);
  assert.deepEqual(computedJudgements(undefined), []);

  const overall = (...texts) => overallVerdict(texts.map((text) => ({ text })))?.text ?? null;
  assert.deepEqual([overall(), overall('OK', '적합'), overall('OK', '보류'), overall('OK', '보류', 'NG', '탈락')], [null, '모두 통과', null, '벗어남 2']);
});

test('결과: 이름이 든 벡터는 계산한 값을 보이고 수만 적은 벡터는 되풀이하지 않는다', () => {
  const [, named, written] = evaluateSheet(['a := 3 m', 'b := [a, 2 m]', 'c := [1, 2] m']);
  assert.equal(resultText(named.implied), '[3, 2] m');
  assert.ok(!written.implied);
});
