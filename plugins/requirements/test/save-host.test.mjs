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
const answers = JSON.parse(await readFile(fixture('obc-customer-spec.answers.json'), 'utf8')).sentences;
const proposals = answers.flatMap(({ clause, quote, normative, splittable }, at) => !normative
  ? [{ clause, quote, confidence: 'high', exclude: 'informative' }]
  : (splittable ? [1, 2] : [1]).map((part) => ({ clause, quote, requirement: `요구사항 ${at + 1}-${part}`, confidence: at % 3 ? 'high' : 'low' })));

async function setup() {
  const folder = await mkdtemp(join(tmpdir(), 'requirements-save-'));
  const source = join(folder, 'obc-customer-spec.md');
  await copyFile(fixture('obc-customer-spec.md'), source);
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
