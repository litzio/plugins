import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

// 리치오 SDK와 공식 CLI가 있어야 도는 검사다. CI의 SDK 통합 검사가 REQUIREMENTS_TEST_CLI_ARGS를 준다.
const args = process.env.REQUIREMENTS_TEST_CLI_ARGS;
const exec = promisify(execFile);
const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const sample = (name) => new URL(`../samples/${name}`, import.meta.url);
const answers = JSON.parse(await readFile(fixture('obc-customer-spec.answers.json'), 'utf8')).sentences;
const proposals = answers.flatMap(({ clause, quote, normative, splittable }, at) => !normative
  ? [{ clause, quote, confidence: 'high', exclude: 'informative' }]
  : (splittable ? [1, 2] : [1]).map((part) => ({ clause, quote, requirement: `요구사항 ${at + 1}-${part}`, confidence: at % 3 ? 'high' : 'low' })));

async function setup() {
  const folder = await mkdtemp(join(tmpdir(), 'requirements-save-'));
  const source = join(folder, 'obc-customer-spec.md');
  await copyFile(sample('obc-customer-spec.md'), source);
  const cli = { bin: process.execPath, args: JSON.parse(args) };
  const { activate } = await import('../host.mjs');
  const { operations } = activate({ cli });
  return { folder, source, requirements: join(folder, 'obc-customer-spec 요구사항.md'), cli, operations };
}
const run = (cli, ...command) => exec(cli.bin, [...cli.args, ...command], { windowsHide: true });
const lines = (text) => text.split('\n');
const id = (number) => `REQ-${String(number).padStart(4, '0')}`;

test('SDK 통합: 새 문서를 공식 작성으로 만들고, 사람이 고친 행은 다시 저장해도 바이트 그대로이며 ID를 다시 쓰지 않는다', { skip: !args, timeout: 120000 }, async () => {
  const { folder, source, requirements, cli, operations } = await setup();
  try {
    const first = await operations['save-proposals']({ source, requirements, proposals });
    assert.deepEqual({ ...first, rejected: first.rejected.length },
      { created: true, added: proposals.length, skipped: 0, rejected: 0, lastId: id(proposals.length) });
    await run(cli, 'check', requirements);
    const created = await readFile(requirements, 'utf8');
    assert.ok(created.includes('\n# 2.1 교류 입력\n\n| ID | 요구사항 | 상태 | 출처 | 인용 |\n| --- | --- | --- | --- | --- |\n| REQ-0004 | 요구사항 4-1 | 제안(확신 낮음) | obc-customer-spec.md 2.1 |'));
    assert.match(created, /\| 제외 제안\(정보성, 확신 높음\) \| obc-customer-spec\.md 1\.2 \|/);
    assert.deepEqual(operations['check-coverage']({ source, requirements }).counts, { candidates: 81, processed: 0, remaining: 81, missing: 0 });

    // 사람이 공식 쓰기 경로로 행 셋을 고치고(서식과 | 포함), 가장 큰 ID의 행과 다른 행 하나를 지운다.
    const { readDocument, writeDocument } = await import('@litzio/plugin-sdk/node');
    const { getEditableDocument, machineNodes, updateTableCell } = await import('@litzio/plugin-sdk');
    let { revision, document } = readDocument(requirements);
    const cell = (id, column) => machineNodes(getEditableDocument(document)).find((node, at, nodes) =>
      node.type === 'cell' && node.path[2] === column && nodes.some((other) => other.type === 'cell' && other.text === id
        && other.path[0] === node.path[0] && other.path[1] === node.path[1] && other.path[2] === 0)).path;
    document = updateTableCell(document, cell('REQ-0010', 1), [{ kind: 'strong', children: [{ kind: 'text', text: '고친 | 요구사항' }] }]);
    document = updateTableCell(document, cell('REQ-0010', 2), '채택');
    document = updateTableCell(document, cell('REQ-0011', 2), '제외(중복)');
    document = updateTableCell(document, cell('REQ-0012', 1), [{ kind: 'text', text: '첫 줄' }, { kind: 'break' }, { kind: 'text', text: '둘째 줄' }]);
    ({ revision } = writeDocument(requirements, document, revision));
    for (const target of [id(proposals.length), 'REQ-0020']) {
      const [table, row] = cell(target, 0);
      await run(cli, 'remove-table-row', requirements, '--path', String(table), '--at', String(row));
      ({ document } = readDocument(requirements));
    }
    const edited = await readFile(requirements, 'utf8');
    const human = lines(edited).filter((line) => /^\| REQ-001[0-2] /.test(line));
    assert.equal(human.length, 3);
    assert.match(human[0], /\| \*\*고친 \\\| 요구사항\*\* \| 채택 \|/);

    const second = await operations['save-proposals']({ source, requirements, proposals });
    assert.deepEqual(second, { created: false, added: 2, skipped: proposals.length - 2, rejected: [], lastId: id(proposals.length + 2) });
    await run(cli, 'check', requirements);
    const saved = await readFile(requirements, 'utf8');
    // 원래 줄은 ID 기록 줄 말고 모두 바이트 그대로, 같은 순서로 남는다.
    const kept = lines(edited).filter((line) => line !== `마지막으로 붙인 ID: ${id(proposals.length)}`);
    let at = 0;
    for (const line of lines(saved)) if (at < kept.length && line === kept[at]) at++;
    assert.equal(at, kept.length);
    for (const line of human) assert.ok(lines(saved).includes(line));
    assert.ok(saved.startsWith(`---\ntitle: EVP-1 차량 탑재 충전기(OBC) 고객 사양 (합성 표본) 요구사항\n---\n\n마지막으로 붙인 ID: ${id(proposals.length + 2)}\n`));
    const ids = [...saved.matchAll(/^\| (REQ-\d+) \|/gm)].map(([, id]) => id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(!ids.includes(id(proposals.length)));
    assert.deepEqual(operations['check-coverage']({ source, requirements }).counts, { candidates: 81, processed: 2, remaining: 79, missing: 0 });

    // 맞지 않는 제안은 거절하고 문서를 쓰지 않는다.
    const bad = { clause: '2.1', quote: '없는 문장이어야 한다.', requirement: '없음', confidence: 'high' };
    const third = await operations['save-proposals']({ source, requirements, proposals: [bad] });
    assert.deepEqual({ ...third, rejected: third.rejected.length }, { created: false, added: 0, skipped: 0, rejected: 1, lastId: null });
    assert.equal(await readFile(requirements, 'utf8'), saved);
    await assert.rejects(async () => operations['save-proposals']({ source, requirements: source, proposals: [bad] }), { code: 'invalid_path' });

    const record = `마지막으로 붙인 ID: ${id(proposals.length + 2)}`;
    for (const invalid of [saved.replace(`${record}\n\n`, ''), saved.replace(record, `${record} (검토 메모)`)]) {
      await writeFile(requirements, invalid);
      await assert.rejects(operations['save-proposals']({ source, requirements, proposals }), { code: 'invalid_id_record', message: /복구/ });
      assert.equal(await readFile(requirements, 'utf8'), invalid);
    }
    await writeFile(requirements, saved);

    ({ revision, document } = readDocument(requirements));
    document = updateTableCell(document, cell('REQ-0001', 4), '검토자가 고친 인용');
    writeDocument(requirements, document, revision);
    const editedQuote = await readFile(requirements, 'utf8');
    const coverage = operations['check-coverage']({ source, requirements });
    assert.equal(coverage.unmatchedRows[0].id, 'REQ-0001');
    const held = await operations['save-proposals']({ source, requirements, proposals: [proposals[0]] });
    assert.equal(held.added, 0);
    assert.equal(held.rejected.length, 1);
    assert.deepEqual(held.blocked, { missing: coverage.missing, unmatchedRows: coverage.unmatchedRows });
    assert.equal(await readFile(requirements, 'utf8'), editedQuote);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK 통합: 499행을 넘으면 공식 작성과 행 더하기 모두 같은 제목 아래 표를 이어 둔다', { skip: !args, timeout: 120000 }, async () => {
  const { folder, source, requirements, cli, operations } = await setup();
  try {
    const [first] = answers;
    const many = (count, from) => Array.from({ length: count }, (_, at) =>
      ({ clause: first.clause, quote: first.quote, requirement: `나눈 요구사항 ${from + at}`, confidence: 'high' }));
    await operations['save-proposals']({ source, requirements, proposals: many(498, 1) });
    const other = answers[1];
    assert.equal(other.clause, first.clause);
    const added = await operations['save-proposals']({ source, requirements,
      proposals: [1, 2, 3].map((n) => ({ clause: other.clause, quote: other.quote, requirement: `다른 ${n}`, confidence: 'low' })) });
    assert.equal(added.added, 3);
    await run(cli, 'check', requirements);
    const tables = (await readFile(requirements, 'utf8')).split('| ID | 요구사항 | 상태 | 출처 | 인용 |').slice(1)
      .map((table) => table.split('\n').filter((line) => line.startsWith('| REQ-')).length);
    assert.deepEqual(tables, [499, 2]);
    assert.deepEqual(operations['check-coverage']({ source, requirements }).violations, []);

    const big = join(folder, '큰 요구사항.md');
    await operations['save-proposals']({ source, requirements: big, proposals: many(600, 1) });
    const bigTables = (await readFile(big, 'utf8')).split('| ID | 요구사항 | 상태 | 출처 | 인용 |').length - 1;
    assert.equal(bigTables, 2);
    assert.deepEqual(operations['check-coverage']({ source, requirements: big }).violations, []);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK 통합: 검토 화면 쓰기 연산(채택·고치기·제외·묶어 채택)은 다른 행과 ID를 보존하고 revision 충돌을 막는다', { skip: !args, timeout: 120000 }, async () => {
  const { folder, source, requirements, cli, operations } = await setup();
  try {
    await operations['save-proposals']({ source, requirements, proposals });

    // review-state가 정답표(81문장)와 같은 누락 점검 수와 원문 블록 경로를 낸다.
    const initial = operations['review-state']({ source });
    assert.deepEqual(initial.counts, { candidates: 81, processed: 0, remaining: 81, missing: 0 });
    assert.equal(initial.requirements.exists, true);
    const allInitialRows = initial.sections.flatMap((section) => section.rows);
    assert.ok(allInitialRows.every((row) => Array.isArray(row.targetPath) && row.targetPath.length >= 1));

    // 사람이 편집기(공식 SDK)로 REQ-0005의 요구사항 칸을 굵은 글씨와 |를 넣어 고쳤다.
    const { readDocument, writeDocument } = await import('@litzio/plugin-sdk/node');
    const { getEditableDocument, machineNodes, updateTableCell } = await import('@litzio/plugin-sdk');
    let { revision, document } = readDocument(requirements);
    const req5Cell = machineNodes(getEditableDocument(document)).find((node, _, nodes) =>
      node.type === 'cell' && node.path[2] === 1 && nodes.some((other) => other.type === 'cell' && other.text === 'REQ-0005'
        && other.path[0] === node.path[0] && other.path[1] === node.path[1] && other.path[2] === 0)).path;
    document = updateTableCell(document, req5Cell, [{ kind: 'strong', children: [{ kind: 'text', text: '사람이 고친 | 요구사항' }] }]);
    ({ revision } = writeDocument(requirements, document, revision));

    // expectedRevision을 생략하면 missing_revision으로, 이전 revision이면 document_changed로 거절한다.
    const beforeConflict = await readFile(requirements, 'utf8');
    assert.throws(() => operations['update-requirement']({
      requirements,
      id: 'REQ-0005',
      action: 'accept',
    }), { code: 'missing_revision' });
    assert.throws(() => operations['accept-high-confidence']({
      requirements,
    }), { code: 'missing_revision' });
    assert.throws(() => operations['update-requirement']({
      requirements,
      id: 'REQ-0005',
      action: 'accept',
      expectedRevision: initial.requirements.revision,
    }), { code: 'document_changed' });
    assert.throws(() => operations['accept-high-confidence']({
      requirements,
      expectedRevision: initial.requirements.revision,
    }), { code: 'document_changed' });
    assert.equal(await readFile(requirements, 'utf8'), beforeConflict);

    // check-coverage가 현재 요구사항 문서의 revision을 돌려준다.
    assert.equal(operations['check-coverage']({ source, requirements }).revision, revision);

    // 서식 있는 요구사항 칸(REQ-0005)은 고치기를 거절하고, 상태만 바꾸는 채택은 서식과 |를 보존한다.
    assert.throws(() => operations['update-requirement']({
      requirements,
      id: 'REQ-0005',
      action: 'edit',
      requirement: '평문으로 덮어쓰기',
      expectedRevision: revision,
    }), { code: 'rich_requirement' });
    const accepted5 = operations['update-requirement']({
      requirements,
      id: 'REQ-0005',
      action: 'accept',
      expectedRevision: revision,
    });
    assert.equal(accepted5.status, '채택');
    const afterAccept5 = await readFile(requirements, 'utf8');
    assert.match(afterAccept5, /^\| REQ-0005 \| \*\*사람이 고친 \\\| 요구사항\*\* \| 채택 \|/m);
    const untouchedBefore = lines(beforeConflict).filter((line) => !line.startsWith('| REQ-0005 |'));
    const untouchedAfter = lines(afterAccept5).filter((line) => !line.startsWith('| REQ-0005 |'));
    assert.deepEqual(untouchedAfter, untouchedBefore);

    // ID 칸에 서식이 있는 행(REQ-0009)은 묶어 채택에서 건너뛰고 나머지 정상 행은 모두 채택된다.
    let { revision: revBeforeBoldId, document: docBeforeBoldId } = readDocument(requirements);
    const req9IdCell = machineNodes(getEditableDocument(docBeforeBoldId)).find((node) =>
      node.type === 'cell' && node.path[2] === 0 && node.text === 'REQ-0009').path;
    docBeforeBoldId = updateTableCell(docBeforeBoldId, req9IdCell, [{ kind: 'strong', children: [{ kind: 'text', text: 'REQ-0009' }] }]);
    const { revision: revWithBoldId } = writeDocument(requirements, docBeforeBoldId, revBeforeBoldId);
    const stateWithBoldId = operations['review-state']({ source });
    const row9State = stateWithBoldId.sections.flatMap((s) => s.rows).find((r) => r.id === 'REQ-0009');
    assert.equal(row9State.plainId, false);
    assert.throws(() => operations['update-requirement']({
      requirements,
      id: 'REQ-0009',
      action: 'accept',
      expectedRevision: revWithBoldId,
    }), { code: 'rich_id' });

    // 고치기(줄바꿈과 | 포함)와 제외(사유 고르기)가 해당 칸만 바꾼다.
    const edited6 = operations['update-requirement']({
      requirements,
      id: 'REQ-0006',
      action: 'edit',
      requirement: '고친 | 첫 줄\n둘째 줄',
      expectedRevision: revWithBoldId,
    });
    assert.equal(edited6.requirement, '고친 | 첫 줄\n둘째 줄');
    const excluded1 = operations['update-requirement']({
      requirements,
      id: 'REQ-0001',
      action: 'exclude',
      reason: 'informative',
      expectedRevision: edited6.revision,
    });
    assert.equal(excluded1.status, '제외(정보성)');
    const afterSingle = await readFile(requirements, 'utf8');
    assert.match(afterSingle, /^\| REQ-0006 \| 고친 \\\| 첫 줄<br>둘째 줄 \|/m);
    assert.match(afterSingle, /^\| REQ-0001 \| \| 제외\(정보성\) \|/m);

    // 묶어 채택은 서식 있는 ID(REQ-0009)·제외 제안·확신 낮음을 건드리지 않고 나머지 제안(확신 높음)을 채택한다.
    const beforeBulk = operations['review-state']({ source });
    const bulk = operations['accept-high-confidence']({
      requirements,
      expectedRevision: excluded1.revision,
    });
    assert.equal(bulk.accepted, beforeBulk.filterCounts.highConfidenceProposals);
    assert.ok(!bulk.ids.includes('REQ-0009'));
    assert.ok(bulk.accepted > 0);
    await run(cli, 'check', requirements);
    assert.match(await readFile(requirements, 'utf8'), /^\| \*\*REQ-0009\*\* \| .* \| 제안\(확신 높음\) \|/m);

    // REQ-0009의 ID 서식을 편집기에서 지운 뒤 정상 처리하면 남은 후보가 0이 된다.
    let { revision: revFix9, document: docFix9 } = readDocument(requirements);
    docFix9 = updateTableCell(docFix9, req9IdCell, 'REQ-0009');
    let rev = writeDocument(requirements, docFix9, revFix9).revision;

    // 나머지 미처리 행(확신 낮음 제안·복구한 REQ-0009는 채택, 제외 제안은 제외)을 모두 처리하면 남은 후보가 0이 된다.
    const current = operations['review-state']({ source });
    assert.equal(current.filterCounts.highConfidenceProposals, 1);
    for (const row of current.sections.flatMap((section) => section.rows)) {
      if (row.parsed.processed) continue;
      if (row.parsed.kind === 'exclude-proposal') {
        rev = operations['update-requirement']({
          requirements,
          id: row.id,
          action: 'exclude',
          reason: 'informative',
          expectedRevision: rev,
        }).revision;
      } else {
        rev = operations['update-requirement']({
          requirements,
          id: row.id,
          action: 'accept',
          expectedRevision: rev,
        }).revision;
      }
    }
    await run(cli, 'check', requirements);
    const done = operations['review-state']({ source });
    assert.deepEqual(done.counts, { candidates: 81, processed: 81, remaining: 0, missing: 0 });
    assert.deepEqual(done.violations, []);
    // ID와 사람이 고친 행이 끝까지 그대로다.
    const finalText = await readFile(requirements, 'utf8');
    assert.match(finalText, /^\| REQ-0005 \| \*\*사람이 고친 \\\| 요구사항\*\* \| 채택 \|/m);
    assert.deepEqual(
      done.sections.flatMap((s) => s.rows.map((r) => r.id)),
      allInitialRows.map((r) => r.id),
    );

    // 고른 원문 파일 이름이 ' 요구사항.md'로 끝나도 접미사 역추적 없이 그대로 원문으로 연다.
    const directState = operations['review-state']({ source: requirements });
    assert.equal(directState.source.path, requirements);
    assert.equal(directState.requirements.path, join(folder, 'obc-customer-spec 요구사항 요구사항.md'));
    assert.equal(directState.requirements.exists, false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('SDK 통합: save-sample은 리치오 정규 샘플 문서를 배타 저장하고, 이미 있으면 기존 파일을 보존하며 다음 번호로 만들고 check·format을 통과한다', { skip: !args, timeout: 120000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), 'requirements-sample-host-'));
  try {
    const cli = { bin: process.execPath, args: JSON.parse(args) };
    const { activate } = await import('../host.mjs');
    const { operations } = activate({ cli });

    const first = await operations['save-sample']({ folder });
    assert.deepEqual(first, { path: join(folder, 'OBC 고객 사양 샘플.md'), name: 'OBC 고객 사양 샘플.md' });

    const expectedBytes = await readFile(sample('obc-customer-spec.md'));
    const savedBytes = await readFile(first.path);
    assert.deepEqual(savedBytes, expectedBytes);

    // 저장한 샘플이 리치오 canonical 문서이며 check와 format --dry-run, SDK serialize 왕복을 통과한다.
    await run(cli, 'check', first.path);
    const formatted = JSON.parse((await run(cli, 'format', first.path, '--dry-run', '--format', 'json')).stdout);
    const expectedText = expectedBytes.toString('utf8');
    assert.equal(formatted.markdown, expectedText);
    const { readDocument } = await import('@litzio/plugin-sdk/node');
    const { serialize } = await import('@litzio/plugin-sdk');
    const { document } = readDocument(first.path);
    assert.equal(serialize(document), expectedText);

    // 저장한 문서를 원문으로 열면 기존 빈 상태(후보 81건, 요구사항 문서 없음)를 보여 준다.
    const review = operations['review-state']({ source: first.path });
    assert.equal(review.source.path, first.path);
    assert.equal(review.requirements.exists, false);
    assert.deepEqual(review.counts, { candidates: 81, processed: 0, remaining: 81, missing: 81 });

    // 같은 폴더에 이미 파일이 있으면 기존 파일을 바꾸지 않고 (2) 이름으로 새로 만든다.
    await writeFile(first.path, '기존 내용\n', 'utf8');
    const second = await operations['save-sample']({ folder });
    assert.deepEqual(second, { path: join(folder, 'OBC 고객 사양 샘플 (2).md'), name: 'OBC 고객 사양 샘플 (2).md' });
    assert.equal(await readFile(first.path, 'utf8'), '기존 내용\n');
    assert.deepEqual(await readFile(second.path), expectedBytes);
    await run(cli, 'check', second.path);

    await assert.rejects(() => operations['save-sample']({ folder: 'relative-folder' }), { code: 'invalid_path' });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
