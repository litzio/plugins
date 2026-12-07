import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { findCandidates } from '../candidates.mjs';
import { COLUMNS, MAX_ROWS, PROPOSED, checkCoverage, readRequirements } from '../coverage.mjs';
import { ID_RECORD, authoringFor, clauseHeadings, editsFor, idRecordBlock, keepsLines, planProposals } from '../proposals.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const specNodes = fixture('obc-customer-spec.inspect.json').nodes;
const candidates = findCandidates(specNodes);
const headings = clauseHeadings(specNodes);
const answers = fixture('obc-customer-spec.answers.json').sentences;
const sourceName = 'obc-customer-spec.md';

// 정해 둔 제안 목록: 정답표의 규범 문장은 요구사항(나눌 수 있으면 둘), 정보성 문장은 제외 제안.
const fixedProposals = answers.flatMap(({ clause, quote, normative, splittable }, at) => !normative
  ? [{ clause, quote, confidence: 'high', exclude: 'informative' }]
  : (splittable ? [1, 2] : [1]).map((part) => ({ clause, quote, requirement: `요구사항 ${at + 1}-${part}`, confidence: at % 3 ? 'high' : 'low' })));

// 문서를 최상위 블록 목록(작성 입력의 블록 꼴)으로 두고 공개 노드 투영과 같은 모양을 만든다. 본문 블록은 path 1부터다.
const content = (value) => typeof value === 'string' ? (value ? [{ kind: 'text', text: value }] : []) : value;
function project(blocks) {
  return blocks.flatMap((block, at) => {
    const index = at + 1;
    if (block.kind !== 'table') return [{ path: [index], type: block.kind, ...(block.level ? { level: block.level } : {}),
      ...(block.label ? { label: block.label } : {}), content: content(block.text) }];
    return [{ path: [index], type: 'table' }, ...block.rows.flatMap((cells, row) => cells.map((value, column) =>
      ({ path: [index, row, column], type: 'cell', header: row === 0, content: content(value) })))];
  });
}
// 고치기를 적용한다. 행을 더한 표의 기존 칸은 노드 투영의 content 그대로 들어온다.
function apply(blocks, edits) {
  const next = [...blocks];
  for (const { index, remove, blocks: inserted } of edits) next.splice(index - 1, remove, ...inserted);
  return next;
}
function save(blocks, proposals) {
  const nodes = blocks && project(blocks);
  const plan = planProposals({ sourceName, candidates, headings, proposals, nodes });
  const after = !plan.added ? blocks : blocks ? apply(blocks, editsFor(nodes, plan, blocks.length + 1)) : authoringFor('요구사항', plan).inputs[0].blocks;
  if (blocks && plan.added) after[plan.recordIndex - 1] = idRecordBlock(plan);
  return { plan, blocks: after };
}
const ids = (blocks) => readRequirements(project(blocks)).rows.map((row) => row.id);

test('기존 문서의 ID 기록이 없거나 깨졌으면 새 행을 저장하지 않고 기록 복구를 요청한다', () => {
  const { blocks } = save(null, fixedProposals.slice(0, 1));
  for (const edited of [blocks.slice(1), [{ kind: 'paragraph', text: `${ID_RECORD}REQ-1` }, ...blocks.slice(1)]]) {
    const result = save(edited, fixedProposals.slice(1, 2));
    assert.equal(result.plan.error?.code, 'invalid_id_record');
    assert.match(result.plan.error.message, /복구/);
    assert.deepEqual(result.blocks, edited);
  }
});

test('ID 기록보다 표의 ID가 크면 그 다음 번호를 쓰고 메모에 나온 번호는 세지 않는다', () => {
  const { blocks } = save(null, fixedProposals.slice(0, 1));
  blocks[2].rows[1][0] = 'REQ-0042';
  blocks[2].rows[1][1] = 'REQ-9000 관련 메모';
  blocks.push({ kind: 'paragraph', text: 'REQ-9999 관련 메모' });
  assert.equal(save(blocks, fixedProposals.slice(1, 2)).plan.lastId, 'REQ-0043');
});

test('ID 기록 문단에 덧붙인 메모나 서식이 있으면 문단을 교체하지 않는다', () => {
  const { blocks } = save(null, fixedProposals.slice(0, 1));
  const prefix = blocks[0].text;
  for (const value of [`${prefix} (검증 증거 확인 필요)`, `${prefix}\n검증 증거 확인 필요`,
    [{ kind: 'strong', children: content(prefix) }], [...content(prefix), { kind: 'footnote', label: '1' }]]) {
    const edited = [{ kind: 'paragraph', text: value }, ...blocks.slice(1)];
    const result = save(edited, fixedProposals.slice(1, 2));
    assert.equal(result.plan.error?.code, 'invalid_id_record');
    assert.deepEqual(result.blocks, edited);
  }
});

test('정해 둔 제안 목록을 새 문서로 저장하면 계약을 지키고 누락 점검은 모든 후보에 행이 있고 처리한 것은 없다고 센다', () => {
  const { plan, blocks } = save(null, fixedProposals);
  assert.equal(plan.added, fixedProposals.length);
  assert.deepEqual([plan.skipped, plan.rejected], [0, []]);
  assert.equal(plan.lastId, `REQ-${String(fixedProposals.length).padStart(4, '0')}`);

  // 첫 블록은 ID 기록이고, 조항마다 원문 제목 글자의 제목과 표 하나가 원문 순서로 온다.
  assert.deepEqual(blocks[0], { kind: 'paragraph', text: `${ID_RECORD}${plan.lastId}` });
  const clauses = [...new Set(answers.map((answer) => answer.clause))];
  assert.deepEqual(blocks.filter((block) => block.kind === 'heading').map((block) => block.text), clauses.map((clause) => headings.get(clause)));
  assert.ok(blocks.filter((block) => block.kind === 'table').every((block) => block.rows.length <= MAX_ROWS + 1 && block.rows[0].join('|') === COLUMNS.join('|')));
  assert.equal(headings.get('A'), '부록 A (정보성) 설치 예시');

  const { rows } = readRequirements(project(blocks));
  assert.deepEqual(rows.map((row) => row.id), fixedProposals.map((_, at) => `REQ-${String(at + 1).padStart(4, '0')}`));
  assert.ok(rows.every((row) => PROPOSED.includes(row.status)));
  assert.deepEqual([...new Set(rows.map((row) => row.status))].sort(), ['제안(확신 낮음)', '제안(확신 높음)', '제외 제안(정보성, 확신 높음)']);
  // 미주의 후보는 그 미주를 부르는 조항의 표에 들어가므로 정답표 순서와 다를 수 있다.
  assert.deepEqual(rows.map((row) => [row.source, row.quote]).sort(),
    fixedProposals.map((proposal) => [`${sourceName} ${proposal.clause}`, proposal.quote]).sort());

  const coverage = checkCoverage(candidates, project(blocks));
  assert.deepEqual(coverage.counts, { candidates: 81, processed: 0, remaining: 81, missing: 0 });
  assert.deepEqual([coverage.unmatchedRows, coverage.violations], [[], []]);
});

test('비서의 제외 제안은 사람이 정하기 전에는 처리로 세지 않고, 사람이 제외로 바꾸면 처리로 센다', () => {
  const { blocks } = save(null, fixedProposals);
  const decided = blocks.map((block) => block.kind !== 'table' ? block
    : { ...block, rows: block.rows.map((row) => row.map((value) => value === '제외 제안(정보성, 확신 높음)' ? '제외(정보성)' : value)) });
  assert.deepEqual(checkCoverage(candidates, project(decided)).counts, { candidates: 81, processed: 13, remaining: 68, missing: 0 });
});

test('사람이 일부 행을 채택·고치고 지운 문서에 다시 저장하면 그 행은 바뀌지 않고 ID는 겹치거나 다시 쓰이지 않는다', () => {
  const first = save(null, fixedProposals);
  const [lastRow] = readRequirements(project(first.blocks)).rows.slice(-1);
  // 사람: 5.1의 첫 행을 고쳐 채택하고, 가장 큰 ID의 행(마지막 조항)과 5.2의 행을 지웠다.
  const edited = first.blocks.map((block, at) => {
    if (block.kind !== 'table') return block;
    const heading = first.blocks[at - 1].text;
    let rows = block.rows;
    if (heading.startsWith('5.1 ')) rows = rows.map((row, r) => r === 1 ? [row[0], [{ kind: 'strong', children: [{ kind: 'text', text: '고친 | 요구사항' }] }], '채택', row[3], row[4]] : row);
    if (heading.startsWith('5.2 ')) rows = rows.slice(0, 1);
    if (heading.startsWith(lastRow.heading)) rows = rows.filter((row) => row[0] !== lastRow.id);
    return { ...block, rows };
  });
  const removed = readRequirements(project(first.blocks)).rows.length - readRequirements(project(edited)).rows.length;

  const second = save(edited, fixedProposals);
  assert.equal(second.plan.added, removed);
  assert.equal(second.plan.skipped, fixedProposals.length - removed);
  assert.deepEqual(second.plan.rejected, []);

  // 사람이 손댄 행을 포함해 원래 행은 모두 같은 자리, 같은 내용이다.
  const before = readRequirements(project(edited)).rows;
  const after = readRequirements(project(second.blocks)).rows;
  const byId = new Map(after.map((row) => [row.id, row]));
  for (const row of before) assert.deepEqual(byId.get(row.id), { ...row, table: byId.get(row.id).table });
  const edits = editsFor(project(edited), second.plan, edited.length + 1);
  for (const { blocks: inserted } of edits) {
    for (const block of inserted.filter((block) => block.kind === 'table')) {
      const original = edited.find((old) => old.kind === 'table' && old.rows[1]?.[0] === block.rows[1]?.[0]);
      if (original) assert.deepEqual(block.rows.slice(0, original.rows.length), original.rows.map((row) => row.map(content)));
    }
  }

  // 새 ID는 지운 가장 큰 ID 다음부터다. 지운 번호를 다시 쓰지 않는다.
  const fresh = after.filter((row) => !before.some((old) => old.id === row.id)).map((row) => row.id);
  const start = Number(lastRow.id.slice(4)) + 1;
  assert.deepEqual(fresh, Array.from({ length: removed }, (_, at) => `REQ-${String(start + at).padStart(4, '0')}`));
  assert.equal(new Set(ids(second.blocks)).size, ids(second.blocks).length);
  assert.equal(second.blocks[0].text, `${ID_RECORD}${fresh.at(-1)}`);
  assert.equal(second.blocks.filter((block) => block.kind === 'paragraph' && block.text.startsWith(ID_RECORD)).length, 1);

  // 지운 조항 5.2는 원래 자리의 표에 행이 다시 들어오고, 누락은 없다.
  const coverage = checkCoverage(candidates, project(second.blocks));
  assert.deepEqual(coverage.counts, { candidates: 81, processed: 1, remaining: 80, missing: 0 });
  assert.deepEqual(coverage.violations, []);

  // 같은 목록을 또 저장하면 아무것도 더하지 않는다.
  const third = save(second.blocks, fixedProposals);
  assert.deepEqual([third.plan.added, third.plan.skipped], [0, fixedProposals.length]);
});

test('원문 후보와 맞지 않는 제안과 요구사항 문장이 빈 제안은 저장하지 않고 거절 목록으로 돌려준다', () => {
  const nbsp = candidates.find((candidate) => candidate.quote.includes(' '));
  const twoLines = candidates.find((candidate) => candidate.quote.includes('\n')) ?? candidates[0];
  const proposals = [
    { clause: nbsp.clause, quote: nbsp.quote.replace(' ', ' '), requirement: '빈칸이 바뀜', confidence: 'high' },
    { clause: '9.9', quote: candidates[0].quote, requirement: '없는 조항', confidence: 'high' },
    { clause: candidates[1].clause, quote: candidates[1].quote, requirement: '첫째', confidence: 'high' },
    { clause: candidates[1].clause, quote: candidates[1].quote, requirement: '  ', confidence: 'low' },
    { clause: twoLines.clause, quote: twoLines.quote, requirement: '맞는 제안', confidence: 'low' },
  ];
  const { plan, blocks } = save(null, proposals);
  assert.equal(plan.added, 1);
  assert.deepEqual(plan.rejected.map(({ clause, quote }) => [clause, quote]), [
    [nbsp.clause, nbsp.quote.replace(' ', ' ')], ['9.9', candidates[0].quote], [candidates[1].clause, candidates[1].quote], [candidates[1].clause, candidates[1].quote]]);
  assert.match(plan.rejected[0].reason, /글자 그대로/);
  assert.match(plan.rejected[2].reason, /요구사항 문장이 빈/);
  assert.deepEqual(readRequirements(project(blocks)).rows.map((row) => [row.requirement, row.quote]), [['맞는 제안', twoLines.quote]]);
});

test('표는 499행까지이고 넘치면 같은 조항 제목 아래 표를 이어 둔다. 있는 표에 더할 때도 같다', () => {
  const many = (count, from = 0) => Array.from({ length: count }, (_, at) =>
    ({ clause: candidates[0].clause, quote: candidates[0].quote, requirement: `나눈 요구사항 ${from + at + 1}`, confidence: 'high' }));
  const created = save(null, many(600));
  assert.deepEqual(created.blocks.map((block) => block.kind === 'table' ? block.rows.length - 1 : block.kind), ['paragraph', 'heading', 499, 101]);

  // 498행 표에 3행을 더하면 1행은 그 표에, 2행은 그 뒤의 새 표에 들어간다.
  const nearlyFull = save(null, many(498)).blocks;
  const other = { clause: candidates[1].clause, quote: candidates[1].quote, requirement: '다른 후보', confidence: 'high' };
  const merged = save(nearlyFull, [other, other, other]);
  assert.equal(candidates[1].clause, candidates[0].clause);
  assert.deepEqual(merged.blocks.map((block) => block.kind === 'table' ? block.rows.length - 1 : block.kind), ['paragraph', 'heading', 499, 2]);
  assert.deepEqual(checkCoverage(candidates.slice(0, 2), project(merged.blocks)).violations, []);

  const target = { kind: 'target', label: 'sec-input' };
  const next = { kind: 'heading', level: 1, text: headings.get('2.1') };
  const full = [...created.blocks.slice(0, 3), target, next];
  const continued = save(full, [other]).blocks;
  assert.equal(continued.at(-3).kind, 'table');
  assert.deepEqual(continued.slice(-2), [target, next]);
});

test('새 조항은 원문 순서의 자리에 들어가고, 사람이 더한 문단과 모르는 제목은 그대로 둔다', () => {
  const pick = (clause) => candidates.filter((candidate) => candidate.clause === clause)
    .map(({ quote }) => ({ clause, quote, requirement: `${clause} 요구사항`, confidence: 'high' }));
  const start = save(null, [...pick('2.1'), ...pick('5.1')]).blocks;
  const target = { kind: 'target', label: 'sec-overvoltage' };
  const human = [...start.slice(0, 3), { kind: 'paragraph', text: '사람이 더한 메모' }, target, ...start.slice(3), { kind: 'heading', level: 1, text: '검토 메모' }];
  const { blocks } = save(human, [...pick('7.1'), ...pick('3.1'), ...pick('1.2')]);
  assert.deepEqual(blocks.filter((block) => block.kind !== 'table' && block.kind !== 'target').map((block) => block.text), [
    `${ID_RECORD}REQ-${String(blocks.flatMap((block) => block.rows?.slice(1) ?? []).length).padStart(4, '0')}`,
    headings.get('1.2'), headings.get('2.1'), '사람이 더한 메모', headings.get('3.1'), headings.get('5.1'), '검토 메모', headings.get('7.1')]);
  assert.equal(blocks[blocks.indexOf(target) + 1].text, headings.get('5.1'));
});

test('동일 인용의 일부 행이 남으면 원래 배치를 보류하고 빠진 제외 제안만 보충한다', () => {
  const quote = '정격 출력에서 0.98 이상이어야 한다.';
  const twins = [
    { clause: '2.1', quote, requirement: '정격 출력에서 역률은 0.98 이상이어야 한다.', confidence: 'high' },
    { clause: '2.1', quote, exclude: 'duplicate', confidence: 'high' },
  ];
  const { blocks } = save(null, twins);
  blocks[2].rows[1][2] = '채택';
  blocks[2].rows.pop();
  const missingTwins = (document) => checkCoverage(candidates, project(document)).missing.filter((candidate) => candidate.quote === quote);
  assert.equal(missingTwins(blocks).length, 1);

  const replay = save(blocks, twins);
  assert.deepEqual([replay.plan.added, replay.plan.skipped, replay.plan.lastId], [0, 0, null]);
  assert.equal(replay.plan.rejected.length, 2);
  assert.ok(replay.plan.rejected.every(({ reason }) => /빠진 제안만/.test(reason)));
  assert.deepEqual(replay.blocks, blocks);

  const other = fixedProposals.find((proposal) => proposal.clause === '2.1' && proposal.quote !== quote);
  const mixed = save(blocks, [...twins, other]);
  assert.equal(mixed.plan.added, 1);
  assert.deepEqual(mixed.plan.rejected, replay.plan.rejected);
  assert.deepEqual(readRequirements(project(mixed.blocks)).rows.map((row) => row.quote), [quote, other.quote]);
  assert.equal(missingTwins(mixed.blocks).length, 1);

  const filled = save(blocks, [twins[1]]);
  assert.deepEqual([filled.plan.added, filled.plan.skipped, filled.plan.lastId], [1, 0, 'REQ-0003']);
  assert.deepEqual(filled.plan.rejected, []);
  assert.deepEqual(filled.blocks[2].rows[1], blocks[2].rows[1].map(content));
  const [, { id, requirement, status, source, quote: savedQuote }] = readRequirements(project(filled.blocks)).rows;
  assert.deepEqual([id, requirement, status, source, savedQuote], ['REQ-0003', '', '제외 제안(중복, 확신 높음)', `${sourceName} 2.1`, quote]);
  assert.equal(missingTwins(filled.blocks).length, 0);
  const repeated = save(filled.blocks, twins);
  assert.deepEqual([repeated.plan.added, repeated.plan.skipped], [0, 2]);
});

test('인용이 바뀐 기존 행과 같은 조항의 누락을 함께 돌려주고 다른 조항은 저장한다', () => {
  const first = fixedProposals[0];
  const other = fixedProposals.find(({ clause }) => clause !== first.clause);
  const { blocks } = save(null, [first]);
  const editedRow = blocks[2].rows[1];
  editedRow[2] = '채택';
  editedRow[4] = `${editedRow[4]} (검토자 수정)`;
  const coverage = checkCoverage(candidates, project(blocks));
  const missing = coverage.missing.filter(({ clause }) => clause === first.clause);
  assert.ok(missing.some(({ quote }) => quote === first.quote));
  const held = save(blocks, [first]);
  assert.equal(held.plan.added, 0);
  assert.deepEqual(held.blocks, blocks);
  assert.deepEqual(held.plan.blocked, { missing, unmatchedRows: coverage.unmatchedRows });
  assert.equal(held.plan.rejected.length, 1);

  const mixed = save(blocks, [first, other]);
  assert.equal(mixed.plan.added, 1);
  assert.deepEqual(mixed.plan.blocked, held.plan.blocked);
  assert.deepEqual(mixed.blocks[2].rows[1], editedRow);

  editedRow[4] = first.quote;
  const repaired = save(blocks, [first]);
  assert.equal(repaired.plan.skipped, 1);
  assert.equal(repaired.plan.blocked, undefined);
});

test('ID 기록을 갱신하기 전에는 원래 줄이 모두 순서대로 남아야 한다', () => {
  const before = `${ID_RECORD}REQ-0002\n\n# 5.1 제목\n\n| ID | 요구사항 |\n| --- | --- |\n| REQ-0001 | 가 |\n| REQ-0002 | 나 |\n`;
  assert.ok(keepsLines(before, before.replace('REQ-0002 | 나 |\n', 'REQ-0002 | 나 |\n| REQ-0003 | 다 |\n')));
  assert.ok(!keepsLines(before, before.replace('| 가 |', '| 가가 |')));
  assert.ok(!keepsLines(before, before.replace('| --- | --- |', '| :-- | --- |')));
  for (const text of [`${ID_RECORD}REQ-0002 (메모)\n`, `${ID_RECORD}REQ-0002\n같은 문단의 메모\n`,
    `\`\`\`text\n${ID_RECORD}REQ-0002\n\`\`\`\n`]) {
    assert.ok(!keepsLines(text, text.replace(`${ID_RECORD}REQ-0002`, `${ID_RECORD}REQ-0003`)));
  }
});
