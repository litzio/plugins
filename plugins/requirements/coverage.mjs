import { isClause, referenceTexts, visibleText } from './text.mjs';

// 요구사항 문서의 규칙. contracts/requirements-document.md를 따른다.
export const COLUMNS = Object.freeze(['ID', '요구사항', '상태', '출처', '인용']);
export const CONFIDENCES = Object.freeze(['확신 높음', '확신 낮음']);
export const REASONS = Object.freeze(['정보성', '중복', '범위 밖', '기타']);
// 비서가 요구사항이 아니라고 본 것은 사람이 정하기 전까지 제안이다: "제외 제안(사유)" 또는 "제외 제안(사유, 확신 …)".
export const PROPOSED = Object.freeze(['제안', ...CONFIDENCES.map((sure) => `제안(${sure})`),
  ...REASONS.flatMap((reason) => [`제외 제안(${reason})`, ...CONFIDENCES.map((sure) => `제외 제안(${reason}, ${sure})`)])]);
export const FINISHED = Object.freeze(['채택', ...REASONS.map((reason) => `제외(${reason})`)]);
export const MAX_ROWS = 499;
const ID = /^REQ-\d{4,}$/;

// 요구사항 문서의 표를 읽어 행과 표 규칙 위반을 낸다. 열 머리가 틀린 표의 행은 읽지 않는다.
export function readRequirements(nodes) {
  const references = referenceTexts(nodes);
  const text = (content) => visibleText(content, references);
  const tables = [];
  let heading = null;
  for (const node of nodes) {
    if (node.type === 'heading' && node.path.length === 1) heading = text(node.content);
    else if (node.type === 'table' && node.path.length === 1) tables.push({ at: node.path[0], heading, cells: [] });
    else if (node.type === 'cell' && tables.at(-1)?.at === node.path[0]) {
      const [, row, column] = node.path;
      const cells = tables.at(-1).cells;
      (cells[row] ??= [])[column] = text(node.content);
    }
  }

  const rows = [];
  const violations = [];
  const seen = new Map();
  tables.forEach(({ heading: under, cells }, index) => {
    const table = index + 1;
    const place = { heading: under, table };
    const [header = [], ...body] = cells;
    if (header.length !== COLUMNS.length || header.some((name, column) => name?.trim() !== COLUMNS[column])) {
      violations.push({ rule: 'header', ...place, row: null,
        message: `열 머리가 다릅니다. 열 머리는 "${COLUMNS.join(' | ')}"이어야 하며, 이 표의 행은 세지 않았습니다.` });
      return;
    }
    if (body.length > MAX_ROWS) {
      violations.push({ rule: 'rows', ...place, row: null,
        message: `표 하나는 머리 행을 빼고 ${MAX_ROWS}행까지입니다(지금 ${body.length}행). 같은 조항 제목 아래 표를 이어 두세요.` });
    }
    body.forEach((cells, offset) => {
      const [id = '', requirement = '', status = '', source = '', quote = ''] = cells.map((cell) => cell ?? '');
      const row = { ...place, row: offset + 1, id: id.trim(), requirement, status: status.trim(), source: source.trim(), quote };
      const clause = row.source.split(/\s+/).at(-1);
      row.clause = clause && isClause(clause) ? clause : null;
      rows.push(row);
      const at = { ...place, row: row.row, id: row.id };
      if (!ID.test(row.id)) violations.push({ rule: 'id', ...at, message: `ID가 REQ-0001 꼴이 아닙니다: ${row.id || '(빈칸)'}` });
      else if (seen.has(row.id)) {
        const first = seen.get(row.id);
        violations.push({ rule: 'duplicate-id', ...at,
          message: `앞의 표 ${first.table}의 ${first.row}행과 ID가 같습니다: ${row.id}. ID는 문서 안에서 하나여야 합니다.` });
      } else seen.set(row.id, row);
      if (!PROPOSED.includes(row.status) && !FINISHED.includes(row.status)) {
        violations.push({ rule: 'status', ...at,
          message: `허용하지 않는 상태입니다: ${row.status || '(빈칸)'}. 상태는 ${[...PROPOSED, ...FINISHED].join(', ')} 중 하나입니다.` });
      }
    });
  });
  return { rows, violations };
}

export const key = (clause, quote) => JSON.stringify([clause, quote]);

// 누락 점검과 제안 저장은 같은 조항 번호와 인용으로 후보와 행을 맞춘다.
export function matchRequirements(candidates, rows) {
  const rowsByKey = Map.groupBy(rows, (row) => key(row.clause, row.quote));
  const candidatesByKey = Map.groupBy(candidates, (candidate) => key(candidate.clause, candidate.quote));
  // 행이 아예 없는 후보. 같은 인용의 후보가 n개인데 행이 m개(m < n)면 뒤의 n - m개다.
  const seen = new Map();
  const missing = candidates.filter((candidate) => {
    const at = key(candidate.clause, candidate.quote);
    seen.set(at, (seen.get(at) ?? 0) + 1);
    return seen.get(at) > (rowsByKey.get(at)?.length ?? 0);
  });
  const unmatchedRows = rows.filter((row) => !candidatesByKey.has(key(row.clause, row.quote)));
  return { rowsByKey, candidatesByKey, missing, unmatchedRows };
}

export const unmatchedRow = ({ heading, table, row, id, source, quote }) => ({ heading, table, row, id, source, quote });

// 같은 조항에 같은 인용의 후보가 n개면 그 행이 n개 이상이고 모두 채택 또는 제외일 때 n개가 처리된 것이다.
export function checkCoverage(candidates, requirementNodes) {
  const { rows, violations } = readRequirements(requirementNodes);
  const { rowsByKey, candidatesByKey, missing, unmatchedRows } = matchRequirements(candidates, rows);
  const done = (at) => {
    const matched = rowsByKey.get(at) ?? [];
    return matched.length >= candidatesByKey.get(at).length && matched.every((row) => FINISHED.includes(row.status));
  };
  const remaining = candidates.filter((candidate) => !done(key(candidate.clause, candidate.quote)));
  return {
    counts: { candidates: candidates.length, processed: candidates.length - remaining.length, remaining: remaining.length,
      missing: missing.length },
    remaining,
    missing,
    unmatchedRows: unmatchedRows.map(unmatchedRow),
    violations,
  };
}
