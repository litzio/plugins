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
  assert.equal(ref.groups.some(g => 'parent' in g), false);
  assert.equal(ref.severity, 'info');
  assert.match(ref.message, /ID 3열.*데이터 5열.*시각 6열\(초\).*3개 중 3개가 DBC와 맞음\.$/);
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
  assert.match(result.message, /5,003개 중 3개가 DBC와 맞음\. 건너뜀: 미등록 5,000건\.$/);
});

test('판정, 건너뜀, 빈 시험, 이름 차이를 한 알림에서 문장으로 구분한다', async t => {
  const text = csv.replaceAll('Beta', 'Beta_10ms');
  const result = await read(t, text + '\n101531.003,Rx,0x0700,Alpha,' + data + ',10.003\n===TEST_001_Idle===', dbc);
  assert.equal(result.message, 'sample.csv ID 3열(16진수), 데이터 5열, 시각 6열(초)로 읽음, ' +
    '프레임 4개 중 3개가 DBC와 맞음. 건너뜀: 미등록 1건. 시작 시각이 없거나 프레임 없는 시험 TEST_001_Idle. ' +
    '이름이 다른 메시지 1개(Beta_10ms → Beta).');
  const empty = await read(t, csv + '\n===TEST_001_Idle===', dbc);
  assert.equal(empty.severity, 'warning');
  assert.doesNotMatch(empty.message, /건너뜀/);
  assert.match(empty.message, /맞음\. 시작 시각이 없거나 프레임 없는 시험 TEST_001_Idle\.$/);
});

test('애매한 입력, 잘못된 정의, 이름 불일치, 수치 CSV는 전송 전에 이유를 알리고 실패한다', async t => {
  const times = ['0.1', '0.2', '0.3', '0.4'];
  for (const [text, reason] of [
    [csv.replaceAll(',Beta,', ',Alpha,'), /ID.*이름/],
    [times.map(s => [s, '0x0700', data]).join('\n'), /ID.*데이터/],
    [times.map(s => [s, '0x0064', data, zero]).join('\n'), /데이터/],
    [times.map(s => [s, '0x0064', '0x0065', data]).join('\n'), /ID/],
    [times.map(s => [s, '0x0064', data, (2 * s).toFixed(3)]).join('\n'), /시각/],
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
  assert.equal(result.groups.some(g => 'parent' in g), false);
  assert.deepEqual(result.groups.at(-1).signals.map(s => [s.name, s.kind]), [
    ['시험 구간.구간 번호', 'step'], ['시험 구간.TEST_002_PowerOn', 'digital'],
    ['시험 구간.TEST_003_Load', 'digital'], ['시험 구간.구간 번호 (2)', 'digital'],
  ]);
  const [index, ...flags] = result.groups.at(-1).signals;
  assert.deepEqual(index.valueNames, [
    { value: 2, name: 'TEST_002_PowerOn' }, { value: 3, name: 'TEST_003_Load' },
    { value: 4, name: '구간 번호' }, { value: 5, name: 'TEST_002_PowerOn' },
  ]);
  assert.ok(flags.every(s => !('valueNames' in s)));
  assert.deepEqual(result.rows['시험 구간'], [
    [0, 0, 0, 0, 0], [0.1, 2, 1, 0, 0], [0.3, 3, 0, 1, 0], [0.4, 4, 0, 0, 1],
    [0.5, 5, 1, 0, 0], [0.6, 5, 1, 0, 0],
  ]);
  assert.match(result.message, /미등록 2건.*프레임 없는 시험 TEST_001_Idle, TEST_001_Idle/);
});

test('시험 이름의 줄 구분 문자는 구간 번호의 값 이름에서만 공백으로 바꾼다', async t => {
  const result = await read(t, '===Alpha\u0085Beta\u2028Charging===\n' + csv, dbc);
  const [index, flag] = result.groups.at(-1).signals;
  assert.deepEqual(index.valueNames, [{ value: 1, name: 'Alpha Beta Charging' }]);
  assert.equal(flag.name, '시험 구간.Alpha\u0085Beta\u2028Charging');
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
  assert.equal('valueNames' in result.groups.at(-1).signals[0], false);
  assert.match(result.message, /ID 형식 1건, 데이터 길이 1건, 시각 형식 1건.*외 2개/);
});

function timed(values, label) {
  const lines = values.map(time => [time, '0x0064', 'Alpha', data].join(','));
  if (label) lines.unshift(label + ',ID,Name,Data');
  return lines.join('\n');
}

test('벽시계만 있으면 분 경계를 넘거나 Time이라고 적혀 있어도 이유를 알리고 거절한다', async t => {
  for (const label of [undefined, 'Time']) {
    const request = await input(t, timed(['10059.800', '10059.900', '10100.100'], label));
    const notes = [];
    const { operations, dispose } = activate({ notify(note) { notes.push(note); } });
    t.after(dispose);
    operations.read(request);
    while (operations.poll(request).state === 'running') await setImmediate();
    const { state, message } = operations.poll(request);
    assert.equal(state, 'failed');
    assert.match(message, /벽시계.*경과 시각/);
    assert.deepEqual(notes, [{ id: request.id, severity: 'error', message: 'sample.csv — ' + message }]);
  }
});

test('경과 시간 또는 단위가 명확하면 5~6자리도 그대로 환산한다', async t => {
  for (const label of ['Elapsed [s]', 'relative', '경과', 'Time (초)', 's', 'Time [ms]', 'Time [us]']) {
    const scale = label.includes('ms') ? 1000 : label.includes('us') ? 1000000 : 1;
    const values = scale === 1 ? ['10059.800', '10059.900', '10100.100'] : ['10000', '10010', '10020'];
    const result = await read(t, timed(values, label));
    assert.match(result.message, /시각 1열/);
    assert.deepEqual(result.rows.Alpha.map(r => r[0]), values.map(v => v / scale));
    assert.equal(result.severity, 'info');
  }
});

for (const [title, times] of [
  ['벽시계와 경과 초가 모두 고유', [9, 9.002, 9.004, 9.006]],
  ['경과 초가 한 번 5 us 역행', [9, 9.002, 9.001995, 9.006]],
  ['경과 초 해상도 10 ms', [9, 9, 9.01, 9.01]],
]) {
  test(title + '일 때 벽시계보다 경과 초를 우선한다', async t => {
    const lines = times.map((time, i) => [101530 + i * 0.003, i % 2 ? '0x0065' : '0x0064', data, time]);
    const result = await read(t, lines.join('\n'));
    assert.match(result.message, /시각 4열\(초\)/);
    assert.deepEqual(result.rows.Alpha.map(r => r[0]), [times[0], times[2]]);
    assert.deepEqual(result.rows.Beta.map(r => r[0]), [times[1], times[3]]);
  });
}

test('시각 동점은 표시 해상도 안에서 일정한 차이일 때만 작은 쪽을 쓴다', async t => {
  const lines = ['0.1001', '0.2003', '0.2999'].map((s, i) => [(9.1 + i / 10).toFixed(3), '0x0064', data, s]);
  const result = await read(t, lines.join('\n'));
  assert.match(result.message, /시각 4열/);
  assert.deepEqual(result.rows.Alpha.map(r => r[0]), [0.1001, 0.2003, 0.2999]);
  lines[2][3] = '0.3200';
  await assert.rejects(read(t, lines.join('\n')), /시각/);
});

test('시각이 튄 뒤 다른 메시지의 표본은 유지하고 같은 메시지에서만 역행을 센다', async t => {
  const lines = [0.1, 500, 0.3, 0.4, 0.5].map((s, i) => [s, i % 2 ? '0x0065' : '0x0064', data]);
  const result = await read(t, lines.join('\n'));
  assert.match(result.message, /시각 1열.*중복·역행 시각 1건/);
  assert.deepEqual(result.rows.Alpha.map(r => r[0]), [0.1, 0.3, 0.5]);
  assert.deepEqual(result.rows.Beta.map(r => r[0]), [500]);
});

test('구간 시작은 직전 구간 표본보다 늦어야 하며 기다리는 동안에도 메시지는 읽는다', async t => {
  const row = (s, id = '0x0064') => [s, id, data].join(',');
  const result = await read(t, [
    '===TEST_001_Idle===', row(0.1), '===TEST_002_PowerOn===', row(0.1, '0x0065'), row(0.2),
    '===TEST_003_Load===', row(0.2, '0x0065'), '===TEST_001_Idle===', row(0.3), row(0.4),
  ].join('\n'));
  assert.deepEqual(result.rows.Beta.map(r => r[0]), [0.1, 0.2]);
  assert.deepEqual(result.rows['시험 구간'], [[0.1, 1, 1, 0], [0.2, 2, 0, 1], [0.3, 4, 1, 0], [0.4, 4, 1, 0]]);
  assert.deepEqual(result.groups.at(-1).signals[0].valueNames, [
    { value: 1, name: 'TEST_001_Idle' }, { value: 2, name: 'TEST_002_PowerOn' },
    { value: 4, name: 'TEST_001_Idle' },
  ]);
  assert.match(result.message, /TEST_003_Load/);
  assert.equal(result.severity, 'warning');
});

test('이름에 접미사가 붙으면 메시지마다 한 번 경고하고 읽는다', async t => {
  const result = await read(t, csv.replaceAll('Beta', 'Beta_10ms'), dbc);
  assert.equal(result.rows.Beta.length, 2);
  assert.equal(result.severity, 'warning');
  assert.match(result.message, /맞음\. 이름이 다른 메시지 1개\(Beta_10ms → Beta\)\.$/);
});

test('미등록 ID는 DBC 이름이 있어도 미등록이고 다른 메시지 이름은 그 줄만 건너뛴다', async t => {
  const text = timed([0.1, 0.2, 0.3]) + '\n0.4,0x0700,Beta,' + data + '\n0.5,0x0064,Beta,' + data;
  const result = await read(t, text);
  assert.equal(result.rows.Alpha.length, 3);
  assert.match(result.message, /미등록 1건/);
  assert.match(result.message, /이름 불일치 1건/);
  await assert.rejects(read(t, ['0.1,0x0064,Alpha,' + data, '0.2,0x0064,Beta,' + data].join('\n')), /ID.*이름|근거/);
});

test('정의보다 긴 데이터는 판정 점수에서 빼고 읽을 때는 앞쪽 값을 쓴다', async t => {
  const long = data + '-00-00-00-00';
  const text = timed([0.1, 0.2]) + '\n0.3,0x0064,Alpha,' + long;
  const result = await read(t, text);
  assert.deepEqual(result.rows.Alpha[2], [0.3, ...result.rows.Alpha[0].slice(1)]);
  assert.equal(result.severity, 'info');
  await assert.rejects(read(t, timed([0.1, 0.2, 0.3]).replaceAll(data, long)), /ID.*데이터/);
});

test('표본 뒤 이름 충돌과 시작할 시각이 없는 마지막 구간은 경고에 모은다', async t => {
  const lines = Array.from({ length: 1100 }, (_, i) => [i / 10, '0x0064', 'Alpha', data].join(','));
  const result = await read(t, [...lines, '110.0,0x0064,Beta,' + data,
    '===TEST_003_Load===', '0.0,0x0065,Beta,' + data].join('\n'));
  assert.match(result.message, /이름 불일치 1건.*TEST_003_Load/);
  assert.equal(result.rows.Alpha.length, 1100);
  assert.deepEqual(result.rows.Beta.map(r => r[0]), [0]);
  assert.deepEqual(result.rows['시험 구간'], [[0, 0]]);
});

test('시각 열이 처음에만 같은 간격이면 전송 전에 거절한다', async t => {
  const lines = Array.from({ length: 1025 }, (_, i) =>
    [(i / 100).toFixed(3), '0x0064', data, (i / 100 + (i === 1024 ? 11 : 10)).toFixed(3)]);
  const request = await input(t, lines.join('\n'));
  await assert.rejects(convert({ appendTimeseries() { assert.fail('판정 전 전송'); } }, request), /시각.*간격/);
});

test('표본의 1%까지 역행을 허용하며 넘으면 벽시계로 대체하지 않는다', async t => {
  const lines = Array.from({ length: 200 }, (_, i) => [101530 + i / 100, '0x0064', data, i / 100]);
  lines[20][3] = 0.18;
  lines[40][3] = 0.38;
  const result = await read(t, lines.join('\n'));
  assert.match(result.message, /시각 4열.*중복·역행 시각 2건/);
  assert.equal(result.rows.Alpha.at(-1)[0], 1.99);
  lines[60][3] = 0.58;
  await assert.rejects(read(t, lines.join('\n')), /벽시계.*경과 시각/);
});

test('공백 구분 머리 줄에서 단위를 앞 열에 붙여 읽는다', async t => {
  const text = timed(['10000', '10010', '10020'], 'Time [ms]').replaceAll(',', ' ');
  const result = await read(t, text);
  assert.match(result.message, /시각 1열\(ms\)/);
  assert.deepEqual(result.rows.Alpha.map(r => r[0]), [10, 10.01, 10.02]);
});
