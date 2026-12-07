import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild-wasm';
import { findCandidates } from '../candidates.mjs';
import { checkCoverage, readRequirements } from '../coverage.mjs';
import { ID_RECORD, authoringFor, clauseHeadings, planProposals } from '../proposals.mjs';
import {
  buildReviewState,
  isBulkAcceptTarget,
  keepsOtherLines,
  matchesReviewFilter,
  parseStatus,
  planBulkAccept,
  planRowUpdate,
  requirementsPathFor,
} from '../review.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const specNodes = fixture('obc-customer-spec.inspect.json').nodes;
const candidates = findCandidates(specNodes);
const headings = clauseHeadings(specNodes);
const answers = fixture('obc-customer-spec.answers.json').sentences;
const sourceName = 'obc-customer-spec.md';

const fixedProposals = answers.flatMap(({ clause, quote, normative, splittable }, at) => !normative
  ? [{ clause, quote, confidence: 'high', exclude: 'informative' }]
  : (splittable ? [1, 2] : [1]).map((part) => ({
    clause,
    quote,
    requirement: `요구사항 ${at + 1}-${part}`,
    confidence: at % 3 ? 'high' : 'low',
  })));

const content = (value) => typeof value === 'string' ? (value ? [{ kind: 'text', text: value }] : []) : value;
function project(blocks) {
  return blocks.flatMap((block, at) => {
    const index = at + 1;
    if (block.kind !== 'table') {
      return [{
        path: [index],
        type: block.kind,
        ...(block.level ? { level: block.level } : {}),
        ...(block.label ? { label: block.label } : {}),
        content: content(block.text),
      }];
    }
    return [
      { path: [index], type: 'table' },
      ...block.rows.flatMap((cells, row) => cells.map((value, column) => ({
        path: [index, row, column],
        type: 'cell',
        header: row === 0,
        content: content(value),
      }))),
    ];
  });
}

function makeDraftBlocks() {
  const plan = planProposals({ sourceName, candidates, headings, proposals: fixedProposals, nodes: null });
  return authoringFor('요구사항', plan).inputs[0].blocks;
}

function applyCellUpdates(blocks, updates) {
  const next = blocks.map((block) => block.kind === 'table'
    ? { ...block, rows: block.rows.map((row) => [...row]) }
    : { ...block });
  for (const { path: [tableIndex, rowIndex, colIndex], content: cellContent } of updates) {
    next[tableIndex - 1].rows[rowIndex][colIndex] = cellContent;
  }
  return next;
}

test('요구사항 문서 경로는 고른 원문에서 3단계 규칙대로 정하고 접미사 역추적을 하지 않는다', () => {
  const dir = join('sample', 'obc');
  const source = join(dir, '충전기 요구사항.md');
  assert.equal(requirementsPathFor(source), join(dir, '충전기 요구사항 요구사항.md'));
  assert.equal(requirementsPathFor(join(dir, 'obc-customer-spec.md')), join(dir, 'obc-customer-spec 요구사항.md'));
});

test('상태 파싱은 계약의 모든 상태와 확신도를 해석한다', () => {
  assert.deepEqual(parseStatus('채택'), { kind: 'accepted', processed: true, confidence: null, reason: null });
  assert.deepEqual(parseStatus('제외(정보성)'), { kind: 'excluded', processed: true, confidence: null, reason: '정보성' });
  assert.deepEqual(parseStatus('제안'), { kind: 'proposal', processed: false, confidence: null, reason: null });
  assert.deepEqual(parseStatus('제안(확신 높음)'), { kind: 'proposal', processed: false, confidence: 'high', reason: null });
  assert.deepEqual(parseStatus('제안(확신 낮음)'), { kind: 'proposal', processed: false, confidence: 'low', reason: null });
  assert.deepEqual(parseStatus('제외 제안(중복, 확신 높음)'), { kind: 'exclude-proposal', processed: false, confidence: 'high', reason: '중복' });
  assert.deepEqual(parseStatus('제외 제안(기타)'), { kind: 'exclude-proposal', processed: false, confidence: null, reason: '기타' });
  assert.deepEqual(parseStatus('알 수 없음'), { kind: 'invalid', processed: false, confidence: null, reason: null });
});

test('검토 화면의 누락 점검 수는 정답표(81문장)와 맞고, 같은 인용의 두 후보는 서로 다른 원문 셀 경로를 가리킨다', () => {
  const blocks = makeDraftBlocks();
  const nodes = project(blocks);
  const state = buildReviewState({
    sourcePath: '/spec/obc-customer-spec.md',
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsRevision: 'rev-req',
    requirementsExists: true,
    requirementsNodes: nodes,
  });

  // 완료 기준 3: 화면에 보이는 누락 점검 수가 정답표 및 checkCoverage와 같다.
  assert.equal(answers.length, 81);
  assert.deepEqual(state.counts, { candidates: 81, processed: 0, remaining: 81, missing: 0 });
  assert.deepEqual(state.counts, checkCoverage(candidates, nodes).counts);

  const allRows = state.sections.flatMap((section) => section.rows);
  assert.equal(allRows.length, fixedProposals.length);
  assert.equal(state.filterCounts.remaining, allRows.length);
  assert.equal(state.filterCounts.accepted, 0);
  assert.equal(state.filterCounts.excluded, 0);
  assert.equal(state.filterCounts.lowConfidence, allRows.filter((r) => matchesReviewFilter(r, 'low-confidence')).length);

  // 제외 제안(정보성, 확신 높음)은 묶어 채택 수에 포함되지 않는다.
  const expectedBulk = allRows.filter((r) => r.status === '제안(확신 높음)').length;
  assert.equal(state.filterCounts.highConfidenceProposals, expectedBulk);
  assert.ok(allRows.some((r) => r.status === '제외 제안(정보성, 확신 높음)' && !isBulkAcceptTarget(r)));

  // 같은 조항·인용의 후보 둘(2.1 역률 표의 단상·삼상 칸)이 서로 다른 표 칸 경로를 가리킨다.
  const twinRows = allRows.filter((r) => r.quote === '정격 출력에서 0.98 이상이어야 한다.');
  assert.equal(twinRows.length, 2);
  assert.notDeepEqual(twinRows[0].targetPath, twinRows[1].targetPath);
  assert.ok(allRows.every((r) => Array.isArray(r.targetPath) && r.targetPath.length >= 1));

  // 요구사항 문서가 아직 없으면 모든 후보가 남음·미작성으로 표시된다.
  const missingState = buildReviewState({
    sourcePath: '/spec/obc-customer-spec.md',
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsExists: false,
  });
  assert.deepEqual(missingState.counts, { candidates: 81, processed: 0, remaining: 81, missing: 81 });
  assert.equal(missingState.missing.length, 81);
});

test('원문 고르기는 비서 연결 속성이 없거나 호출이 거절돼도 원문을 연다', async (t) => {
  const { outputFiles: [bundle] } = await build({
    entryPoints: [fileURLToPath(new URL('../screen.jsx', import.meta.url))],
    bundle: true,
    format: 'esm',
    write: false,
  });
  const { default: Screen } = await import(`data:text/javascript;base64,${Buffer.from(bundle.contents).toString('base64')}`);
  const source = '/spec/obc-customer-spec.md';
  const review = buildReviewState({
    sourcePath: source,
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsExists: false,
  });

  for (const mode of ['속성 없음', '호출 거절', '정상 연결 후 읽기 실패']) {
    await t.test(mode, async () => {
      // JSX를 객체로 받아 실제 원문 고르기 단추를 누르고 다시 그린다.
      const states = [];
      const refs = [];
      let stateIndex;
      let refIndex;
      const React = {
        createElement: (type, props, ...children) => ({ type, props, children }),
        useState(initial) {
          const index = stateIndex++;
          if (index === states.length) states.push(initial);
          return [states[index], (next) => {
            states[index] = typeof next === 'function' ? next(states[index]) : next;
          }];
        },
        useRef(initial) {
          const index = refIndex++;
          return refs[index] ??= { current: initial };
        },
        useCallback: (callback) => callback,
        useMemo: (compute) => compute(),
        useEffect: () => {},
        useId: () => 'test-id',
      };
      const ui = new Proxy({}, { get: (_target, name) => name });
      const published = [];
      const saved = [];
      let canRead = true;
      const props = {
        React,
        ui,
        pickPath: async () => ({ path: source }),
        invoke: async (operation, input) => {
          assert.equal(operation, 'review-state');
          assert.deepEqual(input, { source });
          if (!canRead) throw new Error('원문을 읽을 수 없습니다.');
          return review;
        },
        storage: { set: async (...entry) => saved.push(entry) },
        ...(mode === '속성 없음' ? {} : { setCurrentFile(path) {
          published.push(path);
          if (mode === '호출 거절') throw new Error('열린 폴더 밖입니다.');
        } }),
      };
      const render = () => {
        stateIndex = refIndex = 0;
        return Screen(props);
      };
      const pickSource = (view) => view.props.actions.children
        .find((child) => child?.children[0] === '원문 고르기');

      await pickSource(render()).props.onClick();
      const opened = render();
      assert.equal(opened.props.details, sourceName);
      assert.equal(pickSource(opened).props.disabled, false);
      assert.deepEqual(opened.children[1].props.items, []);
      assert.deepEqual(saved, [['lastSource', source]]);
      assert.deepEqual(published, mode === '속성 없음' ? [] : [source]);

      if (mode === '정상 연결 후 읽기 실패') {
        canRead = false;
        await pickSource(opened).props.onClick();
        assert.deepEqual(published, [source, null]);
        assert.equal(render().props.status.props.label, '읽기 실패');
      }
    });
  }
});

test('줄 동작(채택·고치기·제외)과 묶어 채택은 대상 칸만 바꾸고 다른 행·ID·사람이 고친 칸을 보존한다', () => {
  const initial = makeDraftBlocks();
  // 사람이 REQ-0005를 서식 포함해 미리 고쳐 두었다고 가정한다.
  const humanRich = [{ kind: 'strong', children: [{ kind: 'text', text: '사람이 고친 | 문장' }] }];
  let blocks = initial.map((b) => b.kind !== 'table' ? b : {
    ...b,
    rows: b.rows.map((r) => r[0] === 'REQ-0005' ? [r[0], humanRich, r[2], r[3], r[4]] : r),
  });

  // 1) 채택: 상태 칸만 '채택'으로 바뀌고 사람이 고친 요구사항 칸(서식)은 건드리지 않는다.
  const acceptPlan = planRowUpdate({ nodes: project(blocks), id: 'REQ-0005', action: 'accept' });
  assert.equal(acceptPlan.error, undefined);
  assert.equal(acceptPlan.updates.length, 1);
  assert.equal(acceptPlan.updates[0].path[2], 2);
  assert.equal(acceptPlan.updates[0].content, '채택');
  blocks = applyCellUpdates(blocks, acceptPlan.updates);
  const req5Table = blocks.find((b) => b.kind === 'table' && b.rows.some((r) => r[0] === 'REQ-0005'));
  const req5Row = req5Table.rows.find((r) => r[0] === 'REQ-0005');
  assert.deepEqual(req5Row[1], humanRich);
  assert.equal(req5Row[2], '채택');

  // 2) 고치기: 요구사항 칸만 바꾸고 상태와 ID·출처·인용은 그대로다(줄바꿈은 break 노드로).
  const editPlan = planRowUpdate({ nodes: project(blocks), id: 'REQ-0006', action: 'edit', requirement: '첫 줄\n둘째 줄' });
  assert.equal(editPlan.error, undefined);
  assert.equal(editPlan.updates.length, 1);
  assert.equal(editPlan.updates[0].path[2], 1);
  blocks = applyCellUpdates(blocks, editPlan.updates);
  const afterEdit = readRequirements(project(blocks)).rows.find((r) => r.id === 'REQ-0006');
  assert.equal(afterEdit.requirement, '첫 줄\n둘째 줄');
  assert.equal(afterEdit.status, readRequirements(project(initial)).rows.find((r) => r.id === 'REQ-0006').status);

  // 3) 제외: 상태 칸만 제외(사유)로 바꾸고 확신도를 지운다.
  const excludePlan = planRowUpdate({ nodes: project(blocks), id: 'REQ-0001', action: 'exclude', reason: 'informative' });
  assert.equal(excludePlan.error, undefined);
  assert.equal(excludePlan.status, '제외(정보성)');
  blocks = applyCellUpdates(blocks, excludePlan.updates);

  // 4) 요구사항 문장이 빈 제외 제안은 문장 없이 바로 채택할 수 없고, 문장을 함께 주면 채택된다.
  const emptyAccept = planRowUpdate({ nodes: project(blocks), id: 'REQ-0002', action: 'accept' });
  assert.equal(emptyAccept.error?.code, 'empty_requirement');
  const filledAccept = planRowUpdate({ nodes: project(blocks), id: 'REQ-0002', action: 'accept', requirement: '새로 적은 요구사항' });
  assert.equal(filledAccept.error, undefined);
  assert.equal(filledAccept.updates.length, 2);
  blocks = applyCellUpdates(blocks, filledAccept.updates);

  // 5) 묶어 채택: 제안(확신 높음)만 채택하고 제외 제안·확신 낮음·이미 처리된 행은 그대로 둔다.
  const beforeBulkRows = readRequirements(project(blocks)).rows;
  const bulkPlan = planBulkAccept({ nodes: project(blocks) });
  assert.equal(bulkPlan.error, undefined);
  const expectedIds = beforeBulkRows.filter((r) => r.status === '제안(확신 높음)').map((r) => r.id);
  assert.deepEqual(bulkPlan.ids, expectedIds);
  assert.ok(bulkPlan.updates.every(({ path, content: val }) => path[2] === 2 && val === '채택'));
  blocks = applyCellUpdates(blocks, bulkPlan.updates);

  const afterBulkRows = readRequirements(project(blocks)).rows;
  // ID는 하나도 바뀌지 않는다.
  assert.deepEqual(afterBulkRows.map((r) => r.id), beforeBulkRows.map((r) => r.id));
  // 제외 제안(정보성, 확신 높음)은 그대로 남아 있다.
  assert.ok(afterBulkRows.some((r) => r.status === '제외 제안(정보성, 확신 높음)'));
  // 확신 낮음 제안도 그대로 남아 있다.
  assert.ok(afterBulkRows.some((r) => r.status === '제안(확신 낮음)'));
  // 제안(확신 높음)은 0개다.
  assert.equal(afterBulkRows.filter((r) => r.status === '제안(확신 높음)').length, 0);
  // ID 기록 문단은 그대로다.
  assert.equal(blocks[0].text, initial[0].text);
});

test('ID 기록이 깨졌거나 중복 ID·없는 ID이면 쓰기를 거절한다', () => {
  const blocks = makeDraftBlocks();
  const brokenRecord = blocks.slice(1);
  assert.equal(planRowUpdate({ nodes: project(brokenRecord), id: 'REQ-0001', action: 'exclude', reason: 'informative' }).error?.code, 'invalid_id_record');
  assert.equal(planBulkAccept({ nodes: project(brokenRecord) }).error?.code, 'invalid_id_record');
  assert.equal(planRowUpdate({ nodes: project(blocks), id: 'REQ-9999', action: 'accept' }).error?.code, 'row_not_found');

  // 중복 ID가 있으면 그 행의 단일 수정과 묶어 채택에서 건드리지 않는다.
  const duplicated = blocks.map((b) => b.kind !== 'table' ? b : {
    ...b,
    rows: b.rows.map((r) => r[0] === 'REQ-0006' ? ['REQ-0005', ...r.slice(1)] : r),
  });
  assert.equal(planRowUpdate({ nodes: project(duplicated), id: 'REQ-0005', action: 'accept' }).error?.code, 'duplicate_id');
  const bulkDup = planBulkAccept({ nodes: project(duplicated) });
  assert.ok(!bulkDup.ids.includes('REQ-0005'));
});

test('keepsOtherLines는 대상 행 외의 모든 Markdown 줄이 바이트 그대로 남는지 확인한다', () => {
  const before = `${ID_RECORD}REQ-0002\n\n# 5.1 제목\n\n| ID | 요구사항 | 상태 | 출처 | 인용 |\n| --- | --- | --- | --- | --- |\n| REQ-0001 | **사람이 고친 \\| 문장** | 제안(확신 높음) | s.md 5.1 | 가 |\n| REQ-0002 | 나 | 제안(확신 낮음) | s.md 5.1 | 나 |\n`;
  const okAfter = before.replace('| REQ-0001 | **사람이 고친 \\| 문장** | 제안(확신 높음) |', '| REQ-0001 | **사람이 고친 \\| 문장** | 채택 |');
  assert.ok(keepsOtherLines(before, okAfter, ['REQ-0001']));
  // 다른 행이 함께 바뀌면 거절한다.
  const badOther = okAfter.replace('| REQ-0002 | 나 |', '| REQ-0002 | 다 |');
  assert.ok(!keepsOtherLines(before, badOther, ['REQ-0001']));
  // ID 기록이 바뀌면 거절한다.
  const badRecord = okAfter.replace('REQ-0002\n\n#', 'REQ-0003\n\n#');
  assert.ok(!keepsOtherLines(before, badRecord, ['REQ-0001']));
});

test('계약 밖 상태의 행은 채택·제외를 거절하고 편집기 안내를 돌려준다', () => {
  const blocks = makeDraftBlocks().map((b) => b.kind !== 'table' ? b : {
    ...b,
    rows: b.rows.map((r) => r[0] === 'REQ-0005' ? [r[0], r[1], '별도 확인 중', r[3], r[4]] : r),
  });
  const nodes = project(blocks);
  const acceptRes = planRowUpdate({ nodes, id: 'REQ-0005', action: 'accept' });
  assert.equal(acceptRes.error?.code, 'invalid_status');
  const excludeRes = planRowUpdate({ nodes, id: 'REQ-0005', action: 'exclude', reason: 'other' });
  assert.equal(excludeRes.error?.code, 'invalid_status');
  // 묶어 채택 대상에도 들지 않는다.
  const bulk = planBulkAccept({ nodes });
  assert.ok(!bulk.ids.includes('REQ-0005'));
});

test('요구사항 칸에 서식·링크·수식이 있으면 고치기를 거절하고 화면에서도 평문 아님을 표시한다', () => {
  const rich = [
    { kind: 'text', text: 'OBC는 ' },
    { kind: 'strong', children: [{ kind: 'text', text: '11 kW' }] },
    { kind: 'text', text: '를 지원해야 한다.' },
  ];
  const blocks = makeDraftBlocks().map((b) => b.kind !== 'table' ? b : {
    ...b,
    rows: b.rows.map((r) => r[0] === 'REQ-0005' ? [r[0], rich, r[2], r[3], r[4]] : r),
  });
  const nodes = project(blocks);
  const editRes = planRowUpdate({ nodes, id: 'REQ-0005', action: 'edit', requirement: '평문으로 덮어쓰기' });
  assert.equal(editRes.error?.code, 'rich_requirement');
  const acceptWithReq = planRowUpdate({ nodes, id: 'REQ-0005', action: 'accept', requirement: '평문으로 덮어쓰기' });
  assert.equal(acceptWithReq.error?.code, 'rich_requirement');
  // 상태만 바꾸는 채택은 계속 허용돼 서식을 보존한다.
  const acceptOnly = planRowUpdate({ nodes, id: 'REQ-0005', action: 'accept' });
  assert.equal(acceptOnly.error, undefined);

  const state = buildReviewState({
    sourcePath: '/spec/obc-customer-spec.md',
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsRevision: 'rev-req',
    requirementsExists: true,
    requirementsNodes: nodes,
  });
  const row5 = state.sections.flatMap((s) => s.rows).find((r) => r.id === 'REQ-0005');
  assert.equal(row5.plainRequirement, false);
});

test('ID 칸에 서식이 있는 행은 묶어 채택 대상과 화면 대상 수에서 함께 빼고 정상 행은 채택한다', () => {
  const boldId = [{ kind: 'strong', children: [{ kind: 'text', text: 'REQ-0005' }] }];
  const blocks = makeDraftBlocks().map((b) => b.kind !== 'table' ? b : {
    ...b,
    rows: b.rows.map((r) => r[0] === 'REQ-0005' ? [boldId, r[1], '제안(확신 높음)', r[3], r[4]] : r),
  });
  const nodes = project(blocks);
  const bulk = planBulkAccept({ nodes });
  assert.equal(bulk.error, undefined);
  assert.ok(!bulk.ids.includes('REQ-0005'));
  assert.ok(bulk.ids.length > 0);
  assert.equal(planRowUpdate({ nodes, id: 'REQ-0005', action: 'accept' }).error?.code, 'rich_id');

  const state = buildReviewState({
    sourcePath: '/spec/obc-customer-spec.md',
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsRevision: 'rev-req',
    requirementsExists: true,
    requirementsNodes: nodes,
  });
  const row5 = state.sections.flatMap((s) => s.rows).find((r) => r.id === 'REQ-0005');
  assert.equal(row5.plainId, false);
  assert.equal(state.filterCounts.highConfidenceProposals, bulk.ids.length);
});

test('중복 ID는 첫 행과 뒤 행 모두 화면 대상 수에서 제외되고, 고유 ID 행은 위치가 바뀌어도 같은 key를 유지한다', () => {
  const baseBlocks = makeDraftBlocks();
  // REQ-0005와 REQ-0006을 둘 다 REQ-0005로 중복시킨다.
  const dupBlocks = baseBlocks.map((b) => b.kind !== 'table' ? b : {
    ...b,
    rows: b.rows.map((r) => r[0] === 'REQ-0006' ? ['REQ-0005', r[1], '제안(확신 높음)', r[3], r[4]]
      : r[0] === 'REQ-0005' ? [r[0], r[1], '제안(확신 높음)', r[3], r[4]] : r),
  });
  const dupNodes = project(dupBlocks);
  const dupState = buildReviewState({
    sourcePath: '/spec/obc-customer-spec.md',
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsRevision: 'rev-req',
    requirementsExists: true,
    requirementsNodes: dupNodes,
  });
  const dupBulk = planBulkAccept({ nodes: dupNodes });
  assert.equal(dupState.filterCounts.highConfidenceProposals, dupBulk.ids.length);
  const dupRows = dupState.sections.flatMap((s) => s.rows).filter((r) => r.id === 'REQ-0005');
  assert.equal(dupRows.length, 2);
  assert.ok(dupRows.every((r) => r.duplicateId === true));

  // 행 순서를 바꿔도 고유 ID 행의 key는 동일하다.
  const reordered = baseBlocks.map((b) => b.kind !== 'table' ? b : {
    ...b,
    rows: b.rows.some((r) => r[0] === 'REQ-0005')
      ? [b.rows[0], b.rows[2], b.rows[1], ...b.rows.slice(3)]
      : b.rows,
  });
  const beforeState = buildReviewState({
    sourcePath: '/spec/obc-customer-spec.md',
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsRevision: 'rev-req',
    requirementsExists: true,
    requirementsNodes: project(baseBlocks),
  });
  const afterState = buildReviewState({
    sourcePath: '/spec/obc-customer-spec.md',
    sourceRevision: 'rev-src',
    sourceTitle: 'OBC 사양',
    sourceNodes: specNodes,
    requirementsPath: '/spec/obc-customer-spec 요구사항.md',
    requirementsRevision: 'rev-req',
    requirementsExists: true,
    requirementsNodes: project(reordered),
  });
  const beforeKey = beforeState.sections.flatMap((s) => s.rows).find((r) => r.id === 'REQ-0005').key;
  const afterKey = afterState.sections.flatMap((s) => s.rows).find((r) => r.id === 'REQ-0005').key;
  assert.equal(beforeKey, afterKey);
});

test('공개 쓰기 연산 스키마는 expectedRevision을 필수로 요구하고 check-coverage 출력에 revision을 포함한다', () => {
  const manifest = JSON.parse(readFileSync(new URL('../litzio-plugin.json', import.meta.url), 'utf8'));
  const op = (id) => manifest.operations.find((entry) => entry.id === id);
  assert.ok(op('update-requirement').inputSchema.required.includes('expectedRevision'));
  assert.ok(op('accept-high-confidence').inputSchema.required.includes('expectedRevision'));
  assert.ok(op('check-coverage').outputSchema.required.includes('revision'));
});
