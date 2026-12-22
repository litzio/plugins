// ZIP(OPC 패키지) 읽기. 새 의존성 없이 Node 내장 zlib로 deflate를 푼다.
// 암호화·ZIP64·다중 디스크·저장/deflate 밖의 압축은 받지 않는다. 경로·개수·크기·압축률을 제한하고
// 이름이 겹치거나 패키지 밖을 가리키는 항목은 거절한다. 내용은 실행하지 않고 바이트로만 돌려준다.

import { inflateRawSync } from 'node:zlib';

export class ZipError extends Error {}

export const ZIP_LIMITS = Object.freeze({
  entries: 4096,
  entryBytes: 64 * 1024 * 1024,
  totalBytes: 256 * 1024 * 1024,
  ratio: 200,
});

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const isZip = (bytes) => bytes?.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

// 패키지 안의 경로가 안전한지 본다. 결과: 정규화한 경로(앞 / 없음) 또는 null
export function safeEntryName(name) {
  if (typeof name !== 'string' || !name || name.length > 1024) return null;
  if (name.includes('\\') || name.includes('\u0000') || /^[A-Za-z]:/u.test(name) || name.startsWith('/')) return null;
  const parts = name.split('/');
  if (parts.at(-1) === '') parts.pop(); // 폴더 항목
  if (!parts.length || parts.some((part) => !part || part === '.' || part === '..')) return null;
  return parts.join('/');
}

function view(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function findEnd(bytes, data) {
  const min = Math.max(0, bytes.length - 22 - 0xffff);
  for (let at = bytes.length - 22; at >= min; at -= 1) {
    if (data.getUint32(at, true) === 0x06054b50) return at;
  }
  throw new ZipError('ZIP 끝 정보를 찾지 못했습니다. MCDX 파일이 잘렸거나 다른 형식입니다.');
}

const decoder = new TextDecoder('utf-8');

// bytes(Uint8Array)를 읽어 { names, has(name), read(name) }를 돌려준다. 이름 비교는 OPC처럼 대소문자를 가리지 않는다.
export function readZip(input, limits = {}) {
  const limit = { ...ZIP_LIMITS, ...limits };
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isZip(bytes)) throw new ZipError('ZIP 파일이 아닙니다.');
  const data = view(bytes);
  const end = findEnd(bytes, data);
  const disk = data.getUint16(end + 4, true);
  const count = data.getUint16(end + 10, true);
  const size = data.getUint32(end + 12, true);
  const offset = data.getUint32(end + 16, true);
  if (disk !== 0 || data.getUint16(end + 6, true) !== 0) throw new ZipError('여러 조각으로 나뉜 ZIP은 읽지 않습니다.');
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new ZipError('ZIP64 패키지는 읽지 않습니다.');
  if (count > limit.entries) throw new ZipError(`ZIP 항목이 너무 많습니다(${count}개).`);
  if (offset + size > end) throw new ZipError('ZIP 목록이 파일 밖을 가리킵니다.');
  const entries = new Map();
  let at = offset;
  let declared = 0;
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > end || data.getUint32(at, true) !== 0x02014b50) throw new ZipError('ZIP 목록이 깨져 있습니다.');
    const flags = data.getUint16(at + 8, true);
    const method = data.getUint16(at + 10, true);
    const crc = data.getUint32(at + 16, true);
    const compressed = data.getUint32(at + 20, true);
    const uncompressed = data.getUint32(at + 24, true);
    const nameLength = data.getUint16(at + 28, true);
    const extraLength = data.getUint16(at + 30, true);
    const commentLength = data.getUint16(at + 32, true);
    const local = data.getUint32(at + 42, true);
    const rawName = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (rawName.endsWith('/')) continue;
    const name = safeEntryName(rawName);
    if (!name) throw new ZipError(`ZIP 항목 이름이 안전하지 않습니다: ${rawName.slice(0, 80)}`);
    if (flags & 1) throw new ZipError('암호가 걸린 ZIP 항목은 읽지 않습니다.');
    if (method !== 0 && method !== 8) throw new ZipError(`지원하지 않는 압축 방식(${method})입니다: ${name}`);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff || local === 0xffffffff) throw new ZipError('ZIP64 항목은 읽지 않습니다.');
    if (uncompressed > limit.entryBytes) throw new ZipError(`ZIP 항목이 너무 큽니다: ${name}`);
    if (uncompressed > 1024 * 1024 && uncompressed > compressed * limit.ratio) throw new ZipError(`압축률이 비정상적으로 높습니다: ${name}`);
    declared += uncompressed;
    if (declared > limit.totalBytes) throw new ZipError('ZIP을 풀면 너무 큽니다.');
    const key = name.toLowerCase();
    if (entries.has(key)) throw new ZipError(`같은 이름의 ZIP 항목이 둘 있습니다: ${name}`);
    entries.set(key, { name, method, crc, compressed, uncompressed, local });
  }
  const cache = new Map();
  let used = 0;
  const read = (name) => {
    const key = String(name).replace(/^\/+/u, '').toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const entry = entries.get(key);
    if (!entry) return null;
    if (entry.local + 30 > bytes.length || data.getUint32(entry.local, true) !== 0x04034b50) throw new ZipError(`ZIP 항목 머리가 깨져 있습니다: ${entry.name}`);
    const start = entry.local + 30 + data.getUint16(entry.local + 26, true) + data.getUint16(entry.local + 28, true);
    if (start + entry.compressed > bytes.length) throw new ZipError(`ZIP 항목이 파일 밖으로 넘칩니다: ${entry.name}`);
    const raw = bytes.subarray(start, start + entry.compressed);
    let out;
    if (entry.method === 0) {
      out = raw;
    } else {
      try {
        out = new Uint8Array(inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.uncompressed) }));
      } catch {
        throw new ZipError(`ZIP 항목을 풀지 못했습니다: ${entry.name}`);
      }
    }
    if (out.length !== entry.uncompressed || crc32(out) !== entry.crc) throw new ZipError(`ZIP 항목이 손상되었습니다: ${entry.name}`);
    used += out.length;
    if (used > limit.totalBytes) throw new ZipError('ZIP을 풀면 너무 큽니다.');
    cache.set(key, out);
    return out;
  };
  return {
    names: [...entries.values()].map((entry) => entry.name),
    has: (name) => entries.has(String(name).replace(/^\/+/u, '').toLowerCase()),
    read,
  };
}
