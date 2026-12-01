import {createReadStream} from "node:fs";
import {open, stat} from "node:fs/promises";
import {extname} from "node:path";
import {Input, FilePathSource, MP3, MP4, EncodedPacketSink} from "mediabunny";
import {createAacDecoder, parseAacAudioSpecificConfig} from "@ts-audio/aac";
import {MPEGDecoder} from "mpg123-decoder";
import {MeetingError} from "./engine.mjs";

export const rate = 16000;
const badAudio = () => new MeetingError("녹음 파일을 읽을 수 없습니다. MP3, AAC-LC M4A 또는 PCM WAV 파일을 선택하세요.");
const supportedRate = (hz) => Number.isInteger(hz) && hz >= 8000 && hz <= 96000;
const assertAudio = (hz, channels) => {
  if (!supportedRate(hz) || ![1, 2].includes(channels)) {
    throw new MeetingError("8~96 kHz의 모노 또는 스테레오 녹음 파일을 선택하세요.");
  }
};

async function wavHeader(file) {
  const header = Buffer.alloc(12);
  if ((await file.read(header, 0, 12, 0)).bytesRead !== 12 ||
      header.toString("ascii", 0, 4) !== "RIFF" || header.toString("ascii", 8) !== "WAVE") throw badAudio();
  const limit = Math.min((await file.stat()).size, header.readUInt32LE(4) + 8);
  let format, data;
  for (let offset = 12; offset + 8 <= limit && (!format || !data);) {
    const chunk = Buffer.alloc(8);
    if ((await file.read(chunk, 0, 8, offset)).bytesRead !== 8) throw badAudio();
    const size = chunk.readUInt32LE(4);
    const start = offset + 8;
    if (start + size > limit) throw badAudio();
    const tag = chunk.toString("ascii", 0, 4);
    if (tag === "fmt " && size >= 16) {
      const bytes = Buffer.alloc(Math.min(40, size));
      if ((await file.read(bytes, 0, bytes.length, start)).bytesRead !== bytes.length) throw badAudio();
      let kind = bytes.readUInt16LE(0);
      if (kind === 0xfffe && size >= 40 &&
          bytes.subarray(26, 40).toString("hex") === "000000001000800000aa00389b71") kind = bytes.readUInt16LE(24);
      format = {kind, channels: bytes.readUInt16LE(2), hz: bytes.readUInt32LE(4),
        frameBytes: bytes.readUInt16LE(12), bits: bytes.readUInt16LE(14)};
    } else if (tag === "data") data = {start, size};
    offset = start + size + (size % 2);
  }
  if (!format || !data) throw badAudio();
  const {kind, bits, channels, frameBytes, hz} = format;
  assertAudio(hz, channels);
  if (!(kind === 1 && [8, 16, 24, 32].includes(bits) || kind === 3 && bits === 32) ||
      frameBytes !== bits / 8 * channels || data.size % frameBytes || !data.size) throw badAudio();
  return {...format, ...data, seconds: data.size / frameBytes / hz};
}

async function* readWav(path, signal) {
  const file = await open(path, "r");
  try {
    const info = await wavHeader(file);
    const width = info.bits / 8;
    const buffer = Buffer.alloc(info.frameBytes * 16384);
    for (let pos = info.start, end = info.start + info.size; pos < end;) {
      signal.throwIfAborted();
      const bytes = Math.min(buffer.length, end - pos);
      if ((await file.read(buffer, 0, bytes, pos)).bytesRead !== bytes) throw badAudio();
      const frames = bytes / info.frameBytes;
      const mono = new Float32Array(frames);
      for (let frame = 0, offset = 0; frame < frames; frame++) {
        let sum = 0;
        for (let channel = 0; channel < info.channels; channel++, offset += width) {
          const value = info.kind === 3 ? buffer.readFloatLE(offset) : width === 1
            ? (buffer[offset] - 128) / 128 : buffer.readIntLE(offset, width) / 2 ** (info.bits - 1);
          sum += Number.isFinite(value) ? value : 0;
        }
        mono[frame] = sum / info.channels;
      }
      pos += bytes;
      yield {hz: info.hz, mono};
    }
  } finally { await file.close(); }
}

async function mediaInfo(input, m4a) {
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw badAudio();
  const config = await track.getDecoderConfig();
  if (!config && !m4a) throw badAudio();
  let description;
  if (m4a) {
    if (config?.codec !== "mp4a.40.2" || !config.description) {
      throw new MeetingError("이 M4A의 인코딩은 지원하지 않습니다. AAC-LC M4A나 WAV를 사용하세요.");
    }
    description = new Uint8Array(config.description);
    const parsed = parseAacAudioSpecificConfig(description);
    if (parsed.audioObjectType !== 2 || parsed.sbrPresentFlag || parsed.frameLengthFlag) {
      throw new MeetingError("이 M4A의 인코딩은 지원하지 않습니다. AAC-LC M4A나 WAV를 사용하세요.");
    }
  }
  assertAudio(config.sampleRate, config.numberOfChannels);
  const seconds = await track.computeDuration();
  if (!(Number.isFinite(seconds) && seconds > 0)) throw badAudio();
  return {track, config, description, seconds};
}

export async function inspectAudio(path) {
  try {
    const ext = extname(path).toLowerCase();
    const stats = await stat(path);
    if (!stats.isFile()) throw badAudio();
    if (ext === ".wav") {
      const file = await open(path, "r");
      try { return {seconds: (await wavHeader(file)).seconds}; }
      finally { await file.close(); }
    }
    if (ext !== ".mp3" && ext !== ".m4a") throw badAudio();
    const input = new Input({source: new FilePathSource(path), formats: [ext === ".m4a" ? MP4 : MP3]});
    try { return {seconds: (await mediaInfo(input, ext === ".m4a")).seconds}; }
    finally { input.dispose(); }
  } catch (error) {
    if (error instanceof MeetingError) throw error;
    throw badAudio();
  }
}

function toMono(channels, begin = 0, end = channels[0].length) {
  if (channels.length === 1) return channels[0].subarray(begin, end);
  const mono = new Float32Array(Math.max(0, end - begin));
  for (let i = begin; i < end; i++) mono[i - begin] = (channels[0][i] + channels[1][i]) * 0.5;
  return mono;
}

async function* readMp3(path, signal) {
  const decoder = new MPEGDecoder();
  await decoder.ready;
  try {
    for await (const chunk of createReadStream(path, {signal, highWaterMark: 32768})) {
      const part = decoder.decode(chunk);
      if (part.errors.length) throw badAudio();
      if (part.samplesDecoded) {
        assertAudio(part.sampleRate, part.channelData.length);
        yield {hz: part.sampleRate, mono: toMono(part.channelData)};
      }
    }
  } finally { decoder.free(); }
}

async function* readM4a(path, signal) {
  const input = new Input({source: new FilePathSource(path), formats: [MP4]});
  try {
    const {track, config, description, seconds} = await mediaInfo(input, true);
    const decoder = createAacDecoder({type: "audio", id: 1, index: 0, codec: "aac",
      sampleRate: config.sampleRate, channels: config.numberOfChannels, codecDescription: description, isDefault: true});
    let count = 0;
    for await (const packet of new EncodedPacketSink(track).packets()) {
      signal.throwIfAborted();
      const result = decoder.decode({data: packet.data, timestamp: packet.timestamp, duration: packet.duration,
        isKeyframe: true, trackId: 1});
      if (result) {
        const hz = result.sampleRate;
        const from = Math.max(0, Math.round(-packet.timestamp * hz));
        const to = Math.min(result.channels[0].length, Math.round((seconds - packet.timestamp) * hz));
        if (to > from) yield {hz, mono: toMono(result.channels, from, to)};
      }
      if (++count % 64 === 0) await new Promise(setImmediate);
    }
  } finally { input.dispose(); }
}

// A time-weighted low-pass average. The fractional phase persists across packet boundaries.
export function makeResampler(hz) {
  let sourceRemaining = rate, outputRemaining = hz, sum = 0;
  return (mono) => {
    const output = new Int16Array(Math.ceil(mono.length * rate / hz) + 1);
    let count = 0;
    for (let i = 0; i < mono.length; i++) {
      while (sourceRemaining) {
        const weight = Math.min(sourceRemaining, outputRemaining);
        sum += (Number.isFinite(mono[i]) ? mono[i] : 0) * weight;
        sourceRemaining -= weight;
        outputRemaining -= weight;
        if (!outputRemaining) {
          output[count++] = Math.round(Math.max(-32768, Math.min(32767, sum / hz * 32768)));
          sum = 0;
          outputRemaining = hz;
        }
      }
      sourceRemaining = rate;
    }
    return output.subarray(0, count);
  };
}

export async function* decodeAudio(path, signal) {
  const ext = extname(path).toLowerCase();
  const read = ext === ".wav" ? readWav : ext === ".mp3" ? readMp3 : readM4a;
  let hz, convert;
  try {
    for await (const part of read(path, signal)) {
      if (!convert) { hz = part.hz; convert = makeResampler(hz); }
      if (part.hz !== hz) throw new MeetingError("녹음 도중 음성 형식이 바뀌는 파일은 지원하지 않습니다.");
      yield convert(part.mono);
    }
  } catch (error) {
    if (error instanceof MeetingError || signal.aborted) throw error;
    throw badAudio();
  }
}

export function waveBytes(samples) {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const header = Buffer.alloc(44);
  header.write("RIFF"); header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write("data", 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
