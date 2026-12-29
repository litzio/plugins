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
    check(body.length >= 16);
    const method = body.readUInt16LE();
    const length = body.readUInt32LE(8);
    check(method === 0 || method === 2);
    const payload = body.subarray(16);
    let data = payload;
    if (method === 2) {
      try { data = inflateSync(payload, { maxOutputLength: limit }); }
      catch { throw new Error('BLF'); }
    }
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
        if (type === 2 || type === 73) { skip('오류 프레임'); continue; }
        if (type !== 1 && type !== 86 && type !== 100 && type !== 101) continue;
        const p = at + header;
        const wide = type === 101;
        const classic = type === 1 || type === 86;
        check(header >= 32 && p + (wide ? 40 : classic ? 16 : 84) <= i);
        const remote = wide ? data.readUInt32LE(p + 12) & 0x10 : data[p + 2] & 0x80;
        if (remote) { skip('원격 요청'); continue; }
        // Keep bit 31 as part of the unsigned DBC key.
        const id = (data.readUInt32LE(p + 4) & 0x9fffffff) >>> 0;
        const channel = wide ? data[p] : data.readUInt16LE(p);
        const offset = p + (wide ? 40 : classic ? 8 : 20);
        let length = data[p + (wide ? 2 : classic ? 3 : 14)];
        if (wide) {
          const extension = data[p + 35];
          const end = extension ? Math.min(i, at + extension) : i;
          length = Math.min(length, end - offset);
        }
        if (length > (classic ? 8 : 64) || length < 0) { skip('길이·신호 오류', channel); continue; }
        const scale = data.readUInt32LE(at + 16) & 3;
        check(scale === 1 || scale === 2);
        const ticks = data.readUInt32LE(at + 24) + data.readUInt32LE(at + 28) * 2 ** 32;
        yield { id, channel, length, time: ticks / (scale === 1 ? 100000 : 1e9), data, offset };
      }
      tail = data.subarray(i);
    }
    check(tail.length <= 3);
  } finally {
    await file.close();
  }
}
