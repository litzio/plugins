import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { frames } from '../blf.mjs';
import { activate, convert } from '../host.mjs';

const fixture = name => fileURLToPath(new URL(name, import.meta.url));
const sample = await readFile(fixture('sample.dbc'), 'utf8');
const dbc = sample.replace('100 Alpha', '100 Extended').replace('2147483748 Extended', '2147483748 Alpha');
const data = '00-01-02-03-04-05-06-07';
const zero = '00-00-00-00-00-00-00-00';
const example = [
  ['101530.250', 'Tx', '0x00000064', 'Alpha', data, '9.077442'],
  ['101530.250', 'Rx', '0x0065', 'Beta', zero, '9.077480'],
  ['101531.002', 'Rx', '0x0065', 'Beta', zero, '10.002000'],
];
const csv = example.join('\n');

async function input(t, content, definition = sample, ext = 'csv') {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const request = { id: 'sample', path: join(dir, 'sample.' + ext), definition: join(dir, 'sample.dbc') };
  await writeFile(request.path, content);
  await writeFile(request.definition, definition);
  return request;
}

async function read(t, ...args) {
  const notes = [];
  const rows = {};
  let groups;
  await convert({
    appendTimeseries(_, batch) {
      if (groups) assert.equal(batch.groups, undefined);
      else groups = batch.groups;
      (rows[groups[batch.group].name] ??= []).push(...batch.rows);
    },
    notify(note) { notes.push(note); },
  }, await input(t, ...args));
  assert.equal(notes.length, 1);
  return { groups, rows, ...notes[0] };
}

test('열 순서, 구분자, 머리 줄, BOM, 바이트 표기가 달라도 벽시계 대신 경과 초를 쓴다', async t => {
  const ref = await read(t, csv, dbc);
  assert.deepEqual(ref.rows, { Alpha: [[9.077442, 0]], Beta: [[9.07748, 0], [10.002, 0]] });
  assert.equal(ref.groups.length, 5);
  assert.equal(ref.severity, 'info');
  assert.match(ref.message, /ID 3열.*데이터 5열.*시각 6열\(초\).*3개 중 DBC와 맞은 것 3개/);
  for (const [sep, bytes, ext] of [[';', '', 'txt'], ['\t', ' ', 'log'], [' ', ' ', 'csv'], [',', ',', 'CSV']]) {
    const lines = example.map(([wall, dir, id, name, payload, seconds], i) =>
      [i + 1, seconds, name, id.slice(2), dir, wall, payload.replaceAll('-', bytes)].join(sep));
    const text = '\uFEFF' + ['Row', 'Time', 'Name', 'ID', 'Dir', 'Clock', 'Data'].join(sep) + '\r\n' + lines.join('\r\n');
    const result = await read(t, text, dbc, ext);
    assert.deepEqual(result.rows, ref.rows);
    assert.equal(result.severity, 'info');
  }
});

test('BLF와 같은 표준·확장 ID, CAN FD 16·64바이트의 물리값과 시각', async t => {
  const lines = [];
  for await (const f of frames(fixture('sample.blf'), () => {})) {
    if (f.time > 24.25) break;
    const id = (f.id & 0x1fffffff).toString(16).padStart(f.id > 2047 ? 8 : 4, '0');
    lines.push(['0x' + id, ...f.data.subarray(f.offset, f.offset + f.length).toString('hex').match(/../g), f.time].join(';'));
  }
  const result = await read(t, lines.join('\n'));
  assert.deepEqual(result.rows, JSON.parse(await readFile(fixture('expected.json'), 'utf8')));
  assert.equal(result.severity, 'info');
});

test('10진 ID와 ms·us 시각, 줄 번호와 카운터가 메시지 번호를 지나는 경우', async t => {
  for (const [unit, tick] of [['ms', 100], ['us', 100000]]) {
    const lines = Array.from({ length: 20 }, (_, i) => [96 + i, (i + 100) % 105, 100, data, i * tick].join(','));
    const result = await read(t, ['Row,Counter,ID,Data,Time [' + unit + ']', ...lines].join('\n'));
    assert.match(result.message, /ID 3열\(10진수\).*시각 5열/);
    assert.deepEqual(result.rows.Alpha.map(row => row[0]), lines.map((_, i) => i / 10));
  }
});

test('미등록 ID가 먼저 5000개 나와도 판정하고 건너뜀 알림을 합친다', async t => {
  const lines = Array.from({ length: 5003 }, (_, i) => [i / 10, i < 5000 ? '0x0777' : '0x0064', data].join(','));
  const result = await read(t, lines.join('\n'));
  assert.equal(result.rows.Alpha.length, 3);
  assert.equal(result.severity, 'warning');
  assert.match(result.message, /5,003개 중 DBC와 맞은 것 3개.*미등록 5000건/);
});

test('애매한 입력, 잘못된 정의, 이름 불일치, 수치 CSV는 전송 전에 이유를 알리고 실패한다', async t => {
  const times = ['0.1', '0.2', '0.3', '0.4'];
  for (const [text, reason] of [
    [csv, /ID.*이름/],
    [times.map(s => [s, '0x0700', data]).join('\n'), /ID.*데이터/],
    [times.map(s => [s, '0x0064', data, zero]).join('\n'), /데이터/],
    [times.map(s => [s, '0x0064', '0x0065', data]).join('\n'), /ID/],
    [times.map(s => [s, '0x0064', data, s]).join('\n'), /시각/],
    [times.map((_, i) => [i, '0x0064', data]).join('\n'), /시각/],
    [times.map((s, i) => [i + 100, s, 12, 11]).join('\n'), /ID.*데이터/],
    [times.map((s, i) => [i + 100, s, '1234567890123456']).join('\n'), /ID.*데이터/],
  ]) {
    const request = await input(t, text);
    let sent = false;
    const { operations, dispose } = activate({ appendTimeseries() { sent = true; }, notify() {} });
    t.after(dispose);
    operations.read(request);
    while (operations.poll(request).state === 'running') await setImmediate();
    assert.equal(operations.poll(request).state, 'failed');
    assert.match(operations.poll(request).message, reason);
    assert.equal(sent, false);
  }
});

test('첫 구간 전, 빈 시험, 미등록 프레임, 이름 반복과 충돌, 파일 끝 구분 줄', async t => {
  const row = (n, id = '0x0064') => [n / 10, id, data].join(',');
  const result = await read(t, [
    row(0), '=====TEST_001_Idle=====', '---TEST_002_PowerOn---', row(1, '0x0777'), row(2),
    '***TEST_003_Load***', row(3), '###구간 번호###', row(4), '===TEST_002_PowerOn===',
    row(5), row(6, '0x0777'), '===TEST_001_Idle===',
  ].join('\n'));
  assert.deepEqual(result.groups.at(-1).signals.map(s => [s.name, s.kind]), [
    ['시험 구간.구간 번호', 'step'], ['시험 구간.TEST_002_PowerOn', 'digital'],
    ['시험 구간.TEST_003_Load', 'digital'], ['시험 구간.구간 번호 (2)', 'digital'],
  ]);
  assert.deepEqual(result.rows['시험 구간'], [
    [0, 0, 0, 0, 0], [0.1, 2, 1, 0, 0], [0.3, 3, 0, 1, 0], [0.4, 4, 0, 0, 1],
    [0.5, 5, 1, 0, 0], [0.6, 5, 1, 0, 0],
  ]);
  assert.match(result.message, /미등록 2건.*프레임 없는 시험 TEST_001_Idle, TEST_001_Idle/);
});

test('조각 경계와 UTF-8 오류, 줄바꿈 없는 끝, 잘린 데이터와 빈 줄', async t => {
  const prefix = Buffer.alloc(65520, 0x20);
  prefix[0] = 0xff;
  prefix[65519] = 10;
  const text = Buffer.concat([prefix, Buffer.from(csv + '\n\n101531.002,Tx,0x0065,Beta,ff-0')]);
  const result = await read(t, text, dbc);
  assert.deepEqual(result.rows.Beta.at(-1), [10.002, 0]);
  assert.match(result.message, /데이터 형식 2건/);
  assert.equal(result.severity, 'warning');
});

test('이름이 진법 동점을 풀고, 근거가 없으면 표기나 진법을 바꿔 맞추지 않는다', async t => {
  const both = sample + '\nBO_ 256 Item: 8 Test\n SG_ Value : 0|8@1+ (1,0)';
  const lines = ['0.1', '0.2', '0.3'].map(s => [s, '100', 'Alpha', data]);
  const result = await read(t, lines.join('\n'), both);
  assert.equal(result.rows.Alpha.length, 3);
  assert.match(result.message, /10진수/);
  const ambiguous = lines.map(([s, id]) => [s, id, data]).join('\n');
  await assert.rejects(read(t, ambiguous, both), /진법/);
  const onlyStandard = sample.replace('2147483748 Extended', '200 Extended');
  await assert.rejects(read(t, ambiguous.replaceAll(',100,', ',0x00000064,'), onlyStandard), /ID.*데이터/);
});

test('정상 프레임과 손상된 줄을 구별하고 빈 시험 이름 수를 제한한다', async t => {
  const text = [
    'Time,ID,Data', '0.1,0x0064,' + data, '0.2,0x0064,' + data, '0.3,0x0064,' + data,
    '0.4,?, ' + data, '0.5,0x0064,00-01', '?,0x0064,' + data, 'Time,ID,Data', '',
    ...Array(5).fill('===TEST_001_Idle==='),
  ].join('\n');
  const result = await read(t, text);
  assert.equal(result.rows.Alpha.length, 3);
  assert.deepEqual(result.rows['시험 구간'], [[0.1, 0], [0.3, 0]]);
  assert.match(result.message, /ID 형식 1건, 데이터 길이 1건, 시각 형식 1건.*외 2개/);
});

test('표본 뒤 이름 충돌이나 같은 시각의 구간 경계가 있으면 부분 전송하지 않는다', async t => {
  const lines = Array.from({ length: 1100 }, (_, i) => [i / 10, '0x0064', 'Alpha', data].join(','));
  for (const [tail, reason] of [
    ['110.0,0x0064,Beta,' + data, /ID.*이름/],
    ['===TEST_003_Load===\n109.9,0x0064,Alpha,' + data, /구간.*시각/],
  ]) {
    const request = await input(t, [...lines, tail].join('\n'));
    let sent = false;
    await assert.rejects(convert({ appendTimeseries() { sent = true; } }, request), reason);
    assert.equal(sent, false);
  }
});
