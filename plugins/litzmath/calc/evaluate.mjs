// 계산식과 계산 표를 위에서 아래로 계산한다. 재정의는 그 줄 아래에만 적용한다.
// 오류가 난 정의를 쓰는 식은 예전 값을 쓰지 않고 함께 오류가 된다.
//
// 값: 물리량(quantity), 벡터 { type: 'vec', items }, 글자 { type: 'str', v }, 참/거짓 { type: 'bool', v }.
// 벡터끼리의 *는 내적이고, 원소끼리의 계산은 vec(…)로 쓴다. vec 안에서는 식 전체를 원소마다 계산한다.

import { AGGREGATES, CONSTANTS, RESERVED, isName, parseExpression, parseLine, parseUnitText } from './parse.mjs';
import { classifyCell, parseHeader } from './table.mjs';
import {
  CalcError, KELVIN, ZERO, checkExponent, cleanDims, describeDims, fromKelvin, isDimensionless, lookupUnit, quantity, sameDims,
  normalizeSymbols, siFactors, toKelvin, unitText, unsupportedUnit,
} from './units.mjs';

const MAX_DEPTH = 64;
const EQUAL_TOLERANCE = 1e-12;

export const isVec = (value) => value?.type === 'vec';
export const isStr = (value) => value?.type === 'str';
export const isBool = (value) => value?.type === 'bool';
const isNumber = (value) => value && value.type === undefined;
const vector = (items) => ({ type: 'vec', items });
const string = (v) => ({ type: 'str', v });
const bool = (v) => ({ type: 'bool', v });

function kindName(value) {
  if (isVec(value)) return '벡터';
  if (isStr(value)) return '글자';
  if (isBool(value)) return '참/거짓 값';
  return '수';
}

function requireNumber(value, what = '계산') {
  if (isNumber(value)) return value;
  if (isStr(value)) throw new CalcError(`글자 "${value.v}"는 ${what}에 쓸 수 없습니다.`);
  if (isBool(value)) throw new CalcError(`참/거짓 값은 ${what}에 쓸 수 없습니다. 값을 고르려면 if(조건, 참일 때, 거짓일 때)를 씁니다.`);
  throw new CalcError(`벡터는 ${what}에 바로 쓸 수 없습니다.`);
}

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
  requireNumber(a);
  requireNumber(b);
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
  // 온도차에 K를 더하거나 빼도 온도차다(K는 온도차로도 쓴다).
  return quantity(finite(v), a.d, { difference: Boolean(a.difference || b.difference), hint: sameHint(a, b) });
}

// 단위 없는 수를 곱하거나 나누어도 온도차라는 성질은 그대로다.
// 표시 단위는 곱한 수에 %·ppm 같은 표기가 없을 때만 넘긴다(5 % × 200은 1000 %가 아니라 10이다).
function scaled(q, other) {
  if (!isDimensionless(other.d)) return {};
  return { difference: q.difference, hint: other.hint || isDimensionless(q.d) ? null : q.hint };
}

function multiply(left, right) {
  const a = absolute(requireNumber(left));
  const b = absolute(requireNumber(right));
  const extra = { ...scaled(b, a), ...scaled(a, b) };
  return quantity(finite(a.v * b.v), cleanDims(a.d.map((value, index) => value + b.d[index])), extra);
}

function divide(left, right) {
  const a = absolute(requireNumber(left));
  const b = absolute(requireNumber(right));
  if (b.v === 0) throw new CalcError('0으로 나눌 수 없습니다.');
  return quantity(finite(a.v / b.v), cleanDims(a.d.map((value, index) => value - b.d[index])), scaled(a, b));
}

// 벡터 ^ 수와 수 ^ 벡터는 원소마다 거듭제곱한 벡터다(Mathcad Prime과 같다). 벡터끼리는 vec( )로 쓴다.
function power(left, right) {
  if (isVec(left) && isVec(right)) throw new CalcError('벡터를 벡터로 거듭제곱할 수 없습니다. 원소마다 거듭제곱하려면 vec(a^b)처럼 vec로 감쌉니다.');
  if (isVec(left) || isVec(right)) return zip(left, right, power);
  const a = absolute(requireNumber(left));
  requireNumber(right);
  if (right.scale || !isDimensionless(right.d)) throw new CalcError('거듭제곱의 지수에는 단위가 없어야 합니다.');
  if (a.v < 0 && !Number.isInteger(right.v)) throw new CalcError('음수의 거듭제곱은 지수가 정수일 때만 계산합니다.');
  if (a.v === 0 && right.v < 0) throw new CalcError('0으로 나눌 수 없습니다.');
  return quantity(finite(a.v ** right.v), a.d.map((value) => (value === 0 ? 0 : checkExponent(value * right.v))), { difference: a.difference && right.v === 1 });
}

function negate(value) {
  if (isVec(value)) return vector(value.items.map(negate));
  const q = requireNumber(value);
  if (q.scale) return quantity(toKelvin(q.scale, -fromKelvin(q.scale, q.v)), KELVIN, { scale: q.scale });
  return quantity(-q.v, q.d, { difference: q.difference, hint: q.hint });
}

// 식 뒤의 %: 0.01을 곱한 값이다. 단위 없는 수는 비율(0.15)로 보이고, %로 보려면 = ? %를 쓴다.
// 숫자에 붙인 %(15 %)는 % 단위의 값이라 %로 보인다. 물리량은 단위를 지킨다.
function percent(value) {
  if (isVec(value)) return vector(value.items.map(percent));
  const q = requireNumber(value, '%');
  if (q.scale) throw new CalcError('온도에는 %를 붙일 수 없습니다. 온도차에 곱하려면 (T_1 - T_0) * 50 %처럼 씁니다.');
  if (isDimensionless(q.d)) return quantity(finite(q.v * 0.01), ZERO);
  return quantity(finite(q.v * 0.01), q.d, { difference: q.difference, hint: q.hint });
}

function scalarFunction(fn, value) {
  if (isVec(value)) throw new CalcError(`${fn}( )에는 수 하나를 씁니다. 원소마다 계산하려면 vec(${fn}(v))처럼 vec로 감쌉니다.`);
  const q = requireNumber(value, `${fn}( )`);
  const a = absolute(q);
  if (fn === 'sqrt') {
    if (a.v < 0) throw new CalcError('음수의 제곱근은 계산할 수 없습니다.');
    return quantity(finite(Math.sqrt(a.v)), a.d.map((v) => (v === 0 ? 0 : checkExponent(v / 2))));
  }
  if (fn === 'abs') {
    if (q.scale) throw new CalcError('온도에는 abs를 쓸 수 없습니다. 온도차에 씁니다.');
    return quantity(Math.abs(q.v), q.d, { difference: q.difference, hint: q.hint });
  }
  if (!isDimensionless(a.d)) throw new CalcError(`ln의 값에는 단위가 없어야 합니다. 지금은 ${describeDims(a.d)}입니다.`);
  if (a.v <= 0) throw new CalcError('ln의 값은 0보다 커야 합니다.');
  return quantity(finite(Math.log(a.v)));
}

function flatten(values) {
  return values.flatMap((value) => (isVec(value) ? value.items : [value]));
}

function aggregate(fn, values) {
  if (fn === 'length') {
    if (!isVec(values[0])) throw new CalcError('length( )에는 벡터를 씁니다.');
    return quantity(values[0].items.length);
  }
  const items = flatten(values).map((value) => requireNumber(value, `${fn}( )`));
  if (!items.length) throw new CalcError(`${fn}( )에 쓸 원소가 없습니다.`);
  if (fn === 'sum') {
    if (!isVec(values[0]) && values.length === 1) throw new CalcError('sum( )에는 벡터를 씁니다.');
    return items.slice(1).reduce((total, item) => add(total, item, '+'), items[0]);
  }
  temperatureMix(items, `${fn}( )`);
  let best = items[0];
  for (const item of items.slice(1)) {
    if (!sameDims(item.d, best.d)) throw new CalcError(`${fn}( )의 값들은 단위가 같아야 합니다: ${describeDims(best.d)}와 ${describeDims(item.d)}`);
    if (fn === 'min' ? item.v < best.v : item.v > best.v) best = item;
  }
  return best;
}

function lengthMismatch(a, b) {
  return new CalcError(`벡터의 길이가 다릅니다: ${a}개와 ${b}개. 길이가 같은 벡터끼리 계산합니다.`);
}

// 원소끼리. 한쪽이 수이면 모든 원소에 쓴다.
function zip(a, b, fn) {
  const n = isVec(a) ? a.items.length : b.items.length;
  if (isVec(a) && isVec(b) && a.items.length !== b.items.length) throw lengthMismatch(a.items.length, b.items.length);
  return vector(Array.from({ length: n }, (_, i) => {
    try {
      return fn(isVec(a) ? a.items[i] : a, isVec(b) ? b.items[i] : b);
    } catch (error) {
      if (error instanceof CalcError) throw new CalcError(`${i + 1}번째 원소: ${error.message}`);
      throw error;
    }
  }));
}

function dot(a, b) {
  if (a.items.length !== b.items.length) throw lengthMismatch(a.items.length, b.items.length);
  if (!a.items.length) throw new CalcError('원소가 없는 벡터는 곱할 수 없습니다.');
  let total = null;
  a.items.forEach((item, i) => {
    const product = multiply(item, b.items[i]);
    total = total ? add({ ...total, hint: null }, { ...product, hint: null }, '+') : { ...product, hint: null };
  });
  return total;
}

function binary(op, a, b) {
  if (!isVec(a) && !isVec(b)) {
    if (op === '+' || op === '-') return add(a, b, op);
    return op === '*' ? multiply(a, b) : divide(a, b);
  }
  if (op === '+' || op === '-') return zip(a, b, (x, y) => add(x, y, op));
  if (op === '*') return isVec(a) && isVec(b) ? dot(a, b) : zip(a, b, multiply);
  if (isVec(a) && !isVec(b)) return zip(a, b, divide);
  throw new CalcError(isVec(a)
    ? '벡터를 벡터로 나눌 수 없습니다. 원소끼리 나누려면 vec(a / b)처럼 vec로 감쌉니다.'
    : '수를 벡터로 나눌 수 없습니다. 원소마다 나누려면 vec(x / v)처럼 vec로 감쌉니다.');
}

// 온도(°C·°F)와 명시적인 온도차(Δ°C·Δ°F, 두 온도의 차)는 둘 다 K로 계산하지만 견줄 수 없다.
// K는 온도로도 온도차로도 쓰므로 어느 쪽과도 견준다.
function temperatureMix(items, what) {
  const temperature = items.find((item) => item.scale);
  if (temperature && items.some((item) => item.difference)) {
    throw new CalcError(`${what}: 온도(${temperature.scale})와 온도차(Δ°C·Δ°F 또는 두 온도의 차)는 견줄 수 없습니다. 온도는 온도끼리, 온도차는 온도차나 K와 견줍니다.`);
  }
}

function compare(op, a, b) {
  if (isVec(a) || isVec(b)) throw new CalcError('벡터는 바로 비교할 수 없습니다. 한 값만 비교하려면 v[1]처럼 번호를 붙이고, 원소마다 비교하려면 vec(v <= 7 m/s)처럼 vec로 감쌉니다.');
  if (isStr(a) || isStr(b)) {
    if (!(isStr(a) && isStr(b))) throw new CalcError('글자는 글자와만 비교합니다.');
    if (op !== '==' && op !== '!=') throw new CalcError('글자는 ==와 !=로만 비교합니다.');
    return op === '==' ? a.v === b.v : a.v !== b.v;
  }
  if (isBool(a) || isBool(b)) {
    if (!(isBool(a) && isBool(b)) || (op !== '==' && op !== '!=')) throw new CalcError('참/거짓 값은 ==와 !=로만 비교합니다.');
    return op === '==' ? a.v === b.v : a.v !== b.v;
  }
  if (!sameDims(a.d, b.d)) throw new CalcError(`단위가 맞지 않아 비교할 수 없습니다: ${describeDims(a.d)}와 ${describeDims(b.d)}`);
  temperatureMix([a, b], '비교');
  const scale = Math.max(Math.abs(a.v), Math.abs(b.v));
  const equal = Math.abs(a.v - b.v) <= EQUAL_TOLERANCE * scale;
  switch (op) {
    case '==': return equal;
    case '!=': return !equal;
    case '<': return a.v < b.v && !equal;
    case '>': return a.v > b.v && !equal;
    case '<=': return a.v < b.v || equal;
    default: return a.v > b.v || equal;
  }
}

function requireBool(value, what) {
  if (isBool(value)) return value.v;
  if (isVec(value)) throw new CalcError(`${what}에 벡터가 왔습니다. 원소마다 고르려면 vec(if(…))처럼 vec로 감쌉니다.`);
  throw new CalcError(`${what}에는 비교식(예: v <= 7 m/s)을 씁니다. 지금은 ${kindName(value)}입니다.`);
}

// 숫자 뒤 단위를 값에 붙인다(벡터 [20, 24] s).
function withUnit(value, unit) {
  if (isVec(value)) return vector(value.items.map((item) => withUnit(item, unit)));
  const q = requireNumber(value);
  if (unit.scale) {
    if (!isDimensionless(q.d) || q.hint) throw new CalcError(`${unit.scale} 앞에는 단위 없는 수를 씁니다.`);
    return quantity(finite(toKelvin(unit.scale, q.v)), KELVIN, { scale: unit.scale });
  }
  const unitValue = quantity(unit.f, unit.d, { difference: unit.difference, hint: unit });
  if (isDimensionless(q.d) && !q.hint) return quantity(finite(q.v * unit.f), unit.d, { difference: unit.difference, hint: unit });
  return multiply(q, unitValue);
}

// vec 안의 원소별 계산. lane은 { i, n }이고, n은 실제로 계산하면서 처음 만난 벡터의 길이로 정한다.
// 그래서 if에서 고르지 않은 분기는 길이를 정하는 데도 쓰이지 않는다.
// 원소를 꺼내는 t[i]의 t와 length·sum·min·max의 인수는 벡터 그대로 쓴다.
function laneItem(value, lane, what) {
  if (lane.n === null) lane.n = value.items.length;
  if (value.items.length !== lane.n) {
    throw new CalcError(`원소별 계산의 벡터 길이가 다릅니다: ${what}는 ${value.items.length}개, 앞의 벡터는 ${lane.n}개입니다.`);
  }
  return value.items[lane.i];
}

function child(scope, vars) {
  return (name, usage) => (vars.has(name) ? vars.get(name) : scope(name, usage));
}

function evaluate(node, ctx) {
  switch (node.t) {
    case 'num':
    case 'const':
      return quantity(node.v);
    case 'str':
      return string(node.v);
    case 'qty': {
      const { num, unit } = node;
      if (unit.scale) return quantity(finite(toKelvin(unit.scale, num.v)), KELVIN, { scale: unit.scale });
      return quantity(finite(num.v * unit.f), unit.d, { difference: unit.difference, hint: unit });
    }
    case 'vec': {
      if (ctx.lane) {
        laneItem({ items: node.items }, ctx.lane, '[ ]');
        return evaluate(node.items[ctx.lane.i], ctx);
      }
      return vector(node.items.map((item, i) => {
        const value = evaluate(item, ctx);
        if (isVec(value)) throw new CalcError(`벡터 안에 벡터를 넣을 수 없습니다(${i + 1}번째 원소).`);
        return value;
      }));
    }
    case 'vecqty':
      return withUnit(evaluate(node.vec, ctx), node.unit);
    case 'name': {
      const entry = ctx.scope(node.name, 'name');
      if (entry.fn) throw new CalcError(`‘${node.name}’는 함수입니다. ${node.name}(…)처럼 괄호로 씁니다.`);
      return ctx.lane && isVec(entry.value) ? laneItem(entry.value, ctx.lane, node.name) : entry.value;
    }
    case 'paren':
    case 'pos':
      return evaluate(node.x, ctx);
    case 'neg':
      return negate(evaluate(node.x, ctx));
    case 'pct':
      return percent(evaluate(node.x, ctx));
    case 'bin':
      return binary(node.op, evaluate(node.a, ctx), evaluate(node.b, ctx));
    case 'pow':
      return power(evaluate(node.a, ctx), evaluate(node.b, ctx));
    case 'index': {
      const base = evaluate(node.x, { ...ctx, lane: null });
      const index = evaluate(node.i, ctx);
      const label = node.x.t === 'name' ? node.x.name : '값';
      if (!isVec(base)) throw new CalcError(`‘${label}’는 벡터가 아니라 원소를 꺼낼 수 없습니다.`);
      const position = requireNumber(index, '원소 번호');
      if (!isDimensionless(position.d) || position.hint || !Number.isInteger(position.v)) {
        throw new CalcError(`원소 번호에는 1부터 시작하는 정수를 씁니다. 예: ${label}[2]`);
      }
      if (position.v < 1 || position.v > base.items.length) {
        throw new CalcError(`${label}[${position.v}]: 원소는 1번부터 ${base.items.length}번까지 있습니다.`);
      }
      return base.items[position.v - 1];
    }
    case 'cmp': {
      let left = evaluate(node.items[0], ctx);
      for (let at = 0; at < node.ops.length; at += 1) {
        const right = evaluate(node.items[at + 1], ctx);
        if (!compare(node.ops[at], left, right)) return bool(false);
        left = right;
      }
      return bool(true);
    }
    case 'logic': {
      const a = requireBool(evaluate(node.a, ctx), node.op === 'and' ? 'and의 앞' : 'or의 앞');
      if (node.op === 'and' && !a) return bool(false);
      if (node.op === 'or' && a) return bool(true);
      return bool(requireBool(evaluate(node.b, ctx), node.op === 'and' ? 'and의 뒤' : 'or의 뒤'));
    }
    case 'not':
      return bool(!requireBool(evaluate(node.x, ctx), 'not의 값'));
    case 'block': {
      const vars = new Map();
      const scope = child(ctx.scope, vars);
      const inner = { ...ctx, scope };
      for (const def of node.defs) vars.set(def.name, { value: evaluate(def.expr, inner) });
      return evaluate(node.x, inner);
    }
    case 'call':
      return call(node, ctx);
    default:
      throw new CalcError('읽을 수 없는 식입니다.');
  }
}

function laneValue(node, ctx, lane) {
  let value;
  try {
    value = evaluate(node, { ...ctx, lane });
  } catch (error) {
    if (error instanceof CalcError && lane.n !== null && !error.message.startsWith('원소별 계산의')) throw new CalcError(`${lane.i + 1}번째 원소: ${error.message}`);
    throw error;
  }
  if (isVec(value)) throw new CalcError('원소별 계산의 결과가 다시 벡터입니다. 원소마다 값 하나가 나와야 합니다.');
  return value;
}

function vectorize(node, ctx) {
  const lane = { i: 0, n: null };
  const first = laneValue(node, ctx, lane);
  if (lane.n === null) return first;
  return vector([first, ...Array.from({ length: lane.n - 1 }, (_, i) => laneValue(node, ctx, { i: i + 1, n: lane.n }))]);
}

function call(node, ctx) {
  const { fn, args } = node;
  if (fn === 'vec') return ctx.lane ? evaluate(args[0], ctx) : vectorize(args[0], ctx);
  if (fn === 'if') {
    for (let at = 0; at + 1 < args.length; at += 2) {
      if (requireBool(evaluate(args[at], ctx), 'if의 조건')) return evaluate(args[at + 1], ctx);
    }
    return evaluate(args.at(-1), ctx);
  }
  if (fn === 'sqrt' || fn === 'ln' || fn === 'abs') return scalarFunction(fn, evaluate(args[0], ctx));
  if (AGGREGATES.has(fn)) return aggregate(fn, args.map((arg) => evaluate(arg, { ...ctx, lane: null })));
  const entry = ctx.scope(fn, 'call');
  if (!entry.fn) {
    throw new CalcError(isVec(entry.value)
      ? `‘${fn}’는 함수가 아니라 벡터입니다. 원소는 ${fn}[2]처럼 꺼냅니다.`
      : `‘${fn}’는 함수가 아닙니다. 곱하려면 ${fn} * (…)처럼 씁니다.`);
  }
  const { params, body, scope } = entry.fn;
  if (args.length !== params.length) throw new CalcError(`${fn}에는 인수 ${params.length}개를 씁니다(${fn}(${params.join(', ')})).`);
  if ((ctx.depth ?? 0) >= MAX_DEPTH) throw new CalcError('함수를 너무 깊이 불렀습니다.');
  const values = args.map((arg) => evaluate(arg, ctx));
  let result;
  try {
    const vars = new Map(params.map((param, at) => [param, { value: values[at] }]));
    result = evaluate(body, { scope: child(scope, vars), lane: null, depth: (ctx.depth ?? 0) + 1 });
  } catch (error) {
    if (error instanceof CalcError && !error.message.startsWith(`${fn}(…)`)) throw new CalcError(`${fn}(…) 계산 중: ${error.message}`);
    throw error;
  }
  return ctx.lane && isVec(result) ? laneItem(result, ctx.lane, `${fn}(…)의 결과`) : result;
}

// 결과를 원하는 단위의 수로 바꾼다.
// 결과: 수 { value, factors } · 글자 { text } · 참/거짓 { bool } · 벡터 { items, factors? }
export function present(value, unit = null) {
  if (isVec(value)) {
    const items = value.items.map((item) => present(item, unit));
    const texts = items.map((item) => (item.factors ? unitText(item.factors) : null));
    const common = items.length && texts.every((text) => text !== null && text === texts[0]) ? items[0].factors : null;
    return common ? { items: items.map((item) => ({ ...item, factors: [] })), factors: common } : { items };
  }
  if (isStr(value) || isBool(value)) {
    if (unit) throw new CalcError(`${kindName(value)}는 단위로 나타낼 수 없습니다.`);
    return isStr(value) ? { text: value.v } : { bool: value.v };
  }
  const shown = convert(value, unit);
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

export const BOOL_TEXT = { true: '참', false: '거짓' };

export function resultText(shown) {
  if ('text' in shown) return shown.text;
  if ('bool' in shown) return BOOL_TEXT[shown.bool];
  if (shown.items) {
    const list = `[${shown.items.map(resultText).join(', ')}]`;
    return shown.factors?.length ? `${list} ${unitText(shown.factors)}` : list;
  }
  const number = formatNumber(shown.value).text.replace('-', '−');
  return shown.factors.length ? `${number} ${unitText(shown.factors)}` : number;
}

const parseCache = new Map();
function cached(map, key, make) {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    if (map.size > 5000) map.clear();
    map.set(key, value);
  }
  return value;
}
const parseCached = (text) => cached(parseCache, text, () => parseLine(text));
const expressionCache = new Map();
function parseExpressionCached(text) {
  return cached(expressionCache, text, () => {
    try {
      return { node: parseExpression(text, '= 뒤에 식을 씁니다.') };
    } catch (error) {
      if (error instanceof CalcError) return { error: error.message };
      throw error;
    }
  });
}

// 식 안의 이름 쓰임새를 모은다. 결과: [{ name, usage: 'name' | 'call' }]. bound는 인수·괄호 안 이름이다.
export function freeNames(node, bound = new Set(), out = []) {
  const walk = (childNode, names = bound) => freeNames(childNode, names, out);
  switch (node.t) {
    case 'name':
      if (!bound.has(node.name)) out.push({ name: node.name, usage: 'name' });
      break;
    case 'call':
      if (!['vec', 'if', 'sqrt', 'ln', 'abs', ...AGGREGATES].includes(node.fn) && !bound.has(node.fn)) out.push({ name: node.fn, usage: 'call' });
      node.args.forEach((arg) => walk(arg));
      break;
    case 'block': {
      const names = new Set(bound);
      for (const def of node.defs) {
        walk(def.expr, names);
        names.add(def.name);
      }
      walk(node.x, names);
      break;
    }
    case 'vec':
    case 'cmp':
      node.items.forEach((item) => walk(item));
      break;
    case 'vecqty':
      walk(node.vec);
      break;
    case 'index':
      walk(node.x);
      walk(node.i);
      break;
    default:
      for (const key of ['a', 'b', 'x']) if (node[key]) walk(node[key]);
  }
  return out;
}

// 숫자 뒤 단위 묶음의 두 번째 이후 이름이 변수 이름과 같은지 본다.
function unitNameWarnings(node, isVariable, bound = new Set(), out = new Map()) {
  const walk = (childNode, names = bound) => unitNameWarnings(childNode, isVariable, names, out);
  if (node.t === 'qty' || node.t === 'vecqty') {
    for (const later of node.later ?? []) {
      if ((bound.has(later.name) || isVariable(later.name)) && !out.has(later.name)) {
        const unit = lookupUnit(later.name);
        out.set(later.name, {
          kind: 'unit-name',
          message: `‘${later.name}’를 단위(${unit?.symbol ?? later.name})로 읽었습니다. 변수 ${later.name}를 쓰려면 ‘${later.example}’처럼 ${later.op} 앞뒤를 띄우거나 (${later.name})로 감쌉니다.`,
        });
      }
    }
    if (node.t === 'vecqty') walk(node.vec);
    return out;
  }
  switch (node.t) {
    case 'call':
      node.args.forEach((arg) => walk(arg));
      break;
    case 'block': {
      const names = new Set(bound);
      for (const def of node.defs) {
        walk(def.expr, names);
        names.add(def.name);
      }
      walk(node.x, names);
      break;
    }
    case 'vec':
    case 'cmp':
      node.items.forEach((item) => walk(item));
      break;
    case 'index':
      walk(node.x);
      walk(node.i);
      break;
    default:
      for (const key of ['a', 'b', 'x']) if (node[key]) walk(node[key]);
  }
  return out;
}

// 정의한 이름이 내장 단위와 같을 때의 안내
function unitClashNote(name) {
  const unit = lookupUnit(name);
  if (!unit) return null;
  return {
    kind: 'unit-clash',
    message: `‘${name}’는 단위 ${unit.symbol}와 이름이 같습니다. 숫자 바로 뒤에 붙인 ${name}(예: 5 ${name})는 단위이고, ‘5 * ${name}’이나 ‘(${name})’로 쓰면 이 값입니다.`,
  };
}

// 전역 이름 찾기. refs가 있으면 쓴 정의의 자리를 남긴다.
function globalScope(env, definedAt, index, refs) {
  return (name, usage) => {
    const entry = env.get(name);
    if (entry?.error) throw new CalcError(`위의 ‘${name}’ 정의에 오류가 있어 계산할 수 없습니다.`);
    if (entry?.pending) throw new CalcError(`‘${name}’에 아직 값이 없어 계산할 수 없습니다. 표에 값을 쓰면 계산합니다.`);
    if (entry) {
      if (refs && !refs.some((ref) => ref.name === name)) refs.push({ name, at: entry.at, ...(entry.column !== undefined ? { column: entry.column } : {}) });
      return entry;
    }
    if (definedAt.get(name) > index) throw new CalcError(`‘${name}’는 아래쪽에서 정의됩니다. 계산은 위에서 아래로 합니다.`);
    if (usage === 'call') throw new CalcError(`정의되지 않은 함수 ‘${name}’. 함수는 위에서 ‘${name}(x) := …’처럼 정의합니다.`);
    if (unsupportedUnit(name)) throw new CalcError(unsupportedUnit(name));
    if (lookupUnit(name)) throw new CalcError(`정의되지 않은 이름 ‘${name}’. 단위로 쓰려면 숫자 바로 뒤에 붙입니다. 예: 1 ${name}`);
    throw new CalcError(`정의되지 않은 이름 ‘${name}’.`);
  };
}

function redefineWarning(env, name, index) {
  const before = env.get(name);
  if (!before || before.at === index) return null;
  return {
    kind: 'redefine',
    message: `‘${name}’를 다시 정의합니다. 이 아래부터 새 값을 씁니다.`,
    target: { at: before.at, ...(before.column !== undefined ? { column: before.column } : {}) },
  };
}

// 결과를 묻지 않은 정의의 값. 식으로 정한 값은 implied(화면이 결과로 보인다), 적은 값 그대로면 own이다.
const WRITTEN = new Set(['num', 'qty', 'str']);
export const isWritten = (expr) => {
  if (expr.t === 'neg') return isWritten(expr.x);
  if (expr.t === 'vecqty') return isWritten(expr.vec);
  return expr.t === 'vec' ? expr.items.every(isWritten) : WRITTEN.has(expr.t);
};
function unasked(expr, value) {
  try {
    const shown = present(value);
    return isWritten(expr) ? { own: shown } : { implied: shown };
  } catch {
    return {};
  }
}

function evaluateLine(line, index, env, definedAt) {
  if (line.kind === 'empty') return { status: 'empty', parsed: line };
  const warnings = [];
  const refs = [];
  if (line.kind === 'error') {
    if (line.name) {
      const redefine = redefineWarning(env, line.name, index);
      if (redefine) warnings.push(redefine);
      env.set(line.name, { error: true, at: index });
    }
    let message = line.message;
    if (line.unknownUnit && env.has(line.unknownUnit) && !env.get(line.unknownUnit).error) {
      message += ` 값 ${line.unknownUnit}의 배수로 보려면 ‘식 / ${line.unknownUnit} = ?’처럼 나눕니다.`;
    }
    return { status: 'error', parsed: line, message, warnings, refs };
  }
  const scope = globalScope(env, definedAt, index, refs);
  const isVariable = (name) => env.has(name);
  const bound = new Set(line.kind === 'fn' ? line.params : []);
  warnings.push(...unitNameWarnings(line.expr, isVariable, bound).values());
  if (line.kind === 'def' || line.kind === 'fn') {
    const redefine = redefineWarning(env, line.name, index);
    if (redefine) warnings.push(redefine);
    const clash = unitClashNote(line.name);
    if (clash) warnings.push(clash);
  }
  try {
    if (line.kind === 'fn') {
      // 함수 안의 이름은 정의한 자리에서 찾는다. 없는 이름은 정의할 때 알린다.
      const closure = globalScope(new Map(env), definedAt, index, null);
      for (const { name, usage } of freeNames(line.expr, bound)) {
        const entry = scope(name, usage);
        if (usage === 'call' && !entry.fn) throw new CalcError(`‘${name}’는 함수가 아닙니다.`);
      }
      env.set(line.name, { fn: { params: line.params, body: line.expr, scope: closure }, at: index });
      return { status: 'ok', parsed: line, shown: null, warnings, refs };
    }
    const value = evaluate(line.expr, { scope, lane: null, depth: 0 });
    const shown = line.show ? present(value, line.show.unit) : null;
    if (line.kind === 'def') env.set(line.name, { value, at: index });
    return { status: 'ok', parsed: line, shown, ...(line.show ? {} : unasked(line.expr, value)), value, warnings, refs };
  } catch (error) {
    if (!(error instanceof CalcError)) throw error;
    if (line.kind === 'def' || line.kind === 'fn') env.set(line.name, { error: true, at: index });
    return { status: 'error', parsed: line, message: error.message, warnings, refs };
  }
}

// ── 계산 표

// 표의 열 이름이 이름으로 쓸 수 있는지
function columnNameError(name) {
  if (!name.trim()) return '열 이름을 씁니다. 예: t';
  if (/[[\]=]/u.test(name)) return `‘${name.trim()}’: 열 이름에 [ ] 나 = 를 쓸 수 없습니다. 단위는 단위 칸에, 수식은 수식 열에 씁니다.`;
  if (!isName(name.trim())) return `‘${name.trim()}’는 이름으로 쓸 수 없습니다. 글자로 시작하는 한글·영문·숫자와 _를 씁니다.`;
  if (RESERVED.has(name.trim()) || CONSTANTS.has(name.trim())) return `‘${name.trim()}’는 이미 쓰는 이름이라 열 이름으로 쓸 수 없습니다.`;
  return null;
}

function checkColumnUnit(value, unit, columnName) {
  if (!unit) return value;
  const q = requireNumber(value);
  if (unit.scale) {
    if (!q.scale && !sameDims(q.d, KELVIN)) throw new CalcError(`${columnName} 열(${unit.scale})에 ${describeDims(q.d)}를 쓸 수 없습니다.`);
    return q;
  }
  if (!sameDims(q.d, unit.d) || (q.scale && unit.difference)) {
    throw new CalcError(`${columnName} 열(${unitText(unit.factors)})에 ${q.scale ? `온도(${q.scale})` : describeDims(q.d)}를 쓸 수 없습니다.`);
  }
  return q.scale ? q : { ...q, hint: unit };
}

function isPlainNumber(node) {
  if (node.t === 'neg' || node.t === 'pos') return isPlainNumber(node.x);
  return node.t === 'num';
}

// 칸 하나. 결과: { value } 또는 { error }
function evaluateCell(text, unit, columnName, scope, warnings, isVariable) {
  const cell = classifyCell(text);
  try {
    if (cell.kind === 'blank') throw new CalcError('빈 칸입니다. 값을 쓰거나 행을 지웁니다.');
    if (cell.kind === 'bad') throw new CalcError(cell.message);
    if (cell.kind === 'text') return { value: string(cell.value), kind: 'text' };
    if (cell.kind === 'number') {
      const value = evaluate(cell.node, { scope, lane: null });
      if (unit && isPlainNumber(cell.node)) return { value: withUnit(value, unit), kind: 'number' };
      return { value: checkColumnUnit(value, unit, columnName), kind: 'number' };
    }
    const parsed = parseExpressionCached(cell.source);
    if (parsed.error) throw new CalcError(parsed.error);
    for (const warning of unitNameWarnings(parsed.node, isVariable).values()) warnings.set(warning.message, warning);
    const value = evaluate(parsed.node, { scope, lane: null });
    if (isVec(value)) throw new CalcError('칸에는 값 하나를 씁니다. 원소는 t[2]처럼 꺼냅니다.');
    if (isBool(value) || isStr(value)) {
      if (unit) throw new CalcError(`단위가 있는 열에 ${kindName(value)}를 쓸 수 없습니다.`);
      // 식 칸(= if(…))이 낸 글자도 식 칸이다. 고르지 않았을 때는 계산한 글자를 보인다.
      return { value, kind: 'text', formula: true };
    }
    return { value: checkColumnUnit(value, unit, columnName), kind: 'number', formula: true };
  } catch (error) {
    if (!(error instanceof CalcError)) throw error;
    return { error: error.message, kind: cell.kind === 'text' ? 'text' : 'number' };
  }
}

function cellShown(value, unit) {
  try {
    return { shown: present(value, unit) };
  } catch (error) {
    if (error instanceof CalcError) return { error: error.message };
    throw error;
  }
}

// 표 하나를 계산한다. table: { columns: [{ name, unit, formula }], rows: [[칸 글자…]] }
// 결과: { status: 'table', rows: n, columns: [{ name, kind, status, message, cells: [{ status, shown, message, formula }], shown }], warnings, refs }
function evaluateTable(table, index, env, definedAt) {
  const refs = [];
  const warnings = new Map();
  const scope = globalScope(env, definedAt, index, refs);
  const isVariable = (name) => env.has(name);
  // 열 이름의 µ(마이크로 기호)·Ω(옴 기호)는 계산식의 이름처럼 μ·Ω로 맞춘다(같은 이름인지도 이 꼴로 본다).
  const columns = table.columns.map((column) => ({ ...column, name: normalizeSymbols(column.name.trim()) }));
  const dataIndexes = columns.flatMap((column, at) => (column.formula === null || column.formula === undefined ? [at] : []));
  let n = table.rows.length;
  while (n > 0 && dataIndexes.every((at) => !String(table.rows[n - 1][at] ?? '').trim())) n -= 1;
  if (!dataIndexes.length) n = null;

  const vars = new Map(); // 이 표의 열(오른쪽 수식 열이 쓴다)
  const tableScope = child(scope, vars);
  // 한 표에 두 번 쓴 이름은 어느 열의 값도 쓰지 않고 그 이름을 오류로 둔다.
  const counts = new Map();
  for (const column of columns) counts.set(column.name, (counts.get(column.name) ?? 0) + 1);
  const duplicated = new Set([...counts].filter(([name, count]) => name && count > 1).map(([name]) => name));
  // 이름 칸에 = 수식이나 [단위]를 덧붙인 열(‘초 = 전체 / 10 m’)은 알아볼 수 있는 이름(‘초’)을 막는다.
  // 위의 같은 이름 값으로 판정이 나오지 않게 한다.
  const guessed = new Set(columns.flatMap((column) => {
    if (!column.name || !columnNameError(column.name)) return [];
    const name = normalizeSymbols(parseHeader(column.name).name);
    return name !== column.name && isName(name) ? [name] : [];
  }));
  for (const name of guessed) duplicated.add(name);
  for (const name of duplicated) vars.set(name, { errorColumn: true });
  const results = columns.map((column) => {
    const nameError = columnNameError(column.name)
      ?? (duplicated.has(column.name)
        ? (counts.get(column.name) > 1
          ? `‘${column.name}’ 열이 이 표에 두 번 있습니다. 한쪽 이름을 바꿉니다.`
          : `이 표의 다른 열 이름에 ‘${column.name}’가 [단위]나 = 와 함께 적혀 있습니다. 그 열 이름을 먼저 고칩니다.`)
        : null);
    let unit = null;
    let unitError = null;
    try {
      unit = parseUnitText(column.unit ?? '');
    } catch (error) {
      if (!(error instanceof CalcError)) throw error;
      unitError = `단위: ${error.message}`;
    }
    const formula = column.formula ?? null;
    const at = columns.indexOf(column);
    const unused = !column.name && !String(column.unit ?? '').trim() && !String(formula ?? '').trim()
      && table.rows.every((row) => !String(row[at] ?? '').trim());
    return { name: column.name, nameError: unused ? null : nameError, unit, unitError, formula, cells: [], unused };
  });

  const finish = (result, values) => {
    const cellError = result.cells.findIndex((cell) => cell.status === 'error');
    if (result.nameError || result.unitError || result.message) {
      result.status = 'error';
      result.message = result.nameError ?? result.unitError ?? result.message;
    } else if (cellError >= 0) {
      result.status = 'error';
      result.message = `${result.name}[${cellError + 1}]: ${result.cells[cellError].message}`;
    } else if (!values.length) {
      // 값 열이 모두 비어 행이 없다(표를 쓰는 중). 오류가 아니라 아직 계산하지 않은 상태다.
      result.status = 'pending';
      result.message = '값을 쓰면 계산합니다.';
    } else {
      result.status = 'ok';
      result.value = vector(values);
      try {
        result.shown = present(result.value, result.unit);
      } catch (error) {
        if (!(error instanceof CalcError)) throw error;
      }
    }
    if (!result.nameError && !duplicated.has(result.name)) vars.set(result.name, result.status === 'ok' ? { value: result.value } : { errorColumn: true, pending: result.status === 'pending' });
  };
  // 이 표의 열 이름은 표가 먼저 차지한다. 아직 계산하지 않은 열(자기 열, 오른쪽 수식 열)을 쓰면
  // 위의 같은 이름 값으로 넘어가지 않고 열을 옮기거나 참조를 고치라고 알린다.
  results.forEach((result) => {
    if (result.name && !result.nameError && !result.unused && !duplicated.has(result.name)) vars.set(result.name, { notYet: true });
  });
  const columnScopeFor = (self) => (name, usage) => {
    const entry = tableScope(name, usage);
    if (entry.notYet) {
      throw new CalcError(name === self
        ? `‘${self}’ 열의 수식이 자기 열을 씁니다. 위의 ‘${name}’ 값을 쓰려면 이 열의 이름을 바꿉니다.`
        : `‘${name}’ 열은 이 표에서 ‘${self}’보다 오른쪽에 있는 수식 열이라 아직 계산되지 않았습니다. ‘${self}’ 열을 ‘${name}’ 오른쪽으로 옮기거나 참조를 고칩니다.`);
    }
    if (entry.errorColumn) throw new CalcError(entry.pending ? `‘${name}’ 열에 아직 값이 없습니다.` : `‘${name}’ 열에 오류가 있어 계산할 수 없습니다.`);
    return entry;
  };

  // 값 열: 칸마다 숫자·식·글자. 식(=…)은 표 위에서 정의한 이름을 쓰되, 이 표의 열 이름과 같은 이름은 쓰지 않는다.
  const tableNames = new Set([...columns.map((column) => column.name).filter(Boolean), ...guessed]);
  const cellScope = (name, usage) => {
    if (tableNames.has(name)) {
      throw new CalcError(`이 표의 열 이름 ‘${name}’는 칸의 식에 쓸 수 없습니다. 이 표의 값으로 계산하려면 수식 열을 쓰고, 위의 ‘${name}’ 값을 쓰려면 열 이름을 바꿉니다.`);
    }
    return scope(name, usage);
  };
  for (const at of dataIndexes) {
    const result = results[at];
    result.kind = 'number';
    if (result.unused) {
      result.status = 'empty';
      continue;
    }
    const values = [];
    for (let row = 0; row < n; row += 1) {
      const outcome = evaluateCell(String(table.rows[row][at] ?? ''), result.unit, result.name || `${at + 1}번째`, cellScope, warnings, isVariable);
      if (outcome.error) {
        result.cells.push({ status: 'error', message: outcome.error, kind: outcome.kind });
        continue;
      }
      if (outcome.kind === 'text' && result.unit) {
        result.cells.push({ status: 'error', message: '단위가 있는 열에는 숫자를 씁니다. 글자를 쓰려면 열의 단위를 비웁니다.', kind: 'text' });
        continue;
      }
      const shown = cellShown(outcome.value, result.unit);
      result.cells.push(shown.error ? { status: 'error', message: shown.error } : { status: 'ok', shown: shown.shown, kind: outcome.kind, formula: Boolean(outcome.formula) });
      values.push(outcome.value);
    }
    const kinds = new Set(result.cells.filter((cell) => cell.status === 'ok').map((cell) => cell.kind));
    if (kinds.has('text') && kinds.has('number')) {
      const first = result.cells.findIndex((cell) => cell.kind === 'text');
      result.message = `숫자와 글자가 섞여 있습니다(${first + 1}행 ‘${table.rows[first][at]}’). 숫자 열이면 고치고, 글자 열이면 숫자를 "20"처럼 따옴표로 감쌉니다.`;
    }
    if (kinds.has('text') && !kinds.has('number')) result.kind = 'text';
    finish(result, values);
  }

  // 수식 열: 행마다(원소별로) 계산한다. 이 표의 열과 표 위의 이름을 쓴다.
  const formulaIndexes = columns.flatMap((column, at) => (dataIndexes.includes(at) ? [] : [at]));
  // 머리의 수식 앞에 = 를 한 번 더 써도(‘= 거리 / t’) 같은 수식으로 읽는다.
  const parsedFormulas = new Map(formulaIndexes.map((at) => [at, parseExpressionCached(results[at].formula.replace(/^\s*=(?!=)/u, ''))]));
  for (const at of formulaIndexes) {
    const parsed = parsedFormulas.get(at);
    if (parsed.node) for (const warning of unitNameWarnings(parsed.node, isVariable).values()) warnings.set(warning.message, warning);
  }
  if (n === null) {
    // 값 열이 없는 표(판정 표 등): 수식을 첫 행으로 계산하면서 처음 만난 벡터의 길이가 행 수다.
    // 벡터를 만나지 않은 열(‘기준 = 상한’)은 행마다 같은 값이므로, 오른쪽 열이 그 값을 쓰면서 행 수를 정하게 한다.
    const lane = { i: 0, n: null };
    const scalars = [];
    for (const at of formulaIndexes) {
      const parsed = parsedFormulas.get(at);
      if (!parsed.node || results[at].unused) continue;
      try {
        const value = evaluate(parsed.node, { scope: columnScopeFor(results[at].name), lane });
        const name = results[at].name;
        if (lane.n === null && !isVec(value) && vars.get(name)?.notYet) {
          vars.set(name, { value });
          scalars.push(name);
        }
      } catch (error) {
        if (!(error instanceof CalcError)) throw error;
      }
    }
    for (const name of scalars) vars.set(name, { notYet: true });
    n = lane.n ?? 1;
  }
  for (const at of formulaIndexes) {
    const result = results[at];
    result.kind = 'formula';
    if (result.unused) {
      result.status = 'empty';
      continue;
    }
    const parsed = parsedFormulas.get(at);
    const values = [];
    if (parsed.error || result.nameError || result.unitError) {
      result.message = parsed.error ? `수식: ${parsed.error}` : null;
      finish(result, values);
      continue;
    }
    for (let row = 0; row < n; row += 1) {
      try {
        const value = evaluate(parsed.node, { scope: columnScopeFor(result.name), lane: { i: row, n } });
        if (isVec(value)) throw new CalcError('행마다 값 하나가 나와야 합니다. 원소는 t[2]처럼 꺼냅니다.');
        const checked = isNumber(value) ? checkColumnUnit(value, result.unit, result.name) : value;
        if (!isNumber(value) && result.unit) throw new CalcError(`단위가 있는 열에 ${kindName(value)}가 나왔습니다.`);
        result.cells.push({ status: 'ok', shown: present(checked, result.unit), kind: isNumber(value) ? 'number' : 'text' });
        values.push(checked);
      } catch (error) {
        if (!(error instanceof CalcError)) throw error;
        result.cells.push({ status: 'error', message: error.message });
      }
    }
    finish(result, values);
  }

  // 표 아래부터 열 이름을 변수로 쓴다. 이름이 틀린 열은 등록하지 않는다.
  const tableWarnings = [...warnings.values()];
  for (const [column, result] of results.entries()) {
    if (!result.nameError || !result.name) continue;
    const name = normalizeSymbols(parseHeader(result.name).name);
    if (guessed.has(name) && (!env.has(name) || env.get(name).at !== index)) env.set(name, { error: true, at: index, column });
  }
  results.forEach((result, column) => {
    if (duplicated.has(result.name)) {
      if (!env.has(result.name) || env.get(result.name).at !== index) env.set(result.name, { error: true, at: index, column });
      return;
    }
    if (result.nameError || result.unused) return;
    const redefine = redefineWarning(env, result.name, index);
    if (redefine) tableWarnings.push({ ...redefine, column });
    const clash = unitClashNote(result.name);
    if (clash) tableWarnings.push({ ...clash, column });
    const entry = result.status === 'ok' ? { value: result.value } : result.status === 'pending' ? { pending: true } : { error: true };
    env.set(result.name, { ...entry, at: index, column });
  });
  return {
    status: 'table',
    rows: n,
    columns: results.map(({ name, kind, status, message, cells, shown, formula, unit, value }) => ({
      name, kind, status, message: message ?? null, cells, shown: shown ?? null, formula, unitFactors: unit?.factors ?? null, value: value ?? null,
    })),
    errors: results.filter((result) => result.status === 'error').length,
    warnings: tableWarnings,
    refs,
  };
}

// 계산서를 계산한다. items는 계산식 줄(글자)과 계산 표({ kind: 'table', columns, rows })의 목록이다.
// 결과는 줄마다
//   { status: 'empty' } | { status: 'ok', parsed, shown, warnings, refs } | { status: 'error', parsed, message, warnings, refs }
//   | 표: { status: 'table', columns, rows, errors, warnings, refs }
// 읽지 못한 표: 계산하지 않고, 알아본 열 이름은 오류로 둔다(앞선 같은 이름의 값을 아래에서 쓰지 않는다).
function brokenTable(item, index, env) {
  for (const name of item.names) env.set(name, { error: true, at: index });
  return { status: 'table', broken: item.broken, columns: [], rows: 0, errors: 1, warnings: [], refs: [] };
}

export function evaluateSheet(items) {
  const parsed = items.map((item) => (typeof item === 'string' ? parseCached(item) : item));
  const definedAt = new Map();
  parsed.forEach((item, index) => {
    const names = item.kind === 'table'
      ? (item.broken ? item.names : item.columns.map((column) => normalizeSymbols(column.name.trim())).filter(Boolean))
      : item.name ? [item.name] : [];
    for (const name of names) if (!definedAt.has(name)) definedAt.set(name, index);
  });
  const env = new Map();
  return parsed.map((item, index) => (item.kind === 'table'
    ? (item.broken ? brokenTable(item, index, env) : evaluateTable(item, index, env, definedAt))
    : evaluateLine(item, index, env, definedAt)));
}
