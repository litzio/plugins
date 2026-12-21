// Mathcad Prime의 math XML(math50 이름공간)을 리츠매스 계산식 글자로 옮긴다.
// 옮기지 못한 조각은 값으로 바꾸지 않고 ⟪…⟫ 자리 표시로 남긴다(그 줄은 계산 오류가 되고 아래로 번진다).
// 접두어와 이름공간은 로컬 이름으로만 보며, 화면 표시 설정(resultFormat·formattingOverride 등)은 계산에 쓰지 않는다.

import { quoteString, isName, RESERVED, CONSTANTS, FUNCTIONS } from '../calc/parse.mjs';
import { lookupUnit, normalizeSymbols } from '../calc/units.mjs';
import { attr, elements, textContent } from './xml.mjs';

// 계산과 무관한 표시 설정 요소
const DISPLAY = new Set(['resultFormat', 'formattingOverride', 'provenance', 'comment', 'annotation', 'displayFormat']);

// Mathcad 단위 이름 → 리츠매스 단위 이름(같은 뜻일 때만)
const UNIT_ALIASES = new Map([
  ['degC', '°C'], ['degF', '°F'], ['℃', '°C'], ['℉', '°F'], ['ΔdegC', 'Δ°C'], ['ΔdegF', 'Δ°F'],
  ['hr', 'h'], ['day', 'd'], ['tonne', 't'], ['liter', 'L'], ['litre', 'L'], ['l', 'L'], ['ohm', 'Ω'], ['deg', '°'],
  ['sec', 's'],
  // Mathcad의 gm은 그램이다(Mathcad의 g는 중력 가속도라 아래 MathConverter.id에서 따로 본다).
  ['gm', 'g'],
]);

// 단위 이름을 리츠매스가 아는 단위로. 모르면 null
export function engineUnit(name) {
  const text = normalizeSymbols(String(name ?? '').trim());
  if (!text) return null;
  const alias = UNIT_ALIASES.get(text) ?? text;
  const unit = lookupUnit(alias);
  return unit ? { symbol: alias, unit } : null;
}

// ── 이름

const SUBSCRIPT_HINT = /subscript/iu;

// id 요소의 이름: 본문과 아래첨자. XAML Span 아래 글자와 Subscript, subscript 속성을 본다.
export function idParts(node) {
  let main = '';
  let sub = '';
  const subAttr = attr(node, 'subscript');
  const walk = (item, inSub) => {
    if (typeof item === 'string') {
      if (inSub) sub += item;
      else main += item;
      return;
    }
    const marksSub = item.local === 'Subscript' || Object.values(item.attrs).some((value) => SUBSCRIPT_HINT.test(value));
    for (const childNode of item.children) walk(childNode, inSub || marksSub);
  };
  for (const item of node.children) walk(item, false);
  if (subAttr !== undefined && subAttr !== '') sub += subAttr;
  return { main: main.trim(), sub: sub.trim() };
}

// 원래 이름의 열쇠. 실제 아래첨자는 \u0001로 나눠, 밑줄을 글자로 쓴 이름(road_A)과 아래첨자 이름(road + A)을 가른다.
export const SUBSCRIPT_MARK = '\u0001';

export function sourceName(node) {
  const { main, sub } = idParts(node);
  return sub ? `${main}${SUBSCRIPT_MARK}${sub}` : main;
}

// 사람에게 보일 원래 이름
export function displayName(source) {
  return String(source).replace(SUBSCRIPT_MARK, '_');
}

const PRIME = /['’′]/gu;

// Mathcad 이름을 리츠매스 이름 규칙에 맞춘다. 글자를 합치지 않고 1:1로 바꾸며, 바꿀 수 없으면 null.
function sanitize(source) {
  const split = source.includes(SUBSCRIPT_MARK) ? source.indexOf(SUBSCRIPT_MARK) : source.indexOf('_');
  let main = split >= 0 ? source.slice(0, split) : source;
  let sub = split >= 0 ? source.slice(split + 1) : null;
  main = normalizeSymbols(main).replace(PRIME, 'ʹ').replace(/\./gu, 'ˑ').replace(/\s/gu, 'ˍ');
  if (sub !== null) {
    sub = normalizeSymbols(sub).replace(PRIME, 'ʹ').replace(/\s/gu, 'ˍ');
    // 아래첨자의 점은 글자 사이에서만 쓴다(R_1.2). 앞뒤나 겹친 점은 ˑ로 바꾼다.
    sub = sub.replace(/\.(?=\.|$)/gu, 'ˑ').replace(/^\./u, 'ˑ');
  }
  const name = sub === null ? main : `${main}_${sub}`;
  if (!isName(name)) return null;
  return name;
}

const KEYWORDS = new Set(['and', 'or', 'not']);

// 원래 이름 → 리츠매스 이름. 서로 다른 이름이 같은 이름이 되면 합치지 않고 뒤의 것을 옮기지 못한 이름으로 둔다.
export class NameMap {
  constructor() {
    this.forward = new Map();
    this.taken = new Map();
  }

  get(source) {
    if (this.forward.has(source)) return this.forward.get(source);
    let name = sanitize(source);
    if (name && (KEYWORDS.has(name) || RESERVED.has(name) || CONSTANTS.has(name))) name = `${name}_`;
    let reason = `이름 ‘${displayName(source)}’를 리츠매스 이름으로 옮길 수 없습니다`;
    if (name && this.taken.has(name) && this.taken.get(name) !== source) {
      const other = this.taken.get(name);
      const kind = (key) => (key.includes(SUBSCRIPT_MARK) ? '아래첨자' : key.includes('_') ? '밑줄' : '이름');
      reason = `이름 ‘${displayName(source)}’(${kind(source)})가 다른 이름 ‘${displayName(other)}’(${kind(other)})와 리츠매스에서 같은 이름 ${name}이 되어 옮기지 않았습니다`;
      name = null;
    }
    const entry = name ? { name } : { name: null, reason };
    if (name) this.taken.set(name, source);
    this.forward.set(source, entry);
    return entry;
  }

  // 이미 쓰는 이름인지(가져오기가 새 이름을 지을 때)
  has(name) {
    return this.taken.has(name);
  }

  reserve(name) {
    let candidate = name;
    for (let count = 2; this.taken.has(candidate); count += 1) candidate = `${name}${count}`;
    this.taken.set(candidate, `#${candidate}`);
    return candidate;
  }
}

// ── 식 나무(리츠매스 문법 쪽)
// { t: 'num', text } | { t: 'qty', num, factors } | { t: 'unit', factors } | { t: 'name', name } | { t: 'str', v }
// | { t: 'bin', op, a, b } | { t: 'neg', x } | { t: 'cmp', op, a, b } | { t: 'logic', op, a, b } | { t: 'not', x }
// | { t: 'call', fn, args } | { t: 'vec', items } | { t: 'index', x, i } | { t: 'pct', x } | { t: 'block', defs, x }
// | { t: 'bad', why }

const bad = (why) => ({ t: 'bad', why });
const OPS = { plus: '+', minus: '-', mult: '*', div: '/', pow: '^' };
const COMPARE = { equal: '==', lessThan: '<', greaterThan: '>', lessOrEqual: '<=', greaterOrEqual: '>=', notEqual: '!=' };
const LOGIC = { and: 'and', or: 'or' };

// 내장 함수 이름(Mathcad) → 리츠매스 식 만들기
const BUILTINS = {
  ln: (args) => (args.length === 1 ? { t: 'call', fn: 'ln', args } : null),
  sqrt: (args) => (args.length === 1 ? { t: 'call', fn: 'sqrt', args } : null),
  abs: (args) => (args.length === 1 ? { t: 'call', fn: 'abs', args } : null),
  if: (args) => (args.length >= 3 && args.length % 2 === 1 ? { t: 'call', fn: 'if', args } : null),
  length: (args) => (args.length === 1 ? { t: 'call', fn: 'length', args } : null),
  rows: (args) => (args.length === 1 ? { t: 'call', fn: 'length', args } : null),
  max: (args) => (args.length ? { t: 'call', fn: 'max', args } : null),
  min: (args) => (args.length ? { t: 'call', fn: 'min', args } : null),
  log: (args) => (args.length === 1 ? { t: 'bin', op: '/', a: { t: 'call', fn: 'ln', args }, b: { t: 'call', fn: 'ln', args: [{ t: 'num', text: '10' }] } } : null),
  exp: (args) => (args.length === 1 ? { t: 'bin', op: '^', a: { t: 'num', text: String(Math.E) }, b: args[0] } : null),
};

export const isPlaceholder = (node) => !node || node.local === 'placeholder';

function mathElements(node) {
  return elements(node).filter((item) => !DISPLAY.has(item.local));
}

// 온도 단위(°C·°F)면 엔진의 눈금 정보, 아니면 null
const engineScale = (symbol) => lookupUnit(symbol)?.scale ?? null;

// 단위 없는 식 x를 온도로: 0 °C + x * 1 Δ°C(괄호는 emit이 필요할 때만 넣는다)
export function temperatureOf(value, symbol) {
  return {
    t: 'bin', op: '+',
    a: { t: 'qty', num: { t: 'num', text: '0' }, factors: [{ symbol, exp: 1 }] },
    b: { t: 'bin', op: '*', a: value, b: { t: 'qty', num: { t: 'num', text: '1' }, factors: [{ symbol: `Δ${symbol}`, exp: 1 }] } },
  };
}

// 순수 단위 식(단위 이름의 곱·나눗셈·정수 거듭제곱)이면 인수 목록을 돌려준다.
function unitFactors(expr) {
  if (expr.t === 'unit') return expr.factors;
  return null;
}

function combine(a, b, sign) {
  const factors = a.map((factor) => ({ ...factor }));
  for (const factor of b) {
    const same = factors.find((item) => item.symbol === factor.symbol);
    if (same) same.exp += sign * factor.exp;
    else factors.push({ ...factor, exp: sign * factor.exp });
  }
  return factors.filter((factor) => factor.exp !== 0);
}

function literalNumber(expr) {
  if (expr.t === 'num') return Number(expr.text);
  if (expr.t === 'neg' && expr.x.t === 'num') return -Number(expr.x.text);
  return null;
}

// 수식 문맥: names(NameMap), isUserUnit(이름 → 앞서 정의한 값인지), isDefined(원래 이름이 정의되었는지), origin(배열 시작 위치)
export class MathConverter {
  // origin이 null이면 가져올 때 시작 번호를 정할 수 없어 계산서의 ORIGIN으로 원소 번호를 바꾼다.
  // gravity: 작업지가 정의하지 않은 Mathcad 단위 g(중력 가속도)를 맨 앞의 g 정의로 쓸 수 있는가
  constructor({ names, origin = 0, isDefined = () => false, isFunction = () => false, gravity = false }) {
    this.names = names;
    this.origin = origin;
    this.gravity = gravity;
    this.isDefined = isDefined;
    this.isFunction = isFunction;
    this.issues = [];
    this.bound = [];
  }

  issue(why) {
    this.issues.push(why);
    return bad(why);
  }

  nameOf(source) {
    const entry = this.names.get(source);
    if (!entry.name) return this.issue(entry.reason);
    return { t: 'name', name: entry.name, source };
  }

  isBound(source) {
    return this.bound.some((set) => set.has(source));
  }

  // 비교(참/거짓)로 정의한 지역 이름인가. 안쪽 정의가 먼저다.
  isTruth(source) {
    for (let at = this.bound.length - 1; at >= 0; at -= 1) {
      const scope = this.bound[at];
      if (scope.has(source)) return scope instanceof Map && scope.get(source) === true;
    }
    return false;
  }

  // Mathcad의 참/거짓은 1/0이다. 비교로 정의한 지역 이름 f를 1·0과 견주면(f = 1, f ≠ 0 …) f나 not f로 옮긴다.
  // 그 밖의 0·1 비교(보통 수식)는 바꾸지 않는다.
  truthTest(op, rest) {
    if ((op !== 'equal' && op !== 'notEqual') || rest.length !== 2) return null;
    const [x, y] = rest[0].local === 'id' ? rest : [rest[1], rest[0]];
    if (x.local !== 'id' || y.local !== 'real') return null;
    const text = textContent(y).trim();
    if (text !== '0' && text !== '1') return null;
    const source = sourceName(x);
    if (!this.isTruth(source)) return null;
    const name = this.nameOf(source);
    if (name.t === 'bad') return name;
    return (text === '1') === (op === 'equal') ? name : { t: 'not', x: name };
  }

  // id: labels로 단위와 이름을 가른다. 라벨이 없거나 *이면 정의된 이름이 먼저이고, 아니면 단위로 읽는다.
  id(node) {
    const source = sourceName(node);
    if (!source) return this.issue('이름이 비어 있는 식');
    const shown = displayName(source);
    const labels = String(attr(node, 'labels') ?? '').toUpperCase();
    const asUnit = () => {
      // Mathcad의 단위 g는 중력 가속도다(그램은 gm). 작업지가 g를 따로 정의했으면 어느 뜻인지 단정하지 않는다.
      if (source === 'g') return this.gravity ? this.nameOf('g') : this.issue('단위 g(Mathcad의 중력 가속도)와 작업지에서 정의한 g가 겹침');
      const unit = engineUnit(source);
      if (unit) return { t: 'unit', factors: [{ symbol: unit.symbol, exp: 1 }] };
      // 앞서 값으로 정의한 사용자 단위는 그 값을 곱한다.
      if (this.isDefined(source)) return { ...this.nameOf(source), userUnit: true };
      return this.issue(`단위 ${shown}`);
    };
    if (labels.includes('UNIT')) return asUnit();
    if (labels.includes('VARIABLE') || labels.includes('FUNCTION')) return this.variable(source);
    if (this.isBound(source) || this.isDefined(source)) return this.variable(source);
    if (engineUnit(source)) return asUnit();
    return this.variable(source);
  }

  variable(source) {
    if ((source === 'π' || source === 'pi') && !this.isDefined(source) && !this.isBound(source)) return { t: 'name', name: 'π', source };
    return this.nameOf(source);
  }

  convert(node) {
    if (!node) return this.issue('빈 식');
    switch (node.local) {
      case 'real': {
        const text = textContent(node).trim();
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text) || !Number.isFinite(Number(text))) return this.issue(`수 ${text.slice(0, 20)}`);
        if (text.startsWith('-')) return { t: 'neg', x: { t: 'num', text: text.slice(1) } };
        return { t: 'num', text: text.replace(/^\+/u, '') };
      }
      case 'str':
        return { t: 'str', v: textContent(node) };
      case 'id':
        return this.id(node);
      case 'parens': {
        const inner = mathElements(node);
        if (inner.length !== 1) return this.issue('괄호 안의 식');
        const value = this.convert(inner[0]);
        return value.t === 'unit' ? value : { t: 'paren', x: value };
      }
      case 'placeholder':
        return this.issue('비어 있는 자리');
      case 'matrix':
        return this.matrix(node);
      case 'apply':
        return this.apply(node);
      case 'indexer':
        return this.indexer(mathElements(node));
      case 'program':
        return this.program(node);
      case 'if':
      case 'ifThen':
        return this.conditional(node);
      case 'sequence':
        return this.issue('괄호 없이 나열한 값');
      case 'eval':
      case 'define':
        return this.issue('식 안의 정의나 결과 보기');
      default:
        return this.issue(`${node.local} 식`);
    }
  }

  matrix(node) {
    const rows = Number(attr(node, 'rows'));
    const cols = Number(attr(node, 'cols'));
    const items = mathElements(node);
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || items.length !== rows * cols) return this.issue('행렬의 크기');
    if (cols !== 1) return this.issue(`${rows}×${cols} 행렬(리츠매스는 열벡터만 씁니다)`);
    return { t: 'vec', items: items.map((item) => this.convert(item)) };
  }

  matrixCells(node) {
    const rows = Number(attr(node, 'rows'));
    const cols = Number(attr(node, 'cols'));
    const items = mathElements(node);
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || items.length !== rows * cols) return null;
    return { rows, cols, items };
  }

  indexer(parts) {
    if (parts.length !== 2) return this.issue(parts.length > 2 ? '두 개 이상의 원소 번호' : '원소 번호');
    const base = this.convert(parts[0]);
    const indexParts = parts[1].local === 'sequence' ? mathElements(parts[1]) : [parts[1]];
    if (indexParts.length !== 1) return this.issue('행렬 원소(행·열 번호)');
    const index = this.convert(indexParts[0]);
    const literal = literalNumber(index);
    if (this.origin === null) {
      // 원래 번호 - ORIGIN + 1. ORIGIN을 계산할 수 없으면 이 원소 번호가 오류가 된다(이전 번호를 쓰지 않는다).
      const origin = this.nameOf('ORIGIN');
      if (origin.t === 'bad') return origin;
      return { t: 'index', x: base, i: { t: 'bin', op: '+', a: { t: 'bin', op: '-', a: index, b: origin }, b: { t: 'num', text: '1' } } };
    }
    const shift = 1 - this.origin;
    let position;
    if (literal !== null && Number.isInteger(literal)) position = { t: 'num', text: String(literal + shift) };
    else if (shift === 0) position = index;
    else position = { t: 'bin', op: shift > 0 ? '+' : '-', a: index, b: { t: 'num', text: String(Math.abs(shift)) } };
    return { t: 'index', x: base, i: position };
  }

  args(rest) {
    if (rest.length === 1 && rest[0].local === 'sequence') return mathElements(rest[0]).map((item) => this.convert(item));
    return rest.map((item) => this.convert(item));
  }

  apply(node) {
    const [head, ...rest] = mathElements(node);
    if (!head) return this.issue('빈 계산');
    const op = head.local;
    if (op === 'id') return this.call(head, rest);
    if (OPS[op]) return this.arithmetic(OPS[op], rest);
    if (COMPARE[op]) return this.truthTest(op, rest) ?? this.binaryOf(rest, (a, b) => ({ t: 'cmp', op: COMPARE[op], a, b }), op);
    if (LOGIC[op]) return this.binaryOf(rest, (a, b) => ({ t: 'logic', op: LOGIC[op], a, b }), op);
    switch (op) {
      case 'neg':
        return rest.length === 1 ? { t: 'neg', x: this.convert(rest[0]) } : this.issue('부호');
      case 'not':
        return rest.length === 1 ? { t: 'not', x: this.convert(rest[0]) } : this.issue('not');
      case 'scale':
        return this.scale(rest);
      case 'nthRoot':
        return this.root(rest);
      case 'sqrt':
        return rest.length === 1 ? { t: 'call', fn: 'sqrt', args: [this.convert(rest[0])] } : this.issue('제곱근');
      case 'absval':
        return rest.length === 1 ? { t: 'call', fn: 'abs', args: [this.convert(rest[0])] } : this.issue('절댓값');
      case 'ln':
        return rest.length === 1 ? { t: 'call', fn: 'ln', args: [this.convert(rest[0])] } : this.issue('ln');
      case 'percent':
        return rest.length === 1 ? { t: 'pct', x: this.convert(rest[0]) } : this.issue('%');
      case 'vectorize':
        return rest.length === 1 ? { t: 'call', fn: 'vec', args: [this.convert(rest[0])] } : this.issue('원소별 계산');
      case 'indexer':
        return this.indexer(rest);
      default:
        return this.issue(`${op} 연산`);
    }
  }

  binaryOf(rest, make, op) {
    if (rest.length !== 2) return this.issue(`${op} 연산의 피연산자`);
    return make(this.convert(rest[0]), this.convert(rest[1]));
  }

  call(head, rest) {
    const source = sourceName(head);
    const args = this.args(rest);
    if (!args.length) return this.issue(`${displayName(source)}( )의 인수`);
    const userDefined = this.isDefined(source) || this.isBound(source);
    if (!userDefined && BUILTINS[source]) return BUILTINS[source](args) ?? this.issue(`${source}( )의 인수`);
    if (!userDefined && !this.isFunction(source)) return this.issue(`함수 ${displayName(source)}`);
    const name = this.nameOf(source);
    if (name.t === 'bad') return name;
    if (FUNCTIONS.has(name.name)) return this.issue(`함수 이름 ${displayName(source)}`);
    return { t: 'call', fn: name.name, args };
  }

  arithmetic(op, rest) {
    if (op === '-' && rest.length === 1) return { t: 'neg', x: this.convert(rest[0]) };
    if (rest.length < 2) return this.issue(`${op} 연산의 피연산자`);
    let value = this.convert(rest[0]);
    for (const item of rest.slice(1)) value = this.combineArithmetic(op, value, this.convert(item));
    return value;
  }

  // 단위끼리의 곱·나눗셈·거듭제곱은 단위 묶음으로 접고, 수에 붙은 단위는 숫자 뒤 단위로 쓴다.
  combineArithmetic(op, a, b) {
    const ua = unitFactors(a);
    const ub = unitFactors(b);
    if (op === '^') {
      const exponent = literalNumber(b);
      if (ua && exponent !== null) return { t: 'unit', factors: ua.map((factor) => ({ ...factor, exp: factor.exp * exponent })) };
      if (a.t === 'qty' && exponent !== null) return { t: 'bin', op: '^', a: { t: 'paren', x: a }, b };
      return { t: 'bin', op: '^', a, b };
    }
    if (op === '*' || op === '/') {
      const sign = op === '*' ? 1 : -1;
      if (ua && ub) return { t: 'unit', factors: combine(ua, ub, sign) };
      if (ub) return this.withUnit(a, ub, sign);
      if (ua && op === '*') return this.withUnit(b, ua, 1);
    }
    return { t: 'bin', op, a, b };
  }

  withUnit(value, factors, sign) {
    const scaled = factors.map((factor) => ({ ...factor, exp: factor.exp * sign }));
    if (value.t === 'num') return { t: 'qty', num: value, factors: combine([], scaled, 1) };
    if (value.t === 'neg' && value.x.t === 'num') return { t: 'neg', x: { t: 'qty', num: value.x, factors: combine([], scaled, 1) } };
    if (value.t === 'qty') return { t: 'qty', num: value.num, factors: combine(value.factors, scaled, 1) };
    if (value.t === 'vec' && value.items.every((item) => item.t === 'num' || (item.t === 'neg' && item.x.t === 'num'))) {
      return { t: 'vecqty', vec: value, factors: combine([], scaled, 1) };
    }
    if (value.t === 'vecqty') return { t: 'vecqty', vec: value.vec, factors: combine(value.factors, scaled, 1) };
    // °C·°F는 배율 단위가 아니라 식 * 1 °C로 옮기면 뜻이 바뀐다. 명시적인 곱에서 원본 뜻을 정할 수 없으니 남긴다(scale은 위에서 온도로 옮긴다).
    if (factors.some((factor) => engineScale(factor.symbol))) return this.issue('숫자가 아닌 식에 곱한 온도 단위(°C·°F)');
    return { t: 'bin', op: sign > 0 ? '*' : '/', a: value, b: { t: 'qty', num: { t: 'num', text: '1' }, factors: combine([], factors, 1) } };
  }

  // scale(값, 단위): 단위 자리가 비어 있으면 단위 없는 값이다(오류가 아니다). 값 자리가 비면 피연산자 누락이다.
  scale(rest) {
    if (rest.length !== 2) return this.issue('단위 붙이기');
    if (isPlaceholder(rest[0])) return this.issue('단위 앞의 값');
    const value = this.convert(rest[0]);
    if (isPlaceholder(rest[1])) return value;
    const unit = this.convert(rest[1]);
    const factors = unitFactors(unit);
    if (factors) {
      // °C·°F는 배율이 아니다. 단위 없는 식에 붙이면 0 °C + 식 * 1 Δ°C로 옮긴다(숫자 하나는 그대로 7 °C).
      const temperature = factors.find((factor) => engineScale(factor.symbol));
      if (temperature) {
        const literal = value.t === 'num' || (value.t === 'neg' && value.x.t === 'num')
          || (value.t === 'vec' && value.items.every((item) => item.t === 'num' || (item.t === 'neg' && item.x.t === 'num')));
        if (literal && factors.length === 1 && temperature.exp === 1) return this.withUnit(value, factors, 1);
        if (factors.length !== 1 || temperature.exp !== 1 || value.t === 'qty' || value.t === 'vecqty') return this.issue(`온도 단위(${temperature.symbol})를 붙인 식`);
        return temperatureOf(value, temperature.symbol);
      }
      return this.withUnit(value, factors, 1);
    }
    if (unit.t === 'bad') return unit;
    return { t: 'bin', op: '*', a: value, b: unit };
  }

  // nthRoot(차수, 값): 차수 자리가 비어 있으면 제곱근
  root(rest) {
    if (rest.length !== 2) return this.issue('거듭제곱근');
    const radicand = this.convert(rest[1]);
    if (isPlaceholder(rest[0])) return { t: 'call', fn: 'sqrt', args: [radicand] };
    const degree = this.convert(rest[0]);
    if (literalNumber(degree) === 2) return { t: 'call', fn: 'sqrt', args: [radicand] };
    return { t: 'bin', op: '^', a: radicand, b: { t: 'paren', x: { t: 'bin', op: '/', a: { t: 'num', text: '1' }, b: degree } } };
  }

  // program: 지역 정의(localDefine)를 차례로 두고 마지막 식이 결과다. 조건(if/test/then/else)은 if( )로 옮긴다.
  program(node) {
    const statements = mathElements(node);
    if (!statements.length) return this.issue('빈 프로그램');
    const defs = [];
    const locals = new Map(); // 지역 이름 → 비교(참/거짓)로 정의했는가
    this.bound.push(locals);
    try {
      for (let at = 0; at < statements.length; at += 1) {
        const statement = statements[at];
        const last = at === statements.length - 1;
        if (statement.local === 'localDefine') {
          if (last) return this.issue('프로그램이 지역 정의로 끝남');
          const [lhs, rhs] = mathElements(statement);
          if (lhs?.local !== 'id' || !rhs) return this.issue('지역 정의');
          const expr = this.convert(rhs);
          const source = sourceName(lhs);
          locals.set(source, expr.t === 'cmp' || expr.t === 'logic' || expr.t === 'not');
          const name = this.nameOf(source);
          if (name.t === 'bad') return name;
          defs.push({ name: name.name, expr });
          continue;
        }
        if (!last && (statement.local === 'ifThen' || statement.local === 'if')) {
          // 두 갈래가 같은 지역 이름 하나에 대입하고 바로 그 이름을 돌려주면 ‘이름 := if(…)’로 접는다.
          const assigned = this.branchAssignment(statement);
          if (assigned) {
            const following = statements[at + 1];
            const returns = at === statements.length - 2 && following.local === 'id' ? sourceName(following) : null;
            if (assigned.mismatch) return this.issue('두 갈래가 서로 다른 이름에 대입하는 조건');
            if (returns !== assigned.target) return this.issue('조건에서 대입한 이름과 돌려주는 값이 다른 프로그램');
            // 조건과 두 값은 다시 대입하기 전의 이름(예: 비교로 정한 f)을 본다. 대입은 그 뒤다.
            const expr = { t: 'call', fn: 'if', args: [this.branch(assigned.test), this.convert(assigned.then), this.convert(assigned.otherwise)] };
            locals.set(assigned.target, false);
            const name = this.nameOf(assigned.target);
            if (name.t === 'bad') return name;
            defs.push({ name: name.name, expr });
            return { t: 'block', defs, x: { t: 'name', name: name.name, source: assigned.target } };
          }
        }
        if (!last) {
          // 조건 뒤에 그 밖(otherwise)이 이어지면 하나의 조건식이다.
          if ((statement.local === 'ifThen' || statement.local === 'if') && statements.slice(at + 1).every((item) => item.local === 'ifThen' || item.local === 'if' || item.local === 'otherwise')) {
            const value = this.conditionChain(statements.slice(at));
            return defs.length ? { t: 'block', defs, x: value } : value;
          }
          return this.issue(`프로그램 중간의 ${statement.local}`);
        }
        const value = this.statement(statement);
        return defs.length ? { t: 'block', defs, x: value } : value;
      }
      return this.issue('프로그램');
    } finally {
      this.bound.pop();
    }
  }

  // if의 then·else가 각각 지역 대입 하나(또는 그것 하나짜리 program)이면 { target, test, then, otherwise } (값 쪽은 XML 요소).
  // 두 갈래의 대상이 다르면 { mismatch: true }, 대입 꼴이 아니면 null
  branchAssignment(node) {
    const parts = mathElements(node);
    const test = parts.find((item) => item.local === 'test');
    const then = parts.find((item) => item.local === 'then');
    const otherwise = parts.find((item) => item.local === 'else' || item.local === 'otherwise');
    if (!test || !then || !otherwise) return null;
    const single = (branchNode) => {
      let inner = mathElements(branchNode);
      if (inner.length === 1 && inner[0].local === 'program') inner = mathElements(inner[0]);
      if (inner.length !== 1 || inner[0].local !== 'localDefine') return null;
      const [lhs, rhs] = mathElements(inner[0]);
      return lhs?.local === 'id' && rhs ? { target: sourceName(lhs), value: rhs } : null;
    };
    const a = single(then);
    const b = single(otherwise);
    if (!a || !b) return null;
    if (a.target !== b.target) return { mismatch: true };
    return { target: a.target, test, then: a.value, otherwise: b.value };
  }

  statement(node) {
    if (node.local === 'ifThen' || node.local === 'if') return this.conditional(node);
    if (node.local === 'otherwise' || node.local === 'return') {
      const inner = mathElements(node);
      return inner.length === 1 ? this.convert(inner[0]) : this.issue(node.local);
    }
    return this.convert(node);
  }

  branch(node) {
    if (!node) return this.issue('조건의 갈래');
    const inner = mathElements(node);
    if (inner.length !== 1) return this.issue('조건의 갈래');
    return this.convert(inner[0]);
  }

  // <if><test/><then/><else/></if>. then/else 안이 한 식짜리 program이어도 된다.
  conditional(node) {
    const parts = mathElements(node);
    const test = parts.find((item) => item.local === 'test');
    const then = parts.find((item) => item.local === 'then');
    const otherwise = parts.find((item) => item.local === 'else' || item.local === 'otherwise');
    if (!test || !then) return this.issue('조건식');
    if (!otherwise) return this.issue('그 밖의 갈래가 없는 조건');
    return { t: 'call', fn: 'if', args: [this.branch(test), this.branch(then), this.branch(otherwise)] };
  }

  conditionChain(statements) {
    const args = [];
    for (const statement of statements) {
      if (statement.local === 'otherwise') {
        const inner = mathElements(statement);
        if (inner.length !== 1) return this.issue('그 밖의 갈래');
        args.push(this.convert(inner[0]));
        return { t: 'call', fn: 'if', args };
      }
      const parts = mathElements(statement);
      const test = parts.find((item) => item.local === 'test');
      const then = parts.find((item) => item.local === 'then');
      const otherwise = parts.find((item) => item.local === 'else');
      if (!test || !then) return this.issue('조건식');
      args.push(this.branch(test), this.branch(then));
      if (otherwise) {
        args.push(this.branch(otherwise));
        return { t: 'call', fn: 'if', args };
      }
    }
    return this.issue('그 밖의 갈래가 없는 조건');
  }

  // unitOverride 안의 단위. 비어 있으면 null(오류 아님). 리츠매스 단위로 나타낼 수 없으면 { unsupported }
  unitOverride(node) {
    const inner = mathElements(node);
    if (!inner.length || inner.every(isPlaceholder)) return null;
    if (inner.length !== 1) return { unsupported: '표시 단위' };
    const before = this.issues.length;
    const value = this.convert(inner[0]);
    const factors = unitFactors(value);
    if (factors && this.issues.length === before) return { factors };
    this.issues.length = before;
    return { unsupported: `표시 단위 ${textContent(inner[0]).trim().slice(0, 30)}` };
  }
}

// ── 글자로 쓰기

const PREC = { or: 1, and: 2, not: 3, cmp: 4, add: 5, mul: 6, neg: 7, pow: 8, post: 9, atom: 10 };
const BIN_PREC = { '+': PREC.add, '-': PREC.add, '*': PREC.mul, '/': PREC.mul, '^': PREC.pow };

export function unitText(factors) {
  const positive = factors.filter((factor) => factor.exp > 0);
  const negative = factors.filter((factor) => factor.exp < 0);
  const power = (factor, exp) => (exp === 1 ? factor.symbol : `${factor.symbol}^${exp}`);
  const parts = positive.map((factor, at) => (at ? '*' : '') + power(factor, factor.exp));
  negative.forEach((factor, at) => {
    if (!parts.length && at === 0) parts.push(power(factor, factor.exp));
    else parts.push(`/${power(factor, -factor.exp)}`);
  });
  return parts.join('');
}

function precedence(expr) {
  switch (expr.t) {
    case 'logic': return expr.op === 'or' ? PREC.or : PREC.and;
    case 'not': return PREC.not;
    case 'cmp': return PREC.cmp;
    case 'bin': return BIN_PREC[expr.op];
    case 'neg': return PREC.neg;
    case 'qty':
    case 'vecqty':
    case 'pct': return PREC.post;
    default: return PREC.atom;
  }
}

const sanitizeMarker = (text) => String(text).replace(/[⟪⟫"“”\r\n]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 80);

// 곱셈의 왼쪽에 둘 식(필요할 때만 괄호)
export const emitFactor = (expr) => emit(expr, PREC.mul);

export function emit(expr, min = 0) {
  const text = emitBare(expr);
  return precedence(expr) < min ? `(${text})` : text;
}

function emitBare(expr) {
  switch (expr.t) {
    case 'num': return expr.text;
    case 'qty': return `${expr.num.text} ${unitText(expr.factors)}`;
    case 'vecqty': return `[${expr.vec.items.map((item) => emit(item)).join(', ')}] ${unitText(expr.factors)}`;
    case 'unit': return `1 ${unitText(expr.factors)}`;
    case 'name': return expr.name;
    case 'str': return quoteString(expr.v);
    case 'paren': return `(${emit(expr.x)})`;
    case 'bin': {
      const prec = BIN_PREC[expr.op];
      // 거듭제곱은 오른쪽으로 묶이고, 빼기·나누기는 왼쪽으로 묶인다.
      const left = expr.op === '^' ? emit(expr.a, prec + 1) : emit(expr.a, prec);
      const right = expr.op === '^' ? emit(expr.b, PREC.neg) : emit(expr.b, prec + 1);
      return `${left} ${expr.op} ${right}`;
    }
    case 'neg': return `-${emit(expr.x, PREC.neg)}`;
    case 'cmp': return `${emit(expr.a, PREC.cmp + 1)} ${expr.op} ${emit(expr.b, PREC.cmp + 1)}`;
    case 'logic': return `${emit(expr.a, precedence(expr))} ${expr.op} ${emit(expr.b, precedence(expr) + 1)}`;
    case 'not': return `not ${emit(expr.x, PREC.not)}`;
    case 'call': return `${expr.fn}(${expr.args.map((arg) => emit(arg)).join(', ')})`;
    case 'vec': return `[${expr.items.map((item) => emit(item)).join(', ')}]`;
    case 'index': return `${emit(expr.x, PREC.atom)}[${emit(expr.i)}]`;
    case 'pct': return `${emit(expr.x, PREC.atom)}%`;
    case 'block': return `(${expr.defs.map((def) => `${def.name} := ${emit(def.expr)}; `).join('')}${emit(expr.x)})`;
    case 'bad': return `⟪${sanitizeMarker(expr.why)}⟫`;
    default: return '⟪식⟫';
  }
}

export function hasBad(expr) {
  if (!expr || typeof expr !== 'object') return false;
  if (expr.t === 'bad') return true;
  return Object.values(expr).some((value) => (Array.isArray(value) ? value.some(hasBad) : value && typeof value === 'object' && hasBad(value)));
}
