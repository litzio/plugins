// 계산식의 수식 나무(calc/mathml.mjs)를 TeX로 옮겨 KaTeX로 조판한다.
// 계산과 같은 구문 나무에서 나오므로 보이는 묶음이 실제 계산 순서와 어긋나지 않는다.

import katex from 'katex';

const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\u3040-\u30ff\u3400-\u9fff]/u;
const RUNS = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\u3040-\u30ff\u3400-\u9fff]+|[^\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\u3040-\u30ff\u3400-\u9fff]+/gu;
const OPERATOR_NAMES = new Set(['ln', 'max', 'min', 'sum', 'length', 'sqrt', 'abs', 'vec']);
const OPERATORS = {
  '≔': '=', '·': '\\cdot ', '−': '-', '×': '\\times ', '\u2061': '', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '==': '=',
  '∧': '\\land ', '∨': '\\lor ', '¬': '\\lnot ', '→': '\\to ', '←': '\\gets ', ',': ',\\,', '<': '\\lt ', '>': '\\gt ', '%': '\\%',
};
const CLOSING = { '(': ')', '[': ']' };
const TALL = /\\d?frac|\\begin|\\sqrt|\\overrightarrow/u;

const TEXT_ESCAPES = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '%': '\\%', _: '\\_', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' };
const escapeText = (text) => text.replace(/[\\{}$&#%_^~]/gu, (char) => TEXT_ESCAPES[char]);
const isOp = (node, text) => node?.tag === 'mo' && node.children[0] === text;
const isUpright = (node) => (node?.tag === 'mi' && node.attrs?.mathvariant === 'normal') || (node?.tag === 'msup' && isUpright(node.children[0]));

// 이름: 한글은 본문 글꼴로 곧게, 한 글자 로마자·그리스 문자는 기울여, 두 글자 이상은 한 낱말로 쓴다.
function nameTex(text, word = 'mathit') {
  if (OPERATOR_NAMES.has(text)) return `\\operatorname{${text}}`;
  return (text.match(RUNS) ?? []).map((run) => {
    if (HANGUL.test(run)) return `\\text{${run}}`;
    const safe = run.replace(/[\\{}$&#%_^~]/gu, (char) => (char === '_' ? '\\_' : `\\text{${TEXT_ESCAPES[char]}}`));
    if ([...run].length === 1 || /^\p{Nd}+$/u.test(run)) return safe;
    return `\\${word}{${safe}}`;
  }).join('');
}

// 단위: 늘 곧은 글자다.
export function unitSymbolTex(symbol) {
  return symbol.replace(/°([CF])|°|[a-zA-Z]+|./gu, (part, scale) => {
    if (scale) return `\\text{°}\\kern-0.14em\\mathrm{${scale}}`;
    if (part === '°') return '\\text{°}';
    if (part === 'Ω') return '\\Omega ';
    if (part === 'Δ') return '\\Delta ';
    if (part === 'μ' || part === 'µ') return '\\text{µ}';
    if (/^[a-zA-Z]+$/u.test(part)) return `\\mathrm{${part}}`;
    return `\\text{${escapeText(part)}}`;
  });
}

// 정수부가 다섯 자리를 넘으면 세 자리마다 가는 띄어쓰기를 둔다.
function numberTex(text) {
  const match = /^(\d+)(\.\d+)?$/u.exec(text);
  if (!match || match[1].length < 5) return text;
  return match[1].replace(/\B(?=(\d{3})+$)/gu, '\\,') + (match[2] ?? '');
}

function rowsTex(node, inFraction) {
  const lines = node.children.map((row) => row.children.map((cell) => listTex(cell.children, inFraction)).join(' & '));
  // 분수가 든 행은 위아래 분수와 붙지 않게 벌린다.
  return lines.join(lines.some((line) => /\\d?frac/u.test(line)) ? ' \\\\[1.1em] ' : ' \\\\ ');
}

function listTex(children, inFraction) {
  const out = [];
  for (let at = 0; at < children.length; at += 1) {
    const child = children[at];
    const next = children[at + 1];
    if (isOp(child, '{') && next?.tag === 'mtable') {
      out.push(`\\begin{cases}${rowsTex(next, inFraction)}\\end{cases}`);
      at += 1;
      continue;
    }
    if (isOp(child, '[') && next?.tag === 'mtable' && isOp(children[at + 2], ']')) {
      out.push(`\\begin{bmatrix}${rowsTex(next, inFraction)}\\end{bmatrix}`);
      at += 2;
      continue;
    }
    if (isOp(child, '|')) {
      const end = children.findIndex((item, index) => index > at && isOp(item, '|'));
      if (end > 0) {
        out.push(`\\left|${listTex(children.slice(at + 1, end), inFraction)}\\right|`);
        at = end;
        continue;
      }
    }
    if (isOp(child, '(') || isOp(child, '[')) {
      const open = child.children[0];
      let depth = 0;
      let end = -1;
      for (let index = at; index < children.length && end < 0; index += 1) {
        if (isOp(children[index], open)) depth += 1;
        else if (isOp(children[index], CLOSING[open]) && (depth -= 1) === 0) end = index;
      }
      if (end > 0) {
        const inner = listTex(children.slice(at + 1, end), inFraction);
        out.push(TALL.test(inner) ? `\\mathopen{}\\left${open}${inner}\\right${CLOSING[open]}\\mathclose{}` : `${open}${inner}${CLOSING[open]}`);
        at = end;
        continue;
      }
    }
    // 단위 사이의 가운뎃점은 곱셈처럼 벌리지 않는다.
    if (isOp(child, '·') && isUpright(next) && isUpright(children[at - 1])) {
      out.push('{\\cdot}');
      continue;
    }
    out.push(treeTex(child, inFraction));
  }
  return out.join('');
}

function hasOperator(node, pattern) {
  if (typeof node === 'string') return false;
  if (node.tag === 'mfrac') return pattern.source.includes('/');
  if (node.tag === 'mo') return pattern.test(node.children[0]);
  if (node.tag !== 'mrow') return false;
  let depth = 0;
  return node.children.some((child) => {
    if (isOp(child, '(') || isOp(child, '[')) depth += 1;
    if (isOp(child, ')') || isOp(child, ']')) depth -= 1;
    return depth === 0 && hasOperator(child, pattern);
  });
}

const slashed = (node, pattern) => (hasOperator(node, pattern) ? `(${treeTex(node, 'line')})` : treeTex(node, 'line'));

// inFraction: 분수 안(true)에서는 겹친 분수를 작게, 'line'이면 한 줄로 쓴다.
export function treeTex(node, inFraction = false) {
  if (typeof node === 'string') return `\\text{${escapeText(node)}}`;
  const { tag, children, attrs } = node;
  switch (tag) {
    case 'math':
    case 'mrow':
      return listTex(children, inFraction);
    case 'mi':
      return attrs?.mathvariant === 'normal' ? unitSymbolTex(children[0]) : nameTex(children[0]);
    case 'mn':
      return numberTex(children[0]);
    case 'mo':
      return OPERATORS[children[0]] ?? children[0];
    case 'mtext':
      if (children[0] === ' 일 때') return '\\,\\text{일 때}';
      return `\\text{${escapeText(children[0].replace(/^“(.*)”$/su, '$1'))}}`;
    case 'mspace':
      return '\\,';
    case 'mfrac':
      // 'line': 표 머리처럼 낮은 자리에서는 분수를 빗금 한 줄로 쓰고 묶음은 괄호로 지킨다.
      if (inFraction === 'line') return `${slashed(children[0], /[+−]/u)}\\,/\\,${slashed(children[1], /[+−·×/]/u)}`;
      return `\\${inFraction ? 'frac' : 'dfrac'}{${treeTex(children[0], true)}}{${treeTex(children[1], true)}}`;
    case 'msqrt':
      return `\\sqrt{${listTex(children, inFraction)}}`;
    case 'msup':
      return `{${treeTex(children[0], inFraction)}}^{${treeTex(children[1], true)}}`;
    case 'msub': {
      // 설명하는 아래첨자(두 글자 이상)는 곧게 쓴다.
      const sub = children[1];
      const text = sub.tag === 'mi' ? nameTex(sub.children[0], 'mathrm') : treeTex(sub, true);
      return `{${treeTex(children[0], inFraction)}}_{${text}}`;
    }
    case 'mover':
      return `\\overrightarrow{${treeTex(children[0], inFraction)}}`;
    case 'mtable':
      return `\\begin{array}{l}${rowsTex(node, inFraction)}\\end{array}`;
    default:
      return listTex(children, inFraction);
  }
}

const cache = new Map();

// TeX → HTML. 같은 식은 한 번만 조판한다.
export function typeset(tex) {
  let html = cache.get(tex);
  if (html === undefined) {
    html = katex.renderToString(`\\displaystyle ${tex}`, { throwOnError: false, strict: false, output: 'html', trust: false });
    if (cache.size > 4000) cache.clear();
    cache.set(tex, html);
  }
  return html;
}

export const typesetTree = (tree) => typeset(treeTex(tree));

// 문서의 수식 블록(LaTeX 원문)
export function typesetSource(latex) {
  return katex.renderToString(latex, { throwOnError: false, strict: false, output: 'html', trust: false, displayMode: true });
}
