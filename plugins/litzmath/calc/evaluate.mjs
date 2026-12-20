// 계산식을 위에서 아래로 계산한다. 재정의는 그 줄 아래에만 적용한다.
// 오류가 난 정의를 쓰는 식은 예전 값을 쓰지 않고 함께 오류가 된다.

import { parseLine } from './parse.mjs';
import {
  CalcError, KELVIN, checkExponent, cleanDims, describeDims, fromKelvin, isDimensionless, lookupUnit, quantity, sameDims,
  siFactors, toKelvin, unitText, unsupportedUnit,
} from './units.mjs';

function finite(v) {
  if (Number.isNaN(v)) throw new CalcError('계산 결과가 수가 아닙니다.');
  if (!Number.isFinite(v)) throw new CalcError('계산 결과가 너무 커서 나타낼 수 없습니다.');
  return v;
}

// 섭씨·화씨 온도를 곱하거나 나눌 때는 절대 온도(K)로 쓴다.
function absolute(q) {
  return q.scale ? quantity(q.v, KELVIN) : q;
}

function sameHint(a, b) {
  return a.hint && b.hint && unitText(a.hint.factors) === unitText(b.hint.factors) ? a.hint : null;
}

function add(a, b, op) {
  const verb = op === '+' ? '더할' : '뺄';
  if (a.scale && b.scale) {
    if (op === '+') throw new CalcError('두 온도는 더할 수 없습니다. 온도차를 더하려면 Δ°C나 K를 씁니다.');
    return quantity(finite(a.v - b.v), KELVIN, { difference: true });
  }
  if (a.scale || b.scale) {
    const [temperature, other] = a.scale ? [a, b] : [b, a];
    if (b.scale && op === '-') throw new CalcError('온도차에서 온도를 뺄 수 없습니다.');
    if (!sameDims(other.d, KELVIN)) {
      throw new CalcError(`단위가 맞지 않아 ${verb} 수 없습니다: 온도(${temperature.scale})와 ${describeDims(other.d)}`);
    }
    const v = op === '+' ? a.v + b.v : a.v - b.v;
    return quantity(finite(v), KELVIN, { scale: temperature.scale });
  }
  if (!sameDims(a.d, b.d)) {
    throw new CalcError(`단위가 맞지 않아 ${verb} 수 없습니다: ${describeDims(a.d)} ${op === '+' ? '+' : '−'} ${describeDims(b.d)}`);
  }
  const v = op === '+' ? a.v + b.v : a.v - b.v;
  return quantity(finite(v), a.d, { difference: a.difference && b.difference, hint: sameHint(a, b) });
}

// 단위 없는 수를 곱하거나 나누어도 온도차라는 성질은 그대로다.
// 표시 단위는 곱한 수에 %·ppm 같은 표기가 없을 때만 넘긴다(5 % × 200은 1000 %가 아니라 10이다).
function scaled(q, other) {
  if (!isDimensionless(other.d)) return {};
  return { difference: q.difference, hint: other.hint || isDimensionless(q.d) ? null : q.hint };
}

function multiply(left, right) {
  const a = absolute(left);
  const b = absolute(right);
  const extra = { ...scaled(b, a), ...scaled(a, b) };
  return quantity(finite(a.v * b.v), cleanDims(a.d.map((value, index) => value + b.d[index])), extra);
}

function divide(left, right) {
  const a = absolute(left);
  const b = absolute(right);
  if (b.v === 0) throw new CalcError('0으로 나눌 수 없습니다.');
  return quantity(finite(a.v / b.v), cleanDims(a.d.map((value, index) => value - b.d[index])), scaled(a, b));
}

function power(left, right) {
  const a = absolute(left);
  if (right.scale || !isDimensionless(right.d)) throw new CalcError('거듭제곱의 지수에는 단위가 없어야 합니다.');
  if (a.v < 0 && !Number.isInteger(right.v)) throw new CalcError('음수의 거듭제곱은 지수가 정수일 때만 계산합니다.');
  if (a.v === 0 && right.v < 0) throw new CalcError('0으로 나눌 수 없습니다.');
  return quantity(finite(a.v ** right.v), a.d.map((value) => (value === 0 ? 0 : checkExponent(value * right.v))));
}

function negate(q) {
  if (q.scale) return quantity(toKelvin(q.scale, -fromKelvin(q.scale, q.v)), KELVIN, { scale: q.scale });
  return quantity(-q.v, q.d, { difference: q.difference, hint: q.hint });
}

function call(fn, q) {
  const a = absolute(q);
  if (fn === 'sqrt') {
    if (a.v < 0) throw new CalcError('음수의 제곱근은 계산할 수 없습니다.');
    return quantity(finite(Math.sqrt(a.v)), a.d.map((value) => (value === 0 ? 0 : checkExponent(value / 2))));
  }
  if (!isDimensionless(a.d)) throw new CalcError(`ln의 값에는 단위가 없어야 합니다. 지금은 ${describeDims(a.d)}입니다.`);
  if (a.v <= 0) throw new CalcError('ln의 값은 0보다 커야 합니다.');
  return quantity(finite(Math.log(a.v)));
}

export function evaluateNode(node, lookup) {
  switch (node.t) {
    case 'num':
      return quantity(node.v);
    case 'const':
      return quantity(node.v);
    case 'qty': {
      const { num, unit } = node;
      if (unit.scale) return quantity(finite(toKelvin(unit.scale, num.v)), KELVIN, { scale: unit.scale });
      return quantity(finite(num.v * unit.f), unit.d, { difference: unit.difference, hint: unit });
    }
    case 'name':
      return lookup(node.name);
    case 'paren':
    case 'pos':
      return evaluateNode(node.x, lookup);
    case 'neg':
      return negate(evaluateNode(node.x, lookup));
    case 'bin': {
      const a = evaluateNode(node.a, lookup);
      const b = evaluateNode(node.b, lookup);
      if (node.op === '+' || node.op === '-') return add(a, b, node.op);
      return node.op === '*' ? multiply(a, b) : divide(a, b);
    }
    case 'pow':
      return power(evaluateNode(node.a, lookup), evaluateNode(node.b, lookup));
    case 'call':
      return call(node.fn, evaluateNode(node.x, lookup));
    default:
      throw new CalcError('읽을 수 없는 식입니다.');
  }
}

// 결과를 원하는 단위의 수로 바꾼다. 결과: { value, factors }
export function present(q, unit) {
  const shown = convert(q, unit);
  if (!Number.isFinite(shown.value)) throw new CalcError(`결과를 ${unitText(shown.factors) || '수'}로 바꾸면 너무 커서 나타낼 수 없습니다.`);
  return shown;
}

function convert(q, unit) {
  if (unit?.scale) {
    if (!q.scale && !sameDims(q.d, KELVIN)) {
      throw new CalcError(`결과 ${describeDims(q.d)}를 ${unit.scale}로 나타낼 수 없습니다.`);
    }
    if (!q.scale && q.difference) {
      throw new CalcError(`온도차는 ${unit.scale}로 나타낼 수 없습니다. K나 Δ${unit.scale}로 나타냅니다.`);
    }
    return { value: fromKelvin(unit.scale, q.v), factors: unit.factors };
  }
  if (unit) {
    if (!sameDims(q.d, unit.d)) {
      throw new CalcError(`결과 ${q.scale ? `온도(${q.scale})` : describeDims(q.d)}를 ${unitText(unit.factors)}로 나타낼 수 없습니다.`);
    }
    if (q.scale && unit.difference) {
      throw new CalcError(`온도는 ${unitText(unit.factors)}로 나타낼 수 없습니다. ${q.scale}나 K로 나타냅니다.`);
    }
    return { value: q.v / unit.f, factors: unit.factors };
  }
  if (q.scale) return { value: fromKelvin(q.scale, q.v), factors: [{ symbol: q.scale, exp: 1 }] };
  if (q.hint && sameDims(q.hint.d, q.d)) return { value: q.v / q.hint.f, factors: q.hint.factors };
  if (isDimensionless(q.d)) return { value: q.v, factors: [] };
  return { value: q.v, factors: siFactors(q.d) };
}

const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SIGNIFICANT = 5;

function trim(text) {
  return text.includes('.') ? text.replace(/0+$/u, '').replace(/\.$/u, '') : text;
}

// 유효숫자 다섯으로 줄인다. 아주 크거나 작은 수는 ×10의 거듭제곱으로 쓴다.
// 결과: { mantissa, exponent(없으면 null), text }
export function formatNumber(value) {
  if (value === 0 || Object.is(value, -0)) return { mantissa: '0', exponent: null, text: '0' };
  const magnitude = Math.abs(value);
  if (magnitude >= 1e-3 && magnitude < 1e6) {
    const decimals = Math.max(0, SIGNIFICANT - 1 - Math.floor(Math.log10(magnitude)));
    let text = trim(value.toFixed(decimals));
    if (text === '-0') text = '0';
    if (Math.abs(Number(text)) < 1e6) return { mantissa: text, exponent: null, text };
  }
  const [digits, power] = value.toExponential(SIGNIFICANT - 1).split('e');
  const mantissa = trim(digits);
  const exponent = Number(power);
  const sup = String(exponent).replace('-', '⁻').replace(/\d/gu, (digit) => SUPERSCRIPT_DIGITS[Number(digit)]);
  return { mantissa, exponent, text: `${mantissa}×10${sup}` };
}

// 마우스를 올렸을 때 보일 자세한 값
export function exactText(value) {
  return String(Number(value.toPrecision(12)));
}

export function resultText(shown) {
  const number = formatNumber(shown.value).text.replace('-', '−');
  return shown.factors.length ? `${number} ${unitText(shown.factors)}` : number;
}

const parseCache = new Map();
function parseCached(text) {
  let parsed = parseCache.get(text);
  if (!parsed) {
    parsed = parseLine(text);
    if (parseCache.size > 5000) parseCache.clear();
    parseCache.set(text, parsed);
  }
  return parsed;
}

// 계산식 줄 목록을 계산한다. 결과는 줄마다
//   { status: 'empty' } | { status: 'ok', parsed, shown } | { status: 'error', parsed, message }
export function evaluateSheet(lines) {
  const parsed = lines.map(parseCached);
  const definedAt = new Map();
  parsed.forEach((line, index) => {
    if (line.name && !definedAt.has(line.name)) definedAt.set(line.name, index);
  });
  const env = new Map();
  return parsed.map((line, index) => {
    if (line.kind === 'empty') return { status: 'empty', parsed: line };
    if (line.kind === 'error') {
      // 정의로 읽히는 줄이 틀렸으면 그 이름의 예전 값도 아래에서 쓰지 않는다.
      if (line.name) env.set(line.name, { error: true });
      return { status: 'error', parsed: line, message: line.message };
    }
    const lookup = (name) => {
      const entry = env.get(name);
      if (entry?.error) throw new CalcError(`위의 ‘${name}’ 정의에 오류가 있어 계산할 수 없습니다.`);
      if (entry) return entry.q;
      if (definedAt.get(name) > index) throw new CalcError(`‘${name}’는 아래쪽에서 정의됩니다. 계산은 위에서 아래로 합니다.`);
      if (unsupportedUnit(name)) throw new CalcError(unsupportedUnit(name));
      if (lookupUnit(name)) throw new CalcError(`정의되지 않은 이름 ‘${name}’. 단위로 쓰려면 숫자 바로 뒤에 붙입니다. 예: 1 ${name}`);
      throw new CalcError(`정의되지 않은 이름 ‘${name}’.`);
    };
    try {
      const q = evaluateNode(line.expr, lookup);
      const shown = line.show ? present(q, line.show.unit) : null;
      if (line.kind === 'def') env.set(line.name, { q });
      return { status: 'ok', parsed: line, shown };
    } catch (error) {
      if (!(error instanceof CalcError)) throw error;
      if (line.kind === 'def') env.set(line.name, { error: true });
      return { status: 'error', parsed: line, message: error.message };
    }
  });
}
