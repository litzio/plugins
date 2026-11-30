import {readFile, unlink, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {decodeAudio, rate, waveBytes} from "./audio.mjs";
import {MeetingError, runChild} from "./engine.mjs";

const target = 60 * rate;
const search = 5 * rate;
const overlap = 3 * rate;
const frame = rate / 10;

// Prefer one second of quiet near one minute, with three seconds of context on either side of a hard cut.
export function boundary(samples) {
  let quiet = 0, best;
  for (let start = target - search; start + frame <= target + search; start += frame) {
    let energy = 0;
    for (let i = start; i < start + frame; i += 4) energy += samples[i] ** 2;
    quiet = energy / (frame / 4) <= 150 ** 2 ? quiet + 1 : 0;
    if (quiet >= 10) {
      const at = start - 4 * frame;
      if (best === undefined || Math.abs(target - at) < Math.abs(target - best)) best = at;
    }
  }
  return {at: best ?? target, context: best === undefined ? overlap : 0};
}

export async function* windows(parts) {
  const buffer = new Int16Array(target + search + 2 * overlap);
  let used = 0, start = 0, left = 0;
  for await (const part of parts) {
    for (let read = 0; read < part.length;) {
      const count = Math.min(part.length - read, buffer.length - used);
      buffer.set(part.subarray(read, read + count), used);
      used += count;
      read += count;
      if (used !== buffer.length) continue;
      const cut = boundary(buffer.subarray(left));
      const at = left + cut.at;
      const {context} = cut;
      yield {samples: buffer.subarray(0, at + context), start, from: start + left, to: start + at};
      const drop = at - context;
      buffer.copyWithin(0, drop, used);
      used -= drop;
      start += drop;
      left = context;
    }
  }
  if (used > left) yield {samples: buffer.subarray(0, used), start, from: start + left, to: start + used};
}

const tokens = (text) => text.trim().split(/\s+/u);
const normalized = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export function appendWindow(all, incoming, window) {
  const ms = (value) => Math.round(value * 1000 / rate);
  const start = ms(window.start), from = ms(window.from), to = ms(window.to);
  for (const entry of incoming) {
    const lo = start + entry.offsets?.from;
    const hi = start + entry.offsets?.to;
    const midpoint = (lo + hi) / 2;
    if (!(Number.isFinite(lo) && midpoint >= from && midpoint < to && lo < hi)) continue;
    let text = typeof entry.text === "string" ? entry.text.trim() : "";
    if (!text) continue;
    const prev = all.at(-1);
    if (prev && lo < prev.to && lo < from + Math.max(1000, from - start)) {
      const tail = tokens(prev.text);
      const head = tokens(text);
      for (let match = Math.min(tail.length, head.length); match >= 1; match--) {
        const prefix = head.slice(0, match).map(normalized);
        if (prefix.every(Boolean) && tail.slice(-match).map(normalized).join(" ") === prefix.join(" ")) {
          text = head.slice(match).join(" ");
          break;
        }
      }
    }
    if (text) all.push({from: Math.max(0, lo, prev?.from ?? 0), to: Math.min(hi, ms(window.start + window.samples.length)), text});
  }
}

export async function transcribe(path, directory, engine, language, signal, update, childOptions) {
  const wav = join(directory, "chunk.wav");
  const base = join(directory, "chunk");
  const resultFile = base + ".json";
  const segments = [];
  const allStarted = performance.now();
  let detection = language, processed = 0, inferenceMs = 0, decodeMs = 0;
  const iterator = windows(decodeAudio(path, signal));
  try {
    while (true) {
      const decoding = performance.now();
      const {value: window, done} = await iterator.next();
      decodeMs += performance.now() - decoding;
      if (done) break;
      signal.throwIfAborted();
      if (window.samples.some((sample) => Math.abs(sample) > 15)) {
        await writeFile(wav, waveBytes(window.samples), {signal});
        const started = performance.now();
        const reply = await runChild(engine.exe, ["-m", engine.model, "--vad", "-vm", engine.vad,
          "-vsd", "300", "-vmsd", "25", "-vp", "100", "-f", wav,
          "-t", "4", "-ng", "-l", detection, "-bs", "1", "-nf", "-oj", "-of", base],
          {...childOptions, signal});
        inferenceMs += performance.now() - started;
        const output = await readFile(resultFile, "utf8").then(JSON.parse).catch(() => null);
        if (reply.code !== 0 || !Array.isArray(output?.transcription)) {
          throw new MeetingError("전사 엔진이 녹음을 처리하지 못했습니다.");
        }
        appendWindow(segments, output.transcription, window);
        if (detection === "auto" && output.transcription.length && /^[a-z]{2,3}$/.test(output.result?.language)) {
          detection = output.result.language;
        }
        await unlink(resultFile);
        await unlink(wav);
      }
      processed = window.to / rate;
      update(processed, (performance.now() - allStarted) / 1000);
    }
  } finally { await iterator.return(); }
  if (!segments.length) throw new MeetingError("녹음에서 말소리를 찾지 못했습니다.");
  return {segments, seconds: processed, language: detection, decodeMs, inferenceMs,
    elapsedSeconds: (performance.now() - allStarted) / 1000};
}
