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
  if (!numerator.length) return el('mrow', joinFactors(factors)); // 1/K은 수에 붙어 읽히므로 K⁻¹로 쓴다
  const top = joinFactors(numerator);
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

const COLUMN_LIMIT = 8;
const COMPARE_SYMBOLS = { '<': '<', '>': '>', '<=': '≤', '>=': '≥', '==': '==', '!=': '≠' };

const mtext = (text) => el('mtext', [text]);
const table = (rows, attrs) => el('mtable', rows.map((cells) => el('mtr', cells.map((cell) => el('mtd', [cell])))), attrs);

// 벡터: 짧으면 열벡터로, 길면 한 줄로 쓴다.
export function vectorTree(items) {
  if (items.length <= COLUMN_LIMIT) return el('mrow', [mo('['), table(items.map((item) => [item])), mo(']')]);
  return el('mrow', [mo('['), ...items.flatMap((item, index) => (index ? [mo(','), item] : [item])), mo(']')]);
}

function argumentsTree(args) {
  return [mo('('), ...args.flatMap((arg, index) => (index ? [mo(','), expressionTree(arg)] : [expressionTree(arg)])), mo(')')];
}

export function stringTree(text) {
  return mtext(`“${text}”`);
}

function callTree(node) {
  const [first] = node.args;
  switch (node.fn) {
    case 'sqrt':
      return el('msqrt', [grouped(first)]);
    case 'abs':
      return el('mrow', [mo('|'), grouped(first), mo('|')]);
    case 'vec':
      return el('mover', [el('mrow', [grouped(first)]), mo('→')], { accent: 'true' });
    case 'if': {
      const rows = [];
      for (let at = 0; at + 1 < node.args.length; at += 2) {
        rows.push([expressionTree(node.args[at + 1]), el('mrow', [expressionTree(node.args[at]), mtext(' 일 때')])]);
      }
      rows.push([expressionTree(node.args.at(-1)), mtext('그 밖')]);
      return el('mrow', [mo('{'), table(rows, { columnalign: 'left', columnspacing: '1em' })]);
    }
    default:
      return el('mrow', [el('mi', [node.fn]), mo('\u2061'), ...argumentsTree(node.args)]);
  }
}

export function expressionTree(node) {
  switch (node.t) {
    case 'num':
      return numberTree(node.raw);
    case 'const':
      return el('mi', ['π']);
    case 'str':
      return stringTree(node.v);
    case 'qty':
      return el('mrow', [numberTree(node.num.raw), thinSpace(), unitTree(node.unit.factors)]);
    case 'vec':
      return vectorTree(node.items.map(expressionTree));
    case 'vecqty':
      return el('mrow', [expressionTree(node.vec), thinSpace(), unitTree(node.unit.factors)]);
    case 'name':
      return nameTree(node.name);
    case 'index':
      // 원소 번호는 괄호를 두른 아래첨자다(t₍₂₎). 이름의 아래첨자(t_2)와 다르게 보인다.
      return el('msub', [expressionTree(node.x), el('mrow', [mo('['), expressionTree(node.i), mo(']')])]);
    case 'paren':
      return el('mrow', [mo('('), expressionTree(node.x), mo(')')]);
    case 'block': {
      const rows = node.defs.map((def) => [el('mrow', [nameTree(def.name), mo('←'), expressionTree(def.expr)])]);
      rows.push([expressionTree(node.x)]);
      return el('mrow', [mo('('), table(rows, { columnalign: 'left' }), mo(')')]);
    }
    case 'neg':
      return el('mrow', [mo('−'), expressionTree(node.x)]);
    case 'pos':
      return el('mrow', [mo('+'), expressionTree(node.x)]);
    case 'pct':
      return el('mrow', [expressionTree(node.x), upright('%')]);
    case 'bin':
      if (node.op === '/') return el('mfrac', [grouped(node.a), grouped(node.b)]);
      return el('mrow', [expressionTree(node.a), mo(node.op === '*' ? '·' : node.op === '-' ? '−' : '+'), expressionTree(node.b)]);
    case 'pow': {
      // 단위가 붙은 수나 ×10ⁿ 꼴의 수 전체를 거듭제곱하면 밑을 괄호로 묶는다(2 m ^2와 2 m^2를 구별한다).
      const whole = node.a.t === 'qty' || (node.a.t === 'num' && /[eE]/u.test(node.a.raw ?? ''));
      const base = whole ? el('mrow', [mo('('), expressionTree(node.a), mo(')')]) : expressionTree(node.a);
      return el('msup', [base, grouped(node.b)]);
    }
    case 'cmp':
      return el('mrow', node.items.flatMap((item, index) => (index ? [mo(COMPARE_SYMBOLS[node.ops[index - 1]]), expressionTree(item)] : [expressionTree(item)])));
    case 'logic':
      return el('mrow', [expressionTree(node.a), mo(node.op === 'and' ? '∧' : '∨'), expressionTree(node.b)]);
    case 'not':
      return el('mrow', [mo('¬'), expressionTree(node.x)]);
    case 'call':
      if (node.fn === 'ln') return el('mrow', [el('mi', ['ln']), mo('\u2061'), mo('('), grouped(node.args[0]), mo(')')]);
      return callTree(node);
    default:
      return el('mrow', []);
  }
}

export function valueTree(shown) {
  if ('text' in shown) return el('mrow', [stringTree(shown.text)]);
  if ('bool' in shown) return el('mrow', [mtext(shown.bool ? '참' : '거짓')]);
  if (shown.items) {
    const parts = [vectorTree(shown.items.map(valueTree))];
    if (shown.factors?.length) parts.push(thinSpace(), unitTree(shown.factors));
    return el('mrow', parts);
  }
  const number = formatNumber(shown.value);
  const sign = number.mantissa.startsWith('-');
  const digits = sign ? number.mantissa.slice(1) : number.mantissa;
  const parts = sign ? [mo('−')] : [];
  parts.push(mn(digits));
  if (number.exponent !== null) parts.push(mo('×'), el('msup', [mn('10'), exponentTree(number.exponent)]));
  if (shown.factors.length) parts.push(thinSpace(), unitTree(shown.factors));
  return el('mrow', parts);
}

// 줄 전체: 정의는 이름 ≔ 식 (= 값), 함수는 f(x) ≔ 식, 값 보기는 식 = 값. 값을 계산하지 못하면 값 자리를 비운다.
export function lineTree(result) {
  const { parsed } = result;
  if (!parsed || !['def', 'eval', 'fn'].includes(parsed.kind)) return null;
  const parts = [];
  if (parsed.kind === 'def') parts.push(nameTree(parsed.name), mo('≔'));
  if (parsed.kind === 'fn') {
    parts.push(el('mrow', [nameTree(parsed.name), mo('\u2061'), mo('('), ...parsed.params.flatMap((param, index) => (index ? [mo(','), nameTree(param)] : [nameTree(param)])), mo(')')]), mo('≔'));
  }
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
