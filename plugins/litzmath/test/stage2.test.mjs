import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSheet, resultText } from '../calc/evaluate.mjs';
import { lineTree, toMarkup } from '../calc/mathml.mjs';
import { parseTableCode, serializeTable } from '../calc/table.mjs';

// 계산식 줄과 계산 표를 섞은 계산서의 결과 글자. 표는 { 열 이름: 상태 또는 값 글자 }로 줄인다.
function sheet(...items) {
  return evaluateSheet(items).map((result) => {
    if (result.status === 'error') return `오류: ${result.message}`;
    if (result.status === 'table') {
      if (result.broken) return `읽지 못한 표: ${result.broken}`;
      return Object.fromEntries(result.columns.map((column) => [column.name, column.status === 'ok' ? resultText(column.shown) : `${column.status}${column.message ? `: ${column.message}` : ''}`]));
    }
    return result.shown ? resultText(result.shown) : null;
  });
}
const last = (...items) => sheet(...items).at(-1);
const table = (code) => ({ kind: 'table', ...parseTableCode(code) });

// ── 벡터

test('벡터: 원소 꺼내기, 길이·합·최소·최대, 이름의 아래첨자와 원소 번호를 구분한다', () => {
  assert.deepEqual(sheet('t := [20, 24, 30] s', 't[2] = ?', 'length(t) = ?', 'sum(t) = ? min', 'min(t) = ?', 'max(t) = ?'),
    [null, '24 s', '3', '1.2333 min', '20 s', '30 s']);
  assert.equal(last('t_2 := 7 s', 't := [1, 2] s', 't_2 + t[2] = ?'), '9 s');
  assert.equal(last('t := [1, 2] s', 't[3] = ?'), '오류: t[3]: 원소는 1번부터 2번까지 있습니다.');
});

test('벡터: 수와 섞으면 원소마다, 벡터끼리 곱하면 내적, 원소별 나눗셈은 vec( )로 쓴다', () => {
  assert.equal(last('a := [1, 2, 3] m', 'a * 2 = ?'), '[2, 4, 6] m');
  assert.equal(last('a := [1, 2, 3] m', 'a + 1 m = ?'), '[2, 3, 4] m');
  assert.equal(last('F := [1, 2, 3] N', 'd := [2, 2, 2] m', 'F * d = ? J'), '12 J');
  assert.match(last('a := [1, 2] m', 'b := [1, 2] s', 'a / b = ?'), /^오류: .*vec\(/u);
  assert.equal(last('a := [1, 2] m', 'b := [1, 2] s', 'vec(a / b) = ?'), '[1, 1] m/s');
});

test('벡터: 길이가 다르거나 0으로 나누면 몇 번째 원소인지 함께 알리고 조용히 넘어가지 않는다', () => {
  assert.match(last('a := [1, 2, 3]', 'b := [1, 2]', 'a + b = ?'), /^오류: 벡터의 길이가 다릅니다: 3개와 2개/u);
  assert.match(last('a := [1, 2, 3]', 'b := [1, 2]', 'vec(a * b) = ?'), /^오류: 원소별 계산의 벡터 길이가 다릅니다/u);
  assert.equal(last('k := [1, 2, 3]', 'vec(k / [1, 0, 1]) = ?'), '오류: 2번째 원소: 0으로 나눌 수 없습니다.');
});

test('원소별 계산은 식 전체와 함수·조건에 적용되고 겹쳐 쓸 수 있으며, 고르지 않은 갈래는 미리 계산하지 않는다', () => {
  assert.equal(last('x := [1, 4, 9]', 'vec(sqrt(x) + 1) = ?'), '[2, 3, 4]');
  assert.equal(last('x := [1, 2]', 'f(a) := a^2', 'vec(f(x)) = ?'), '[1, 4]');
  assert.equal(last('x := [1, 2]', 'vec(vec(x * 2) ^ 2) = ?'), '[4, 16]');
  assert.equal(last('k := [4, 5, 6]', 'vec(if(k > 0, k, 없음)) = ?'), '[4, 5, 6]');
  assert.equal(last('k := [4, 5, 6]', 'vec(if(k > 0, k, [1, 2])) = ?'), '[4, 5, 6]');
  assert.equal(last('vec(if(3 < 2, [1, 2], [3, 4, 5])) = ?'), '[3, 4, 5]');
  // 고른 갈래의 오류는 그대로 남는다.
  assert.match(last('k := [4, 5, 6]', 'vec(if(k > 4, k, [1, 2])) = ?'), /^오류: .*길이/u);
  assert.match(last('k := [4, 5, 6]', 'vec(if(k > 4, k, 없음)) = ?'), /^오류: .*‘없음’/u);
});

test('정의와 결과를 한 줄에 쓴 벡터·내적·겹친 원소별 계산도 표시 단위와 자릿수가 값과 같다', () => {
  assert.equal(last('v := vec(120 m / [20, 15, 30] s) = ? km/h'), '[21.6, 28.8, 14.4] km/h');
  assert.equal(last('P := [1.5, 2.25] kW * [2, 4] h = ? kWh'), '12 kWh');
  assert.equal(last('r := vec(vec([3, 4] m / 2) / 1 s) = ? cm/s'), '[150, 200] cm/s');
});

// ── 함수·조건·글자

test('함수: 인수 여러 개, 정의할 때의 다른 이름, 묶음식의 지역 이름과 결과', () => {
  assert.equal(last('g := 9.8 m/s^2', 'Ep(m, h) := m * g * h', 'Ep(2 kg, 3 m) = ? J'), '58.8 J');
  assert.equal(last('면적(a, b) := (s := (a + b) / 2; s * s)', '면적(2 m, 4 m) = ?'), '9 m²');
  assert.equal(last('f(x) := x + 1', 'f(1, 2) = ?'), '오류: f에는 인수 1개를 씁니다(f(x)).');
  assert.match(last('f(x) := x + 없는값'), /‘없는값’/u);
});

test('조건: 비교와 논리, 고른 갈래만 계산하고 글자 결과를 낸다', () => {
  assert.equal(last('v := 8 m/s', 'if(v <= 7 m/s, "적합", "초과") = ?'), '초과');
  assert.equal(last('v := 8 m/s', 'if(v > 0 m/s and v < 10 m/s, "범위 안", "범위 밖") = ?'), '범위 안');
  assert.equal(last('x := 0', 'if(x == 0, "영", 1 / x) = ?'), '영');
  assert.equal(last('1 m < 2 m = ?'), '참');
  assert.match(last('1 m < 2 s = ?'), /^오류: /u);
});

test('글자: 따옴표 안은 정규화하지 않고 이스케이프를 지키며, 같은지는 그대로 견준다', () => {
  assert.equal(last('"µm/Ω" = ?'), 'µm/Ω');
  assert.equal(last('"동 \\"A\\" 길" = ?'), '동 "A" 길');
  assert.equal(last('값 := "μm/Ω"', '값 == "µm/Ω" = ?'), '거짓');
});

// ── 단위와 %

test('%: 식 뒤에 붙인 %는 0.01을 곱한 비율이고, 표시만 %로 바꾸는 = ? %·숫자에 붙인 % 단위와 구분한다', () => {
  assert.equal(last('(12 + 3)% = ?'), '0.15');
  assert.equal(last('(12 + 3)% = ? %'), '15 %');
  assert.equal(last('p := 15', 'p% = ? %'), '15 %');
  assert.equal(last('15 % = ?'), '15 %');
  assert.equal(last('(2 m)% = ?'), '0.02 m');
  assert.equal(last('p := 15', 'p%^2 = ?'), '0.0225');
  assert.equal(last('p := 15', 'p% = ?'), '0.15');
  assert.equal(last('p := 15', 'p% * 200 = ?'), '30');
  assert.equal(last('0.15 = ? %'), '15 %');
  assert.equal(last('비 := 3 m / 4 m = ? %'), '75 %');
  assert.equal(last('w := [10, 20]', 'w% = ?'), '[0.1, 0.2]');
  assert.equal(last('w := [10, 20]', 'w% = ? %'), '[10, 20] %');
});

test('단위: 과학 표기, SI 접두어(μ·µ·m·k·M)와 H·F·Ω·W·V·s·A, 역단위, 온도차, 사용자 단위', () => {
  assert.equal(last('1.5e3 m = ? km'), '1.5 km');
  assert.equal(last('2 µF = ? nF'), '2000 nF');
  assert.equal(last('2 μF = ? nF'), '2000 nF');
  assert.equal(last('3 mH = ? H'), '0.003 H');
  assert.equal(last('4.7 kΩ = ? Ω'), '4700 Ω');
  assert.equal(last('1 MW = ? kW'), '1000 kW');
  assert.equal(last('250 mV * 2 A = ? W'), '0.5 W');
  assert.equal(last('20 ms = ? s'), '0.02 s');
  assert.equal(last('3 µA = ? A'), '3×10⁻⁶ A');
  assert.equal(last('f := 50 s^-1 = ? Hz'), '50 Hz');
  assert.equal(last('1 / (20 ms) = ? Hz'), '50 Hz');
  assert.equal(last('3 kΩ^-1 = ? S'), '0.003 S');
  assert.equal(last('ΔT := 30 °C - 20 °C = ? K'), '10 K');
  assert.equal(last('기준단위 := 0.75 m', '3 * 기준단위 = ? m'), '2.25 m');
});

test('단위와 변수: 붙여 쓴 단위 사슬의 뒤 단위가 변수 이름과 같으면 읽은 뜻과 변수로 쓰는 법을 알린다', () => {
  const [, line] = evaluateSheet(['t := 15 s', '120 m/t = ? m/kg']);
  assert.equal(resultText(line.shown), '0.12 m/kg', 't는 톤으로 읽는다');
  assert.ok(line.warnings.some((warning) => warning.kind === 'unit-name' && warning.message.includes('120 m / t')), JSON.stringify(line.warnings));
  assert.equal(last('t := 15 s', '120 m / t = ?'), '8 m/s');
  assert.equal(last('t := 15 s', '120 m/(t) = ?'), '8 m/s');
  const [, weight] = evaluateSheet(['g := 9.8 m/s^2', '10 kg*g = ?']);
  assert.ok(weight.warnings.some((warning) => warning.kind === 'unit-name'));
  assert.equal(last('g := 9.8 m/s^2', '10 kg * g = ?'), '98 N');
});

test('재정의는 그 아래에만 적용하고 앞선 정의의 자리를 알려 준다', () => {
  const results = evaluateSheet(['x := 1', 'y := x', 'x := 2', 'x + y = ?']);
  assert.equal(resultText(results[3].shown), '3');
  const warning = results[2].warnings.find((item) => item.kind === 'redefine');
  assert.deepEqual(warning.target, { at: 0 });
  assert.deepEqual(results[3].refs.map((ref) => [ref.name, ref.at]), [['x', 2], ['y', 1]]);
});

test('이름의 아래첨자는 숫자·점·밑줄·그리스·한글을 잃거나 섞지 않는다', () => {
  assert.deepEqual(sheet('R_1.2 := 1 Ω', 'R_12 := 2 Ω', 'R_α := 3 Ω', 'R_입력 := 4 Ω', 'R_1_2 := 5 Ω', 'R_1.2 + R_12 + R_α + R_입력 + R_1_2 = ?'),
    [null, null, null, null, null, '15 Ω']);
  assert.ok(!evaluateSheet(['R_1.2 := 1 Ω', 'R_12 := 2 Ω'])[1].warnings.some((warning) => warning.kind === 'redefine'));
});

test('수식 표기: 벡터는 열벡터, 원소 번호는 [i] 아래첨자, if는 갈래 표, 글자는 따옴표로 그린다', () => {
  const markup = (line) => toMarkup(lineTree(evaluateSheet([line])[0]));
  assert.match(markup('[1, 2, 3] m = ?'), /<mtable>/u);
  assert.match(markup('a := [1, 2]'), /<mtable>/u);
  assert.match(toMarkup(lineTree(evaluateSheet(['t := [1, 2]', 't[2] = ?'])[1])), /<msub><mi>t<\/mi><mrow><mo>\[<\/mo><mn>2<\/mn><mo>\]<\/mo><\/mrow><\/msub>/u);
  assert.match(markup('if(1 < 2, "예", "아니오") = ?'), /일 때/u);
  assert.match(markup('"동 \\"A\\" 길" = ?'), /“동 "A" 길”/u);
});

// ── 계산 표

test('계산 표 글자: 머리의 이름·단위·수식과 칸의 | \\ 이스케이프를 왕복해도 그대로다', () => {
  const code = '| 구간 | t [s] | v [m/s] = 거리 / t |\n| --- | --- | --- |\n| "가\\|나" | 20 | |\n| 둘째 | = 0.5 min | |';
  const parsed = parseTableCode(code);
  assert.deepEqual(parsed.columns, [{ name: '구간', unit: '', formula: null }, { name: 't', unit: 's', formula: null }, { name: 'v', unit: 'm/s', formula: '거리 / t' }]);
  assert.deepEqual(parsed.rows, [['"가|나"', '20', ''], ['둘째', '= 0.5 min', '']]);
  assert.equal(serializeTable(parsed), code);
  assert.deepEqual(parseTableCode(serializeTable(parsed)), parsed);
});

test('계산 표: 숫자 열·글자 열·식 칸·수식 열을 계산하고 열마다 변수가 된다(끝 빈 행은 뺀다)', () => {
  const results = sheet(
    '거리 := 120 m',
    table('| 구간 | t [s] | v [m/s] = 거리 / t |\n| --- | --- | --- |\n| 첫째 | 20 | |\n| 둘째 | 15 | |\n| 셋째 | = 0.5 min | |\n| | | |'),
    'v = ? km/h',
    '구간[2] = ?',
  );
  assert.deepEqual(results[1], { 구간: '[첫째, 둘째, 셋째]', t: '[20, 15, 30] s', v: '[6, 8, 4] m/s' });
  assert.deepEqual(results.slice(2), ['[21.6, 28.8, 14.4] km/h', '둘째']);
});

test('계산 표: 수식만 있는 판정 표는 수식의 벡터 길이로 행 수를 정하고 판정 글자를 낸다', () => {
  const [, , , verdict] = sheet(
    'v := [6, 8, 4] m/s',
    'v_기준 := 7 m/s',
    '판정(x) := if(x <= v_기준, "적합", "초과")',
    table('| 속력 [m/s] = v | 결과 = 판정(v) |\n| --- | --- |'),
  );
  assert.deepEqual(verdict, { 속력: '[6, 8, 4] m/s', 결과: '[적합, 초과, 적합]' });
  const [, onlyFormula] = sheet('k := [4, 5, 6]', table('| 결과 = if(k > 4, "큼", 없음) |\n| --- |'));
  assert.match(onlyFormula.결과, /^error: .*‘없음’/u);
});

test('계산 표: 숫자와 글자를 섞거나 단위가 다른 칸, 빈 칸은 그 칸을 짚어 오류로 알리고 아래 계산에 옛 값을 쓰지 않는다', () => {
  const mixed = sheet(table('| t |\n| --- |\n| 20 |\n| 스물 |'), 't = ?');
  assert.match(mixed[0].t, /^error: 숫자와 글자가 섞여/u);
  assert.match(mixed[1], /^오류: 위의 ‘t’ 정의에 오류/u);
  assert.match(sheet(table('| t [s] |\n| --- |\n| 20 |\n| 스물 |'))[0].t, /^error: t\[2\]: 단위가 있는 열에는 숫자를 씁니다/u);
  assert.match(sheet(table('| t [s] |\n| --- |\n| 20 kg |'))[0].t, /^error: t\[1\]: /u);
  assert.match(sheet(table('| t [s] |\n| --- |\n| 20 |\n| |\n| 30 |'))[0].t, /^error: t\[2\]: 빈 칸/u);
});

test('계산 표: 한 표에 같은 이름이 두 번이면 그 이름을 표 안팎에서 쓰지 못하게 하고, 읽지 못한 표도 알아본 이름을 막는다', () => {
  const results = sheet(
    '시간 := 1 s',
    table('| 시간 [s] | 시간 [s] | 판단 = if(시간 > 100 s, "길다", "짧다") |\n| --- | --- | --- |\n| 120 | 130 | |'),
    '시간 = ?',
  );
  assert.match(results[1].판단, /^error: .*‘시간’ 열에 오류/u);
  assert.match(results[2], /^오류: 위의 ‘시간’ 정의에 오류/u);
  const broken = parseTableCode('| 시간 [s] | 분 [min] = 시간 |\n| --- | --- |\n| 120 | 3 |');
  assert.match(broken.error, /수식 열 ‘분’에 값이 적혀 있습니다/u);
  assert.match(last('시간 := 1 s', { kind: 'table', broken: broken.error, names: broken.names }, '시간 = ?'), /^오류: 위의 ‘시간’ 정의에 오류/u);
});

test('계산 표: 값이 없는 표(이름만 쓴 열, 모두 비운 칸, 행 없음)는 오류 없이 아직 계산하지 않은 상태로 두고 그 열을 쓰는 줄은 기다린다고 알린다', () => {
  const pending = { kind: 'table', columns: [{ name: '전압', unit: 'V', formula: null }, { name: 'P', unit: 'W', formula: '전압 * 2 A' }], rows: [] };
  const results = evaluateSheet([pending, 'sum(전압) = ?', 'P[1] = ?']);
  assert.deepEqual(results[0].columns.map((column) => column.status), ['pending', 'pending']);
  assert.equal(results[0].errors, 0);
  assert.match(results[1].message, /‘전압’에 아직 값이 없어/u);
  assert.match(results[2].message, /‘P’에 아직 값이 없어/u);
  const blankRows = evaluateSheet([{ ...pending, rows: [['', ''], ['', '']] }]);
  assert.deepEqual(blankRows[0].columns.map((column) => column.status), ['pending', 'pending']);
});

// ── 검토 수정

test('계산 표: 표 안의 열 이름은 그 표가 먼저 차지한다(오른쪽 수식 열·자기 열·칸의 식에서 위의 같은 이름을 쓰지 않는다)', () => {
  const upper = table('| t [s] | v [m/s] = 거리 / t |\n| --- | --- |\n| 20 | |\n| 24 | |\n| 30 | |');
  const lower = (header) => table(`${header}\n| --- | --- | --- |\n| 10 | | |\n| 15 | | |\n| 30 | | |`);
  const inOrder = sheet('거리 := 120 m', upper, lower('| t [s] | v [m/s] = 거리 / t | 판정 = if(v <= 7 m/s, "적합", "초과") |'), '판정 = ?');
  assert.deepEqual(inOrder[2], { t: '[10, 15, 30] s', v: '[12, 8, 4] m/s', 판정: '[초과, 초과, 적합]' });
  assert.equal(inOrder[3], '[초과, 초과, 적합]');
  // 판정을 v보다 왼쪽으로 옮기면 위 표의 v로 계산하지 않고 옮기라고 알린다. 아래 줄도 옛 판정을 쓰지 않는다.
  const moved = sheet('거리 := 120 m', upper, lower('| t [s] | 판정 = if(v <= 7 m/s, "적합", "초과") | v [m/s] = 거리 / t |'), '판정 = ?');
  assert.match(moved[2].판정, /^error: 판정\[1\]: ‘v’ 열은 이 표에서 ‘판정’보다 오른쪽에 있는 수식 열이라 아직 계산되지 않았습니다/u);
  assert.equal(moved[2].v, '[12, 8, 4] m/s');
  assert.match(moved[3], /^오류: 위의 ‘판정’ 정의에 오류/u);
  // 값 열은 어느 자리에 있어도 수식 열이 쓴다.
  assert.deepEqual(sheet('거리 := 120 m', table('| v [m/s] = 거리 / t | t [s] |\n| --- | --- |\n| | 20 |'))[1], { v: '[6] m/s', t: '[20] s' });
  // 자기 열과 칸의 식
  assert.match(sheet('v := 1', table('| v = v + 1 | t |\n| --- | --- |\n| | 1 |'))[1].v, /자기 열을 씁니다/u);
  const cellExpression = sheet('거리 := 120 m', upper, table('| t [s] |\n| --- |\n| 10 |\n| = 30 s - t[1] |'), 't = ?');
  assert.match(cellExpression[2].t, /^error: t\[2\]: 이 표의 열 이름 ‘t’는 칸의 식에 쓸 수 없습니다/u);
  assert.match(cellExpression[3], /^오류: 위의 ‘t’ 정의에 오류/u);
});

test('계산 표 머리: [단위] 안의 =는 수식이 아니고, 다시 읽으면 뜻이 바뀌는 이름·단위는 고칠 열을 알리며, 수식 앞 =는 하나 더 써도 된다', async () => {
  const { parseHeader, headerProblem } = await import('../calc/table.mjs');
  assert.deepEqual(parseHeader('t [m=s]'), { name: 't', unit: 'm=s', formula: null });
  assert.deepEqual(parseHeader('판정 = if(v <= 7 m/s, "a", "b")'), { name: '판정', unit: '', formula: 'if(v <= 7 m/s, "a", "b")' });
  const [, ambiguous] = sheet('t := 5 s', table('| t [m=s] |\n| --- |\n| 3 |'));
  assert.match(ambiguous.t, /^error: 단위: /u, '위의 t를 쓰는 수식 열로 읽지 않는다');
  assert.match(headerProblem({ name: 't = 거리 / 6 m', unit: '', formula: null }, 0), /‘t = 거리 \/ 6 m’ 열 이름에 \[ \] 나 = 를 쓸 수 없습니다/u);
  assert.match(headerProblem({ name: 't [s]', unit: '', formula: null }, 1), /열 이름에/u);
  assert.equal(headerProblem({ name: 't', unit: 'm=s', formula: null }, 0), null);
  assert.equal(headerProblem({ name: '판정', unit: '', formula: 'if(a == b, 1, 2) <= 3' }, 0), null);
  assert.deepEqual(sheet('거리 := 120 m', table('| t [s] | v [m/s] = = 거리 / t |\n| --- | --- |\n| 20 | |'))[1], { t: '[20] s', v: '[6] m/s' });
});

test('초안: 저장하면 뜻이 바뀌는 머리는 고친 표에서만 막고, 손대지 않은 읽지 못한 표는 막지 않는다', async () => {
  const { setColumn, tableProblems } = await import('../draft.mjs');
  const { createDraft } = await import('../draft.mjs');
  let draft = createDraft({ blocks: [
    { origin: 1, kind: 'table', code: '| 시간 [s] | 분 [min] = 시간 |\n| --- | --- |\n| 120 | 3 |' },
    { origin: 2, kind: 'table', code: '| t [s] |\n| --- |\n| 20 |' },
  ] });
  assert.deepEqual(tableProblems(draft), []);
  const target = draft.blocks[1];
  draft = setColumn(draft, target.id, target.columns[0].id, 'name', 't = 거리 / 6 m');
  const problems = tableProblems(draft);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].columnId, target.columns[0].id);
  draft = setColumn(draft, target.id, target.columns[0].id, 'name', 't');
  draft = setColumn(draft, target.id, target.columns[0].id, 'unit', 'm=s');
  assert.deepEqual(tableProblems(draft), []);
});

test('열 이름의 µ·Ω 기호는 계산식의 이름처럼 맞추고, 같은 이름인지도 그 꼴로 본다(글자 칸은 그대로)', () => {
  assert.equal(last(table('| R_µ [Ω] | 표시 |\n| --- | --- |\n| 2 | µm/Ω |'), 'R_μ = ?'), '[2] Ω');
  assert.equal(last(table('| R_µ [Ω] | 표시 |\n| --- | --- |\n| 2 | µm/Ω |'), '표시[1] == "µm/Ω" = ?'), '참');
  assert.match(sheet(table('| R_µ | R_μ |\n| --- | --- |\n| 1 | 2 |'))[0].R_μ, /두 번 있습니다/u);
});

test('온도와 온도차: 견줄 때·min/max에서 섞으면 알리고, K는 양쪽과 견주며, 온도차에 K를 더하거나 1승해도 온도차다', () => {
  assert.match(last('if(40 °C > 45 Δ°C, "초과", "이내") = ?'), /^오류: 비교: 온도\(°C\)와 온도차/u);
  assert.match(last('45 Δ°C < 40 °C = ?'), /^오류: 비교: /u);
  assert.match(last('d := 42 °C - 12 °C', 'd < 40 °C = ?'), /^오류: 비교: /u);
  assert.equal(last('20 °C == 293.15 K = ?'), '참');
  assert.equal(last('(20 °C - 19 °C) == 1 K = ?'), '참');
  assert.equal(last('9 Δ°F == 5 Δ°C = ?'), '참');
  assert.match(last('min(5 K, 30 °C, 31 Δ°C) = ?'), /^오류: min\( \): 온도/u);
  assert.match(last('max(31 Δ°C, 5 K, 30 °C) = ?'), /^오류: max\( \): 온도/u);
  assert.equal(last('min(5 K, 30 °C) = ?'), '5 K');
  assert.equal(last('max([20, 30] °C) = ?'), '30 °C');
  const d = 'd := 42 °C - 12 °C';
  assert.match(last(d, 'd + 2 K = ? °C'), /^오류: 온도차는 °C로/u);
  assert.match(last(d, 'd - 2 K = ? °C'), /^오류: 온도차는 °C로/u);
  assert.match(last(d, 'd^1 = ? °C'), /^오류: 온도차는 °C로/u);
  assert.equal(last(d, 'd + 2 K = ? Δ°C'), '32 Δ°C');
  assert.equal(last(d, '20 °C + d = ?'), '50 °C');
  assert.equal(last('20 °C + 5 K = ?'), '25 °C');
  assert.equal(last('300 K + 5 K = ? °C'), '31.85 °C');
  // 표의 판정도 같다: 섞으면 오류가 퍼지고, 고치면 판정이 돌아온다.
  const verdict = (limit) => sheet('T := [20, 50] °C', table(`| 결과 = if(T > ${limit}, "초과", "이내") |\n| --- |`), '결과 = ?');
  assert.match(verdict('40 Δ°C')[1].결과, /^error: 결과\[1\]: 비교: 온도/u);
  assert.match(verdict('40 Δ°C')[2], /^오류: 위의 ‘결과’ 정의에 오류/u);
  assert.deepEqual(verdict('40 °C').slice(1), [{ 결과: '[이내, 초과]' }, '[이내, 초과]']);
});

test('계산 표: 이름 칸에 = 수식이나 [단위]를 덧붙인 열은 알아볼 수 있는 이름을 표 안과 아래에서 막아 위의 같은 이름으로 판정하지 않는다', () => {
  const first = { kind: 'table', columns: [{ name: '초', unit: 's', formula: null }, { name: '비율', unit: 'm/s', formula: '전체 / 초' }], rows: [['40', ''], ['32', ''], ['20', '']] };
  const second = (name) => ({
    kind: 'table',
    columns: [{ name, unit: 's', formula: null }, { name: '비율', unit: 'm/s', formula: '전체 / 초' }, { name: '점검', unit: '', formula: 'if(비율 <= 8 m/s, "이내", "초과")' }],
    rows: [['10', '', ''], ['16', '', ''], ['20', '', '']],
  });
  for (const name of ['초 = 전체 / 10 m', '초 [s]']) {
    const results = sheet('전체 := 160 m', first, second(name), '점검[1] = ?', '초 = ?');
    assert.match(results[2][name], /열 이름에 \[ \] 나 = 를 쓸 수 없습니다/u);
    assert.match(results[2].비율, /^error: 비율\[1\]: ‘초’ 열에 오류/u);
    assert.match(results[2].점검, /^error: /u);
    assert.match(results[3], /^오류: 위의 ‘점검’ 정의에 오류/u);
    assert.match(results[4], /^오류: 위의 ‘초’ 정의에 오류/u);
  }
  const fixed = sheet('전체 := 160 m', first, second('초'), '점검[1] = ?');
  assert.deepEqual(fixed[2], { 초: '[10, 16, 20] s', 비율: '[16, 10, 8] m/s', 점검: '[초과, 초과, 이내]' });
  assert.equal(fixed[3], '초과');
});

// ── 3단계에서 고친 계산

test('판정 표: 위의 스칼라를 표 안 열로 받아도 벡터 수식의 길이로 행 수를 정하고 열 차례와 무관하다', () => {
  const rows = (code) => {
    const result = evaluateSheet(['v := [6, 8, 4] m/s', '상한 := 7 m/s', table(code)]).at(-1);
    return result.columns.map((column) => (column.status === 'ok' ? resultText(column.shown) : column.status));
  };
  assert.deepEqual(rows('| 기준 = 상한 | 결과 = if(기준 >= v, "아래", "위") |\n| --- | --- |'), ['[7, 7, 7] m/s', '[아래, 위, 아래]']);
  assert.deepEqual(rows('| 결과 = if(상한 >= v, "아래", "위") | 기준 = 상한 |\n| --- | --- |'), ['[아래, 위, 아래]', '[7, 7, 7] m/s']);
  // 고르지 않은 갈래의 다른 길이는 행 수를 바꾸지 않고, 고른 갈래의 실제 길이 차이는 오류다.
  const pick = evaluateSheet(['v := [6, 8, 4] m/s', table('| 결과 = if(v > 0 m/s, v, [1, 2] m/s) |\n| --- |')]).at(-1);
  assert.equal(resultText(pick.columns[0].shown), '[6, 8, 4] m/s');
  const clash = evaluateSheet(['v := [6, 8, 4] m/s', 'w := [1, 2] m/s', table('| 합 = v + w |\n| --- |')]).at(-1);
  assert.equal(clash.columns[0].status, 'error');
});

test('벡터 ^ 수와 수 ^ 벡터는 원소마다 거듭제곱하고, 벡터끼리와 내적 뒤의 거듭제곱은 구분한다', () => {
  assert.equal(last('x := [3, 5, 7] m', 'x^2 = ?'), '[9, 25, 49] m²');
  assert.equal(last('2^[0, 1, 2] = ?'), '[1, 2, 4]');
  assert.equal(last('a := [1, 2] m', 'b := [3, 4] m', '(a * b)^2 = ?'), '121 m⁴');
  assert.match(last('a := [1, 2]', 'a^[1, 2] = ?'), /^오류: 벡터를 벡터로 거듭제곱할 수 없습니다/u);
  assert.equal(last('a := [1, 2]', 'vec(a^[1, 2]) = ?'), '[1, 4]');
  assert.match(last('a := [1, -2]', 'a^0.5 = ?'), /^오류: 2번째 원소: 음수의 거듭제곱/u);
});

test('가져오지 못한 ⟪…⟫ 자리는 상수로 바꾸지 않고 그 이름과 아래 계산을 막는다', () => {
  const out = sheet('각 := ⟪함수 sin⟫', '의존 := 각 * 2 = ?', '별개 := 3 m = ?');
  assert.match(out[0], /^오류: 가져오지 못한 부분이 있어 계산하지 않습니다\(함수 sin\)/u);
  assert.match(out[1], /^오류: .*각/u);
  assert.equal(out[2], '3 m');
});
