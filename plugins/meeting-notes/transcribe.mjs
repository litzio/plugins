import {readFile, unlink, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {decodeAudio, rate, waveBytes} from "./audio.mjs";
import {MeetingError, runChild} from "./engine.mjs";
import {cpuThreads} from "./hardware.mjs";

const minimum = 45 * rate;
const target = 60 * rate;
const maximum = 90 * rate;
const overlap = 5 * rate;
const minimumSilence = 0.3 * rate;
const ms = (samples) => Math.round(samples * 1000 / rate);

export function boundary(speech) {
  let end = minimum, best, duration = 0;
  for (const {from, to} of [...speech, {from: maximum, to: maximum}]) {
    const gap = Math.min(from, maximum) - end;
    const middle = end + Math.floor(gap / 2);
    if (gap >= minimumSilence && (gap > duration ||
        (gap === duration && Math.abs(middle - target) < Math.abs(best - target)))) {
      best = middle;
      duration = gap;
    }
    end = Math.max(end, to);
    if (end >= maximum) break;
  }
  return best === undefined ? {at: maximum, context: overlap} : {at: best, context: 0};
}

export function parseSpeech(stdout) {
  // The pinned whisper.cpp VAD helper prints centiseconds.
  const summary = /^Detected (\d+) speech segments:$/m.exec(stdout);
  const speech = [...stdout.matchAll(/^Speech segment \d+: start = (\d+(?:\.\d+)?), end = (\d+(?:\.\d+)?)$/gm)]
    .map(([, from, to]) => ({from: Math.round(Number(from) * rate / 100), to: Math.round(Number(to) * rate / 100)}));
  if (!summary || speech.length !== Number(summary[1]) ||
      speech.some((s, index) => s.from >= s.to || (index > 0 && s.from < speech[index - 1].from))) {
    throw new MeetingError("전사 엔진이 말 없는 구간을 확인하지 못했습니다.");
  }
  return speech;
}

export async function* windows(parts, scanSpeech) {
  const buffer = new Int16Array(maximum + 2 * overlap);
  let used = 0, start = 0, left = 0;

  async function* cut() {
    // Detect speech with the previous flank still attached so the detector can see across that cut.
    const speech = await scanSpeech(buffer.subarray(0, used));
    const selected = boundary(speech.map(({from, to}) => ({from: from - left, to: to - left})));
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
  return incoming.flatMap(({offsets, text}) => {
    if (!Number.isFinite(offsets?.from) || !Number.isFinite(offsets?.to) ||
        typeof text !== "string" || !text.trim()) return [];
    const from = Math.max(start, start + offsets.from);
    const to = Math.min(end, start + offsets.to);
    return from < to ? [{from, to, text: text.trim()}] : [];
  }).sort((a, b) => a.from - b.from);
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
  let detection = language, processed = 0, inferenceMs = 0, decodeMs = 0, vadMs = 0, tail = [];
  let gpu = engine.gpuExe, usedGpu = false;
  const options = {...childOptions, signal, belowNormal: true};

  async function recognize(exe, threads, cpu) {
    const reply = await run(exe, ["-m", engine.model, "--vad", "-vm", engine.vad,
      "-vsd", "300", "-vmsd", "25", "-vp", "100", "-f", wav,
      "-t", String(threads), ...(cpu ? ["-ng"] : []), "-l", detection, "-bs", "1", "-nf", "-oj", "-of", base], options);
    if (reply.code !== 0) throw new MeetingError("전사 엔진이 녹음을 처리하지 못했습니다.");
    const output = await readFile(resultFile, "utf8").then(JSON.parse).catch(() => null);
    if (!Array.isArray(output?.transcription)) throw new MeetingError("전사 엔진이 녹음을 처리하지 못했습니다.");
    return {output, usedGpu: reply.usedGpu};
  }

  const iterator = windows(decodeAudio(path, signal), async (samples) => {
    signal.throwIfAborted();
    if (!samples.some((sample) => Math.abs(sample) > 15)) return [];
    const started = performance.now();
    await writeFile(wav, waveBytes(samples), {signal});
    const reply = await run(engine.vadExe, ["-np", "-vm", engine.vad, "-vsd", "300", "-vp", "0", "-f", wav], options);
    if (reply.code !== 0) throw new MeetingError("전사 엔진이 말 없는 구간을 확인하지 못했습니다.");
    const speech = parseSpeech(reply.stdout);
    await unlink(wav);
    vadMs += performance.now() - started;
    return speech;
  });
  try {
    while (true) {
      const decoding = performance.now(), previousVad = vadMs;
      const {value: window, done} = await iterator.next();
      decodeMs += performance.now() - decoding - (vadMs - previousVad);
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
        entries = timestamps(output.transcription, window);
        if (detection === "auto" && entries.length && /^[a-z]{2,3}$/.test(output.result?.language)) {
          detection = output.result.language;
        }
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
  return {segments, seconds: processed, language: detection, decodeMs, inferenceMs, vadMs, backend: usedGpu ? "gpu" : "cpu",
    elapsedSeconds: (performance.now() - allStarted) / 1000};
}
