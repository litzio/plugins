import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { activate, convert } from '../host.mjs';
import { parseDbc } from '../dbc.mjs';

const fixture = name => fileURLToPath(new URL(name, import.meta.url));
const input = { id: 'sample', path: fixture('sample.blf'), definition: fixture('sample.dbc') };

test('python-can + cantools 시각과 물리값, 묶음, 누락 알림', async () => {
  const expected = JSON.parse(await readFile(fixture('expected.json')));
  const batches = [];
  const warnings = [];
  await convert({
    appendTimeseries(id, batch) {
      assert.equal(id, input.id);
      batches.push(batch);
    },
    notify(note) { warnings.push(note); },
  }, input);
  assert.equal(batches.length, 5);
  const groups = batches[0].groups;
  assert.equal('groups' in batches[1], false);
  assert.deepEqual(groups.map(g => g.name), ['Alpha', 'Beta', 'Extended', 'Fast', 'Wide']);
  assert.equal(groups.some(g => 'parent' in g), false);
  assert.deepEqual(groups.flatMap(g => g.signals.map(s => [s.name, s.unit])),
    [['Alpha.Wave', 'V'], ['Alpha.Level', 'A'], ['Alpha.Ratio', '%'], ['Beta.Wave', 's'],
      ['Extended.Value', ''], ['Fast.Current', 'A'], ['Fast.Voltage', 'V'],
      ['Wide.Torque', 'Nm'], ['Wide.Speed', 'Hz']]);
  for (const { group, rows } of batches) {
    assert.equal(groups[group].axis.kind, 'explicit');
    assert.deepEqual(rows, expected[groups[group].name]);
  }
  assert.deepEqual(warnings, [{ id: input.id, severity: 'warning',
    message: 'sample.blf 건너뜀 — 원격 요청 3건, 길이·신호 오류 3건, 멀티플렉스 1건, 미등록 1건, 오류 프레임 1건, 중복·역행 시각 2건' }]);
});

function uncompressedLog(count, edit, size = 56) {
  const data = Buffer.alloc(176 + count * size);
  data.write('LOGG');
  data.writeUInt32LE(144, 4);
  data.write('LOBJ', 144);
  data.writeUInt32LE(data.length - 144, 152);
  data.writeUInt32LE(10, 156);
  data.writeUInt32LE(data.length - 176, 168);
  for (let i = 0; i < count; i++) {
    const p = 176 + i * size;
    data.write('LOBJ', p);
    data.writeUInt16LE(32, p + 4);
    data.writeUInt16LE(1, p + 6);
    data.writeUInt32LE(size, p + 8);
    data.writeUInt32LE(86, p + 12);
    data.writeUInt32LE(1, p + 16);
    data.writeUInt32LE(i, p + 24);
    data[p + 35] = 8;
    data[p + 36] = 100;
    edit(data, p, i);
  }
  return data;
}

async function channelLog(t, frames) {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'channels.blf');
  const definition = join(dir, 'channels.dbc');
  await writeFile(definition, `BO_ 101 Other: 8 Test
 SG_ Flag : 0|1@1+ (1,0)
BO_ 100 Status: 8 Test
 SG_ Vout : 0|16@1+ (1,0) [0|1000] "V" Test
BO_ 102 Mux: 8 Test
 SG_ Key M : 0|8@1+ (1,0)
VAL_ 101 Flag 1 "On";`);
  await writeFile(path, uncompressedLog(frames.length, (data, p, i) => {
    const [channel, seconds, value, id = 100, type = 86, length = 8] = frames[i];
    data.writeUInt32LE(type, p + 12);
    data.writeUInt32LE(seconds * 100000, p + 24);
    data.writeUInt16LE(channel, p + 32);
    if (type === 101) data[p + 33] = 8; // DLC, not the high byte of the channel.
    data[p + (type === 101 ? 34 : type === 100 ? 46 : 35)] = length;
    data.writeUInt32LE(id, p + 36);
    data.writeUInt16LE(value, p + (type === 101 ? 72 : type === 100 ? 52 : 40));
  }, 136));
  let groups;
  const rows = [];
  const sizes = [];
  const notes = [];
  await convert({
    appendTimeseries(_, batch) {
      assert.equal('groups' in batch, !groups);
      groups ??= batch.groups;
      sizes.push(batch.rows.length);
      (rows[batch.group] ??= []).push(...batch.rows);
    },
    notify(note) { notes.push(note); },
  }, { ...input, path, definition });
  return { groups, rows, notes, sizes };
}

test('뒤늦게 나온 채널까지 첫 전송에 선언하고 전체 묶음 수에 맞춰 대기 행을 제한한다', async t => {
  const { groups, rows, sizes } = await channelLog(t, [
    ...Array.from({ length: 630 }, (_, i) => [1, i, 100]),
    ...Array.from({ length: 999 }, (_, i) => [i + 2, 630, 200]),
  ]);
  assert.equal(groups.length, 1000);
  assert.equal(groups.at(-1).name, 'CH1000.Status');
  assert.equal(rows[0].length, 630);
  assert.deepEqual(rows.at(-1), [[630, 200]]);
  assert.deepEqual(sizes.slice(0, 3), [128, 500, 2]); // 1,000,000 cells / 1,000 groups / 2 columns.
});

test('네 종류의 BLF 객체를 채널 번호순으로 나누고 첫 프레임 순서와 무관하게 같은 시각의 값을 보존한다', async t => {
  const channels = [1, 2, 3, 4];
  for (const first of channels) {
    const order = [...channels.slice(first - 1), ...channels.slice(0, first - 1)];
    const frames = [1, 2].flatMap(time => order.map(ch => [ch, time, ch * 100, 100, [1, 86, 100, 101][ch - 1]]));
    const { groups, rows, notes } = await channelLog(t, frames);
    assert.deepEqual(groups.map(g => g.name), channels.map(ch => `CH${ch}.Status`));
    assert.deepEqual(groups.map(g => g.parent), channels.map(ch => `CH${ch}`));
    assert.deepEqual(groups.flatMap(g => g.signals), channels.map(ch =>
      ({ name: `CH${ch}.Status.Vout`, kind: 'analog', unit: 'V' })));
    assert.deepEqual(rows, channels.map(ch => [[1, ch * 100], [2, ch * 100]]));
    assert.deepEqual(notes, [{ id: input.id, severity: 'info', message: 'channels.blf 읽은 채널 CH1, CH2, CH3, CH4.' }]);
  }
});

test('실제 메시지만 채널 번호와 DBC 순으로 묶고 중복·역행은 채널과 메시지 안에서만 센다', async t => {
  const { groups, rows, notes } = await channelLog(t, [
    [10, 5, 100], [2, 2, 20], [2, 2, 1, 101], [10, 5, 101], [2, 3, 21], [10, 4, 102], [10, 6, 103],
  ]);
  assert.deepEqual(groups.map(g => g.name), ['CH2.Other', 'CH2.Status', 'CH10.Status']);
  assert.deepEqual(groups.map(g => g.parent), ['CH2', 'CH2', 'CH10']);
  assert.deepEqual(groups[0].signals[0].valueNames, [{ value: 1, name: 'On' }]);
  assert.deepEqual(rows, [[[2, 1]], [[2, 20], [3, 21]], [[5, 100], [6, 103]]]);
  assert.deepEqual(notes, [{ id: input.id, severity: 'warning',
    message: 'channels.blf 읽은 채널 CH2, CH10. 건너뜀: 중복·역행 시각 2건.' }]);
});

test('한 채널만 맞으면 빈 묶음과 기존 이름을 유지하고 맞지 않는 채널과 건수를 한 번 알린다', async t => {
  const { groups, rows, notes } = await channelLog(t, [
    ...Array(1200).fill([4, 1, 0, 999]), [3, 1, 0, 100, 86, 7], [1, 1, 0, 102], [2, 1, 200],
    [5, 1, 0, 100, 86, 9],
  ]);
  assert.deepEqual(groups.map(g => g.name), ['Other', 'Status']);
  assert.equal(groups.some(g => 'parent' in g), false);
  assert.deepEqual(groups.flatMap(g => g.signals.map(s => s.name)), ['Other.Flag', 'Status.Vout']);
  assert.equal(rows[0], undefined);
  assert.deepEqual(rows[1], [[1, 200]]);
  assert.deepEqual(notes, [{ id: input.id, severity: 'warning',
    message: 'channels.blf 읽은 채널 CH2. DBC와 맞는 메시지가 없는 채널 CH1, CH3, CH4, CH5. 건너뜀: 미등록 1,200건, 길이·신호 오류 2건, 멀티플렉스 1건.' }]);
});

test('정상 프레임 사이의 통계·텍스트·환경 변수·메타데이터는 알리지 않는다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'mixed.blf');
  const types = [86, 4, 65, 6, 115, 86];
  const data = uncompressedLog(types.length, (buffer, offset, i) => {
    buffer.writeUInt32LE(types[i], offset + 12);
    buffer.writeUInt32LE(i * 100000, offset + 24);
  });
  await writeFile(path, data);
  const times = [];
  await convert({
    appendTimeseries(_, { rows }) { times.push(...rows.map(row => row[0])); },
    notify() { assert.fail('정상 로그에 경고가 표시됨'); },
  }, { ...input, path });
  assert.deepEqual(times, [0, 5]);
});

test('전송마다 응답을 기다리고 거절되면 실패로 끝낸다', { timeout: 5000 }, async () => {
  const gates = [];
  const { operations, dispose } = activate({
    appendTimeseries: () => new Promise((resolve, reject) => gates.push({ resolve, reject })),
  });
  assert.deepEqual(operations.read(input), { id: input.id });
  const state = () => operations.poll(input).state;
  assert.equal(state(), 'running');
  for (let i = 0; i < 2; i++) {
    while (!gates[i] && state() === 'running') await setImmediate();
    assert.equal(gates.length, i + 1);
    assert.equal(state(), 'running');
    if (!i) gates[i].resolve();
    else gates[i].reject(new Error('rejected'));
  }
  await setImmediate();
  assert.equal(state(), 'failed');
  dispose();
  assert.equal(state(), 'not_found');
});

test('비압축 CAN_MESSAGE2, 10 µs 시각, 전송 경계의 중복과 역행', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'many.blf');
  const data = uncompressedLog(66000, (buffer, offset, i) => {
    if (i === 128 || i === 129) buffer.writeUInt32LE(i === 128 ? 127 : 1, offset + 24);
  });
  await writeFile(path, data);
  // Keep the original two groups so the row limit is reached before the shared buffer limit.
  const definition = join(dir, 'classic.dbc');
  const dbc = await readFile(input.definition, 'utf8');
  await writeFile(definition, dbc.replace(/BO_ 2147483748[^]*?(?=SIG_VALTYPE_ 100)/, ''));
  const counts = [];
  await convert({
    appendTimeseries(_, { rows }) {
      counts.push(rows.length);
      assert.ok(rows.length <= 65536 && rows.length * 3 <= 1048576);
      if (counts.length === 2) assert.equal(rows[0][0], 0.0013);
    },
    notify({ message }) { assert.match(message, /시각 2건/); },
  }, { ...input, path, definition });
  assert.deepEqual(counts, [128, 65536, 334]);
  await writeFile(path, data.subarray(0, -1));
  await assert.rejects(convert({}, { ...input, path }), /BLF/);
});

test('읽을 신호가 없으면 실패하고 중복 묶음은 처음 것만 쓴다', () => {
  const dbc = 'BO_ 1 A: 8 Test\n SG_ B : 0|8@1+ (1,0) [0|255] "" Test';
  assert.throws(() => parseDbc(dbc.replace('0|8', '60|8')), /DBC/);
  const result = parseDbc(dbc + '\n' + dbc.replace('1 A', '2 A'));
  assert.equal(result.groups.length, 1);
  assert.equal(result.skippedMessages, 1);
  assert.equal(result.skippedSignals, 1);
});

test('1비트 정수는 digital, 값 이름이 충분한 신호는 step, 나머지는 analog로 보낸다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const names = (from, count) => Array.from({ length: count }, (_, i) => `${from + i} "N${i}"`).join(' ');
  const signals = `BO_ 100 A: 64 Test
 SG_ Bit : 2|1@1+ (1,0) [0|1] "" Test
 SG_ NamedBit : 5|1@1+ (2,-1) [-1|1] "V" Test
 SG_ Narrow : 0|4@1+ (1,0) [0|15] "" Test
 SG_ NarrowPlain : 0|4@1+ (1,0) [0|15] "" Test
 SG_ Five : 0|5@1+ (1,0) [0|31] "" Test
 SG_ Full : 0|8@1+ (1,0) [0|255] "V" Test
 SG_ FullSigned : 0|8@1- (1,0) [-128|127] "V" Test
 SG_ OutOfRange : 0|8@1- (1,0) [-128|127] "V" Test
 SG_ Repeated : 0|5@1+ (1,0) [0|31] "V" Test
 SG_ Partial : 0|8@1+ (0.5,0) [0|100] "A" Test
 SG_ Empty : 0|3@1+ (1,0) [0|7] "" Test
 SG_ TableOnly : 0|3@1+ (1,0) [0|7] "" Test
 SG_ Real : 32|32@1+ (1,0) [0|1] "" Test
 SG_ OpenQuote : 0|3@1+ (1,0) [0|7] "" Test
 SG_ NoEnd : 0|3@1+ (1,0) [0|7] "" Test
 SG_ MultiLine : 0|3@1+ (1,0) [0|7] "" Test
 SG_ State : 0|8@1+ (1,0) [0|255] "" Test
 SG_ StateBlank : 0|8@1+ (1.0,0.0) [0|255] "  " Test
 SG_ WithUnit : 0|8@1+ (1,0) [0|255] "A" Test
 SG_ Scaled : 0|8@1+ (0.5,0) [0|127] "" Test
 SG_ Shifted : 0|8@1+ (1,-40) [-40|215] "" Test
 SG_ NoZero : 0|8@1+ (1,0) [0|255] "" Test
 SG_ NoOne : 0|8@1+ (1,0) [0|255] "" Test
 SG_ Special : 0|8@1+ (1,0) [0|255] "" Test
BO_ 2147483748 B: 8 Test
 SG_ Narrow : 0|4@1+ (1,0) [0|15] "" Test
`;
  const values = `VAL_TABLE_ TableOnly 0 "Off" 1 "On" ;
VAL_ 100 NamedBit 0 "Off" 1 "On" ;
VAL_ 100 Narrow 15 "Invalid";
VAL_ 100 Five ${names(0, 31)} ;
VAL_ 100 Full ${names(0, 256)} ;
VAL_ 100 FullSigned ${names(-128, 256)} ;
VAL_ 100 OutOfRange ${names(0, 256)} ;
VAL_ 100 Repeated ${names(0, 31)} 0 "Again" ;
VAL_ 100 Partial 254 "Error" 255 "Invalid" ;
${['State', 'StateBlank', 'WithUnit', 'Scaled', 'Shifted'].map(name =>
    `VAL_ 100 ${name} 0 "Off" 1 "On" 2 "Standby" 255 "Invalid" ;`).join('\n')}
VAL_ 100 NoZero 1 "On" 2 "Standby" ;
VAL_ 100 NoOne 0 "Off" 255 "Invalid" ;
VAL_ 100 Special 254 "Error" 255 "Invalid" ;
VAL_ 100 Empty ;
VAL_ 100 Real 0 "Off" 1 "On" ;
VAL_ Environment 0 "Off" ;
VAL_ 100 OpenQuote 0 "Off 1 "On" ;
VAL_ 100 NoEnd 0 "Off" 1 "On"
VAL_ 100 MultiLine
 0 "Off; still
 off"
 1 "On"
;
SIG_VALTYPE_ 100 Real : 1;
`;
  const path = join(dir, 'kinds.blf');
  await writeFile(path, uncompressedLog(1, (data, p) => {
    data.writeUInt32LE(101, p + 12);
    data[p + 33] = 15;
    data[p + 34] = 64;
    data[p + 35] = 0;
    data[p + 72] = 0xa5;
  }, 136));
  async function read(text) {
    const definition = join(dir, 'kinds.dbc');
    await writeFile(definition, text);
    const batches = [];
    await convert({
      appendTimeseries(_, batch) { batches.push(batch); },
      notify({ message }) { assert.fail(message); },
    }, { ...input, path, definition });
    return batches;
  }
  const kinds = groups => Object.fromEntries(groups.flatMap(g => g.signals.map(s => [s.name, s.kind])));
  const strip = batches => batches.map(({ groups, ...rest }) => ({ ...rest,
    groups: groups.map(g => ({ ...g, signals: g.signals.map(({ kind, valueNames, ...signal }) => signal) })) }));
  const plain = await read(signals + 'SIG_VALTYPE_ 100 Real : 1;');
  for (const text of [signals + values, (signals + values).replaceAll('\n', '\r\n')]) {
    const batches = await read(text);
    assert.deepEqual(kinds(batches[0].groups), {
      'A.Bit': 'digital', 'A.NamedBit': 'digital', 'A.Narrow': 'step', 'A.NarrowPlain': 'analog',
      'A.Five': 'step', 'A.Full': 'step', 'A.FullSigned': 'step', 'A.OutOfRange': 'analog',
      'A.Repeated': 'analog', 'A.Partial': 'analog', 'A.Empty': 'analog', 'A.TableOnly': 'analog',
      'A.Real': 'analog', 'A.OpenQuote': 'analog', 'A.NoEnd': 'analog', 'A.MultiLine': 'step',
      'A.State': 'step', 'A.StateBlank': 'step', 'A.WithUnit': 'analog', 'A.Scaled': 'analog',
      'A.Shifted': 'analog', 'A.NoZero': 'analog', 'A.NoOne': 'analog', 'A.Special': 'analog',
      'B.Narrow': 'analog',
    });
    for (const signal of batches[0].groups.flatMap(g => g.signals)) {
      if (signal.kind === 'analog') assert.equal('valueNames' in signal, false);
    }
    assert.deepEqual(strip(batches), strip(plain));
    assert.deepEqual(batches[0].rows[0].slice(0, 5), [0, 1, 1, 5, 5]);
  }
});

test('BLF와 텍스트 모두 부호와 배율을 적용한 행 값에 한 줄 이름을 붙인다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const definition = join(dir, 'sample.dbc');
  await writeFile(definition, `BO_ 100 Alpha: 8 Test
 SG_ Wave : 0|4@1- (0.1,0.2)
 SG_ Key : 4|1@1+ (2,-1)
 SG_ Level : 5|3@1+ (1,0)
VAL_ 100 Wave -9 "Alpha" -8 "Beta" -3 "  Charging\r\n\t  Alpha\v\f\u0085\u2028\u2029Beta "
  -3 "Beta" 0 "  " 1 "" 7 "Charging" 8 "Alpha";
VAL_ 100 Key -1 "Alpha" 0 "Beta";
VAL_ 100 Key 0 "Alpha" 1 "Charging" 2 "Alpha";
VAL_ 100 Level 0 "\u0085" 8 "Beta";`);
  const blf = join(dir, 'sample.blf');
  const csv = join(dir, 'sample.csv');
  await writeFile(blf, uncompressedLog(2, (data, p, i) => {
    data.writeUInt32LE(i * 10000, p + 24);
    data[p + 40] = i ? 0x07 : 0x1d;
  }));
  await writeFile(csv, '0.0,0x0064,1D00000000000000\n0.1,0x0064,0700000000000000');
  const batches = [];
  for (const path of [blf, csv]) {
    await convert({
      appendTimeseries(_, batch) { batches.push(batch); },
      notify() {},
    }, { id: 'sample', path, definition });
  }
  assert.equal(batches.length, 2);
  assert.deepEqual(batches[0], batches[1]);
  const { groups, rows } = batches[0];
  const [wave, key, level] = groups[0].signals;
  assert.deepEqual(rows, [[0, -3 * 0.1 + 0.2, 1, 0], [0.1, 7 * 0.1 + 0.2, -1, 0]]);
  assert.deepEqual(wave.valueNames, [
    { value: -8 * 0.1 + 0.2, name: 'Beta' }, { value: rows[0][1], name: 'Charging Alpha Beta' },
    { value: rows[1][1], name: 'Charging' },
  ]);
  assert.deepEqual(key.valueNames, [{ value: -1, name: 'Beta' }, { value: 1, name: 'Charging' }]);
  assert.equal(level.kind, 'step');
  assert.equal('valueNames' in level, false);
});

test('물리값이 겹치면 첫 이름만 보내고 유한하지 않은 값과 64비트 범위 밖 값은 뺀다', () => {
  const { groups, messages } = parseDbc(`BO_ 100 Alpha: 8 Test
 SG_ Wave : 0|4@1+ (0,2)
 SG_ Level : 0|4@1+ (1e308,0)
 SG_ Value : 0|64@1+ (1,0)
VAL_ 100 Wave 0 "Alpha" 1 "Beta";
VAL_ 100 Level 1 "Alpha" 2 "Beta";
VAL_ 100 Value 0 "Alpha" 1 "Beta" 18014398509481987 "Charging" 18446744073709551616 "Beta";`);
  const [wave, level, wide] = groups[0].signals;
  assert.deepEqual(wave.valueNames, [{ value: 2, name: 'Alpha' }]);
  assert.deepEqual(level.valueNames, [{ value: 1e308, name: 'Alpha' }]);
  const data = Buffer.alloc(8);
  data.writeBigUInt64LE(18014398509481987n);
  const value = messages.get(100).fields[2].read(data, 0);
  assert.deepEqual(wide.valueNames, [
    { value: 0, name: 'Alpha' }, { value: 1, name: 'Beta' }, { value, name: 'Charging' },
  ]);
});

test('단위 손상은 값에 영향이 없고 잘못된 정의는 한 알림에 집계한다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const definition = join(dir, 'partial.dbc');
  await writeFile(definition, `BO_ 3221225472 VECTOR__INDEPENDENT_SIG_MSG: 0 Vector__XXX
 SG_ Independent : 0|8@1+ (1,0) [0|255] "" Test
BO_ 100 A: 8 Test
 SG_ V : 0|8@1+ (2,-1) [0|0] "broken Test
 SG_ V : 1|8@1+ (1,0)
 SG_ broken
 SG_ Outside : 63|2@1+ (1,0)
 SG_ Float : 8|16@1+ (1,0)
 SG_ OK : 0|8@1+ (1,0)
BO_ invalid
 SG_ Lost : 0|8@1+ (1,0)
BO_ 100 Duplicate: 8 Test
 SG_ Other : 0|8@1+ (1,0)
SIG_VALTYPE_ 100 Float : 1;`);
  const notes = [];
  await convert({
    appendTimeseries(_, { groups, rows }) {
      assert.deepEqual(groups[0].signals.map(s => [s.name, s.unit]), [['A.V', ''], ['A.OK', '']]);
      assert.deepEqual(rows[0], [0, 383, 192]);
    },
    notify(note) { notes.push(note.message); },
  }, { ...input, definition });
  assert.equal(notes.length, 1);
  assert.match(notes[0], /미등록 .*정의에서 읽지 못한 신호 6개, 메시지 2개/);
});

test('작업 실패 문장에 파일 경로나 내부 오류 대신 원인을 표시한다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const definition = join(dir, 'missing.dbc');
  await writeFile(definition, 'BO_ 55 Other: 8 Test\n SG_ V : 0|8@1+ (1,0)');
  const { operations, dispose } = activate({ notify() {} });
  t.after(dispose);
  for (const [id, overrides, expected] of [
    ['log', { path: input.definition }, 'BLF 컨테이너를 읽을 수 없습니다.'],
    ['dbc', { definition: input.path }, '정의 파일에서 읽을 수 있는 메시지가 없습니다.'],
    ['empty', { definition }, '모든 프레임을 건너뛰었습니다(미등록 56건, 원격 요청 3건, 오류 프레임 1건).'],
  ]) {
    operations.read({ ...input, ...overrides, id });
    while (operations.poll({ id }).state === 'running') await setImmediate();
    assert.deepEqual(operations.poll({ id }), { id, state: 'failed', message: expected });
  }
});

test('64바이트의 512개 신호는 전송 한도를 지키고 확장 자료는 읽지 않는다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const definition = join(dir, 'dense.dbc');
  const path = join(dir, 'dense.blf');
  const signals = Array.from({ length: 512 }, (_, i) => ` SG_ S${i} : ${i}|1@1+ (1,0)`);
  await writeFile(definition, ['BO_ 100 Dense: 64 Test', ...signals].join('\n'));
  await writeFile(path, uncompressedLog(2400, (data, p, i) => {
    data.writeUInt32LE(101, p + 12);
    data[p + 33] = 15;
    data[p + 34] = 64;
    data[p + 35] = 0;
    data.writeUInt32LE(0x1000, p + 44);
    if (!i) data[p + 67] = 128; // Last eight bytes belong to the extension.
  }, 136));
  let count = 0;
  await convert({
    appendTimeseries(_, { rows }) {
      assert.equal(rows[0].length, 513);
      assert.ok(rows.length <= 65536 && rows.length * 512 <= 1048576);
      count += rows.length;
    },
    notify({ message }) { assert.match(message, /길이·신호 오류 1건/); },
  }, { ...input, path, definition });
  assert.equal(count, 2399);
});
