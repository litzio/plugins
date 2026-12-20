// 계산식 한 줄을 읽는다. 문자열을 실행하지 않고 정해진 문법만 받는다.
//
//   이름 := 식            정의
//   이름 := 식 = ? 단위    정의와 값
//   식 = ? 단위           값 보기 (단위는 생략할 수 있다. `식 =`과 `식`도 값 보기)
//
// 숫자 바로 뒤의 이름은 단위다(12.6 km, 9.81 m/s^2). 그 밖의 이름은 변수다.
// 단위 사이의 *·/·^는 띄어 쓰지 않을 때만 단위로 묶는다(2 m / t는 2 m를 t로 나눈다).

import { CalcError, ZERO, checkExponent, cleanDims, lookupUnit, normalizeSymbols, unsupportedUnit } from './units.mjs';

export const FUNCTIONS = new Set(['sqrt', 'ln']);
export const CONSTANTS = new Map([['π', Math.PI], ['pi', Math.PI]]);

const SUPERSCRIPTS = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 };
const OPERATORS = {
  '+': '+', '-': '-', '−': '-', '*': '*', '×': '*', '·': '*', '⋅': '*', '/': '/', '÷': '/',
  '^': '^', '(': '(', ')': ')', '=': '=', '?': '?', '√': '√', '≔': ':=',
};

export function tokenize(text) {
  const source = normalizeSymbols(text);
  const tokens = [];
  let ws = false;
  let i = 0;
  const push = (token, length) => {
    tokens.push({ ...token, ws, start: i, end: i + length });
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
    const identifier = /^\p{L}[\p{L}\p{Nd}_]*/u.exec(rest);
    if (identifier) {
      push({ k: 'id', name: identifier[0] }, identifier[0].length);
      continue;
    }
    if (rest.startsWith(':=')) {
      push({ k: 'op', v: ':=' }, 2);
      continue;
    }
    if (rest.startsWith('**')) {
      push({ k: 'op', v: '^' }, 2);
      continue;
    }
    if (OPERATORS[ch]) {
      push({ k: 'op', v: OPERATORS[ch] }, 1);
      continue;
    }
    push({ k: 'bad', v: ch }, 1);
  }
  return tokens;
}

const isOp = (token, value) => token?.k === 'op' && token.v === value;

function describe(token) {
  if (!token) return '식의 끝';
  if (token.k === 'num') return `‘${token.raw}’`;
  if (token.k === 'id' || token.k === 'unit') return `‘${token.name}’`;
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

  expression() {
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
      } else if (token && (token.k === 'num' || token.k === 'id' || isOp(token, '(') || isOp(token, '√'))) {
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
    const base = this.primary();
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

  primary() {
    const token = this.next();
    if (!token) throw new CalcError('식이 끝나지 않았습니다.');
    if (token.k === 'num') return this.quantity(token);
    if (token.k === 'id') {
      if (isOp(this.peek(), '(')) return this.call(token);
      if (FUNCTIONS.has(token.name)) throw new CalcError(`${token.name} 뒤에 괄호로 값을 씁니다. 예: ${token.name}(x)`);
      if (CONSTANTS.has(token.name)) return { t: 'const', name: 'π', v: CONSTANTS.get(token.name) };
      return { t: 'name', name: token.name };
    }
    if (isOp(token, '(')) {
      const inner = this.expression();
      if (!isOp(this.next(), ')')) throw new CalcError('닫는 괄호 ‘)’가 없습니다.');
      return { t: 'paren', x: inner };
    }
    if (isOp(token, '√')) return { t: 'call', fn: 'sqrt', radical: true, x: this.power() };
    if (isOp(token, ')')) throw new CalcError('여는 괄호 없이 ‘)’가 있습니다.');
    if (token.k === 'unit') throw new CalcError(`단위 ${token.name}는 숫자 바로 뒤에 씁니다. 예: 25 ${token.name}`);
    if (token.k === 'bad') throw new CalcError(`‘${token.v}’ 기호는 계산식에 쓸 수 없습니다.`);
    throw new CalcError(`${describe(token)} 앞에 값이 없습니다.`);
  }

  call(token) {
    if (!FUNCTIONS.has(token.name)) {
      throw new CalcError(`‘${token.name}(…)’: 함수는 sqrt와 ln만 쓸 수 있습니다.`);
    }
    this.next();
    const inner = this.expression();
    if (!isOp(this.next(), ')')) throw new CalcError('닫는 괄호 ‘)’가 없습니다.');
    return { t: 'call', fn: token.name, x: inner };
  }

  // 숫자 바로 뒤의 단위
  quantity(number) {
    const literal = { t: 'num', v: number.v, raw: number.raw };
    const first = this.peek();
    if (first?.k === 'id' && unsupportedUnit(first.name)) throw new CalcError(unsupportedUnit(first.name));
    if (first?.k === 'id' && !lookupUnit(first.name) && !isOp(this.peek(1), '(')) {
      throw new CalcError(`숫자 뒤의 ‘${first.name}’는 단위가 아닙니다. 곱하려면 ${number.raw}*${first.name}처럼 *를 씁니다.`);
    }
    if (!this.unitAtomAhead(0)) return literal;
    const factors = [this.unitFactor(1)];
    for (;;) {
      const op = this.peek();
      const following = this.peek(1);
      const tight = op && !op.ws && following && !following.ws;
      if (tight && (isOp(op, '*') || isOp(op, '/')) && this.unitAtomAhead(1)) {
        this.next();
        factors.push(this.unitFactor(op.v === '/' ? -1 : 1));
      } else {
        break;
      }
    }
    return { t: 'qty', num: literal, unit: compileUnit(factors) };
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
      if (!unit) throw new CalcError(unsupportedUnit(token.name) ?? `‘${token.name}’는 단위가 아닙니다.`);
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

function parseExpressionTokens(tokens, emptyMessage) {
  if (!tokens.length) throw new CalcError(emptyMessage);
  const parser = new Parser(tokens);
  const node = parser.expression();
  if (!parser.done()) {
    const token = parser.peek();
    if (isOp(token, ')')) throw new CalcError('여는 괄호 없이 ‘)’가 있습니다.');
    throw new CalcError(`${describe(token)} 앞에 연산자가 필요합니다. 곱하기는 *로 씁니다.`);
  }
  return node;
}

// 한 줄을 읽어 { kind: 'empty' | 'def' | 'eval' | 'error' } 를 돌려준다.
// 틀린 줄도 `이름 :=`으로 시작하면 name을 함께 돌려준다.
// 정의하려던 줄인지: ‘x := …’, 띄어 쓴 ‘x : = …’, := 대신 =를 쓴 ‘x = 9’.
// 이런 줄이 틀리면 그 이름의 예전 값을 아래에서 쓰지 않는다. ‘x =’, ‘x = ? m’은 값 보기다.
function assignment(tokens) {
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
    return { kind: 'error', message: error.message, ...(name ? { name } : {}) };
  }
}

function parseTokens(tokens) {
  if (!tokens.length) return { kind: 'empty' };
  if (tokens[0]?.k === 'id' && tokens[1]?.k === 'bad' && tokens[1].v === ':' && isOp(tokens[2], '=')) {
    throw new CalcError(`정의는 ‘${tokens[0].name} := …’처럼 :와 =를 붙여 씁니다.`);
  }
  const bad = tokens.find((token) => token.k === 'bad');
  if (bad?.why === 'large') throw new CalcError(`${bad.v}는 너무 커서 계산할 수 없습니다.`);
  if (bad?.why === 'small') throw new CalcError(`${bad.v}는 너무 작아서 계산할 수 없습니다.`);
  if (bad) throw new CalcError(`‘${bad.v}’ 기호는 계산식에 쓸 수 없습니다.`);
  const definitions = tokens.filter((token) => isOp(token, ':='));
  let name = null;
  let rest = tokens;
  if (definitions.length) {
    if (definitions.length > 1 || !isOp(tokens[1], ':=') || tokens[0].k !== 'id') {
      throw new CalcError('정의는 ‘이름 := 식’ 꼴로 씁니다.');
    }
    name = tokens[0].name;
    if (FUNCTIONS.has(name) || CONSTANTS.has(name)) throw new CalcError(`‘${name}’는 이미 쓰는 이름이라 정의할 수 없습니다.`);
    rest = tokens.slice(2);
  }
  const equals = rest.flatMap((token, index) => (isOp(token, '=') ? [index] : []));
  if (equals.length > 1) throw new CalcError('=는 한 줄에 한 번만 씁니다.');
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
      throw new CalcError('결과 자리에는 ?를 씁니다. 예: v = ? km/h');
    }
  }
  const expr = parseExpressionTokens(exprTokens, name ? '‘:=’ 뒤에 식을 씁니다.' : '‘=’ 앞에 계산할 식을 씁니다.');
  return name ? { kind: 'def', name, expr, show } : { kind: 'eval', expr, show };
}
