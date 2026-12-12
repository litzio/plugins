import { open } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

const limit = 64 * 1024 * 1024;
const signature = 0x4a424f4c; // LOBJ

function check(valid) {
  if (!valid) throw new Error('BLF');
}

async function* containers(file) {
  async function read(size, eof = false) {
    check(size >= 0 && size <= limit);
    const data = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(data, offset, size - offset);
      if (!bytesRead && eof && !offset) return null;
      check(bytesRead);
      offset += bytesRead;
    }
    return data;
  }

  const header = await read(16);
  check(header.toString('latin1', 0, 4) === 'LOGG');
  await read(header.readUInt32LE(4) - 16);
  for (;;) {
    const base = await read(16, true);
    if (!base) return;
    check(base.readUInt32LE() === signature);
    const size = base.readUInt32LE(8);
    const body = await read(size - 16);
    await read(size % 4);
    if (base.readUInt32LE(12) !== 10) continue;
    const method = body.readUInt16LE();
    const length = body.readUInt32LE(8);
    check(method === 0 || method === 2);
    const payload = body.subarray(16);
    const data = method === 0 ? payload : inflateSync(payload, { maxOutputLength: limit });
    check(data.length === length);
    yield data;
  }
}

// A container boundary can split even the object header. Keep only the unfinished object.
export async function* frames(path, skip) {
  const file = await open(path);
  let tail = Buffer.alloc(0);
  try {
    for await (const block of containers(file)) {
      const data = tail.length ? Buffer.concat([tail, block]) : block;
      let i = 0;
      while (i + 16 <= data.length) {
        const start = i;
        while (i + 16 <= data.length && data.readUInt32LE(i) !== signature) {
          check(i - start < 3);
          i++;
        }
        if (i + 16 > data.length) break;
        const size = data.readUInt32LE(i + 8);
        const header = data.readUInt16LE(i + 4);
        check(size >= header && header >= 16 && size <= limit);
        if (i + size > data.length) break;
        const at = i;
        i += size;
        const type = data.readUInt32LE(at + 12);
        if (type === 100 || type === 101) { skip('CAN FD'); continue; }
        if (type === 2 || type === 3 || type === 73) { skip('오류·과부하'); continue; }
        if (type !== 1 && type !== 86) { skip('기타 객체'); continue; }
        const p = at + header;
        check(header >= 32 && p + 16 <= i);
        const id = data.readUInt32LE(p + 4);
        if (id > 2047) { skip('확장 ID'); continue; }
        if (data[p + 2] & 128) { skip('원격 요청'); continue; }
        const scale = data.readUInt32LE(at + 16) & 3;
        check(scale === 1 || scale === 2);
        const ticks = data.readUInt32LE(at + 24) + data.readUInt32LE(at + 28) * 2 ** 32;
        yield { id, channel: data.readUInt16LE(p), dlc: data[p + 3],
          time: ticks / (scale === 1 ? 100000 : 1e9), data, offset: p + 8 };
      }
      tail = data.subarray(i);
    }
    check(tail.length <= 3);
  } finally {
    await file.close();
  }
}
