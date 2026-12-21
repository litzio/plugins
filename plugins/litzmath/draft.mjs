// 화면의 계산서 초안. 블록 목록을 고치지 않고 새 초안을 돌려준다.
// 계산식 블록은 줄마다 한 줄(행)로 보인다. 행의 key는 블록이나 계산식 줄의 id다.
// 계산 표는 한 행이며 열과 행을 id로 가진다: { columns: [{ id, name, unit, formula }], rows: [{ id, cells: { 열 id: 글자 } }] }

import { headerProblem, parseTableCode, serializeTable } from './calc/table.mjs';

let sequence = 0;
const nextId = () => `r${(sequence += 1)}`;

function splitCode(code) {
  const lines = code.split('\n');
  let tail = '';
  while (lines.length > 1 && !lines.at(-1).trim()) tail = `\n${lines.pop()}${tail}`;
  return { lines: lines.map((text) => ({ id: nextId(), text })), tail };
}

// 처리 코드가 읽은 블록(document-model의 readBlocks 꼴)으로 초안을 만든다.
export function createDraft({ title = '', blocks = [] } = {}) {
  return {
    title: title ?? '',
    blocks: blocks.map((block) => {
      if (block.kind === 'table') return tableFromCode(block);
      if (block.kind !== 'calc') return { ...block, id: nextId() };
      const { lines, tail } = splitCode(block.code);
      return { origin: block.origin, kind: 'calc', meta: block.meta ?? null, lines, tail, id: nextId() };
    }),
  };
}

export function emptyCalcBlock(text = '') {
  return { origin: null, kind: 'calc', meta: null, tail: '', id: nextId(), lines: [{ id: nextId(), text }] };
}

export function rows(draft) {
  const list = [];
  for (const block of draft.blocks) {
    if (block.kind === 'calc') {
      block.lines.forEach((line, index) => list.push({
        key: line.id, kind: 'calc', blockId: block.id, text: line.text, first: index === 0, last: index === block.lines.length - 1,
      }));
    } else {
      list.push({ key: block.id, kind: block.kind, blockId: block.id, block });
    }
  }
  return list;
}

function locate(draft, key) {
  for (let blockIndex = 0; blockIndex < draft.blocks.length; blockIndex += 1) {
    const block = draft.blocks[blockIndex];
    if (block.id === key) return { blockIndex, block, lineIndex: -1 };
    if (block.kind === 'calc') {
      const lineIndex = block.lines.findIndex((line) => line.id === key);
      if (lineIndex >= 0) return { blockIndex, block, lineIndex };
    }
  }
  return null;
}

const withBlocks = (draft, blocks) => ({ ...draft, blocks });
const replaceAt = (list, index, ...items) => [...list.slice(0, index), ...items, ...list.slice(index + 1)];
const withLines = (block, lines) => ({ ...block, lines });

export function setTitle(draft, title) {
  return { ...draft, title };
}

export function setText(draft, key, text) {
  const found = locate(draft, key);
  if (!found) return draft;
  const { blockIndex, block, lineIndex } = found;
  if (block.kind === 'calc') {
    if (block.lines[lineIndex].text === text) return draft;
    return withBlocks(draft, replaceAt(draft.blocks, blockIndex, withLines(block, replaceAt(block.lines, lineIndex, { ...block.lines[lineIndex], text }))));
  }
  if (block.kind === 'fixed' || block.text === text) return draft;
  return withBlocks(draft, replaceAt(draft.blocks, blockIndex, { ...block, text }));
}

function headingLevelBefore(blocks, index) {
  for (let at = index; at >= 0; at -= 1) {
    const block = blocks[at];
    if (block?.kind === 'heading' || (block?.kind === 'fixed' && block.type === 'heading')) return block.level;
  }
  return 1;
}

function newBlock(kind, level) {
  if (kind === 'calc') return emptyCalcBlock();
  if (kind === 'table') return emptyTableBlock();
  if (kind === 'heading') return { origin: null, kind: 'heading', level, text: '', id: nextId() };
  return { origin: null, kind: 'paragraph', text: '', id: nextId() };
}

const keyOf = (block) => (block.kind === 'calc' ? block.lines[0].id : block.id);

// key 행 아래에 새 행을 넣는다. key가 null이면 맨 앞이다. 결과: { draft, focus }
export function insertAfter(draft, key, kind) {
  const blocks = draft.blocks;
  const found = key ? locate(draft, key) : null;
  if (key && !found) return { draft, focus: null };
  if (kind === 'calc') {
    if (found?.block.kind === 'calc') {
      const line = { id: nextId(), text: '' };
      const lines = [...found.block.lines.slice(0, found.lineIndex + 1), line, ...found.block.lines.slice(found.lineIndex + 1)];
      return { draft: withBlocks(draft, replaceAt(blocks, found.blockIndex, withLines(found.block, lines))), focus: line.id };
    }
    const at = found ? found.blockIndex + 1 : 0;
    const following = blocks[at];
    if (following?.kind === 'calc') {
      const line = { id: nextId(), text: '' };
      return { draft: withBlocks(draft, replaceAt(blocks, at, withLines(following, [line, ...following.lines]))), focus: line.id };
    }
    const block = newBlock('calc');
    return { draft: withBlocks(draft, [...blocks.slice(0, at), block, ...blocks.slice(at)]), focus: keyOf(block) };
  }
  const block = newBlock(kind, headingLevelBefore(blocks, found ? found.blockIndex : -1));
  if (found?.block.kind === 'calc' && found.lineIndex < found.block.lines.length - 1) {
    // 계산식 블록 가운데에 넣으면 블록을 둘로 나눈다. 뒤쪽은 새 블록이 된다.
    const before = withLines(found.block, found.block.lines.slice(0, found.lineIndex + 1));
    const after = { ...emptyCalcBlock(), lines: found.block.lines.slice(found.lineIndex + 1), tail: found.block.tail };
    const head = { ...before, tail: '' };
    return { draft: withBlocks(draft, replaceAt(blocks, found.blockIndex, head, block, after)), focus: block.id };
  }
  const at = found ? found.blockIndex + 1 : 0;
  return { draft: withBlocks(draft, [...blocks.slice(0, at), block, ...blocks.slice(at)]), focus: block.id };
}

// 행 하나를 지운다. 고정 블록은 지우지 않는다. 결과: { draft, focus }
export function remove(draft, key) {
  const found = locate(draft, key);
  if (!found || found.block.kind === 'fixed') return { draft, focus: key };
  const list = rows(draft);
  const at = list.findIndex((row) => row.key === key);
  const focus = (list[at - 1] ?? list[at + 1])?.key ?? null;
  const { blockIndex, block, lineIndex } = found;
  if (block.kind === 'calc' && block.lines.length > 1) {
    return { draft: withBlocks(draft, replaceAt(draft.blocks, blockIndex, withLines(block, block.lines.filter((_, index) => index !== lineIndex)))), focus };
  }
  return { draft: withBlocks(draft, draft.blocks.filter((_, index) => index !== blockIndex)), focus };
}

// 계산식 한 줄을 blocks[at - 1]과 blocks[at] 사이에 둔다. 맞닿은 쪽이 계산식 블록이면 그 블록에 붙인다.
function placeLine(blocks, at, line) {
  const before = blocks[at - 1];
  if (before?.kind === 'calc') return replaceAt(blocks, at - 1, withLines(before, [...before.lines, line]));
  const after = blocks[at];
  if (after?.kind === 'calc') return replaceAt(blocks, at, withLines(after, [line, ...after.lines]));
  return [...blocks.slice(0, at), { ...emptyCalcBlock(), lines: [line] }, ...blocks.slice(at)];
}

function swap(blocks, a, b) {
  const copy = [...blocks];
  [copy[a], copy[b]] = [copy[b], copy[a]];
  return copy;
}

// 행을 한 칸 위(-1)나 아래(+1)로 옮긴다. 옮길 수 없으면 null.
export function move(draft, key, direction) {
  const found = locate(draft, key);
  if (!found || found.block.kind === 'fixed') return null;
  const { blockIndex, block, lineIndex } = found;
  const blocks = draft.blocks;
  const neighbourIndex = blockIndex + direction;
  const neighbour = blocks[neighbourIndex];
  if (block.kind === 'calc') {
    const target = lineIndex + direction;
    if (target >= 0 && target < block.lines.length) {
      const lines = [...block.lines];
      [lines[lineIndex], lines[target]] = [lines[target], lines[lineIndex]];
      return withBlocks(draft, replaceAt(blocks, blockIndex, withLines(block, lines)));
    }
    if (!neighbour) return null;
    const line = block.lines[lineIndex];
    const rest = block.lines.filter((_, index) => index !== lineIndex);
    if (neighbour.kind === 'calc') {
      // 이웃 계산식 블록의 끝(위로) 또는 처음(아래로)에 붙인다.
      const joined = withLines(neighbour, direction < 0 ? [...neighbour.lines, line] : [line, ...neighbour.lines]);
      const next = replaceAt(blocks, neighbourIndex, joined);
      return withBlocks(draft, rest.length ? replaceAt(next, blockIndex, withLines(block, rest)) : next.filter((_, index) => index !== blockIndex));
    }
    const beyond = blocks[neighbourIndex + direction];
    // 마지막 한 줄이면 블록째 옮긴다. 메타(title 등)가 있는 블록은 이웃에 합치지 않는다.
    if (!rest.length && (beyond?.kind !== 'calc' || block.meta)) return withBlocks(draft, swap(blocks, blockIndex, neighbourIndex));
    // 줄이 빠진 블록을 먼저 정리한 뒤 이웃 너머에 둔다.
    const shrunk = rest.length ? replaceAt(blocks, blockIndex, withLines(block, rest)) : blocks.filter((_, index) => index !== blockIndex);
    const neighbourAt = shrunk.indexOf(neighbour);
    return withBlocks(draft, placeLine(shrunk, direction < 0 ? neighbourAt : neighbourAt + 1, line));
  }
  if (!neighbour) return null;
  if (neighbour.kind === 'calc' && neighbour.lines.length > 1) {
    // 여러 줄 계산식 블록을 지날 때는 한 줄씩 지난다.
    const passing = direction < 0 ? neighbour.lines.at(-1) : neighbour.lines[0];
    const remaining = direction < 0 ? neighbour.lines.slice(0, -1) : neighbour.lines.slice(1);
    const next = replaceAt(blocks, neighbourIndex, withLines(neighbour, remaining));
    return withBlocks(draft, placeLine(next, direction < 0 ? blockIndex + 1 : blockIndex, passing));
  }
  return withBlocks(draft, swap(blocks, blockIndex, neighbourIndex));
}

export function canMove(draft, key, direction) {
  return move(draft, key, direction) !== null;
}

// 처리 코드에 보낼 블록 목록(planSave의 draft)
export function saveBlocks(draft) {
  return draft.blocks.map((block) => {
    if (block.kind === 'calc') {
      return { origin: block.origin, kind: 'calc', code: block.lines.map((line) => line.text).join('\n') + block.tail, ...(block.meta ? { meta: block.meta } : {}) };
    }
    if (block.kind === 'fixed') return { origin: block.origin, kind: 'fixed' };
    if (block.kind === 'figure') return { origin: null, kind: 'figure', image: block.image, alt: block.alt ?? '' };
    if (block.kind === 'table') return { origin: block.origin, kind: 'table', code: tableCode(block), ...(block.meta ? { meta: block.meta } : {}) };
    if (block.kind === 'heading') return { origin: block.origin, kind: 'heading', level: block.level, text: block.text };
    return { origin: block.origin, kind: 'paragraph', text: block.text };
  });
}

export function snapshot(draft) {
  return JSON.stringify({ title: draft.title, blocks: saveBlocks(draft) });
}

export function calcLines(draft) {
  return rows(draft).filter((row) => row.kind === 'calc');
}

// ── 계산 표

const tableRowOf = (columns, cells = []) => ({ id: nextId(), cells: Object.fromEntries(columns.map((column, at) => [column.id, cells[at] ?? ''])) });
const columnOf = ({ name = '', unit = '', formula = null } = {}) => ({ id: nextId(), name, unit, formula });

// 문서의 calc-table 코드 블록을 초안 표로 읽는다. 읽을 수 없으면 broken에 이유를 두고 글자를 그대로 지킨다.
export function tableFromCode(block) {
  const parsed = parseTableCode(block.code);
  const base = { origin: block.origin ?? null, kind: 'table', meta: block.meta ?? null, id: nextId(), code: block.code };
  if (parsed.error) return { ...base, broken: parsed.error, names: parsed.names, columns: [], rows: [] };
  const columns = parsed.columns.map(columnOf);
  const rows = parsed.rows.map((cells) => tableRowOf(columns, cells));
  return { ...base, columns, rows, canonical: serializeTable(tablePlain({ columns, rows })) };
}

// 저장한 글자를 다시 표로 읽어 쓴 꼴(고친 것이 없는지 견줄 때 쓴다)
export function canonicalOf(code) {
  const parsed = parseTableCode(code);
  return parsed.error ? null : serializeTable(parsed);
}

export function emptyTableBlock() {
  const columns = [columnOf(), columnOf()];
  return { origin: null, kind: 'table', meta: null, id: nextId(), code: '', canonical: null, columns, rows: [tableRowOf(columns), tableRowOf(columns), tableRowOf(columns)] };
}

// 계산기에 보낼 표. 읽지 못한 표는 알아본 열 이름만 보낸다.
export function tableItem(block) {
  return block.broken ? { kind: 'table', broken: block.broken, names: block.names ?? [] } : { kind: 'table', ...tablePlain(block) };
}

// 계산기와 글자 꼴이 쓰는 꼴: { columns: [{ name, unit, formula }], rows: [[칸…]] }
export function tablePlain(block) {
  return {
    columns: block.columns.map(({ name, unit, formula }) => ({ name, unit, formula })),
    rows: block.rows.map((row) => block.columns.map((column) => row.cells[column.id] ?? '')),
  };
}

export function tableIsEmpty(block) {
  if (block.broken) return false;
  return block.columns.every((column) => !column.name.trim() && !column.unit.trim() && column.formula === null)
    && block.rows.every((row) => Object.values(row.cells).every((text) => !String(text).trim()));
}

// 저장할 글자. 고치지 않았으면 문서의 원래 글자를 그대로 쓴다(처음부터 빈 표도 지킨다).
// 새로 넣었거나 고친 뒤 빈 표는 저장할 때 뺀다.
export function tableCode(block) {
  if (block.broken) return block.code;
  const code = serializeTable(tablePlain(block));
  if (code === block.canonical) return block.code;
  return tableIsEmpty(block) ? '' : code;
}

// 저장하면 다시 읽을 때 뜻이 바뀌는 머리. 고친 표만 본다(손대지 않은 표는 원래 글자를 그대로 쓴다).
// 결과: [{ blockId, columnId, message }]
export function tableProblems(draft) {
  const problems = [];
  for (const block of draft.blocks) {
    if (block.kind !== 'table' || block.broken) continue;
    const code = tableCode(block);
    if (!code || code === block.code) continue;
    block.columns.forEach((column, at) => {
      const message = headerProblem(column, at);
      if (message) problems.push({ blockId: block.id, columnId: column.id, message });
    });
  }
  return problems;
}

// 수식 열로 바꿀 때 지워질 값의 수
export function filledCells(block, columnId) {
  return block.rows.filter((row) => String(row.cells[columnId] ?? '').trim()).length;
}

function updateTable(draft, blockId, change) {
  const index = draft.blocks.findIndex((block) => block.id === blockId && block.kind === 'table' && !block.broken);
  if (index < 0) return draft;
  const next = change(draft.blocks[index]);
  return next === draft.blocks[index] ? draft : withBlocks(draft, replaceAt(draft.blocks, index, next));
}

export function findTable(draft, blockId) {
  return draft.blocks.find((block) => block.id === blockId && block.kind === 'table') ?? null;
}

export function setCell(draft, blockId, rowId, columnId, text) {
  return updateTable(draft, blockId, (block) => {
    const at = block.rows.findIndex((row) => row.id === rowId);
    if (at < 0 || (block.rows[at].cells[columnId] ?? '') === text) return block;
    return { ...block, rows: replaceAt(block.rows, at, { ...block.rows[at], cells: { ...block.rows[at].cells, [columnId]: text } }) };
  });
}

// field: 'name' | 'unit' | 'formula'
export function setColumn(draft, blockId, columnId, field, value) {
  return updateTable(draft, blockId, (block) => {
    const at = block.columns.findIndex((column) => column.id === columnId);
    if (at < 0 || block.columns[at][field] === value) return block;
    return { ...block, columns: replaceAt(block.columns, at, { ...block.columns[at], [field]: value }) };
  });
}

// at 자리에 빈 행을 넣는다. 결과: { draft, rowId }
export function insertTableRow(draft, blockId, at) {
  let rowId = null;
  const next = updateTable(draft, blockId, (block) => {
    const row = tableRowOf(block.columns);
    rowId = row.id;
    const index = Math.max(0, Math.min(at, block.rows.length));
    return { ...block, rows: [...block.rows.slice(0, index), row, ...block.rows.slice(index)] };
  });
  return { draft: next, rowId };
}

export function removeTableRow(draft, blockId, rowId) {
  return updateTable(draft, blockId, (block) => {
    const rows = block.rows.filter((row) => row.id !== rowId);
    return rows.length === block.rows.length ? block : { ...block, rows };
  });
}

// at 자리에 열을 넣는다. formula가 글자이면 수식 열이다. 결과: { draft, columnId }
export function insertTableColumn(draft, blockId, at, formula = null) {
  let columnId = null;
  const next = updateTable(draft, blockId, (block) => {
    const column = columnOf({ formula });
    columnId = column.id;
    const index = Math.max(0, Math.min(at, block.columns.length));
    return {
      ...block,
      columns: [...block.columns.slice(0, index), column, ...block.columns.slice(index)],
      rows: block.rows.map((row) => ({ ...row, cells: { ...row.cells, [column.id]: '' } })),
    };
  });
  return { draft: next, columnId };
}

// 마지막 남은 열은 지우지 않는다(표를 지우려면 줄 동작의 지우기).
export function removeTableColumn(draft, blockId, columnId) {
  return updateTable(draft, blockId, (block) => {
    if (block.columns.length <= 1 || !block.columns.some((column) => column.id === columnId)) return block;
    return {
      ...block,
      columns: block.columns.filter((column) => column.id !== columnId),
      rows: block.rows.map((row) => {
        const { [columnId]: _removed, ...cells } = row.cells;
        return { ...row, cells };
      }),
    };
  });
}

export function moveTableColumn(draft, blockId, columnId, direction) {
  return updateTable(draft, blockId, (block) => {
    const at = block.columns.findIndex((column) => column.id === columnId);
    const target = at + direction;
    if (at < 0 || target < 0 || target >= block.columns.length) return block;
    const columns = [...block.columns];
    [columns[at], columns[target]] = [columns[target], columns[at]];
    return { ...block, columns };
  });
}

// 값 열과 수식 열을 바꾼다. 수식 열이 되면 칸은 저장하지 않으므로 지운다(되돌리기로 돌아온다).
export function setColumnFormula(draft, blockId, columnId, formula) {
  return updateTable(draft, blockId, (block) => {
    const at = block.columns.findIndex((column) => column.id === columnId);
    if (at < 0) return block;
    const columns = replaceAt(block.columns, at, { ...block.columns[at], formula });
    const rows = formula === null ? block.rows : block.rows.map((row) => ({ ...row, cells: { ...row.cells, [columnId]: '' } }));
    return { ...block, columns, rows };
  });
}

// 계산기에 보낼 차례: 계산식 줄과 계산 표. 결과: [{ key, kind: 'calc', text } | { key, kind: 'table', block }]
export function sheetItems(draft) {
  const items = [];
  for (const block of draft.blocks) {
    if (block.kind === 'calc') block.lines.forEach((line) => items.push({ key: line.id, kind: 'calc', text: line.text }));
    else if (block.kind === 'table') items.push({ key: block.id, kind: 'table', block });
  }
  return items;
}
