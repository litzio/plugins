// 그림 영역의 DIB 비트맵(BMP)을 PNG로 무손실 변환한다. 리치오 문서 그림은 PNG만 받으므로 가져오기 안에서만 쓴다.
// 받는 꼴은 하나다: 'BM', BITMAPINFOHEADER(40), 양의 높이(아래 줄부터), planes 1, 32비트, BI_BITFIELDS(3),
// RGB 마스크 0x00ff0000·0x0000ff00·0x000000ff, BGRA 바이트(네 번째 바이트는 쓰지 않음, 불투명).
// 픽셀 시작은 bfOffBits 66(규격)이거나, 54로 적었어도 마스크가 54에 있고 파일 길이가 66 + 픽셀 수 × 4와 꼭 맞을 때만 66으로 본다.
// 그 밖의 꼴이나 길이가 모호한 것은 null을 돌려준다(가져오기는 읽을 수 없는 그림으로 안내한다).

import { deflateSync } from 'node:zlib';
import { crc32 } from './zip.mjs';

const HEADER = 54; // 파일 머리 14 + BITMAPINFOHEADER 40
const MASKS = [0x00ff0000, 0x0000ff00, 0x000000ff];
const PIXELS = HEADER + MASKS.length * 4; // 66
export const BITMAP_LIMITS = { side: 16384, pixels: 16 * 1024 * 1024 };

export const isBmp = (bytes) => bytes?.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d;

// 결과: PNG 바이트(Uint8Array) 또는 null
export function bmpToPng(bytes) {
  if (!isBmp(bytes) || bytes.length < PIXELS) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offBits = view.getUint32(10, true);
  const width = view.getInt32(18, true);
  const height = view.getInt32(22, true);
  if (view.getUint32(14, true) !== 40 || view.getUint16(26, true) !== 1 || view.getUint16(28, true) !== 32 || view.getUint32(30, true) !== 3) return null;
  if (width <= 0 || height <= 0 || width > BITMAP_LIMITS.side || height > BITMAP_LIMITS.side || width * height > BITMAP_LIMITS.pixels) return null;
  if (MASKS.some((mask, index) => view.getUint32(HEADER + index * 4, true) !== mask)) return null;
  const size = width * height * 4;
  let start;
  if (offBits === PIXELS && bytes.length >= PIXELS + size) start = PIXELS;
  else if (offBits === HEADER && bytes.length === PIXELS + size) start = PIXELS;
  else return null;

  // 아래 줄부터 저장된 픽셀을 위 줄부터의 RGB로(줄마다 필터 0)
  const stride = width * 3 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const from = start + (height - 1 - y) * width * 4;
    let to = y * stride + 1;
    for (let x = 0; x < width; x += 1) {
      const at = from + x * 4;
      raw[to] = bytes[at + 2];
      raw[to + 1] = bytes[at + 1];
      raw[to + 2] = bytes[at];
      to += 3;
    }
  }
  const ihdr = new Uint8Array(13);
  const head = new DataView(ihdr.buffer);
  head.setUint32(0, width);
  head.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8비트, RGB, 압축·필터·인터레이스 기본
  return concat([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', ihdr),
    chunk('IDAT', new Uint8Array(deflateSync(raw))),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
