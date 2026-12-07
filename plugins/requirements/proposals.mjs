import { COLUMNS, MAX_ROWS, key, matchRequirements, readRequirements, unmatchedRow } from './coverage.mjs';
import { headingClause, referenceTexts, visibleText } from './text.mjs';

// 제안 저장의 규칙. contracts/requirements-document.md를 따른다. 리치오 SDK 없이 돈다.
export const CONFIDENCE = Object.freeze({ high: '확신 높음', low: '확신 낮음' });
export const EXCLUDE = Object.freeze({ informative: '정보성', duplicate: '중복', 'out-of-scope': '범위 밖', other: '기타' });
export const NO_CLAUSE_HEADING = '조항 없음';
export const ID_RECORD = '마지막으로 붙인 ID: ';

export const proposalStatus = ({ confidence, exclude }) =>
  exclude ? `제외 제안(${EXCLUDE[exclude]}, ${CONFIDENCE[confidence]})` : `제안(${CONFIDENCE[confidence]})`;

// 칸 글자. 줄바꿈은 표 칸의 줄바꿈으로 쓴다.
export const cell = (text) => !text.includes('\n') ? text
  : text.split('\n').flatMap((line, at) => [...(at ? [{ kind: 'break' }] : []), ...(line ? [{ kind: 'text', text: line }] : [])]);

const formatId = (number) => `REQ-${String(number).padStart(4, '0')}`;
const topText = (nodes) => {
  const references = referenceTexts(nodes);
  return (node) => visibleText(node.content, references);
};

// 원문의 조항 번호마다 제목 글자. 원문 순서다.
export function clauseHeadings(nodes) {
  const text = topText(nodes);
  const headings = new Map();
  for (const node of nodes) {
    if (node.type !== 'heading' || node.path.length !== 1) continue;
    const heading = text(node);
    const clause = headingClause(heading);
    if (clause && !headings.has(clause)) headings.set(clause, heading);
  }
  return headings;
}

export const INVALID_ID_RECORD = Object.freeze({
  code: 'invalid_id_record',
  message: '요구사항 문서의 ID 기록이 없거나 형식이 다릅니다. 첫 제목 앞에 마지막으로 붙인 ID를 정확한 `마지막으로 붙인 ID: REQ-0042` 형식의 문단 하나로 복구하세요. 메모가 있으면 별도 문단으로 옮기세요.',
});

export function idRecord(nodes) {
  const text = topText(nodes);
  const firstHeading = nodes.find((node) => node.type === 'heading' && node.path.length === 1)?.path[0] ?? Infinity;
  const records = nodes.filter((node) => node.type === 'paragraph' && node.path.length === 1
    && node.path[0] < firstHeading && text(node).startsWith(ID_RECORD));
  if (records.length !== 1) return null;
  const [{ path, content }] = records;
  if (content?.length !== 1 || content[0].kind !== 'text') return null;
  const value = content[0].text.slice(ID_RECORD.length);
  return /^REQ-\d{4,}$/u.test(value) ? { index: path[0], number: BigInt(value.slice(4)) } : null;
}

// 열 머리가 틀린 표도 첫 칸에 남아 있는 ID는 센다.
function largestId(nodes, recorded) {
  const text = topText(nodes);
  let largest = recorded;
  for (const node of nodes) {
    if (node.type !== 'cell' || node.path.length !== 3 || node.path[1] === 0 || node.path[2] !== 0) continue;
    const match = /^REQ-(\d+)$/u.exec(text(node).trim());
    if (match && BigInt(match[1]) > largest) largest = BigInt(match[1]);
  }
  return largest;
}

// 저장할 행을 정한다. nodes는 요구사항 문서의 노드 투영이며 문서가 없으면 null이다.
export function planProposals({ sourceName, candidates, headings, proposals, nodes }) {
  const recorded = nodes && idRecord(nodes);
  if (nodes && !recorded) return { error: INVALID_ID_RECORD };
  const { rowsByKey, candidatesByKey, missing, unmatchedRows } = matchRequirements(candidates, nodes ? readRequirements(nodes).rows : []);
  const order = new Map([...candidatesByKey.keys()].map((at, index) => [at, index]));
  const unmatchedClauses = new Set(unmatchedRows.map((row) => row.clause));
  const blockedClauses = new Set();

  const groups = Map.groupBy(proposals.map((proposal, at) => ({ ...proposal, clause: proposal.clause ?? null, at })),
    (proposal) => key(proposal.clause, proposal.quote));
  const rejected = [];
  let skipped = 0;
  const accepted = [];
  for (const [at, group] of groups) {
    const { clause, quote } = group[0];
    const reject = (reason) => rejected.push(...group.map(() => ({ clause, quote, reason })));
    const count = candidatesByKey.get(at)?.length ?? 0;
    const existing = rowsByKey.get(at)?.length ?? 0;
    if (!count) {
      reject('원문 후보에 이 조항과 인용의 문장이 없습니다. find-candidates가 낸 clause와 quote를 글자 그대로 옮기세요.');
    } else if (group.some((proposal) => !proposal.exclude && !proposal.requirement?.trim())) {
      reject('요구사항 문장이 빈 제안이 있어 이 후보의 제안을 모두 저장하지 않았습니다. 요구사항이 아니면 exclude에 사유를 넣으세요.');
    } else if (existing >= count) {
      skipped += group.length;
    } else if (unmatchedClauses.has(clause)) {
      blockedClauses.add(clause);
      reject('이 조항에 원문 후보와 맞지 않는 기존 행이 있어 누락을 보충하지 않았습니다. 인용을 원문대로 바로잡거나 직접 처리하세요.');
    } else if (existing > 0 && group.length > count - existing) {
      reject('같은 조항과 인용의 제안 수가 부족한 행 수보다 많아 이 그룹을 저장하지 않았습니다. 빠진 제안만 담아 다시 부르세요.');
    } else {
      accepted.push(...group);
    }
  }

  const place = (clause) => clause === null ? -1 : [...headings.keys()].indexOf(clause);
  accepted.sort((a, b) => place(a.clause) - place(b.clause) || order.get(key(a.clause, a.quote)) - order.get(key(b.clause, b.quote)) || a.at - b.at);
  let next = (recorded ? largestId(nodes, recorded.number) : 0n) + 1n;
  const sections = [];
  for (const proposal of accepted) {
    if (sections.at(-1)?.clause !== proposal.clause) {
      sections.push({ clause: proposal.clause, heading: proposal.clause === null ? NO_CLAUSE_HEADING : headings.get(proposal.clause), rows: [] });
    }
    sections.at(-1).rows.push([formatId(next++), cell(proposal.requirement?.trim() ?? ''), proposalStatus(proposal),
      proposal.clause === null ? sourceName : `${sourceName} ${proposal.clause}`, cell(proposal.quote)]);
  }
  const blocked = blockedClauses.size ? {
    missing: missing.filter((candidate) => blockedClauses.has(candidate.clause)),
    unmatchedRows: unmatchedRows.filter((row) => blockedClauses.has(row.clause)).map(unmatchedRow),
  } : undefined;
  return { sections, place, recordIndex: recorded?.index, added: accepted.length, skipped, rejected, blocked,
    lastId: accepted.length ? formatId(next - 1n) : null };
}

const chunks = (rows) => Array.from({ length: Math.ceil(rows.length / MAX_ROWS) }, (_, at) => rows.slice(at * MAX_ROWS, (at + 1) * MAX_ROWS));
const tables = (rows) => chunks(rows).map((chunk) => ({ kind: 'table', rows: [[...COLUMNS], ...chunk] }));
export const idRecordBlock = (plan) => ({ kind: 'paragraph', text: ID_RECORD + plan.lastId });

// 새 요구사항 문서의 공식 작성 입력.
export function authoringFor(title, plan) {
  const blocks = [idRecordBlock(plan)];
  for (const section of plan.sections) blocks.push({ kind: 'heading', level: 1, text: section.heading }, ...tables(section.rows));
  return { title, inputs: [{ key: 'requirements', blocks }] };
}

// 있는 요구사항 문서에 행을 더하는 고치기. 뒤에서 앞으로 적용하도록 최상위 블록 차례가 큰 것부터 낸다.
// 고치기는 { index, remove, blocks }다: index에서 블록 remove개를 빼고 그 자리에 blocks를 넣는다.
// 공개 SDK에 표의 행 넣기가 없어서 행을 더할 표는 빼고 기존 칸 내용 그대로에 새 행을 붙인 표로 다시 넣는다.
export function editsFor(nodes, plan, bodyEnd) {
  const text = topText(nodes);
  const top = nodes.filter((node) => node.path.length === 1);
  const headings = [];
  top.forEach((node, at) => {
    if (node.type !== 'heading') return;
    const heading = text(node);
    const clause = headingClause(heading) ?? (heading.trim() === NO_CLAUSE_HEADING ? null : undefined);
    let start = node.path[0];
    for (let before = at - 1; top[before]?.type === 'target' && top[before].path[0] === start - 1; before--) start--;
    headings.push({ index: node.path[0], start, clause,
      order: clause === undefined || (clause !== null && plan.place(clause) < 0) ? undefined : plan.place(clause) });
  });
  headings.forEach((heading, at) => { heading.end = headings[at + 1]?.start ?? bodyEnd; });
  const cells = new Map();
  for (const node of nodes) {
    if (node.type !== 'cell' || node.path.length !== 3) continue;
    const [table, row, column] = node.path;
    ((cells.get(table) ?? cells.set(table, []).get(table))[row] ??= [])[column] = node.content ?? [];
  }

  const edits = new Map();
  const edit = (index, remove, blocks) => {
    const found = edits.get(index);
    if (found) { found.remove += remove; found.blocks.push(...blocks); } else edits.set(index, { index, remove, blocks });
  };
  for (const section of plan.sections) {
    const found = headings.find((heading) => heading.clause === section.clause);
    if (!found) {
      const before = headings.find((heading) => heading.order !== undefined && heading.order > plan.place(section.clause));
      edit(before?.start ?? bodyEnd, 0, [{ kind: 'heading', level: 1, text: section.heading }, ...tables(section.rows)]);
      continue;
    }
    const last = top.filter((node) => node.type === 'table' && node.path[0] > found.index && node.path[0] < found.end).at(-1);
    const rows = last && cells.get(last.path[0]);
    const plain = rows && !last.caption?.length && !last.notes?.length && !last.label && last.grid !== 'complex'
      && rows[0]?.length === COLUMNS.length && rows[0].every((content, column) => visibleText(content, new Map()).trim() === COLUMNS[column]);
    const room = plain ? MAX_ROWS - (rows.length - 1) : 0;
    if (room > 0) {
      const filled = section.rows.slice(0, room);
      edit(last.path[0], 1, [{ kind: 'table', rows: [...rows, ...filled] }, ...tables(section.rows.slice(room))]);
    } else edit(found.end, 0, tables(section.rows));
  }
  return [...edits.values()].sort((a, b) => b.index - a.index);
}

// ID 기록을 갱신하기 전에 기존 Markdown 줄이 모두 같은 순서로 남는지 확인한다.
export function keepsLines(before, after) {
  const kept = before.split('\n');
  let at = 0;
  for (const line of after.split('\n')) if (at < kept.length && line === kept[at]) at++;
  return at === kept.length;
}
