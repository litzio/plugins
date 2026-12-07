import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_SAMPLE_ATTEMPTS, SAMPLE_BASE_NAME, SAMPLE_URL, sampleFileName, saveSample } from '../sample.mjs';

test('saveSample은 합성 사양을 바이트 그대로 배타 저장하고, 이미 있으면 기존 파일을 보존하며 (2), (3)… 다음 이름으로 저장한다', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'requirements-sample-'));
  try {
    const expected = await readFile(SAMPLE_URL);
    assert.ok(expected.length > 0);
    assert.equal(expected.includes(0x0d), false, '합성 사양은 LF 줄바꿈을 유지해야 한다');

    const first = await saveSample(folder);
    assert.deepEqual(first, {
      path: join(folder, `${SAMPLE_BASE_NAME}.md`),
      name: `${SAMPLE_BASE_NAME}.md`,
    });
    assert.deepEqual(await readFile(first.path), expected);

    // 첫 파일을 다른 내용으로 바꿔 둔 뒤 다시 저장해도 기존 파일은 건드리지 않고 (2)로 저장한다.
    await writeFile(first.path, '기존 내용\n', 'utf8');
    const second = await saveSample(folder);
    assert.deepEqual(second, {
      path: join(folder, `${SAMPLE_BASE_NAME} (2).md`),
      name: `${SAMPLE_BASE_NAME} (2).md`,
    });
    assert.equal(await readFile(first.path, 'utf8'), '기존 내용\n');
    assert.deepEqual(await readFile(second.path), expected);

    // (3) 자리에 폴더가 있어도 건너뛰고 (4)로 저장한다.
    await mkdir(join(folder, `${SAMPLE_BASE_NAME} (3).md`));
    const fourth = await saveSample(folder);
    assert.deepEqual(fourth, {
      path: join(folder, `${SAMPLE_BASE_NAME} (4).md`),
      name: `${SAMPLE_BASE_NAME} (4).md`,
    });
    assert.deepEqual(await readFile(fourth.path), expected);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('saveSample은 동시 저장에서도 덮어쓰지 않고 서로 다른 번호로 저장하며, 상한을 넘으면 already_exists로 거절한다', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'requirements-sample-race-'));
  try {
    const expected = await readFile(SAMPLE_URL);
    const concurrent = await Promise.all([saveSample(folder), saveSample(folder), saveSample(folder)]);
    const names = concurrent.map((entry) => entry.name).sort();
    assert.deepEqual(names, [
      `${SAMPLE_BASE_NAME} (2).md`,
      `${SAMPLE_BASE_NAME} (3).md`,
      `${SAMPLE_BASE_NAME}.md`,
    ]);
    for (const entry of concurrent) {
      assert.deepEqual(await readFile(entry.path), expected);
    }

    // 상한까지 채워져 있으면 기존 파일을 건드리지 않고 already_exists를 돌려준다.
    for (let attempt = 4; attempt <= MAX_SAMPLE_ATTEMPTS; attempt++) {
      await writeFile(join(folder, sampleFileName(attempt)), `existing-${attempt}\n`, 'utf8');
    }
    const overflow = await saveSample(folder);
    assert.equal(overflow.error?.code, 'already_exists');
    assert.equal(await readFile(join(folder, sampleFileName(MAX_SAMPLE_ATTEMPTS)), 'utf8'), `existing-${MAX_SAMPLE_ATTEMPTS}\n`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('saveSample은 잘못된 폴더 경로와 파일 경로를 거절한다', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'requirements-sample-invalid-'));
  try {
    const file = join(folder, 'not-a-dir.md');
    await writeFile(file, 'x', 'utf8');
    assert.equal((await saveSample('relative-folder')).error?.code, 'invalid_path');
    assert.equal((await saveSample('')).error?.code, 'invalid_path');
    assert.equal((await saveSample(join(folder, 'missing-dir'))).error?.code, 'invalid_path');
    assert.equal((await saveSample(file)).error?.code, 'invalid_path');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('신분증은 CLI와 화면에서 부를 수 있는 save-sample 쓰기 연산을 선언한다', async () => {
  const manifest = JSON.parse(await readFile(new URL('../litzio-plugin.json', import.meta.url), 'utf8'));
  const op = manifest.operations.find((entry) => entry.id === 'save-sample');
  assert.ok(op);
  assert.equal(op.effect, 'write');
  assert.equal(op.scope, 'host');
  assert.equal(op.assistant, false);
  assert.deepEqual(op.inputSchema.required, ['folder']);
  assert.deepEqual(op.outputSchema.required, ['path', 'name']);
});
