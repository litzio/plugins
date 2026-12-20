// 물리 단위와 차원. 값은 SI 일관 단위로 두고, 차원은 SI 기본 단위 일곱의 지수로 둔다.
// 섭씨·화씨 온도는 0점이 다른 눈금이라 따로 표시해 온도와 온도차를 구분한다.

export class CalcError extends Error {}

export const BASE = ['kg', 'm', 's', 'A', 'K', 'mol', 'cd'];
const DIMENSION_NAMES = ['질량', '길이', '시간', '전류', '온도', '물질량', '광도'];
const EPSILON = 1e-9;

function dims(values = {}) {
  return BASE.map((symbol) => values[symbol] ?? 0);
}

export const ZERO = Object.freeze(dims());
export const KELVIN = Object.freeze(dims({ K: 1 }));

export function sameDims(a, b) {
  return a.every((value, index) => Math.abs(value - b[index]) < EPSILON);
}

export function isDimensionless(d) {
  return sameDims(d, ZERO);
}

const PREFIXES = [
  ['da', 1e1], ['Y', 1e24], ['Z', 1e21], ['E', 1e18], ['P', 1e15], ['T', 1e12], ['G', 1e9], ['M', 1e6],
  ['k', 1e3], ['h', 1e2], ['d', 1e-1], ['c', 1e-2], ['m', 1e-3], ['μ', 1e-6], ['n', 1e-9], ['p', 1e-12],
  ['f', 1e-15], ['a', 1e-18], ['z', 1e-21], ['y', 1e-24],
];
// 키보드로 넣기 쉬운 접두어 표기: u는 마이크로.
const PREFIX_ALIASES = { u: 'μ' };

// symbol: 화면 표기, f: SI 값으로 바꾸는 배수, d: 차원, prefix: 접두어를 붙일 수 있는지
const UNIT_LIST = [
  { symbol: 'm', f: 1, d: dims({ m: 1 }), prefix: true },
  { symbol: 'g', f: 1e-3, d: dims({ kg: 1 }), prefix: true },
  { symbol: 's', f: 1, d: dims({ s: 1 }), prefix: true },
  { symbol: 'A', f: 1, d: dims({ A: 1 }), prefix: true },
  { symbol: 'K', f: 1, d: KELVIN, prefix: true },
  { symbol: 'mol', f: 1, d: dims({ mol: 1 }), prefix: true },
  { symbol: 'cd', f: 1, d: dims({ cd: 1 }), prefix: true },
  { symbol: 'N', f: 1, d: dims({ kg: 1, m: 1, s: -2 }), prefix: true },
  { symbol: 'Pa', f: 1, d: dims({ kg: 1, m: -1, s: -2 }), prefix: true },
  { symbol: 'J', f: 1, d: dims({ kg: 1, m: 2, s: -2 }), prefix: true },
  { symbol: 'W', f: 1, d: dims({ kg: 1, m: 2, s: -3 }), prefix: true },
  { symbol: 'C', f: 1, d: dims({ s: 1, A: 1 }), prefix: true },
  { symbol: 'V', f: 1, d: dims({ kg: 1, m: 2, s: -3, A: -1 }), prefix: true },
  { symbol: 'F', f: 1, d: dims({ kg: -1, m: -2, s: 4, A: 2 }), prefix: true },
  { symbol: 'Ω', f: 1, d: dims({ kg: 1, m: 2, s: -3, A: -2 }), prefix: true, aliases: ['ohm'] },
  { symbol: 'S', f: 1, d: dims({ kg: -1, m: -2, s: 3, A: 2 }), prefix: true },
  { symbol: 'Wb', f: 1, d: dims({ kg: 1, m: 2, s: -2, A: -1 }), prefix: true },
  { symbol: 'T', f: 1, d: dims({ kg: 1, s: -2, A: -1 }), prefix: true },
  { symbol: 'H', f: 1, d: dims({ kg: 1, m: 2, s: -2, A: -2 }), prefix: true },
  { symbol: 'Hz', f: 1, d: dims({ s: -1 }), prefix: true },
  { symbol: 'L', f: 1e-3, d: dims({ m: 3 }), prefix: true },
  { symbol: 'bar', f: 1e5, d: dims({ kg: 1, m: -1, s: -2 }), prefix: true },
  { symbol: 'Wh', f: 3600, d: dims({ kg: 1, m: 2, s: -2 }), prefix: true },
  { symbol: 'Ah', f: 3600, d: dims({ s: 1, A: 1 }), prefix: true },
  { symbol: 'min', f: 60, d: dims({ s: 1 }) },
  { symbol: 'h', f: 3600, d: dims({ s: 1 }) },
  { symbol: 'd', f: 86400, d: dims({ s: 1 }), aliases: ['day'] },
  { symbol: 't', f: 1000, d: dims({ kg: 1 }) },
  { symbol: 'rad', f: 1, d: ZERO },
  { symbol: '°', f: Math.PI / 180, d: ZERO, aliases: ['deg'] },
  { symbol: '%', f: 0.01, d: ZERO },
  { symbol: 'ppm', f: 1e-6, d: ZERO },
  { symbol: 'in', f: 0.0254, d: dims({ m: 1 }) },
  { symbol: 'ft', f: 0.3048, d: dims({ m: 1 }) },
  { symbol: 'lb', f: 0.45359237, d: dims({ kg: 1 }) },
  { symbol: 'lbf', f: 4.4482216152605, d: dims({ kg: 1, m: 1, s: -2 }) },
  { symbol: 'psi', f: 6894.757293168361, d: dims({ kg: 1, m: -1, s: -2 }) },
  // 온도차: 크기만 있는 온도 단위
  { symbol: 'Δ°C', f: 1, d: KELVIN, difference: true, aliases: ['ΔdegC'] },
  { symbol: 'Δ°F', f: 5 / 9, d: KELVIN, difference: true, aliases: ['ΔdegF'] },
  // 온도: 0점이 다른 눈금
  { symbol: '°C', scale: '°C', d: KELVIN, aliases: ['degC', '℃'] },
  { symbol: '°F', scale: '°F', d: KELVIN, aliases: ['degF', '℉'] },
];

const UNITS = new Map();
for (const unit of UNIT_LIST) {
  for (const name of [unit.symbol, ...(unit.aliases ?? [])]) UNITS.set(name, unit);
}

// 같은 글자의 다른 부호(µ 마이크로 기호, Ω 옴 기호)를 하나로 맞춘다.
export function normalizeSymbols(text) {
  return text.normalize('NFC').replace(/\u00B5/g, 'μ').replace(/\u2126/g, 'Ω');
}

const SCALES = {
  '°C': { toKelvin: (x) => x + 273.15, fromKelvin: (k) => k - 273.15 },
  '°F': { toKelvin: (x) => (x + 459.67) * 5 / 9, fromKelvin: (k) => k * 9 / 5 - 459.67 },
};

export function toKelvin(scale, value) {
  return SCALES[scale].toKelvin(value);
}

export function fromKelvin(scale, kelvin) {
  return SCALES[scale].fromKelvin(kelvin);
}

// 단위 이름 하나를 찾는다. 정확한 이름이 먼저이고, 없으면 접두어 + 단위로 읽는다.
// 결과: { symbol, f, d, scale?, difference? } 또는 null
export function lookupUnit(rawName) {
  const name = normalizeSymbols(rawName);
  const exact = UNITS.get(name);
  if (exact) return { symbol: exact.symbol, f: exact.f, d: exact.d, scale: exact.scale, difference: exact.difference };
  const candidates = [...PREFIXES, ...Object.entries(PREFIX_ALIASES).map(([alias, target]) => [alias, PREFIXES.find(([p]) => p === target)[1], target])];
  for (const [prefix, factor, shown = prefix] of candidates) {
    if (name.length <= prefix.length || !name.startsWith(prefix)) continue;
    const unit = UNITS.get(name.slice(prefix.length));
    if (unit?.prefix) return { symbol: shown + unit.symbol, f: factor * unit.f, d: unit.d };
  }
  return null;
}

// 자동으로 바꾸지 않는 단위. 회전수는 회전 빈도(Hz)와 각속도(rad/s)를 같은 1/s로 두면 섞여 틀리므로 직접 쓰게 한다.
const UNSUPPORTED = new Map([
  ['rpm', 'rpm은 단위로 바꾸지 않습니다. 회전 빈도는 ‘3000 / (1 min) = ? Hz’, 각속도는 ‘2 * pi * 회전_빈도 = ? rad/s’처럼 직접 씁니다.'],
]);

export function unsupportedUnit(name) {
  return UNSUPPORTED.get(normalizeSymbols(name)) ?? null;
}

// 값 하나: v(SI 값, 온도는 K), d(차원), scale(온도 눈금, 온도일 때만),
// difference(온도차임이 분명함), hint(그대로 보일 단위)
export function quantity(v, d = ZERO, extra = {}) {
  return { v, d, scale: extra.scale ?? null, difference: Boolean(extra.difference), hint: extra.hint ?? null };
}

export function unitText(factors) {
  const part = (list) => list.map(({ symbol, exp }) => (exp === 1 ? symbol : `${symbol}${superscript(exp)}`)).join('·');
  const numerator = factors.filter((factor) => factor.exp > 0);
  const denominator = factors.filter((factor) => factor.exp < 0).map((factor) => ({ ...factor, exp: -factor.exp }));
  if (!denominator.length) return part(numerator);
  const bottom = denominator.length > 1 ? `(${part(denominator)})` : part(denominator);
  return `${numerator.length ? part(numerator) : '1'}/${bottom}`;
}

// 단위 지수의 범위. 이보다 크거나, 0이 아니면서 이보다 작은 지수는 오류다.
export const EXPONENT_LIMIT = 1000;
export const EXPONENT_MIN = 1e-6;

export function checkExponent(exp) {
  if (exp === 0) return 0;
  if (!Number.isFinite(exp) || Math.abs(exp) > EXPONENT_LIMIT) {
    throw new CalcError(`단위의 지수가 너무 큽니다. 단위의 지수는 ±${EXPONENT_LIMIT} 안이어야 합니다.`);
  }
  if (Math.abs(exp) < EXPONENT_MIN) {
    throw new CalcError(`단위의 지수가 너무 작습니다. 0이 아닌 지수는 ${EXPONENT_MIN} 이상이어야 합니다.`);
  }
  return exp;
}

// 곱셈·나눗셈에서 생긴 지수의 부동소수 찌꺼기(0.1 + 0.2 − 0.3)만 0으로 본다.
export function cleanDims(d) {
  return d.map((value) => (Math.abs(value) < EPSILON ? 0 : value));
}

// 지수 표기: 유효숫자 여섯까지 그대로 쓴다(작은 지수를 0으로 반올림하지 않는다).
export function exponentText(exp) {
  return String(Number(exp.toPrecision(6)));
}

const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
export function superscript(exp) {
  const text = exponentText(exp);
  if (!/^-?\d+$/.test(text)) return `^${text}`;
  return text.replace('-', '⁻').replace(/\d/g, (digit) => SUPERSCRIPT_DIGITS[Number(digit)]);
}

// SI 표기를 고른다. 이름 있는 유도 단위 하나와 기본 단위의 곱 중 가장 짧은 것.
// 비용이 같으면 앞의 것을 고른다(W/(m·K)를 N/(s·K)보다 먼저).
const NAMED = ['V', 'W', 'J', 'Pa', 'N', 'Ω', 'C', 'F', 'S', 'Wb', 'T', 'H'].map((symbol) => UNITS.get(symbol));

function baseFactors(d) {
  return BASE.map((symbol, index) => ({ symbol, exp: d[index] })).filter((factor) => Math.abs(factor.exp) > EPSILON);
}

function cost(factors) {
  return factors.reduce((sum, factor) => sum + Math.abs(factor.exp), 0);
}

export function siFactors(d) {
  let best = baseFactors(d);
  let bestCost = cost(best);
  for (const unit of NAMED) {
    for (const exp of [1, -1]) {
      const rest = baseFactors(d.map((value, index) => value - exp * unit.d[index]));
      const total = 1 + cost(rest);
      if (total < bestCost) {
        best = [{ symbol: unit.symbol, exp }, ...rest];
        bestCost = total;
      }
    }
  }
  return best;
}

// 오류 문구에 쓸 차원 설명: 기본 차원 하나면 이름과 단위, 아니면 SI 단위.
export function describeDims(d) {
  if (isDimensionless(d)) return '단위 없는 수';
  const factors = baseFactors(d);
  if (factors.length === 1 && factors[0].exp === 1) {
    return `${DIMENSION_NAMES[BASE.indexOf(factors[0].symbol)]}(${factors[0].symbol})`;
  }
  return unitText(siFactors(d));
}
