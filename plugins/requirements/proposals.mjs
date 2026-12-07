import { COLUMNS, MAX_ROWS, key, readRequirements } from './coverage.mjs';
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

// 문서 글자에 있는 가장 큰 ID 번호. ID 기록 문단과 열 머리가 틀린 표의 ID도 센다.
export function largestId(nodes) {
  const text = topText(nodes);
  let largest = 0;
  for (const node of nodes) {
    for (const [, digits] of text(node).matchAll(/REQ-(\d+)/g)) largest = Math.max(largest, Number(digits));
  }
  return largest;
}

// 저장할 행을 정한다. nodes는 요구사항 문서의 노드 투영이며 문서가 없으면 null이다.
// 후보에 없는 제안과 요구사항 문장이 빈 제안은 그 후보의 제안을 모두 거절하고, 이미 행이 있는 후보의 제안은 건너뛴다.
export function planProposals({ sourceName, candidates, headings, proposals, nodes }) {
  const order = new Map();
  candidates.forEach((candidate, at) => { if (!order.has(key(candidate.clause, candidate.quote))) order.set(key(candidate.clause, candidate.quote), at); });
  const rowsFor = new Set((nodes ? readRequirements(nodes).rows : []).map((row) => key(row.clause, row.quote)));

  const groups = Map.groupBy(proposals.map((proposal, at) => ({ ...proposal, clause: proposal.clause ?? null, at })),
    (proposal) => key(proposal.clause, proposal.quote));
  const rejected = [];
  let skipped = 0;
  const accepted = [];
  for (const [at, group] of groups) {
    const { clause, quote } = group[0];
    const reason = !order.has(at)
      ? '원문 후보에 이 조항과 인용의 문장이 없습니다. find-candidates가 낸 clause와 quote를 글자 그대로 옮기세요.'
      : group.some((proposal) => !proposal.exclude && !proposal.requirement?.trim())
        ? '요구사항 문장이 빈 제안이 있어 이 후보의 제안을 모두 저장하지 않았습니다. 요구사항이 아니면 exclude에 사유를 넣으세요.'
        : null;
    if (reason) rejected.push(...group.map(() => ({ clause, quote, reason })));
    else if (rowsFor.has(at)) skipped += group.length;
    else accepted.push(...group);
  }

  const place = (clause) => clause === null ? -1 : [...headings.keys()].indexOf(clause);
  accepted.sort((a, b) => place(a.clause) - place(b.clause) || order.get(key(a.clause, a.quote)) - order.get(key(b.clause, b.quote)) || a.at - b.at);
  let next = (nodes ? largestId(nodes) : 0) + 1;
  const sections = [];
  for (const proposal of accepted) {
    if (sections.at(-1)?.clause !== proposal.clause) {
      sections.push({ clause: proposal.clause, heading: proposal.clause === null ? NO_CLAUSE_HEADING : headings.get(proposal.clause), rows: [] });
    }
    sections.at(-1).rows.push([formatId(next++), cell(proposal.requirement?.trim() ?? ''), proposalStatus(proposal),
      proposal.clause === null ? sourceName : `${sourceName} ${proposal.clause}`, cell(proposal.quote)]);
  }
  return { sections, place, added: accepted.length, skipped, rejected, lastId: accepted.length ? formatId(next - 1) : null };
}

const chunks = (rows) => Array.from({ length: Math.ceil(rows.length / MAX_ROWS) }, (_, at) => rows.slice(at * MAX_ROWS, (at + 1) * MAX_ROWS));
const tables = (rows) => chunks(rows).map((chunk) => ({ kind: 'table', rows: [[...COLUMNS], ...chunk] }));
const record = (plan) => ({ kind: 'paragraph', text: ID_RECORD + plan.lastId });

// 새 요구사항 문서의 공식 작성 입력.
export function authoringFor(title, plan) {
  const blocks = [record(plan)];
  for (const section of plan.sections) blocks.push({ kind: 'heading', level: 1, text: section.heading }, ...tables(section.rows));
  return { title, inputs: [{ key: 'requirements', blocks }] };
}

// 있는 요구사항 문서에 행을 더하는 고치기. 뒤에서 앞으로 적용하도록 최상위 블록 차례가 큰 것부터 낸다.
// 고치기는 { index, remove, blocks }다: index에서 블록 remove개를 빼고 그 자리에 blocks를 넣는다.
// 공개 SDK에 표의 행 넣기가 없어서 행을 더할 표는 빼고 기존 칸 내용 그대로에 새 행을 붙인 표로 다시 넣는다.
export function editsFor(nodes, plan, bodyEnd) {
  const text = topText(nodes);
  const top = nodes.filter((node) => node.path.length === 1);
  const headings = top.filter((node) => node.type === 'heading').map((node) => {
    const heading = text(node);
    const clause = headingClause(heading) ?? (heading.trim() === NO_CLAUSE_HEADING ? null : undefined);
    return { index: node.path[0], clause, order: clause === undefined || (clause !== null && plan.place(clause) < 0) ? undefined : plan.place(clause) };
  });
  headings.forEach((heading, at) => { heading.end = headings[at + 1]?.index ?? bodyEnd; });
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
  const recorded = top.find((node) => node.type === 'paragraph' && text(node).startsWith(ID_RECORD));
  if (recorded) edit(recorded.path[0], 1, [record(plan)]);
  else edit(1, 0, [record(plan)]);

  for (const section of plan.sections) {
    const found = headings.find((heading) => heading.clause === section.clause);
    if (!found) {
      const before = headings.find((heading) => heading.order !== undefined && heading.order > plan.place(section.clause));
      edit(before?.index ?? bodyEnd, 0, [{ kind: 'heading', level: 1, text: section.heading }, ...tables(section.rows)]);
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

// 고친 문서의 Markdown이 원래 Markdown의 줄을 순서대로 모두 담는지 본다. ID 기록 줄은 바뀌어도 된다.
export function keepsLines(before, after) {
  const kept = before.split('\n').filter((line) => !line.startsWith(ID_RECORD));
  let at = 0;
  for (const line of after.split('\n')) if (at < kept.length && line === kept[at]) at++;
  return at === kept.length;
}
