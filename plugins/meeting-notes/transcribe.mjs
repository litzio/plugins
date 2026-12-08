import {readFile, unlink, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {decodeAudio, rate, waveBytes} from "./audio.mjs";
import {MeetingError, runChild} from "./engine.mjs";
import {cpuThreads} from "./hardware.mjs";

const minimum = 240 * rate;
const target = 270 * rate;
const maximum = 300 * rate;
const overlap = 5 * rate;
const minimumSilence = 0.3 * rate;
const frame = rate / 50;
const ms = (samples) => Math.round(samples * 1000 / rate);
export const sentenceEnd = /[.!?。！？]["'”’」』)\]]*\s*$/u;

export function boundary(samples, left = 0) {
  let quietFrom, best, duration = 0;
  // A conservative PCM silence check. When background noise obscures the gap,
  // keep both flanks and reconcile the two recognitions instead of dropping audio.
  for (let from = minimum; from <= maximum; from += frame) {
    let power = 0;
    if (from < maximum) {
      for (let i = left + from; i < left + from + frame; i++) power += samples[i] ** 2;
      if (power <= frame * 128 ** 2) {
        quietFrom ??= from;
        continue;
      }
    }
    if (quietFrom !== undefined) {
      const gap = from - quietFrom;
      const middle = quietFrom + gap / 2;
      if (gap >= minimumSilence && (gap > duration ||
          (gap === duration && Math.abs(middle - target) < Math.abs(best - target)))) {
        best = middle;
        duration = gap;
      }
      quietFrom = undefined;
    }
  }
  return best === undefined ? {at: maximum, context: overlap} : {at: best, context: 0};
}

export async function* windows(parts) {
  const buffer = new Int16Array(maximum + 2 * overlap);
  let used = 0, start = 0, left = 0;

  function* cut() {
    const selected = boundary(buffer, left);
    const at = left + selected.at;
    const right = Math.min(selected.context, used - at);
    yield {samples: buffer.subarray(0, at + right), start, from: start + left, to: start + at, right};
    const drop = at - selected.context;
    buffer.copyWithin(0, drop, used);
    used -= drop;
    start += drop;
    left = selected.context;
  }

  for await (const part of parts) {
    for (let read = 0; read < part.length;) {
      const count = Math.min(part.length - read, buffer.length - used);
      buffer.set(part.subarray(read, read + count), used);
      used += count;
      read += count;
      if (used === buffer.length) yield* cut();
    }
  }
  while (used - left > maximum) yield* cut();
  if (used > left) yield {samples: buffer.subarray(0, used), start, from: start + left, to: start + used, right: 0};
}

export function timestamps(incoming, window) {
  const start = ms(window.start);
  const end = ms(window.start + window.samples.length);
  function timing(offsets) {
    if (!Number.isFinite(offsets?.from) || !Number.isFinite(offsets?.to)) return;
    const from = Math.max(start, start + offsets.from);
    const to = Math.min(end, start + offsets.to);
    if (from <= to) return {from, to};
  }
  return incoming.flatMap(({offsets, text, words}) => {
    if (typeof text !== "string" || !text.trim()) return [];
    const body = text.trim();
    // Word alignment omits spaces. Use its character ranges to slice the JSON
    // body, including any source characters the aligner skipped.
    const characters = [...body.matchAll(/\S/g)];
    const compact = characters.map(([character]) => character).join("");
    const parts = [];
    let consumed = 0, cursor = 0;
    for (const word of words ?? []) {
      const times = timing(word.offsets);
      const token = word.text?.replace(/\s/g, "");
      if (!times || !token) continue;
      const match = compact.indexOf(token, consumed);
      if (match === -1) continue;
      consumed = match + token.length;
      const next = characters[consumed - 1].index + 1;
      const piece = body.slice(cursor, next);
      const trimmed = piece.trimStart();
      parts.push({...times, text: trimmed, separator: cursor ? piece.slice(0, piece.length - trimmed.length) : " "});
      cursor = next;
    }
    if (parts.length) {
      parts.at(-1).text += body.slice(cursor);
      return parts;
    }
    const times = timing(offsets);
    return times ? [{...times, text: body, separator: " "}] : [];
  });
}

// Reconcile overlapping complete phrases, then keep their word timings for the document.
function phrases(words) {
  const groups = [];
  for (const word of words) {
    const previous = groups.at(-1);
    if (!previous || sentenceEnd.test(previous.words.at(-1).text) || word.from - previous.to >= 400) {
      groups.push({from: word.from, to: word.to, words: [word]});
    } else {
      previous.to = Math.max(previous.to, word.to);
      previous.words.push(word);
    }
  }
  return groups;
}

function coverage(segments) {
  let end = 0, total = 0;
  for (const segment of segments) {
    total += Math.max(0, segment.to - Math.max(end, segment.from));
    end = Math.max(end, segment.to);
  }
  return total;
}

// Alternatives in the two recordings of a seam can have completely different words.
// Keep an entire recognition of each overlapping span, without splicing its text.
export function stitch(left, right, seam) {
  const candidates = [
    ...left.map((segment) => ({segment, before: true})),
    ...right.map((segment) => ({segment, before: false})),
  ].sort((a, b) => a.segment.from - b.segment.from);
  const joined = [];
  let cluster = [[], []], end = -Infinity;

  function commit() {
    const [before, after] = cluster;
    if (!after.length || !before.length) {
      joined.push(...before.filter((s) => s.from < seam), ...after.filter((s) => s.to > seam));
    } else {
      const a = coverage(before), b = coverage(after);
      joined.push(...(a > b || (a === b && (before[0].from + end) / 2 < seam) ? before : after));
    }
    cluster = [[], []];
  }

  for (const {segment, before} of candidates) {
    if (segment.from >= end) commit();
    cluster[before ? 0 : 1].push(segment);
    end = Math.max(end, segment.to);
  }
  commit();
  return joined;
}

export async function transcribe(path, directory, engine, language, signal, update,
  {run = runChild, threads = cpuThreads, ...childOptions} = {}) {
  const wav = join(directory, "chunk.wav");
  const base = join(directory, "chunk");
  const resultFile = base + ".json";
  const segments = [];
  const allStarted = performance.now();
  let processed = 0, inferenceMs = 0, decodeMs = 0, tail = [];
  let gpu = engine.gpuExe, usedGpu = false;
  const options = {...childOptions, signal, belowNormal: true};

  async function recognize(exe, threads, cpu) {
    const reply = await run(exe, ["--backend", "cohere_v2", "-m", engine.model, "-f", wav,
      "-t", String(threads), ...(cpu ? ["-ng"] : []), "-l", language, "--transcript-mode", "verbatim",
      "-bs", "1", "-ojf", "-of", base], options);
    if (reply.code !== 0) throw new MeetingError("전사 엔진이 녹음을 처리하지 못했습니다.");
    const output = await readFile(resultFile, "utf8").then(JSON.parse).catch(() => null);
    if (!Array.isArray(output?.transcription)) throw new MeetingError("전사 엔진이 녹음을 처리하지 못했습니다.");
    return {output, usedGpu: reply.usedGpu};
  }

  const iterator = windows(decodeAudio(path, signal));
  try {
    while (true) {
      const decoding = performance.now();
      const {value: window, done} = await iterator.next();
      decodeMs += performance.now() - decoding;
      if (done) break;
      signal.throwIfAborted();
      let entries = [];
      if (window.samples.some((sample) => Math.abs(sample) > 15)) {
        await writeFile(wav, waveBytes(window.samples), {signal});
        const started = performance.now();
        let recognition;
        if (gpu) {
          try {
            recognition = await recognize(gpu, 4, false);
            if (recognition.usedGpu) usedGpu = true;
            else gpu = undefined;
          } catch {
            signal.throwIfAborted();
            await unlink(resultFile).catch((error) => { if (error.code !== "ENOENT") throw error; });
            gpu = undefined;
          }
        }
        recognition ??= await recognize(engine.exe, await threads(), true);
        inferenceMs += performance.now() - started;
        const {output} = recognition;
        entries = phrases(timestamps(output.transcription, window));
        await unlink(resultFile);
        await unlink(wav);
      }
      if (window.from > window.start) {
        const rightFlank = ms(2 * window.from - window.start);
        segments.push(...stitch(tail, entries.filter((s) => s.from < rightFlank), ms(window.from)));
        entries = entries.filter((s) => s.from >= rightFlank);
      }
      const leftFlank = ms(window.to - window.right);
      tail = window.right ? entries.filter((s) => s.to > leftFlank) : [];
      segments.push(...(window.right ? entries.filter((s) => s.to <= leftFlank) : entries));
      processed = window.to / rate;
      update(processed, (performance.now() - allStarted) / 1000);
    }
  } finally { await iterator.return(); }
  if (!segments.length) throw new MeetingError("녹음에서 말소리를 찾지 못했습니다.");
  return {segments: segments.flatMap((phrase) => phrase.words), seconds: processed, language, decodeMs, inferenceMs,
    backend: usedGpu ? "gpu" : "cpu",
    elapsedSeconds: (performance.now() - allStarted) / 1000};
}
