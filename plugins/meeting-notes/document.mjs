import {lstat, writeFile} from "node:fs/promises";
import {basename, dirname, extname, join} from "node:path";
import {MeetingError, runChild} from "./engine.mjs";
import {sentenceEnd} from "./transcribe.mjs";

const fiveMinutes = 300000;
const time = (ms, showSeconds) => {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, ...(showSeconds ? [seconds % 60] : [])]
    .map((value) => String(value).padStart(2, "0")).join(":");
};
const displayNames = new Intl.DisplayNames(["ko"], {type: "language"});
const date = new Intl.DateTimeFormat("sv-SE", {dateStyle: "short"});

export function makeAuthoring(title, transcript, now = new Date()) {
  const language = transcript.language === "auto" ? "자동" : displayNames.of(transcript.language);
  const blocks = [
    {kind: "paragraph", text: "비서에게 “이 문서에서 결정한 일, 담당자, 기한을 정리해 줘”라고 요청해 보세요."},
    {kind: "paragraph", text: "작성일 " + date.format(now) + " · 길이 " + time(transcript.seconds * 1000, true) +
      " · 언어 " + language + " · Cohere Transcribe 2 Nano"},
  ];
  const paragraphs = [];
  let endsSentence = false;
  for (const segment of transcript.segments) {
    const group = Math.floor(segment.from / fiveMinutes) * fiveMinutes;
    const previous = paragraphs.at(-1);
    if (previous && segment.from - previous.to < 2000 &&
        Math.max(segment.to, previous.to) - previous.from <= 60000 &&
        !(endsSentence && (previous.to - previous.from >= 30000 || previous.group !== group))) {
      previous.to = Math.max(previous.to, segment.to);
      previous.text += (segment.separator ?? " ") + segment.text;
    } else {
      paragraphs.push({...segment, group});
    }
    endsSentence = sentenceEnd.test(segment.text);
  }
  let heading;
  for (const paragraph of paragraphs) {
    if (heading !== paragraph.group) {
      heading = paragraph.group;
      blocks.push({kind: "heading", level: 2, text: time(heading, false)});
    }
    blocks.push({kind: "paragraph", text: "[" + time(paragraph.from, true) + "] " + paragraph.text});
  }
  return {title, inputs: [{key: "meeting", blocks}]};
}

async function exists(path) {
  try { await lstat(path); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

export async function createMeeting(cli, source, directory, transcript, signal, committing, childOptions) {
  if (!transcript.segments.length) throw new MeetingError("녹음에서 말소리를 찾지 못했습니다.");
  const name = basename(source, extname(source)).trim() || "녹음";
  const title = name + " 회의록";
  const input = join(directory, "authoring.json");
  await writeFile(input, JSON.stringify({authoring: makeAuthoring(title, transcript)}), {signal});
  for (let suffix = 1; ; suffix++) {
    signal.throwIfAborted();
    const ending = (suffix === 1 ? "" : " (" + suffix + ")") + ".md";
    const stem = title.slice(0, 255 - ending.length).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
    const path = join(dirname(source), stem + ending);
    if (await exists(path)) continue;
    signal.throwIfAborted();
    // Once create starts it owns an atomic publish. Wait for its receipt even if Host drains.
    committing();
    const receipt = await runChild(cli.bin, [...cli.args, "create", path, "--input", input, "--format", "json"],
      {...childOptions, cancellable: false});
    if (receipt.code === 0) {
      const written = JSON.parse(receipt.stdout);
      if (written.path !== path && !await exists(path)) throw new MeetingError("저장된 회의록을 찾을 수 없습니다.");
      return path;
    }
    // A competing writer can create this name between the existence check and create.
    // Retry a new name only if the official CLI reports an existing target.
    if (/already exists|file exists|EEXIST/i.test(receipt.stderr + receipt.stdout) && await exists(path)) continue;
    throw new MeetingError("회의록을 저장할 수 없습니다. 녹음이 있는 폴더의 접근 권한과 디스크 공간을 확인하세요.");
  }
}
