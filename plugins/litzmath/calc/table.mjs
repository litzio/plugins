// 계산 표의 글자 꼴. 문서에는 언어가 calc-table인 코드 블록에 Markdown 표 모양으로 둔다.
//
//   | 구간 | t [s] | v [km/h] = 거리 / t |
//   | --- | --- | --- |
//   | 첫째 | 20 | |
//
// 머리 칸은 ‘이름’, ‘이름 [단위]’, ‘이름 [단위] = 수식’이다. 수식이 있는 열은 행마다 계산하고 칸은 비워 둔다.
// 칸 안의 |는 \|로, | 앞이나 끝의 역슬래시는 \\로 쓴다.

import { isName, parseExpression, readString } from './parse.mjs';
import { CalcError, normalizeSymbols } from './units.mjs';

export const TABLE_LANGUAGE = 'calc-table';

export function escapeCell(text) {
  return String(text ?? '').replace(/[\r\n]+/gu, ' ').replace(/\\(?=[\\|]|$)/gu, '\\\\').replace(/\|/gu, '\\|');
}

// 한 줄을 칸으로 나눈다. 앞뒤의 |는 뺀다.
function splitRow(line) {
  const cells = [];
  let current = '';
  let started = false;
  const text = line.trim();
  for (let at = 0; at < text.length; at += 1) {
    const ch = text[at];
    if (ch === '\\' && (text[at + 1] === '\\' || text[at + 1] === '|')) {
      current += text[at + 1];
      at += 1;
    } else if (ch === '|') {
      if (started || current.trim()) cells.push(current.trim());
      started = true;
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() || !text.endsWith('|')) cells.push(current.trim());
  return cells;
}

const SEPARATOR = /^:?-{1,}:?$/u;

// 머리의 = 는 [단위] 밖의 첫 = 이다(‘t [m=s]’는 수식 열이 아니라 단위가 틀린 값 열이다).
function headerEquals(text) {
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '[') depth += 1;
    else if (text[at] === ']') depth = Math.max(0, depth - 1);
    else if (text[at] === '=' && depth === 0) return at;
  }
  return -1;
}

export function parseHeader(text) {
  const equals = headerEquals(text);
  const head = equals >= 0 ? text.slice(0, equals) : text;
  const formula = equals >= 0 ? text.slice(equals + 1).trim() : null;
  const unitMatch = /^(.*?)\s*\[(.*)\]\s*$/u.exec(head);
  return unitMatch
    ? { name: unitMatch[1].trim(), unit: unitMatch[2].trim(), formula }
    : { name: head.trim(), unit: '', formula };
}

export function headerText({ name, unit, formula }) {
  const parts = [String(name ?? '').trim()];
  if (String(unit ?? '').trim()) parts.push(`[${String(unit).trim()}]`);
  let text = parts.filter(Boolean).join(' ');
  if (formula !== null && formula !== undefined) text = `${text} =${String(formula).trim() ? ` ${String(formula).trim()}` : ''}`.trim();
  return text;
}

// 화면에서 고친 머리를 글자로 썼다가 다시 읽으면 다른 뜻이 되는지 본다(이름에 [단위]나 = 수식을 넣은 경우 등).
// 결과: 고칠 곳을 알리는 글자 또는 null
export function headerProblem(column, at) {
  const trimmed = {
    name: String(column.name ?? '').trim(),
    unit: String(column.unit ?? '').trim(),
    formula: column.formula === null || column.formula === undefined ? null : String(column.formula).trim(),
  };
  const back = parseHeader(headerText(trimmed));
  if (back.name === trimmed.name && back.unit === trimmed.unit && back.formula === trimmed.formula) return null;
  const label = trimmed.name || `${at + 1}열`;
  if (back.name !== trimmed.name) {
    return `‘${label}’ 열 이름에 [ ] 나 = 를 쓸 수 없습니다. 단위는 단위 칸에, 수식은 수식 열에 씁니다.`;
  }
  return `‘${label}’ 열 단위에 [ ] 를 쓸 수 없습니다.`;
}

// 머리 줄에서 알아볼 수 있는 열 이름. 읽지 못하는 표도 이 이름들의 앞선 값을 아래에서 다시 쓰지 않게 한다.
function headerNames(line) {
  return line ? splitRow(line).map((cell) => normalizeSymbols(parseHeader(cell).name)).filter((name) => isName(name)) : [];
}

// 코드 블록의 글자를 표로 읽는다. 결과: { columns: [{ name, unit, formula }], rows: [[칸…]] } 또는 { error, names }
export function parseTableCode(code) {
  const lines = String(code ?? '').replace(/\r/gu, '').split('\n').filter((line) => line.trim());
  const fail = (error) => ({ error, names: headerNames(lines[0]) });
  if (lines.length < 2) return fail('머리 줄과 구분 줄(| --- |)이 있어야 합니다.');
  const header = splitRow(lines[0]);
  const separator = splitRow(lines[1]);
  if (!header.length) return fail('머리 줄에 열이 없습니다.');
  if (separator.length !== header.length || !separator.every((cell) => SEPARATOR.test(cell))) {
    return fail('둘째 줄은 열마다 ---를 쓴 구분 줄이어야 합니다.');
  }
  const columns = header.map(parseHeader);
  const rows = [];
  for (let at = 2; at < lines.length; at += 1) {
    const cells = splitRow(lines[at]);
    if (cells.length > header.length) return fail(`${at - 1}행의 칸이 머리보다 많습니다.`);
    rows.push([...cells, ...Array(header.length - cells.length).fill('')]);
  }
  // 수식 열의 칸은 비어 있어야 한다. 값이 적혀 있으면 덮어쓰지 않도록 표를 그대로 둔다.
  for (const [at, column] of columns.entries()) {
    if (column.formula === null) continue;
    const row = rows.findIndex((cells) => cells[at].trim());
    if (row >= 0) {
      return fail(`수식 열 ‘${column.name || at + 1}’에 값이 적혀 있습니다(${row + 1}행 ‘${rows[row][at]}’). `
        + '값을 쓰려면 문서 탭에서 머리의 ‘= …’를 지우고, 수식을 쓰려면 그 열의 칸을 비웁니다.');
    }
  }
  return { columns, rows };
}

// 표를 코드 블록의 글자로 쓴다. 끝의 빈 행과 수식 열의 칸은 쓰지 않는다.
export function serializeTable({ columns, rows }) {
  const formula = columns.map((column) => column.formula !== null && column.formula !== undefined);
  const body = rows.map((row) => columns.map((_, at) => (formula[at] ? '' : String(row[at] ?? '').trim())));
  while (body.length && body.at(-1).every((cell) => !cell)) body.pop();
  const line = (cells) => `| ${cells.map(escapeCell).join(' | ')} |`.replace(/ {2,}\|/gu, ' |');
  return [line(columns.map(headerText)), line(columns.map(() => '---')), ...body.map(line)].join('\n');
}

function numberLike(node) {
  if (node.t === 'neg' || node.t === 'pos') return numberLike(node.x);
  return node.t === 'num' || node.t === 'qty';
}

// 칸 하나의 종류: blank, number(숫자와 단위), expr(=으로 시작하는 식), text(글자), bad(숫자처럼 시작했지만 읽을 수 없음)
export function classifyCell(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { kind: 'blank' };
  if (trimmed.startsWith('=')) return { kind: 'expr', source: trimmed.slice(1) };
  if (trimmed[0] === '"' || trimmed[0] === '“') {
    const string = readString(trimmed, 0);
    if (string && string.end === trimmed.length) return { kind: 'text', value: string.value };
    return { kind: 'bad', message: '따옴표를 닫지 않았거나 닫는 따옴표 뒤에 글자가 있습니다. 따옴표는 \\"로 씁니다.' };
  }
  if (/^[+\-−]?(?:\d|\.\d)/u.test(trimmed)) {
    try {
      const node = parseExpression(trimmed);
      if (numberLike(node)) return { kind: 'number', node };
    } catch (error) {
      if (!(error instanceof CalcError)) throw error;
      return { kind: 'bad', message: `${error.message} 글자로 쓰려면 "${trimmed.replace(/"/gu, '\\"')}"처럼 따옴표로 감쌉니다.` };
    }
    return { kind: 'bad', message: '숫자 칸에는 숫자와 단위만 씁니다. 계산하려면 = 2 * 60 s처럼 =로 시작합니다.' };
  }
  return { kind: 'text', value: trimmed };
}
