// 읽은 계산식을 MathML 나무로 바꾼다. 계산과 같은 구문 나무에서 그리므로
// 분수선·괄호·거듭제곱의 묶음이 실제 계산 순서와 어긋나지 않는다.
// 나무는 { tag, attrs?, children } 이고 문자열은 글자다. 화면은 React 요소로, 검사는 글자로 바꾼다.

import { formatNumber } from './evaluate.mjs';
import { exponentText } from './units.mjs';

const el = (tag, children = [], attrs) => ({ tag, children, ...(attrs ? { attrs } : {}) });
const mo = (text) => el('mo', [text]);
const mn = (text) => el('mn', [text]);
const upright = (text) => el('mi', [text], { mathvariant: 'normal' });

export function nameTree(name) {
  const split = name.indexOf('_');
  if (split <= 0 || split === name.length - 1) return el('mi', [name]);
  const sub = name.slice(split + 1);
  return el('msub', [el('mi', [name.slice(0, split)]), /^\d+$/u.test(sub) ? mn(sub) : el('mi', [sub])]);
}

function exponentTree(exp) {
  const text = exponentText(exp);
  return text.startsWith('-') ? el('mrow', [mo('−'), mn(text.slice(1))]) : mn(text);
}

function factorTree({ symbol, exp }) {
  const base = upright(symbol);
  return exp === 1 ? base : el('msup', [base, exponentTree(exp)]);
}

function joinFactors(factors) {
  return factors.flatMap((factor, index) => (index ? [mo('·'), factorTree(factor)] : [factorTree(factor)]));
}

export function unitTree(factors) {
  const numerator = factors.filter((factor) => factor.exp > 0);
  const denominator = factors.filter((factor) => factor.exp < 0).map((factor) => ({ ...factor, exp: -factor.exp }));
  const top = numerator.length ? joinFactors(numerator) : [mn('1')];
  if (!denominator.length) return el('mrow', top);
  const bottom = denominator.length > 1 ? [mo('('), ...joinFactors(denominator), mo(')')] : joinFactors(denominator);
  return el('mrow', [...top, el('mo', ['/'], { lspace: '0', rspace: '0' }), ...bottom]);
}

function numberTree(text) {
  const match = /^(\d*\.?\d*)[eE]([+-]?\d+)$/u.exec(text);
  if (!match) return mn(text);
  const exponent = String(Number(match[2]));
  return el('mrow', [mn(match[1]), mo('×'), el('msup', [mn('10'), exponentTree(Number(exponent))])]);
}

function thinSpace() {
  return el('mspace', [], { width: '0.2em' });
}

// 분수·근호·지수 안에서는 묶음이 이미 보이므로 사용자가 쓴 바깥 괄호를 뺀다.
function grouped(node) {
  return expressionTree(node.t === 'paren' ? node.x : node);
}

export function expressionTree(node) {
  switch (node.t) {
    case 'num':
      return numberTree(node.raw);
    case 'const':
      return el('mi', ['π']);
    case 'qty':
      return el('mrow', [numberTree(node.num.raw), thinSpace(), unitTree(node.unit.factors)]);
    case 'name':
      return nameTree(node.name);
    case 'paren':
      return el('mrow', [mo('('), expressionTree(node.x), mo(')')]);
    case 'neg':
      return el('mrow', [mo('−'), expressionTree(node.x)]);
    case 'pos':
      return el('mrow', [mo('+'), expressionTree(node.x)]);
    case 'bin':
      if (node.op === '/') return el('mfrac', [grouped(node.a), grouped(node.b)]);
      return el('mrow', [expressionTree(node.a), mo(node.op === '*' ? '·' : node.op === '-' ? '−' : '+'), expressionTree(node.b)]);
    case 'pow': {
      // 단위가 붙은 수나 ×10ⁿ 꼴의 수 전체를 거듭제곱하면 밑을 괄호로 묶는다(2 m ^2와 2 m^2를 구별한다).
      const whole = node.a.t === 'qty' || (node.a.t === 'num' && /[eE]/u.test(node.a.raw ?? ''));
      const base = whole ? el('mrow', [mo('('), expressionTree(node.a), mo(')')]) : expressionTree(node.a);
      return el('msup', [base, grouped(node.b)]);
    }
    case 'call':
      if (node.fn === 'sqrt') return el('msqrt', [grouped(node.x)]);
      return el('mrow', [el('mi', ['ln']), mo('\u2061'), mo('('), grouped(node.x), mo(')')]);
    default:
      return el('mrow', []);
  }
}

export function valueTree(shown) {
  const number = formatNumber(shown.value);
  const sign = number.mantissa.startsWith('-');
  const digits = sign ? number.mantissa.slice(1) : number.mantissa;
  const parts = sign ? [mo('−')] : [];
  parts.push(mn(digits));
  if (number.exponent !== null) parts.push(mo('×'), el('msup', [mn('10'), exponentTree(number.exponent)]));
  if (shown.factors.length) parts.push(thinSpace(), unitTree(shown.factors));
  return el('mrow', parts);
}

// 줄 전체: 정의는 이름 ≔ 식 (= 값), 값 보기는 식 = 값. 값을 계산하지 못하면 값 자리를 비운다.
export function lineTree(result) {
  const { parsed } = result;
  if (!parsed || (parsed.kind !== 'def' && parsed.kind !== 'eval')) return null;
  const parts = [];
  if (parsed.kind === 'def') parts.push(nameTree(parsed.name), mo('≔'));
  parts.push(expressionTree(parsed.expr));
  if (parsed.show && result.status === 'ok') parts.push(mo('='), valueTree(result.shown));
  return el('math', [el('mrow', parts)]);
}

const escape = (text) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');

export function toMarkup(tree) {
  if (typeof tree === 'string') return escape(tree);
  const attrs = Object.entries(tree.attrs ?? {}).map(([key, value]) => ` ${key}="${value}"`).join('');
  return `<${tree.tag}${attrs}>${tree.children.map(toMarkup).join('')}</${tree.tag}>`;
}
