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
  assert.equal(batches.length, 2);
  const groups = batches[0].groups;
  assert.equal('groups' in batches[1], false);
  assert.deepEqual(groups.map(g => g.name), ['Alpha', 'Beta']);
  assert.deepEqual(groups.flatMap(g => g.signals.map(s => [s.name, s.unit])),
    [['Alpha.Wave', 'V'], ['Alpha.Level', 'A'], ['Alpha.Ratio', '%'], ['Beta.Wave', 's']]);
  for (const { group, rows } of batches) {
    assert.equal(groups[group].axis.kind, 'explicit');
    assert.deepEqual(rows, expected[groups[group].name]);
  }
  assert.deepEqual(warnings, [{ id: input.id, severity: 'warning',
    message: 'sample.blf 건너뜀 — CAN FD 1건, 확장 ID 1건, 멀티플렉스 1건, 미등록 1건, 오류 프레임 1건, 원격 요청 1건, 길이·신호 오류 1건, 중복·역행 시각 2건' }]);
});

function message2Log(count, edit) {
  const data = Buffer.alloc(176 + count * 56);
  data.write('LOGG');
  data.writeUInt32LE(144, 4);
  data.write('LOBJ', 144);
  data.writeUInt32LE(data.length - 144, 152);
  data.writeUInt32LE(10, 156);
  data.writeUInt32LE(data.length - 176, 168);
  for (let i = 0; i < count; i++) {
    const p = 176 + i * 56;
    data.write('LOBJ', p);
    data.writeUInt16LE(32, p + 4);
    data.writeUInt16LE(1, p + 6);
    data.writeUInt32LE(56, p + 8);
    data.writeUInt32LE(86, p + 12);
    data.writeUInt32LE(1, p + 16);
    data.writeUInt32LE(i, p + 24);
    data[p + 35] = 8;
    data[p + 36] = 100;
    edit(data, p, i);
  }
  return data;
}

test('정상 프레임 사이의 통계·텍스트·환경 변수·메타데이터는 알리지 않는다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'can-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'mixed.blf');
  const types = [86, 4, 65, 6, 115, 86];
  const data = message2Log(types.length, (buffer, offset, i) => {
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
  const data = message2Log(66000, (buffer, offset, i) => {
    if (i === 128 || i === 129) buffer.writeUInt32LE(i === 128 ? 127 : 1, offset + 24);
  });
  await writeFile(path, data);
  const counts = [];
  await convert({
    appendTimeseries(_, { rows }) {
      counts.push(rows.length);
      assert.ok(rows.length <= 65536 && rows.length * 3 <= 1048576);
      if (counts.length === 2) assert.equal(rows[0][0], 0.0013);
    },
    notify({ message }) { assert.match(message, /시각 2건/); },
  }, { ...input, path });
  assert.deepEqual(counts, [128, 65536, 334]);
  await writeFile(path, data.subarray(0, -1));
  await assert.rejects(convert({}, { ...input, path }), /BLF/);
});

test('범위 밖 신호와 중복 이름을 거부한다', () => {
  const dbc = 'BO_ 1 A: 8 Test\n SG_ B : 0|8@1+ (1,0) [0|255] "" Test';
  assert.throws(() => parseDbc(dbc.replace('0|8', '60|8')), /DBC/);
  assert.throws(() => parseDbc(dbc + '\n' + dbc.replace('1 A', '2 A')), /DBC/);
});
