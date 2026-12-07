import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { findCandidates } from '../candidates.mjs';
import { COLUMNS, MAX_ROWS, checkCoverage } from '../coverage.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const candidates = findCandidates(fixture('obc-customer-spec.inspect.json').nodes);
const chapter5 = (list) => list.filter((candidate) => candidate.clause.startsWith('5'));
const quotes = (list) => list.map((candidate) => `${candidate.clause} ${candidate.quote}`);

test('1단계의 조항마다 표 예시: 5장 후보 11개 중 7개를 처리했다', () => {
  const result = checkCoverage(candidates, fixture('requirements-by-table.inspect.json').nodes);
  assert.equal(chapter5(candidates).length, 11);
  assert.deepEqual(result.counts, { candidates: 81, processed: 7, remaining: 74, missing: 71 });
  assert.deepEqual(quotes(chapter5(result.missing)), ['5.2 105 °C는 이전 차종의 실측값에서 정한 값이며, 공급자가 다른 값을 제안할 수 있다.']);
  assert.deepEqual(quotes(chapter5(result.remaining)), [
    '5.2 냉각수 온도 센서가 고장 나면 OBC는 출력을 정격의 50 % 이하로 제한하여야 한다.',
    // 한 후보를 두 요구사항으로 나눴고 그중 하나가 아직 제안이다.
    '5.3 OBC는 충전 시작 전과 충전 중 1 s마다 직류 출력의 절연 저항을 점검해야 하며, 절연 저항이 100 kΩ 미만이면 출력을 차단하고 오류를 기록해야 한다.',
    '5.3 절연 저항의 측정 방법은 7.2절의 시험 방법과 같아야 한다.',
    '5.2 105 °C는 이전 차종의 실측값에서 정한 값이며, 공급자가 다른 값을 제안할 수 있다.',
  ]);
  assert.deepEqual(result.unmatchedRows, []);
  assert.deepEqual(result.violations, []);
});

test('일부러 고친 요구사항 문서: 남은 후보, 틀린 상태, 중복 ID, 열 머리 위반을 알리고 셀 수 있는 것은 센다', () => {
  const result = checkCoverage(candidates, fixture('requirements-altered.inspect.json').nodes);
  assert.deepEqual(result.counts, { candidates: 81, processed: 7, remaining: 74, missing: 72 });
  assert.deepEqual(quotes(chapter5(result.missing)), [
    '5.2 OBC는 내부 온도가 105 °C를 넘으면 출력을 차단해야 한다.', // 행이 없음
    '5.3 절연 저항의 측정 방법은 7.2절의 시험 방법과 같아야 한다.', // 인용 오타
  ]);
  assert.deepEqual(quotes(chapter5(result.remaining)), [
    '5.1 모든 기준값은 동작 온도 범위 전체에서 만족해야 한다.', // 상태가 틀림
    '5.2 OBC는 내부 온도가 105 °C를 넘으면 출력을 차단해야 한다.', // 행이 없음
    '5.2 냉각수 온도 센서가 고장 나면 OBC는 출력을 정격의 50 % 이하로 제한하여야 한다.', // 제안(확신 높음)
    '5.3 절연 저항의 측정 방법은 7.2절의 시험 방법과 같아야 한다.', // 인용 오타
  ]);
  assert.deepEqual(result.unmatchedRows, [{ heading: '5.3 절연 감시', table: 3, row: 3, id: 'REQ-0010',
    source: 'obc-customer-spec.md 5.3', quote: '절연 저항의 측정 방법은 7.2 절의 시험 방법과 같아야 한다.' }]);
  assert.deepEqual(result.violations.map(({ rule, heading, table, row, id }) => ({ rule, heading, table, row, id })), [
    { rule: 'status', heading: '5.1 과전압과 과전류', table: 1, row: 2, id: 'REQ-0002' },
    { rule: 'duplicate-id', heading: '5.1 과전압과 과전류', table: 1, row: 5, id: 'REQ-0004' },
    { rule: 'id', heading: '5.3 절연 감시', table: 3, row: 4, id: 'REQ-11' },
    { rule: 'header', heading: '5.3 절연 감시', table: 4, row: null, id: undefined },
  ]);
  assert.match(result.violations[0].message, /허용하지 않는 상태입니다: 채택됨/);
});

// 공개 노드 투영과 같은 모양으로 요구사항 문서를 만든다. sections: [{ heading, tables: [[행, …], …] }]
function requirementNodes(sections) {
  const nodes = [];
  let at = 0;
  for (const { heading, tables } of sections) {
    nodes.push({ path: [at++], type: 'heading', level: 1, content: [{ kind: 'text', text: heading }] });
    for (const rows of tables) {
      const table = at++;
      nodes.push({ path: [table], type: 'table' });
      [COLUMNS, ...rows].forEach((cells, row) => cells.forEach((value, column) => nodes.push({
        path: [table, row, column], type: 'cell', header: row === 0, content: [{ kind: 'text', text: value }],
      })));
    }
  }
  return nodes;
}

let next = 1;
const row = (candidate, status = '채택') =>
  [`REQ-${String(next++).padStart(4, '0')}`, '요구사항', status, `obc-customer-spec.md ${candidate.clause}`, candidate.quote];

test('모든 후보를 처리하면 남은 수가 0이고, 499행을 넘으면 같은 제목 아래 이어 둔 표까지 센다', () => {
  next = 1;
  // 첫 후보를 500개로 나눴다고 보고 전체 580행을 두 표(499 + 81)에 담는다.
  const rows = [...Array.from({ length: 499 }, () => row(candidates[0], '제외(중복)')), ...candidates.map((c) => row(c))];
  const continued = checkCoverage(candidates, requirementNodes([{ heading: '전체', tables: [rows.slice(0, MAX_ROWS), rows.slice(MAX_ROWS)] }]));
  assert.deepEqual(continued.counts, { candidates: 81, processed: 81, remaining: 0, missing: 0 });
  assert.deepEqual(continued.violations, []);
  assert.deepEqual(continued.unmatchedRows, []);

  const single = checkCoverage(candidates, requirementNodes([{ heading: '전체', tables: [rows] }]));
  assert.deepEqual(single.counts, { candidates: 81, processed: 81, remaining: 0, missing: 0 });
  assert.deepEqual(single.violations.map(({ rule, table }) => ({ rule, table })), [{ rule: 'rows', table: 1 }]);
});

test('같은 조항에 같은 인용의 후보가 둘이면 행도 둘 이상이고 모두 끝나야 처리된 것이다', () => {
  const twins = candidates.filter((c) => c.quote === '정격 출력에서 0.98 이상이어야 한다.');
  assert.equal(twins.length, 2);
  const count = (statuses) => {
    next = 1;
    return checkCoverage(twins, requirementNodes([{ heading: '2.1', tables: [statuses.map((s) => row(twins[0], s))] }])).counts;
  };
  assert.deepEqual(count(['채택']), { candidates: 2, processed: 0, remaining: 2, missing: 1 });
  assert.deepEqual(count(['채택', '제외(중복)']), { candidates: 2, processed: 2, remaining: 0, missing: 0 });
  assert.deepEqual(count(['채택', '제외(중복)', '제안(확신 낮음)']), { candidates: 2, processed: 0, remaining: 2, missing: 0 });
});

test('출처는 마지막 빈칸 뒤의 조항 번호만 보고, 조항이 없는 후보는 조항 없는 출처와 맞춘다', () => {
  const orphan = { clause: null, location: 'paragraph', quote: '공급자는 이력을 남겨야 한다.' };
  next = 1;
  const nodes = requirementNodes([{ heading: '조항 없음', tables: [[
    ['REQ-0001', '요구사항', '채택', '다른 이름의 원문.md', orphan.quote],
    ['REQ-0002', '요구사항', '채택', 'obc-customer-spec.md 2.1', candidates[3].quote],
  ]] }]);
  const result = checkCoverage([orphan, candidates[3]], nodes);
  assert.deepEqual(result.counts, { candidates: 2, processed: 2, remaining: 0, missing: 0 });
});
