import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSheet, formatNumber, resultText } from '../calc/evaluate.mjs';
import { lineTree, toMarkup } from '../calc/mathml.mjs';
import { parseLine } from '../calc/parse.mjs';

// 줄마다 보이는 결과 글자(값이 없으면 null, 오류면 '오류: …')
function sheet(...lines) {
  return evaluateSheet(lines).map((result) => {
    if (result.status === 'error') return `오류: ${result.message}`;
    return result.shown ? resultText(result.shown) : null;
  });
}

function last(...lines) {
  return sheet(...lines).at(-1);
}

function markup(line) {
  return toMarkup(lineTree(evaluateSheet([line])[0]));
}

test('m 거리와 s 시간의 비를 m/s와 km/h로 나타낸다', () => {
  assert.deepEqual(sheet('거리 := 1500 m', '시간 := 300 s', '속력 := 거리 / 시간 = ?', '속력 = ? km/h'), [null, null, '5 m/s', '18 km/h']);
});

test('한글 이름으로 정의하고 다시 쓴다: 12.6 km를 38 min에 간 속력', () => {
  assert.deepEqual(sheet('거리 := 12.6 km', '소요_시간 := 38 min', '속력 := 거리 / 소요_시간', '속력 = ? km/h', '속력 = ? m/s', '거리 ='),
    [null, null, null, '19.895 km/h', '5.5263 m/s', '12.6 km']);
});

test('입력을 바꾸면 뒤 계산이 새 값으로 나오고, 재정의는 그 아래에만 적용한다', () => {
  assert.deepEqual(sheet('길이 := 2 m', '넓이 := 길이^2 = ?', '길이 := 3 m', '길이^2 = ?', '넓이 = ?'), [null, '4 m²', null, '9 m²', '4 m²']);
  assert.equal(last('길이 := 5 m', '길이^2 = ?'), '25 m²');
});

test('아래에서 정의한 이름을 위에서 쓰면 순서를 알린다', () => {
  assert.deepEqual(sheet('y := x * 2', 'x := 3'), ['오류: ‘x’는 아래쪽에서 정의됩니다. 계산은 위에서 아래로 합니다.', null]);
});

test('단위 오류는 그 식과 그 값을 쓰는 식에 표시하고, 예전 값을 통과시키지 않으며 다른 계산은 계속한다', () => {
  assert.deepEqual(sheet('a := 1 m', 'a := 1 m + 2 s', 'b := a * 2 = ?', 'c := 5 kg = ?'), [
    null,
    '오류: 단위가 맞지 않아 더할 수 없습니다: 길이(m) + 시간(s)',
    '오류: 위의 ‘a’ 정의에 오류가 있어 계산할 수 없습니다.',
    '5 kg',
  ]);
  // 고치면 의존 계산이 다시 나온다.
  assert.deepEqual(sheet('a := 1 m', 'a := 1 m + 2 m', 'b := a * 2 = ?'), [null, null, '6 m']);
});

test('섭씨 두 온도의 차는 온도차(30 K)이고 절대 온도(303.15 K)가 아니다', () => {
  const lines = ['T_1 := 42 °C', 'T_0 := 12 °C', 'ΔT := T_1 - T_0'];
  assert.equal(last(...lines, 'ΔT = ?'), '30 K');
  assert.equal(last(...lines, 'ΔT = ? K'), '30 K');
  assert.equal(last(...lines, 'ΔT = ? Δ°C'), '30 Δ°C');
  assert.equal(last(...lines, 'ΔT = ? °C'), '오류: 온도차는 °C로 나타낼 수 없습니다. K나 Δ°C로 나타냅니다.');
  assert.equal(last('42 degC - 12 degC = ?'), '30 K');
  assert.equal(last('42 ℃ - 12 ℃ = ? Δ°F'), '54 Δ°F');
});

test('온도와 온도차를 구분해 더하고 바꾼다', () => {
  assert.equal(last('20 °C + 5 Δ°C = ?'), '25 °C');
  assert.equal(last('20 °C + 5 K = ?'), '25 °C');
  assert.equal(last('20 °C + 5 °C = ?'), '오류: 두 온도는 더할 수 없습니다. 온도차를 더하려면 Δ°C나 K를 씁니다.');
  assert.equal(last('25 °C = ? K'), '298.15 K');
  assert.equal(last('25 °C = ? °F'), '77 °F');
  assert.equal(last('300 K = ? °C'), '26.85 °C');
  assert.equal(last('25 °C = ? Δ°C'), '오류: 온도는 Δ°C로 나타낼 수 없습니다. °C나 K로 나타냅니다.');
  assert.equal(last('T := -40 °C', 'T = ? °F'), '−40 °F');
  // 곱하거나 나눌 때는 절대 온도(K)로 쓴다.
  assert.equal(last('2 * 25 °C = ?'), '596.3 K');
  assert.equal(last('α := 3900 ppm/K', 'α * (85 °C - 25 °C) = ? %'), '23.4 %');
});

test('서로 다른 접두어를 환산하고 μ/µ/u, Ω/Ω/ohm 표기를 같게 읽는다', () => {
  assert.equal(last('1 km = ? m'), '1000 m');
  assert.equal(last('1500 mA = ? A'), '1.5 A');
  assert.equal(last('250 mL = ? L'), '0.25 L');
  assert.equal(last('3 kWh = ? MJ'), '10.8 MJ');
  assert.equal(last('4.7 μF = ? nF'), '4700 nF');
  assert.equal(last('4.7 µF = ? nF'), '4700 nF');
  assert.equal(last('4.7 uF = ? nF'), '4700 nF');
  assert.equal(last('2.2 kΩ * 3 mA = ? V'), '6.6 V');
  assert.equal(last('2.2 kΩ * 3 mA = ? V'), '6.6 V');
  assert.equal(last('2.2 kohm * 3 mA = ? V'), '6.6 V');
  assert.equal(last('1 MΩ = ? kΩ'), '1000 kΩ');
  assert.equal(last('1 hPa = ? Pa'), '100 Pa');
  assert.equal(last('C := 4.7 µF', 'C = ?'), '4.7 μF');
});

test('음수·거듭제곱·분수·괄호의 계산 순서와 표기가 같다', () => {
  assert.equal(last('-2^2 = ?'), '−4');
  assert.equal(markup('-2^2 ='), '<math><mrow><mrow><mo>−</mo><msup><mn>2</mn><mn>2</mn></msup></mrow><mo>=</mo><mrow><mo>−</mo><mn>4</mn></mrow></mrow></math>');
  assert.equal(last('(-2)^2 = ?'), '4');
  assert.equal(markup('(-2)^2'), '<math><mrow><msup><mrow><mo>(</mo><mrow><mo>−</mo><mn>2</mn></mrow><mo>)</mo></mrow><mn>2</mn></msup><mo>=</mo><mrow><mn>4</mn></mrow></mrow></math>');
  assert.equal(last('2^3^2 = ?'), '512');
  assert.equal(markup('2^3^2'), '<math><mrow><msup><mn>2</mn><msup><mn>3</mn><mn>2</mn></msup></msup><mo>=</mo><mrow><mn>512</mn></mrow></mrow></math>');
  assert.equal(last('1/2/4 = ?'), '0.125');
  assert.equal(markup('1/2/4'), '<math><mrow><mfrac><mfrac><mn>1</mn><mn>2</mn></mfrac><mn>4</mn></mfrac><mo>=</mo><mrow><mn>0.125</mn></mrow></mrow></math>');
  assert.equal(last('(1 + 2)/(3 + 4) = ?'), '0.42857');
  assert.equal(markup('(1 + 2)/(3 + 4)'), '<math><mrow><mfrac><mrow><mn>1</mn><mo>+</mo><mn>2</mn></mrow><mrow><mn>3</mn><mo>+</mo><mn>4</mn></mrow></mfrac><mo>=</mo><mrow><mn>0.42857</mn></mrow></mrow></math>');
  assert.equal(last('2*(3 + 4) = ?'), '14');
  assert.match(markup('2*(3 + 4)'), /<mn>2<\/mn><mo>·<\/mo><mrow><mo>\(<\/mo>/u);
  assert.equal(last('6/2*3 = ?'), '9');
  assert.match(markup('6/2*3'), /^<math><mrow><mrow><mfrac><mn>6<\/mn><mn>2<\/mn><\/mfrac><mo>·<\/mo><mn>3<\/mn><\/mrow>/u);
  assert.equal(last('x := 3', '-x^2 = ?'), '−9');
  assert.equal(last('2^-1 = ?'), '0.5');
  assert.equal(last('10 - 4 - 3 = ?'), '3');
  assert.equal(last('x := 4 m', 'x² = ?'), '16 m²');
  assert.equal(last('√(9 m^2) = ?'), '3 m');
  assert.equal(markup('sqrt(16) = ?'), '<math><mrow><msqrt><mn>16</mn></msqrt><mo>=</mo><mrow><mn>4</mn></mrow></mrow></math>');
  assert.equal(last('ln(1) = ?'), '0');
  assert.equal(last('1.5e3 m = ? km'), '1.5 km');
});

test('수식 표기: 정의 기호, 아래첨자, 단위는 바로 선 글씨', () => {
  assert.equal(markup('v_max := 12.6 km/h'),
    '<math><mrow><msub><mi>v</mi><mi>max</mi></msub><mo>≔</mo><mrow><mn>12.6</mn><mspace width="0.2em"></mspace><mrow><mi mathvariant="normal">km</mi><mo lspace="0" rspace="0">/</mo><mi mathvariant="normal">h</mi></mrow></mrow></mrow></math>');
  assert.match(markup('g := 9.81 m/s^2'), /<msup><mi mathvariant="normal">s<\/mi><mn>2<\/mn><\/msup>/u);
});

test('숫자 바로 뒤 단위는 붙여 쓴 연산만 묶는다', () => {
  assert.equal(last('9.81 m/s^2 * 2 kg = ? N'), '19.62 N');
  assert.equal(last('12.6 km / 38 min = ? km/h'), '19.895 km/h');
  assert.equal(last('t := 4 s', '2 m / t = ?'), '0.5 m/s');
  assert.equal(last('5 kg·m/s² = ? N'), '5 N');
  assert.equal(last('5 kg·m/s² = ?'), '5 kg·m/s²');
  assert.equal(last('2 x = ?'), '오류: 숫자 뒤의 ‘x’는 단위가 아닙니다. 곱하려면 2*x처럼 *를 씁니다.');
  // 단위와 같은 이름의 변수: 붙여 쓰면 단위(t는 톤), 띄어 쓰면 변수로 나눈다.
  assert.equal(last('t := 2 s', '10 m/t = ?'), '10 m/t');
  assert.equal(last('t := 2 s', '10 m/t = ? m/kg'), '0.01 m/kg');
  assert.equal(last('t := 2 s', '10 m / t = ?'), '5 m/s');
});

test('%와 ppm, 단위 없는 수', () => {
  assert.equal(last('5 % * 200 = ?'), '10');
  assert.equal(last('r := 5 %', 'r = ?'), '5 %');
  assert.equal(last('0.05 = ? %'), '5 %');
  assert.equal(last('120 ppm * 1000 = ?'), '0.12');
});

test('기본 결과 단위는 SI의 짧은 꼴이다', () => {
  assert.equal(last('2 N * 3 m = ?'), '6 J');
  assert.equal(last('U := 12 V', 'U / 2 mm = ?'), '6000 V/m');
  assert.equal(last('20 W / (2 m * 4 K) = ?'), '2.5 W/(m·K)');
  assert.equal(last('3 A * 2 s = ?'), '6 C');
  assert.equal(last('1 / 4 s = ?'), '0.25 1/s');
});

test('구문과 비유한 결과는 그 식에 알린다', () => {
  assert.equal(last('x := (1 + 2'), '오류: 닫는 괄호 ‘)’가 없습니다.');
  assert.equal(last('x = 3'), '오류: 정의는 ‘x := …’처럼 :=로 씁니다. 값을 보려면 ‘x = ?’로 씁니다.');
  assert.equal(last('v := 3', 'v * 2 = 5'), '오류: 결과 자리에는 ?를 씁니다. 예: v = ? km/h (같은지 비교하려면 ==)');
  assert.equal(last('1 / 0 = ?'), '오류: 0으로 나눌 수 없습니다.');
  assert.equal(last('ln(0) = ?'), '오류: ln의 값은 0보다 커야 합니다.');
  assert.equal(last('ln(2 m) = ?'), '오류: ln의 값에는 단위가 없어야 합니다. 지금은 길이(m)입니다.');
  assert.equal(last('sqrt(-4) = ?'), '오류: 음수의 제곱근은 계산할 수 없습니다.');
  assert.equal(last('1e308 * 10 = ?'), '오류: 계산 결과가 너무 커서 나타낼 수 없습니다.');
  assert.equal(last('g = ?'), '오류: 정의되지 않은 이름 ‘g’. 단위로 쓰려면 숫자 바로 뒤에 붙입니다. 예: 1 g');
  assert.equal(last('f(2) = ?'), '오류: 정의되지 않은 함수 ‘f’. 함수는 위에서 ‘f(x) := …’처럼 정의합니다.');
  assert.equal(last('3 m = ? s'), '오류: 결과 길이(m)를 s로 나타낼 수 없습니다.');
  assert.equal(last('3 m = ? xyz'), '오류: ‘xyz’는 단위가 아닙니다.');
  assert.equal(last('ln := 2'), '오류: ‘ln’는 이미 쓰는 이름이라 정의할 수 없습니다.');
  assert.equal(last('a := 2 $'), '오류: ‘$’ 기호는 계산식에 쓸 수 없습니다.');
  assert.equal(last('°C = ?'), '오류: 단위 °C는 숫자 바로 뒤에 씁니다. 예: 25 °C');
});

test('빈 줄과 정의만 있는 줄은 값을 보이지 않는다', () => {
  assert.deepEqual(sheet('', '   ', 'a := 2'), [null, null, null]);
  assert.equal(parseLine('a := 2').show, null);
  assert.deepEqual(parseLine('a := 2 =').show, { unit: null });
  assert.equal(last('a := 2', 'a'), '2');
});

test('숫자는 유효숫자 다섯으로, 아주 크거나 작으면 10의 거듭제곱으로 쓴다', () => {
  assert.equal(formatNumber(0).text, '0');
  assert.equal(formatNumber(0.1 + 0.2).text, '0.3');
  assert.equal(formatNumber(1234567).text, '1.2346×10⁶');
  assert.equal(formatNumber(0.00012).text, '1.2×10⁻⁴');
  assert.equal(formatNumber(999999.7).text, '1×10⁶');
  assert.equal(formatNumber(-0.5).text, '-0.5');
  assert.equal(formatNumber(12345.6).text, '12346');
  assert.equal(formatNumber(5e-324).text, '4.9407×10⁻³²⁴');
  assert.equal(formatNumber(1.7976931348623157e308).text, '1.7977×10³⁰⁸');
});

test('나타낼 수 없는 숫자 입력은 0이나 무한대로 바꾸지 않고 막으며, 예전 값으로 돌아가지 않는다', () => {
  assert.deepEqual(sheet('x := 2', 'x := 1e999', '1 / x = ?', '1 / 1e999 = ?', '1e-999 = ?'), [
    null,
    '오류: 1e999는 너무 커서 계산할 수 없습니다.',
    '오류: 위의 ‘x’ 정의에 오류가 있어 계산할 수 없습니다.',
    '오류: 1e999는 너무 커서 계산할 수 없습니다.',
    '오류: 1e-999는 너무 작아서 계산할 수 없습니다.',
  ]);
  assert.equal(last('0e5 = ?'), '0');
});

test('정의로 읽히는 줄의 구문 오류는 예전 값을 통과시키지 않고, 다시 정의하면 회복한다', () => {
  for (const broken of ['z := (1 +', 'z :=', 'z := 4 + @', 'z := 4 = ? xyz', 'z := 4 m = ? s']) {
    assert.deepEqual(sheet('z := 3', broken, 'z = ?', 'w := 2 = ?', 'z := 5', 'z = ?').map((text) => text?.startsWith('오류') ? '오류' : text),
      [null, '오류', '오류', '2', null, '5'], broken);
  }
  assert.equal(sheet('z := 3', 'z := (1 +', 'z = ?')[2], '오류: 위의 ‘z’ 정의에 오류가 있어 계산할 수 없습니다.');
});

test('표시 단위로 바꾼 값도 유한해야 한다', () => {
  assert.equal(last('1e308 m = ? nm'), '오류: 결과를 nm로 바꾸면 너무 커서 나타낼 수 없습니다.');
});

test('%·ppm이 붙은 수를 곱하거나 나누어도 온도차는 온도차다(표시 단위만 넘기지 않는다)', () => {
  const difference = '(30 °C - 10 °C)';
  assert.match(last(`${difference} * 50 % = ? °C`), /^오류: 온도차는 °C로/u);
  assert.equal(last(`${difference} * 50 % = ? Δ°C`), '10 Δ°C');
  assert.equal(last(`50 % * ${difference} = ? Δ°C`), '10 Δ°C');
  assert.equal(last(`${difference} / 50 % = ? Δ°C`), '40 Δ°C');
  assert.equal(last(`${difference} * 3900 ppm = ? Δ°C`), '0.078 Δ°C');
  assert.equal(last(`${difference} * 50 % =`), '10 K');
  assert.equal(last('20 Δ°C * 2 ='), '40 Δ°C');
  assert.equal(last('20 °C + 5 K = ? °C'), '25 °C');
  assert.equal(last('5 % * 200 ='), '10');
});

test('단위 지수는 범위를 넘으면 오류이고, 작은 지수를 0으로 반올림하지 않는다', () => {
  assert.match(last('(1 m^4)^1e308 ='), /^오류: 단위의 지수가 너무 큽니다/u);
  assert.match(last('1 m^2000 ='), /^오류: 단위의 지수가 너무 큽니다/u);
  assert.match(last('(1 m)^1e-7 ='), /^오류: 단위의 지수가 너무 작습니다/u);
  assert.match(last('1 km^300 ='), /^오류: 단위가 너무 크거나 작아/u);
  assert.equal(last('(1 m)^0.0001 ='), '1 m^0.0001');
  assert.ok(markup('(1 m)^0.0001 =').endsWith('<msup><mi mathvariant="normal">m</mi><mn>0.0001</mn></msup></mrow></mrow></mrow></math>'));
  assert.equal(last('sqrt(2 m) ='), '1.4142 m^0.5');
  assert.equal(last('(1 m^0.1 * 1 m^0.2) / 1 m^0.3 ='), '1');
});

test('rpm은 자동 단위로 바꾸지 않고, 회전 빈도와 각속도를 직접 구하게 안내한다', () => {
  assert.match(last('n := 3000 rpm = ? rad/s'), /^오류: rpm은 단위로 바꾸지 않습니다/u);
  assert.match(last('n := 3000 / (1 min) = ? rpm'), /^오류: rpm은 단위로 바꾸지 않습니다/u);
  assert.match(last('rpm ='), /^오류: rpm은 단위로 바꾸지 않습니다/u);
  assert.deepEqual(sheet(
    '회전_빈도 := 3000 / (1 min) = ? Hz',
    '각속도 := 2 * pi * 회전_빈도 = ? rad/s',
    '토크 := 10 N*m',
    '출력 := 토크 * 각속도 = ? W',
  ), ['50 Hz', '314.16 rad/s', null, '3141.6 W']);
});

test(':= 대신 =나 띄어 쓴 : =로 다시 정의하려던 줄은 그 이름의 예전 값을 아래에서 쓰지 않는다', () => {
  for (const wrong of ['x = 9', 'x : = 9']) {
    const [, error, below] = sheet('x := 7', wrong, 'r := x*2 =');
    assert.match(error, /^오류: 정의는 ‘x := …’처럼/u);
    assert.equal(below, '오류: 위의 ‘x’ 정의에 오류가 있어 계산할 수 없습니다.');
  }
  // 값 보기와 정의가 아닌 식의 오류는 이름을 막지 않는다.
  assert.deepEqual(sheet('x := 7', 'x =', 'x = ? m/s', 'x + @', 'r := x*2 ='), [null, '7', '오류: 결과 단위 없는 수를 m/s로 나타낼 수 없습니다.', '오류: ‘@’ 기호는 계산식에 쓸 수 없습니다.', '14']);
});

test('단위가 붙은 수나 ×10ⁿ 수 전체를 거듭제곱하면 밑을 괄호로 보인다', () => {
  assert.equal(last('2 m ^2 ='), '4 m²');
  assert.equal(last('2 m^2 ='), '2 m²');
  assert.ok(markup('2 m ^2 =').startsWith('<math><mrow><msup><mrow><mo>(</mo><mrow><mn>2</mn>'));
  assert.ok(markup('2 m^2 =').startsWith('<math><mrow><mrow><mn>2</mn>'));
  assert.ok(markup('1.5e3^2 =').startsWith('<math><mrow><msup><mrow><mo>(</mo><mrow><mn>1.5</mn><mo>×</mo>'));
  assert.ok(markup('3^2 =').startsWith('<math><mrow><msup><mn>3</mn>'));
});
