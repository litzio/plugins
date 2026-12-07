import { basename, dirname, extname, join } from 'node:path';
import { findCandidates } from './candidates.mjs';
import { COLUMNS, REASONS, checkCoverage, key, matchRequirements, readRequirements } from './coverage.mjs';
import { EXCLUDE, INVALID_ID_RECORD, NO_CLAUSE_HEADING, cell, idRecord, keepsLines } from './proposals.mjs';
import { referenceTexts, visibleText } from './text.mjs';

export const REQUIREMENTS_SUFFIX = ' 요구사항';

// 3단계 규칙: 고른 원문과 같은 폴더의 `<원문 파일 이름> 요구사항.md`
export function requirementsPathFor(sourcePath) {
  const ext = extname(sourcePath);
  const stem = basename(sourcePath, ext);
  return join(dirname(sourcePath), `${stem}${REQUIREMENTS_SUFFIX}${ext || '.md'}`);
}

const CONFIDENCE_MAP = Object.freeze({ '확신 높음': 'high', '확신 낮음': 'low' });
const REASON_SET = new Set(REASONS);
const ID_PATTERN = /^REQ-\d{4,}$/;

// 평문(글자와 줄바꿈만)인지 확인한다. 서식·링크·수식 등이 있으면 false다.
export function isPlainInlineContent(content) {
  return (content ?? []).every((item) => item.kind === 'text' || item.kind === 'break');
}

// ID 칸이 서식 없는 단일 글자 노드인지 확인한다.
export function isPlainIdCell(content) {
  return Array.isArray(content) && content.length === 1 && content[0].kind === 'text';
}

// 요구사항 문서 계약의 상태 문자열을 화면과 연산에서 쓰기 쉬운 구조로 해석한다.
export function parseStatus(raw) {
  const status = typeof raw === 'string' ? raw.trim() : '';
  if (status === '채택') {
    return { kind: 'accepted', processed: true, confidence: null, reason: null };
  }
  const excluded = /^제외\(([^,()]+)\)$/.exec(status);
  if (excluded && REASON_SET.has(excluded[1])) {
    return { kind: 'excluded', processed: true, confidence: null, reason: excluded[1] };
  }
  if (status === '제안') {
    return { kind: 'proposal', processed: false, confidence: null, reason: null };
  }
  const proposed = /^제안\((확신 높음|확신 낮음)\)$/.exec(status);
  if (proposed) {
    return { kind: 'proposal', processed: false, confidence: CONFIDENCE_MAP[proposed[1]], reason: null };
  }
  const excludeProposed = /^제외 제안\(([^,()]+)(?:, (확신 높음|확신 낮음))?\)$/.exec(status);
  if (excludeProposed && REASON_SET.has(excludeProposed[1])) {
    return {
      kind: 'exclude-proposal',
      processed: false,
      confidence: excludeProposed[2] ? CONFIDENCE_MAP[excludeProposed[2]] : null,
      reason: excludeProposed[1],
    };
  }
  return { kind: 'invalid', processed: false, confidence: null, reason: null };
}

// 묶어 채택 대상: 비서가 확신 높음으로 제안했고 요구사항 문장이 비어 있지 않으며,
// 중복 ID·서식 있는 ID 등 쓰기를 막는 조건이 없는 유효한 제안 행.
// 제외 제안(정보성, 확신 높음)은 제외 후보이므로 묶어 채택에 넣지 않는다.
export function isBulkAcceptTarget(row) {
  const parsed = row.parsed ?? parseStatus(row.status);
  if (parsed.kind !== 'proposal' || parsed.confidence !== 'high') return false;
  if (!row.requirement?.trim()) return false;
  if (!ID_PATTERN.test(row.id ?? '')) return false;
  if (row.plainId === false || row.duplicateId === true) return false;
  if (row.violations?.some((v) => v.rule === 'id' || v.rule === 'duplicate-id')) return false;
  return true;
}

export function matchesReviewFilter(row, filter) {
  const parsed = row.parsed ?? parseStatus(row.status);
  switch (filter) {
    case 'remaining': return !parsed.processed;
    case 'low-confidence': return !parsed.processed && parsed.confidence === 'low';
    case 'accepted': return parsed.kind === 'accepted';
    case 'excluded': return parsed.kind === 'excluded';
    default: return true;
  }
}

// 열 머리가 맞는 요구사항 표의 각 행에 대해 Core 블록 경로와 원시 칸 서식 여부를 읽는다.
function locateTableRows(nodes) {
  const references = referenceTexts(nodes);
  const text = (content) => visibleText(content, references);
  const tables = [];
  for (const node of nodes) {
    if (node.type === 'table' && node.path.length === 1) {
      tables.push({ tableIndex: node.path[0], cells: [] });
    } else if (node.type === 'cell' && node.path.length === 3 && tables.at(-1)?.tableIndex === node.path[0]) {
      const [, row, column] = node.path;
      const cells = tables.at(-1).cells;
      (cells[row] ??= [])[column] = node.content ?? [];
    }
  }

  const located = [];
  tables.forEach(({ tableIndex, cells }, tableOffset) => {
    const [header = [], ...body] = cells;
    if (header.length !== COLUMNS.length || header.some((content, col) => text(content).trim() !== COLUMNS[col])) return;
    body.forEach((rowCells, offset) => {
      const [idContent = [], reqContent = [], statusContent = [], sourceContent = [], quoteContent = []] = rowCells;
      located.push({
        table: tableOffset + 1,
        row: offset + 1,
        tableIndex,
        rowIndex: offset + 1,
        id: text(idContent).trim(),
        plainId: isPlainIdCell(idContent),
        plainRequirement: isPlainInlineContent(reqContent),
        requirement: text(reqContent),
        status: text(statusContent).trim(),
        source: text(sourceContent).trim(),
        quote: text(quoteContent),
      });
    });
  });
  return located;
}

export function buildReviewState({
  sourcePath,
  sourceRevision,
  sourceTitle,
  sourceNodes,
  requirementsPath,
  requirementsRevision = null,
  requirementsExists = false,
  requirementsNodes = null,
}) {
  const candidates = findCandidates(sourceNodes);
  const source = {
    path: sourcePath,
    name: basename(sourcePath),
    title: sourceTitle ?? null,
    revision: sourceRevision,
  };
  const requirements = {
    path: requirementsPath,
    name: basename(requirementsPath),
    exists: requirementsExists,
    revision: requirementsRevision,
  };

  if (!requirementsExists || !requirementsNodes) {
    return {
      source,
      requirements,
      counts: {
        candidates: candidates.length,
        processed: 0,
        remaining: candidates.length,
        missing: candidates.length,
      },
      filterCounts: {
        remaining: 0,
        lowConfidence: 0,
        accepted: 0,
        excluded: 0,
        highConfidenceProposals: 0,
      },
      sections: [],
      missing: candidates,
      unmatchedRows: [],
      violations: [],
    };
  }

  const coverage = checkCoverage(candidates, requirementsNodes);
  const { rows, violations } = readRequirements(requirementsNodes);
  const { candidatesByKey } = matchRequirements(candidates, rows);

  const cellInfoByPos = new Map();
  const idCounts = new Map();
  for (const entry of locateTableRows(requirementsNodes)) {
    cellInfoByPos.set(`${entry.table}:${entry.row}`, entry);
    if (entry.id) idCounts.set(entry.id, (idCounts.get(entry.id) ?? 0) + 1);
  }

  const violationsByPos = new Map();
  for (const violation of violations) {
    if (violation.row === null) continue;
    const posKey = `${violation.table}:${violation.row}`;
    const list = violationsByPos.get(posKey) ?? [];
    list.push(violation);
    violationsByPos.set(posKey, list);
  }

  // 같은 조항·인용의 후보가 여럿이면 행 차례에 맞춰 원문 블록 경로를 연결한다.
  const usedByKey = new Map();
  const sectionsByHeading = new Map();
  const filterCounts = {
    remaining: 0,
    lowConfidence: 0,
    accepted: 0,
    excluded: 0,
    highConfidenceProposals: 0,
  };

  for (const row of rows) {
    const at = key(row.clause, row.quote);
    const matchingCandidates = candidatesByKey.get(at) ?? [];
    const seen = usedByKey.get(at) ?? 0;
    usedByKey.set(at, seen + 1);
    const matched = matchingCandidates.length
      ? matchingCandidates[Math.min(seen, matchingCandidates.length - 1)]
      : null;

    const parsed = parseStatus(row.status);
    const posKey = `${row.table}:${row.row}`;
    const cellInfo = cellInfoByPos.get(posKey);
    const rowViolations = violationsByPos.get(posKey) ?? [];
    const duplicateId = Boolean(row.id && (idCounts.get(row.id) ?? 0) > 1);
    const plainId = cellInfo ? cellInfo.plainId : true;
    const plainRequirement = cellInfo ? cellInfo.plainRequirement : true;
    const rowKey = ID_PATTERN.test(row.id) && !duplicateId ? `id:${row.id}` : `pos:${posKey}`;

    const item = {
      key: rowKey,
      id: row.id,
      table: row.table,
      row: row.row,
      heading: row.heading,
      clause: row.clause,
      requirement: row.requirement,
      status: row.status,
      parsed,
      plainId,
      plainRequirement,
      duplicateId,
      source: row.source,
      quote: row.quote,
      targetPath: matched?.path ?? null,
      location: matched?.location ?? null,
      unmatched: !matched,
      violations: rowViolations,
    };

    if (!parsed.processed) filterCounts.remaining++;
    if (!parsed.processed && parsed.confidence === 'low') filterCounts.lowConfidence++;
    if (parsed.kind === 'accepted') filterCounts.accepted++;
    if (parsed.kind === 'excluded') filterCounts.excluded++;
    if (isBulkAcceptTarget(item)) filterCounts.highConfidenceProposals++;

    const sectionKey = row.heading ?? row.clause ?? NO_CLAUSE_HEADING;
    let section = sectionsByHeading.get(sectionKey);
    if (!section) {
      section = {
        key: sectionKey,
        heading: row.heading ?? (row.clause ? `${row.clause}` : NO_CLAUSE_HEADING),
        clause: row.clause,
        rows: [],
      };
      sectionsByHeading.set(sectionKey, section);
    }
    section.rows.push(item);
  }

  return {
    source,
    requirements,
    counts: coverage.counts,
    filterCounts,
    sections: [...sectionsByHeading.values()],
    missing: coverage.missing,
    unmatchedRows: coverage.unmatchedRows,
    violations: coverage.violations,
  };
}

// 한 행의 채택·고치기·제외 변경을 계획한다. ID·출처·인용 칸과 다른 행은 건드리지 않는다.
export function planRowUpdate({ nodes, id, action, reason, requirement }) {
  if (!idRecord(nodes)) return { error: INVALID_ID_RECORD };
  const targetId = typeof id === 'string' ? id.trim() : '';
  if (!ID_PATTERN.test(targetId)) {
    return { error: { code: 'invalid_id', message: `유효한 요구사항 ID(REQ-0001 꼴)가 아닙니다: ${targetId || '(빈칸)'}` } };
  }

  const located = locateTableRows(nodes);
  const matches = located.filter((row) => row.id === targetId);
  if (matches.length === 0) {
    return { error: { code: 'row_not_found', message: `요구사항 문서에서 ${targetId} 행을 찾지 못했습니다.` } };
  }
  if (matches.length > 1) {
    return { error: { code: 'duplicate_id', message: `요구사항 문서에 ${targetId} 행이 여러 개 있어 자동으로 고치지 않았습니다. 문서에서 중복 ID를 먼저 바로잡으세요.` } };
  }

  const [target] = matches;
  if (!target.plainId) {
    return {
      error: {
        code: 'rich_id',
        message: `${target.id} 행의 ID 칸에 서식이 들어 있어 여기서는 저장할 수 없습니다. 요구사항 문서를 편집기에서 열어 ID 칸의 서식을 지운 뒤 다시 시도하세요.`,
      },
    };
  }

  const currentStatus = parseStatus(target.status);
  const updates = [];
  let nextStatus = target.status;
  let nextRequirement = target.requirement;

  if (action === 'edit') {
    if (!target.plainRequirement) {
      return {
        error: {
          code: 'rich_requirement',
          message: `${target.id} 행의 요구사항 칸에 서식·링크·수식 등이 들어 있어 여기서는 고칠 수 없습니다. 서식을 지키려면 요구사항 문서를 편집기에서 직접 고치세요.`,
        },
      };
    }
    const trimmed = typeof requirement === 'string' ? requirement.trim() : '';
    if (!trimmed) {
      return { error: { code: 'empty_requirement', message: '요구사항 문장이 비어 있습니다. 문장을 입력한 뒤 저장하세요.' } };
    }
    if (trimmed !== target.requirement) {
      updates.push({ path: [target.tableIndex, target.rowIndex, 1], content: cell(trimmed) });
      nextRequirement = trimmed;
    }
  } else if (action === 'accept') {
    if (currentStatus.kind === 'invalid') {
      return {
        error: {
          code: 'invalid_status',
          message: `${target.id} 행의 상태가 요구사항 문서 계약에 맞지 않아 변경하지 않았습니다. 요구사항 문서를 편집기에서 열어 상태를 바로잡으세요.`,
        },
      };
    }
    const hasOverride = typeof requirement === 'string';
    if (hasOverride && !target.plainRequirement) {
      return {
        error: {
          code: 'rich_requirement',
          message: `${target.id} 행의 요구사항 칸에 서식·링크·수식 등이 들어 있어 여기서는 고칠 수 없습니다. 서식을 지키려면 요구사항 문서를 편집기에서 직접 고치세요.`,
        },
      };
    }
    const trimmed = hasOverride ? requirement.trim() : target.requirement.trim();
    if (!trimmed) {
      return { error: { code: 'empty_requirement', message: '요구사항 문장이 비어 있어 채택할 수 없습니다. 문장을 입력한 뒤 채택하세요.' } };
    }
    if (hasOverride && trimmed !== target.requirement) {
      updates.push({ path: [target.tableIndex, target.rowIndex, 1], content: cell(trimmed) });
      nextRequirement = trimmed;
    }
    if (target.status !== '채택') {
      updates.push({ path: [target.tableIndex, target.rowIndex, 2], content: '채택' });
      nextStatus = '채택';
    }
  } else if (action === 'exclude') {
    if (currentStatus.kind === 'invalid') {
      return {
        error: {
          code: 'invalid_status',
          message: `${target.id} 행의 상태가 요구사항 문서 계약에 맞지 않아 변경하지 않았습니다. 요구사항 문서를 편집기에서 열어 상태를 바로잡으세요.`,
        },
      };
    }
    const label = EXCLUDE[reason];
    if (!label) {
      return { error: { code: 'invalid_reason', message: '제외 사유는 informative, duplicate, out-of-scope, other 중 하나여야 합니다.' } };
    }
    const excludedStatus = `제외(${label})`;
    if (target.status !== excludedStatus) {
      updates.push({ path: [target.tableIndex, target.rowIndex, 2], content: excludedStatus });
      nextStatus = excludedStatus;
    }
  } else {
    return { error: { code: 'invalid_action', message: '지원하지 않는 동작입니다. accept, edit, exclude 중 하나를 지정하세요.' } };
  }

  return {
    id: target.id,
    status: nextStatus,
    requirement: nextRequirement,
    changedIds: updates.length ? [target.id] : [],
    updates,
  };
}

// 확신 높은 제안(`제안(확신 높음)`)을 한 번에 채택한다.
// 제외 제안·확신 낮음·중복 ID·서식 있는 ID·빈 문장은 건드리지 않는다.
export function planBulkAccept({ nodes }) {
  if (!idRecord(nodes)) return { error: INVALID_ID_RECORD };
  const located = locateTableRows(nodes);
  const idCounts = new Map();
  for (const row of located) {
    if (row.id) idCounts.set(row.id, (idCounts.get(row.id) ?? 0) + 1);
  }

  const ids = [];
  const updates = [];
  for (const row of located) {
    const duplicateId = Boolean(row.id && (idCounts.get(row.id) ?? 0) > 1);
    if (!isBulkAcceptTarget({ ...row, duplicateId })) continue;
    ids.push(row.id);
    updates.push({ path: [row.tableIndex, row.rowIndex, 2], content: '채택' });
  }

  return { accepted: ids.length, ids, changedIds: ids, updates };
}

// 대상 행(changedIds) 외의 모든 Markdown 줄이 바이트 그대로 같은 순서로 남는지 확인한다.
// 3단계 proposals.mjs의 keepsLines를 그대로 재사용한다.
export function keepsOtherLines(before, after, changedIds) {
  const targets = new Set(changedIds);
  const isTargetRow = (line) => {
    const match = /^\|\s*(REQ-\d{4,})\s*\|/.exec(line);
    return Boolean(match && targets.has(match[1]));
  };
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  if (beforeLines.length !== afterLines.length) return false;
  const unchanged = beforeLines.filter((line) => !isTargetRow(line)).join('\n');
  return keepsLines(unchanged, after);
}
