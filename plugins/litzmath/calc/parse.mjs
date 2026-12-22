// 계산식 한 줄을 읽는다. 문자열을 실행하지 않고 정해진 문법만 받는다.
//
//   이름 := 식                 정의
//   이름 := 식 = ? 단위         정의와 값
//   f(x, y) := 식              함수 정의
//   식 = ? 단위                값 보기 (단위는 생략할 수 있다. `식 =`과 `식`도 값 보기)
//
// 숫자(또는 벡터의 `]`) 바로 뒤의 이름은 단위다(12.6 km, [20, 24] s). 그 밖의 이름은 변수다.
// 단위 사이의 *·/·^는 띄어 쓰지 않을 때만 단위로 묶는다(2 m / t는 2 m를 t로 나눈다).

import { CalcError, ZERO, checkExponent, cleanDims, lookupUnit, normalizeSymbols, unsupportedUnit } from './units.mjs';

// 괄호를 붙여 부르는 내장 함수. 이 가운데 RESERVED는 변수 이름으로도 쓸 수 없다.
export const FUNCTIONS = new Set(['sqrt', 'ln', 'abs', 'length', 'sum', 'min', 'max', 'vec', 'if']);
export const RESERVED = new Set(['sqrt', 'ln', 'vec', 'if']);
export const AGGREGATES = new Set(['length', 'sum', 'min', 'max']);
export const CONSTANTS = new Map([['π', Math.PI], ['pi', Math.PI]]);
const KEYWORDS = new Map([['and', 'and'], ['or', 'or'], ['not', 'not']]);

const SUPERSCRIPTS = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 };
const OPERATORS = {
  '+': '+', '-': '-', '−': '-', '*': '*', '×': '*', '·': '*', '⋅': '*', '/': '/', '÷': '/',
  '^': '^', '(': '(', ')': ')', '[': '[', ']': ']', ',': ',', ';': ';', '=': '=', '?': '?', '√': '√', '≔': ':=',
  '<': '<', '>': '>', '≤': '<=', '≥': '>=', '≠': '!=', '∧': 'and', '∨': 'or', '¬': 'not',
};
const TWO_CHAR = new Map([[':=', ':='], ['**', '^'], ['<=', '<='], ['>=', '>='], ['==', '=='], ['!=', '!=']]);
export const COMPARISONS = new Set(['<', '>', '<=', '>=', '==', '!=']);

// 이름: 글자로 시작하는 글자·숫자. `_` 뒤는 아래첨자이고, 아래첨자 안에서는 `_`와 글자 사이의 `.`도 쓴다(R_in.max).
export const NAME_PATTERN = /^\p{L}[\p{L}\p{Nd}]*(?:_[\p{L}\p{Nd}_]*(?:\.[\p{L}\p{Nd}_]+)*)?/u;

export function isName(text) {
  const match = NAME_PATTERN.exec(text);
  return Boolean(match) && match[0] === text && !KEYWORDS.has(text);
}

// 따옴표 글자. "…" 안에서는 \"와 \\로 따옴표와 역슬래시를 쓴다. “…”는 ”에서 닫는다.
// 글자 안은 원래 글자 그대로 둔다(µ·Ω 같은 기호를 이름·단위처럼 맞추지 않는다).
export function readString(text, at) {
  const open = text[at];
  const close = open === '“' ? '”' : '"';
  let value = '';
  for (let i = at + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\' && open === '"' && (text[i + 1] === '"' || text[i + 1] === '\\')) {
      value += text[i + 1];
      i += 1;
    } else if (ch === close) {
      return { value, end: i + 1 };
    } else {
      value += ch;
    }
  }
  return null;
}

// 글자를 따옴표 글자로 쓴다. readString의 반대.
export function quoteString(value) {
  return `"${String(value).replace(/[\\"]/gu, (ch) => `\\${ch}`)}"`;
}

const QUOTES = /["“]/u;

export function tokenize(text) {
  const tokens = [];
  let ws = false;
  let at = 0;
  while (at < text.length) {
    const quote = QUOTES.exec(text.slice(at));
    const chunkEnd = quote ? at + quote.index : text.length;
    ws = tokenizeChunk(normalizeSymbols(text.slice(at, chunkEnd)), tokens, ws);
    if (!quote) break;
    const string = readString(text, chunkEnd);
    if (!string) {
      tokens.push({ k: 'bad', v: text[chunkEnd], why: 'quote', ws, text: text.slice(chunkEnd) });
      break;
    }
    tokens.push({ k: 'str', v: string.value, ws, text: text.slice(chunkEnd, string.end) });
    ws = false;
    at = string.end;
  }
  return tokens;
}

// 따옴표 밖의 한 조각. 이름·단위 기호는 normalizeSymbols로 맞춘 뒤 읽는다.
function tokenizeChunk(source, tokens, wsBefore) {
  let ws = wsBefore;
  let i = 0;
  const push = (token, length) => {
    tokens.push({ ...token, ws, text: source.slice(i, i + length) });
    ws = false;
    i += length;
  };
  while (i < source.length) {
    const rest = source.slice(i);
    const ch = source[i];
    if (/\s/u.test(ch)) {
      ws = true;
      i += 1;
      continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/u.exec(rest);
    if (number) {
      const v = Number(number[0]);
      // 나타낼 수 없는 수는 0이나 무한대로 바꿔 쓰지 않고 거절한다.
      const digits = number[0].split(/[eE]/u)[0];
      if (!Number.isFinite(v)) push({ k: 'bad', v: number[0], why: 'large' }, number[0].length);
      else if (v === 0 && /[1-9]/u.test(digits)) push({ k: 'bad', v: number[0], why: 'small' }, number[0].length);
      else push({ k: 'num', v, raw: number[0] }, number[0].length);
      continue;
    }
    // ⟪…⟫: 가져오기에서 옮기지 못한 조각의 자리 표시. 값으로 바꾸지 않고 그 줄을 오류로 둔다.
    const marker = /^⟪([^⟫]*)⟫/u.exec(rest);
    if (marker) {
      push({ k: 'bad', v: marker[1].trim(), why: 'unsupported' }, marker[0].length);
      continue;
    }
    const sup = /^⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/u.exec(rest);
    if (sup) {
      const digits = [...sup[0].replace('⁻', '')].map((c) => SUPERSCRIPTS[c]).join('');
      push({ k: 'sup', v: (sup[0].startsWith('⁻') ? -1 : 1) * Number(digits) }, sup[0].length);
      continue;
    }
    const temperature = /^(?:Δ°[CF]|°[CF]|[℃℉])/u.exec(rest);
    if (temperature) {
      push({ k: 'unit', name: temperature[0] }, temperature[0].length);
      continue;
    }
    if (ch === '°' || ch === '%') {
      push({ k: 'unit', name: ch }, 1);
      continue;
    }
    const identifier = NAME_PATTERN.exec(rest);
    if (identifier) {
      const keyword = KEYWORDS.get(identifier[0]);
      push(keyword ? { k: 'op', v: keyword } : { k: 'id', name: identifier[0] }, identifier[0].length);
      continue;
    }
    const pair = TWO_CHAR.get(rest.slice(0, 2));
    if (pair) {
      push({ k: 'op', v: pair }, 2);
      continue;
    }
    if (OPERATORS[ch]) {
      push({ k: 'op', v: OPERATORS[ch] }, 1);
      continue;
    }
    push({ k: 'bad', v: ch }, 1);
  }
  return ws;
}

const isOp = (token, value) => token?.k === 'op' && token.v === value;
const OPEN = new Set(['(', '[']);
const CLOSE = new Set([')', ']']);

function describe(token) {
  if (!token) return '식의 끝';
  if (token.k === 'num') return `‘${token.raw}’`;
  if (token.k === 'id' || token.k === 'unit') return `‘${token.name}’`;
  if (token.k === 'str') return `‘"${token.v}"’`;
  return `‘${token.v}’`;
}

// 단위 인수 목록을 합친다. 같은 단위는 지수를 더한다.
function mergeFactors(factors) {
  const merged = [];
  for (const factor of factors) {
    const same = merged.find((item) => item.symbol === factor.symbol);
    if (same) same.exp += factor.exp;
    else merged.push({ ...factor });
  }
  return merged.filter((factor) => factor.exp !== 0);
}

// 단위 인수 목록에서 배수와 차원을 계산한다.
export function compileUnit(factors) {
  const temperature = factors.find((factor) => factor.unit.scale);
  if (temperature && (factors.length > 1 || temperature.exp !== 1)) {
    throw new CalcError(`${temperature.unit.symbol}는 다른 단위와 묶을 수 없습니다. 온도 변화에는 K나 Δ°C를 씁니다.`);
  }
  if (temperature) {
    return { f: 1, d: temperature.unit.d, scale: temperature.unit.scale, difference: false, factors: [{ symbol: temperature.unit.symbol, exp: 1 }] };
  }
  let f = 1;
  let d = ZERO;
  for (const { unit, exp } of factors) {
    checkExponent(exp);
    f *= unit.f ** exp;
    d = cleanDims(d.map((value, index) => value + unit.d[index] * exp)).map(checkExponent);
  }
  if (!Number.isFinite(f) || f === 0) throw new CalcError('단위가 너무 크거나 작아 계산할 수 없습니다.');
  const difference = factors.length === 1 && factors[0].exp === 1 && Boolean(factors[0].unit.difference);
  return { f, d, scale: null, difference, factors: mergeFactors(factors.map(({ unit, exp }) => ({ symbol: unit.symbol, exp }))) };
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.at = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.at + offset];
  }

  next() {
    return this.tokens[this.at++];
  }

  done() {
    return this.at >= this.tokens.length;
  }

  expect(value, message) {
    if (!isOp(this.next(), value)) throw new CalcError(message);
  }

  expression() {
    return this.or();
  }

  or() {
    let node = this.and();
    while (isOp(this.peek(), 'or')) {
      this.next();
      node = { t: 'logic', op: 'or', a: node, b: this.and() };
    }
    return node;
  }

  and() {
    let node = this.not();
    while (isOp(this.peek(), 'and')) {
      this.next();
      node = { t: 'logic', op: 'and', a: node, b: this.not() };
    }
    return node;
  }

  not() {
    if (isOp(this.peek(), 'not')) {
      this.next();
      return { t: 'not', x: this.not() };
    }
    return this.comparison();
  }

  // 비교는 이어 쓸 수 있다: 0 V < U ≤ 5 V는 두 비교를 함께 만족하는지다.
  comparison() {
    const first = this.additive();
    const ops = [];
    const items = [first];
    while (this.peek()?.k === 'op' && COMPARISONS.has(this.peek().v)) {
      ops.push(this.next().v);
      items.push(this.additive());
    }
    return ops.length ? { t: 'cmp', ops, items } : first;
  }

  additive() {
    let node = this.term();
    while (isOp(this.peek(), '+') || isOp(this.peek(), '-')) {
      const op = this.next().v;
      node = { t: 'bin', op, a: node, b: this.term() };
    }
    return node;
  }

  term() {
    let node = this.unary();
    for (;;) {
      const token = this.peek();
      if (isOp(token, '*') || isOp(token, '/')) {
        this.next();
        node = { t: 'bin', op: token.v, a: node, b: this.unary() };
      } else if (token?.k === 'unit') {
        throw new CalcError(`단위 ${token.name}는 숫자 바로 뒤에 씁니다. 예: 25 ${token.name}`);
      } else if (token && (token.k === 'num' || token.k === 'id' || token.k === 'str' || isOp(token, '(') || isOp(token, '[') || isOp(token, '√'))) {
        throw new CalcError(`${describe(token)} 앞에 연산자가 필요합니다. 곱하기는 *로 씁니다.`);
      } else {
        return node;
      }
    }
  }

  unary() {
    if (isOp(this.peek(), '-')) {
      this.next();
      return { t: 'neg', x: this.unary() };
    }
    if (isOp(this.peek(), '+')) {
      this.next();
      return { t: 'pos', x: this.unary() };
    }
    return this.power();
  }

  power() {
    const base = this.postfix();
    const token = this.peek();
    if (isOp(token, '^')) {
      this.next();
      return { t: 'pow', a: base, b: this.unary() };
    }
    if (token?.k === 'sup') {
      this.next();
      return { t: 'pow', a: base, b: { t: 'num', v: token.v, raw: String(token.v) }, sup: true };
    }
    return base;
  }

  // 원소 꺼내기: 이름 바로 뒤의 [식]. 띄어 쓰지 않는다(t[2]).
  postfix() {
    let node = this.primary();
    while (isOp(this.peek(), '[') && !this.peek().ws && node.t !== 'num' && node.t !== 'qty' && node.t !== 'str') {
      this.next();
      if (isOp(this.peek(), ']')) throw new CalcError('[ ] 안에 몇 번째 원소인지 씁니다. 예: t[2]');
      const index = this.expression();
      if (isOp(this.peek(), ',')) throw new CalcError('원소는 하나씩 꺼냅니다. 예: t[2]');
      this.expect(']', '닫는 괄호 ‘]’가 없습니다.');
      node = { t: 'index', x: node, i: index };
    }
    // 값 뒤의 %는 0.01을 곱한다: (12 + 3)%, p%. 숫자 뒤의 %는 단위로 이미 읽었다(15 %).
    if (this.peek()?.k === 'unit' && this.peek().name === '%' && node.t !== 'num' && node.t !== 'qty' && node.t !== 'vecqty') {
      this.next();
      node = { t: 'pct', x: node };
    }
    return node;
  }

  primary() {
    const token = this.next();
    if (!token) throw new CalcError('식이 끝나지 않았습니다.');
    if (token.k === 'num') return this.quantity(token);
    if (token.k === 'str') return { t: 'str', v: token.v };
    if (token.k === 'id') {
      if (isOp(this.peek(), '(')) return this.call(token);
      if (RESERVED.has(token.name)) throw new CalcError(`${token.name} 뒤에 괄호로 값을 씁니다. 예: ${token.name === 'if' ? 'if(x > 0, "예", "아니오")' : `${token.name}(x)`}`);
      if (CONSTANTS.has(token.name)) return { t: 'const', name: 'π', v: CONSTANTS.get(token.name) };
      return { t: 'name', name: token.name };
    }
    if (isOp(token, '(')) return this.group();
    if (isOp(token, '[')) return this.vector();
    if (isOp(token, '√')) return { t: 'call', fn: 'sqrt', radical: true, args: [this.power()] };
    if (isOp(token, ')')) throw new CalcError('여는 괄호 없이 ‘)’가 있습니다.');
    if (isOp(token, ']')) throw new CalcError('여는 괄호 없이 ‘]’가 있습니다.');
    if (token.k === 'unit') throw new CalcError(`단위 ${token.name}는 숫자 바로 뒤에 씁니다. 예: 25 ${token.name}`);
    if (token.k === 'bad') throw new CalcError(`‘${token.v}’ 기호는 계산식에 쓸 수 없습니다.`);
    throw new CalcError(`${describe(token)} 앞에 값이 없습니다.`);
  }

  // 괄호. 안에 ‘이름 := 식;’을 앞에 두면 그 안에서만 쓰는 이름이 되고, 마지막 식이 결과다.
  group() {
    const defs = [];
    for (;;) {
      if (this.peek()?.k === 'id' && isOp(this.peek(1), ':=')) {
        const name = this.next().name;
        this.next();
        if (RESERVED.has(name) || CONSTANTS.has(name)) throw new CalcError(`‘${name}’는 이미 쓰는 이름이라 정의할 수 없습니다.`);
        defs.push({ name, expr: this.expression() });
        if (!isOp(this.peek(), ';')) throw new CalcError(`괄호 안의 ‘${name} := …’ 뒤에는 ;를 쓰고 결과 식을 씁니다. 예: (k := 2; k * x)`);
        this.next();
        continue;
      }
      const result = this.expression();
      if (isOp(this.peek(), ';')) {
        throw new CalcError('괄호 안에서 ; 앞에는 ‘이름 := 식’만 씁니다. 마지막 식이 결과입니다.');
      }
      this.expect(')', '닫는 괄호 ‘)’가 없습니다.');
      return defs.length ? { t: 'block', defs, x: result } : { t: 'paren', x: result };
    }
  }

  vector() {
    if (isOp(this.peek(), ']')) throw new CalcError('벡터에는 원소를 하나 이상 씁니다. 예: [20, 24, 30] s');
    const items = [this.expression()];
    while (isOp(this.peek(), ',')) {
      this.next();
      items.push(this.expression());
    }
    if (isOp(this.peek(), ';')) throw new CalcError('벡터의 원소는 쉼표로 나눕니다. 예: [20, 24, 30] s');
    this.expect(']', '닫는 괄호 ‘]’가 없습니다.');
    const node = { t: 'vec', items };
    const unit = this.unitChain(null);
    return unit ? { t: 'vecqty', vec: node, unit: unit.unit, later: unit.later } : node;
  }

  call(token) {
    const name = token.name;
    this.next();
    if (isOp(this.peek(), ')')) throw new CalcError(`${name}( ) 안에 값을 씁니다.`);
    const args = [this.expression()];
    while (isOp(this.peek(), ',')) {
      this.next();
      args.push(this.expression());
    }
    this.expect(')', '닫는 괄호 ‘)’가 없습니다.');
    if ((name === 'sqrt' || name === 'ln' || name === 'abs' || name === 'vec' || name === 'length') && args.length !== 1) {
      throw new CalcError(`${name}( )에는 값 하나를 씁니다.`);
    }
    if (name === 'if' && (args.length < 3 || args.length % 2 === 0)) {
      throw new CalcError('if는 ‘if(조건, 참일 때, 거짓일 때)’ 꼴로 씁니다. 조건을 더하려면 if(조건1, 값1, 조건2, 값2, 그 밖)처럼 씁니다.');
    }
    return { t: 'call', fn: name, args };
  }

  // 숫자 바로 뒤의 단위
  quantity(number) {
    const literal = { t: 'num', v: number.v, raw: number.raw };
    const first = this.peek();
    if (first?.k === 'id' && unsupportedUnit(first.name)) throw new CalcError(unsupportedUnit(first.name));
    if (first?.k === 'id' && !lookupUnit(first.name) && !isOp(this.peek(1), '(')) {
      throw new CalcError(`숫자 뒤의 ‘${first.name}’는 단위가 아닙니다. 곱하려면 ${number.raw}*${first.name}처럼 *를 씁니다.`);
    }
    const unit = this.unitChain(number);
    return unit ? { t: 'qty', num: literal, unit: unit.unit, later: unit.later } : literal;
  }

  // 단위 묶음. 첫 단위 뒤에 붙여 쓴 * / 로 이어지는 단위 이름은 later에 남겨, 같은 이름의 변수가 있을 때 알린다.
  unitChain(number) {
    if (!this.unitAtomAhead(0)) {
      if (number === null && this.peek()?.k === 'id' && !isOp(this.peek(1), '(') && !this.peek().ws) {
        throw new CalcError(`‘]’ 뒤의 ‘${this.peek().name}’는 단위가 아닙니다.`);
      }
      return null;
    }
    const start = this.at - 1;
    const factors = [this.unitFactor(1)];
    const later = [];
    for (;;) {
      const op = this.peek();
      const following = this.peek(1);
      const tight = op && !op.ws && following && !following.ws;
      if (tight && (isOp(op, '*') || isOp(op, '/')) && this.unitAtomAhead(1)) {
        if (following.k === 'id') {
          const before = this.tokens.slice(start, this.at).map((token, index) => (index && token.ws ? ' ' : '') + token.text).join('');
          later.push({ name: following.name, op: op.v, example: `${before} ${op.v} ${following.name}` });
        }
        this.next();
        factors.push(this.unitFactor(op.v === '/' ? -1 : 1));
      } else {
        break;
      }
    }
    return { unit: compileUnit(factors), later };
  }

  unitAtomAhead(offset) {
    const token = this.peek(offset);
    return token?.k === 'unit' || (token?.k === 'id' && Boolean(lookupUnit(token.name)) && !isOp(this.peek(offset + 1), '('));
  }

  unitFactor(sign) {
    const token = this.next();
    const unit = lookupUnit(token.name);
    let exp = 1;
    const after = this.peek();
    if (after && !after.ws && after.k === 'sup') {
      this.next();
      exp = after.v;
    } else if (after && !after.ws && isOp(after, '^')) {
      this.next();
      exp = this.unitExponent();
    }
    return { unit, exp: sign * exp };
  }

  unitExponent() {
    let sign = 1;
    if (isOp(this.peek(), '-')) {
      this.next();
      sign = -1;
    }
    const token = this.next();
    if (token?.k !== 'num') throw new CalcError('단위의 지수에는 숫자를 씁니다. 예: m^2, s^-1');
    return sign * token.v;
  }
}

// `?` 뒤의 출력 단위. 띄어 써도 되고, 공백은 곱하기다.
export function parseUnitExpression(tokens) {
  const parser = new Parser(tokens);
  const group = () => {
    let factors = product();
    while (isOp(parser.peek(), '/')) {
      parser.next();
      factors = factors.concat(product().map((factor) => ({ ...factor, exp: -factor.exp })));
    }
    return factors;
  };
  const product = () => {
    let factors = power();
    for (;;) {
      const token = parser.peek();
      if (isOp(token, '*')) {
        parser.next();
        factors = factors.concat(power());
      } else if (token && (token.k === 'id' || token.k === 'unit' || isOp(token, '('))) {
        factors = factors.concat(power());
      } else {
        return factors;
      }
    }
  };
  const power = () => {
    const token = parser.next();
    let factors;
    if (token?.k === 'num' && token.v === 1) factors = [];
    else if (isOp(token, '(')) {
      factors = group();
      if (!isOp(parser.next(), ')')) throw new CalcError('출력 단위에 닫는 괄호 ‘)’가 없습니다.');
    } else if (token?.k === 'id' || token?.k === 'unit') {
      const unit = lookupUnit(token.name);
      if (!unit) {
        const error = new CalcError(unsupportedUnit(token.name) ?? `‘${token.name}’는 단위가 아닙니다.`);
        error.unknownUnit = token.name;
        throw error;
      }
      factors = [{ unit, exp: 1 }];
    } else {
      throw new CalcError(token ? `출력 단위에 ${describe(token)}를 쓸 수 없습니다.` : '출력 단위가 끝나지 않았습니다.');
    }
    const after = parser.peek();
    let exp = 1;
    if (after?.k === 'sup') {
      parser.next();
      exp = after.v;
    } else if (isOp(after, '^')) {
      parser.next();
      exp = parser.unitExponent();
    }
    return factors.map((factor) => ({ ...factor, exp: factor.exp * exp }));
  };
  const factors = group();
  if (!parser.done()) throw new CalcError(`출력 단위에 ${describe(parser.peek())}를 쓸 수 없습니다.`);
  if (!factors.length) throw new CalcError('? 뒤에는 결과를 나타낼 단위를 씁니다. 예: ? km/h');
  return compileUnit(factors);
}

// 단위 글자 하나(표의 열 단위 등)를 읽는다. 비었으면 null.
export function parseUnitText(text) {
  const tokens = tokenize(text);
  if (!tokens.length) return null;
  const bad = tokens.find((token) => token.k === 'bad');
  if (bad) throw new CalcError(`단위에 ‘${bad.v}’를 쓸 수 없습니다.`);
  return parseUnitExpression(tokens);
}

function checkBad(tokens) {
  const unsupported = tokens.find((token) => token.k === 'bad' && token.why === 'unsupported');
  if (unsupported) {
    throw new CalcError(`가져오지 못한 부분이 있어 계산하지 않습니다${unsupported.v ? `(${unsupported.v})` : ''}. 원본의 식을 보고 ⟪…⟫ 자리를 고쳐 씁니다.`);
  }
  const bad = tokens.find((token) => token.k === 'bad');
  if (bad?.why === 'large') throw new CalcError(`${bad.v}는 너무 커서 계산할 수 없습니다.`);
  if (bad?.why === 'small') throw new CalcError(`${bad.v}는 너무 작아서 계산할 수 없습니다.`);
  if (bad?.why === 'quote') throw new CalcError('닫는 따옴표 ‘"’가 없습니다.');
  if (bad) throw new CalcError(`‘${bad.v}’ 기호는 계산식에 쓸 수 없습니다.`);
}

function parseExpressionTokens(tokens, emptyMessage) {
  if (!tokens.length) throw new CalcError(emptyMessage);
  const parser = new Parser(tokens);
  const node = parser.expression();
  if (!parser.done()) {
    const token = parser.peek();
    if (isOp(token, ')')) throw new CalcError('여는 괄호 없이 ‘)’가 있습니다.');
    if (isOp(token, ']')) throw new CalcError('여는 괄호 없이 ‘]’가 있습니다.');
    if (isOp(token, ',')) throw new CalcError('쉼표는 벡터 [ ]나 함수 괄호 안에서 씁니다.');
    if (isOp(token, ';')) throw new CalcError(';는 괄호 안에서 ‘(이름 := 식; 결과)’ 꼴로 씁니다.');
    if (isOp(token, ':=')) throw new CalcError('정의는 줄 맨 앞에서 ‘이름 := 식’ 꼴로 씁니다.');
    throw new CalcError(`${describe(token)} 앞에 연산자가 필요합니다. 곱하기는 *로 씁니다.`);
  }
  return node;
}

// 계산식 글자 하나(표의 칸·수식 열)를 식으로 읽는다.
export function parseExpression(text, emptyMessage = '식을 씁니다.') {
  const tokens = tokenize(text);
  checkBad(tokens);
  return parseExpressionTokens(tokens, emptyMessage);
}

// 괄호 바깥의 토큰 위치
function topLevel(tokens, predicate) {
  const found = [];
  let depth = 0;
  tokens.forEach((token, index) => {
    if (token.k === 'op' && OPEN.has(token.v)) depth += 1;
    else if (token.k === 'op' && CLOSE.has(token.v)) depth -= 1;
    else if (depth === 0 && predicate(token)) found.push(index);
  });
  return found;
}

// f(x, y) := 꼴이면 닫는 괄호의 위치
function functionHead(tokens) {
  if (tokens[0]?.k !== 'id' || !isOp(tokens[1], '(')) return -1;
  let depth = 0;
  for (let index = 1; index < tokens.length; index += 1) {
    if (tokens[index].k === 'op' && OPEN.has(tokens[index].v)) depth += 1;
    if (tokens[index].k === 'op' && CLOSE.has(tokens[index].v)) {
      depth -= 1;
      if (depth === 0) return isOp(tokens[index + 1], ':=') ? index : -1;
    }
  }
  return -1;
}

// 한 줄을 읽어 { kind: 'empty' | 'def' | 'fn' | 'eval' | 'error' } 를 돌려준다.
// 틀린 줄도 정의하려던 줄이면 name을 함께 돌려준다.
// 정의하려던 줄인지: ‘x := …’, ‘f(x) := …’, 띄어 쓴 ‘x : = …’, := 대신 =를 쓴 ‘x = 9’.
// 이런 줄이 틀리면 그 이름의 예전 값을 아래에서 쓰지 않는다. ‘x =’, ‘x = ? m’은 값 보기다.
function assignment(tokens) {
  if (functionHead(tokens) > 0) return true;
  if (isOp(tokens[1], ':=')) return true;
  if (tokens[1]?.k === 'bad' && tokens[1].v === ':' && isOp(tokens[2], '=')) return true;
  return isOp(tokens[1], '=') && tokens.length > 2 && !isOp(tokens[2], '?');
}

export function parseLine(text) {
  const tokens = tokenize(text);
  try {
    return parseTokens(tokens);
  } catch (error) {
    if (!(error instanceof CalcError)) throw error;
    const name = tokens[0]?.k === 'id' && assignment(tokens) ? tokens[0].name : null;
    return { kind: 'error', message: error.message, ...(name ? { name } : {}), ...(error.unknownUnit ? { unknownUnit: error.unknownUnit } : {}) };
  }
}

function checkDefinable(name) {
  if (RESERVED.has(name) || CONSTANTS.has(name)) throw new CalcError(`‘${name}’는 이미 쓰는 이름이라 정의할 수 없습니다.`);
}

function parseParameters(tokens) {
  const params = [];
  let at = 0;
  for (;;) {
    const token = tokens[at];
    if (token?.k !== 'id') throw new CalcError('함수의 인수에는 이름을 씁니다. 예: f(x, y) := x * y');
    checkDefinable(token.name);
    if (params.includes(token.name)) throw new CalcError(`인수 ‘${token.name}’를 두 번 썼습니다.`);
    params.push(token.name);
    at += 1;
    if (at === tokens.length) return params;
    if (!isOp(tokens[at], ',')) throw new CalcError('함수의 인수는 쉼표로 나눕니다. 예: f(x, y) := x * y');
    at += 1;
  }
}

function parseTokens(tokens) {
  if (!tokens.length) return { kind: 'empty' };
  if (tokens[0]?.k === 'id' && tokens[1]?.k === 'bad' && tokens[1].v === ':' && isOp(tokens[2], '=')) {
    throw new CalcError(`정의는 ‘${tokens[0].name} := …’처럼 :와 =를 붙여 씁니다.`);
  }
  checkBad(tokens);

  const head = functionHead(tokens);
  if (head > 0) {
    const name = tokens[0].name;
    if (FUNCTIONS.has(name) || CONSTANTS.has(name)) throw new CalcError(`‘${name}’는 이미 있는 함수라 다시 정의할 수 없습니다.`);
    const params = parseParameters(tokens.slice(2, head));
    const body = tokens.slice(head + 2);
    if (topLevel(body, (token) => isOp(token, '=')).length) throw new CalcError('함수 정의에는 = ?를 붙이지 않습니다. 값은 ‘f(2) = ?’처럼 따로 봅니다.');
    if (topLevel(body, (token) => isOp(token, ':=')).length) throw new CalcError('정의는 한 줄에 하나만 씁니다.');
    const expr = parseExpressionTokens(body, '‘:=’ 뒤에 식을 씁니다.');
    return { kind: 'fn', name, params, expr, show: null };
  }

  const definitions = topLevel(tokens, (token) => isOp(token, ':='));
  let name = null;
  let rest = tokens;
  if (definitions.length) {
    if (definitions.length > 1 || definitions[0] !== 1 || tokens[0].k !== 'id') {
      throw new CalcError('정의는 ‘이름 := 식’ 꼴로 씁니다.');
    }
    name = tokens[0].name;
    checkDefinable(name);
    rest = tokens.slice(2);
  }
  const equals = topLevel(rest, (token) => isOp(token, '='));
  if (equals.length > 1) throw new CalcError('=는 한 줄에 한 번만 씁니다. 같은지 비교하려면 ==를 씁니다.');
  const exprTokens = equals.length ? rest.slice(0, equals[0]) : rest;
  let show = name ? null : { unit: null };
  if (equals.length) {
    const after = rest.slice(equals[0] + 1);
    if (!after.length) {
      show = { unit: null };
    } else if (isOp(after[0], '?')) {
      show = { unit: after.length > 1 ? parseUnitExpression(after.slice(1)) : null };
    } else if (!name && exprTokens.length === 1 && exprTokens[0].k === 'id') {
      const variable = exprTokens[0].name;
      throw new CalcError(`정의는 ‘${variable} := …’처럼 :=로 씁니다. 값을 보려면 ‘${variable} = ?’로 씁니다.`);
    } else {
      throw new CalcError('결과 자리에는 ?를 씁니다. 예: v = ? km/h (같은지 비교하려면 ==)');
    }
  }
  const expr = parseExpressionTokens(exprTokens, name ? '‘:=’ 뒤에 식을 씁니다.' : '‘=’ 앞에 계산할 식을 씁니다.');
  return name ? { kind: 'def', name, expr, show } : { kind: 'eval', expr, show };
}
