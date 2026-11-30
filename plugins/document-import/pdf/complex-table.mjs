import { tableFits, tableHeader } from "./structure.mjs";

function gridRows(part, cellContent) {
  const { grid, table } = part;
  const end = table.notes.reduce((last, note) => Math.min(last, note.r0 ?? last), grid.rows);
  const rows = Array.from({ length: end }, () => ({ cells: [] }));
  for (const cell of grid.cells) {
    if (cell.r0 >= end) continue;
    rows[cell.r0].cells.push({
      column: cell.c0,
      rowspan: cell.r1 - cell.r0,
      colspan: cell.c1 - cell.c0,
      blocks: [{ kind: "paragraph", content: cellContent(cell) }],
    });
  }
  return rows;
}

const headerKey = (rows, count) => JSON.stringify(rows.slice(0, count).map(row =>
  row.cells.map(cell => [cell.column, cell.rowspan, cell.colspan, tableHeader([cell.blocks[0].content])])));

export function complexTable(parts, cellContent, limits) {
  if (!parts.some(({ source: { grid, table } }) => grid?.cells?.some(c =>
    (c.r1 - c.r0 > 1 || c.c1 - c.c0 > 1) &&
    !table.notes.includes(c)))) return null;
  // A continued table keeps the first part's header; a later nonrepeating
  // header stays in the body, with the source part's spans still intact.
  const first = parts[0].source;
  const headerRows = first.table.headerRows;
  const width = first.grid.cols;
  const rows = gridRows(first, cellContent);
  const crosses = (grid, boundary) => grid.cells.some(c => c.r0 < boundary && c.r1 > boundary);
  if (crosses(first.grid, headerRows))
    return { reason: "머리글과 본문을 가로지르는 병합을 풀어 옮김" };
  const header = headerKey(rows, headerRows);
  for (const {source, repeated} of parts.slice(1)) {
    const next = gridRows(source, cellContent);
    const same = repeated && source.table.headerRows === headerRows && !crosses(source.grid, headerRows) &&
      headerKey(next, headerRows) === header;
    if (repeated && !same)
      return { reason: "이어지는 쪽의 머리글 병합 범위가 달라 기존 표 형태로 이음" };
    rows.push(...(same ? next.slice(headerRows) : next));
  }
  if (width > limits.tableColumns || !tableFits(rows.length, width, limits))
    return { reason: "복잡한 표가 행·열·칸 저장 한도를 넘어 기존 표 형태로 옮김" };
  return { grid: "complex", headerRows, rows, cost: rows.reduce((n, row) => n + row.cells.length, 0) };
}

// The source warning can describe both lost spans and suspected graphics.
export function complexTableWarning(source, reason) {
  const { warning } = source;
  const parts = warning?.reason.split(" · ").filter(text => !text.startsWith("병합 칸을 풀어 적음:")) || [];
  if (reason) parts.push(reason);
  return parts.length ? { code: warning?.code === "table-cell-graphic" ? warning.code : "table-unmerged",
    reason: parts.join(" · ") } : null;
}
