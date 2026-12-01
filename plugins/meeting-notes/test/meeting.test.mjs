import {createHash} from "node:crypto";
import {mkdir, mkdtemp, readFile, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {test} from "node:test";
import {decodeAudio, inspectAudio, makeResampler, rate, waveBytes} from "../audio.mjs";
import {createMeeting, makeAuthoring} from "../document.mjs";
import {downloadAsset} from "../engine.mjs";
import {boundary, parseSpeech, stitch, windows} from "../transcribe.mjs";
import {activate} from "../host.mjs";

const temporary = () => mkdtemp(join(tmpdir(), "meeting-notes-test-"));
const signal = () => new AbortController().signal;
const unavailableCli = {bin: process.execPath, args: []};

test("44.1 kHz resampling keeps fractional phase across input packets", async () => {
  const input = new Float32Array(44100).fill(0.25);
  const whole = makeResampler(44100)(input);
  const convert = makeResampler(44100);
  const split = [convert(input.subarray(0, 2003)), convert(input.subarray(2003))];
  assert.deepEqual([...split[0], ...split[1]], [...whole]);
  assert.equal(whole.length, rate);
  assert.ok(whole.every((value) => value === 8192));

  const dir = await temporary();
  const file = join(dir, "recording.wav");
  const bytes = waveBytes(new Int16Array(44100).fill(8192));
  bytes.writeUInt32LE(44100, 24);
  bytes.writeUInt32LE(88200, 28);
  await writeFile(file, bytes);
  assert.deepEqual(await inspectAudio(file), {seconds: 1});
  let decoded = 0;
  for await (const packet of decodeAudio(file, signal())) decoded += packet.length;
  assert.equal(decoded, rate);
});

test("AAC-LC decodes while HE-AAC and ALAC are rejected during preflight", async () => {
  const fixture = (name) => fileURLToPath(new URL("./fixtures/" + name + ".m4a", import.meta.url));
  assert.equal((await inspectAudio(fixture("aac-lc"))).seconds, 0.25);
  let decoded = 0;
  for await (const packet of decodeAudio(fixture("aac-lc"), signal())) decoded += packet.length;
  assert.equal(decoded, 4000);
  for (const name of ["he-aac", "alac"]) {
    await assert.rejects(inspectAudio(fixture(name)), /인코딩은 지원하지 않습니다/);
  }
});

test("Silero cuts choose the longest eligible silence, or 90 seconds with overlapping context", async () => {
  const speech = parseSpeech("Detected 3 speech segments:\nSpeech segment 0: start = 0.00, end = 5800.00\n" +
    "Speech segment 1: start = 6200.00, end = 7100.00\nSpeech segment 2: start = 8000.00, end = 10000.00\n");
  assert.deepEqual(boundary(speech), {at: 75.5 * rate, context: 0});
  assert.deepEqual(boundary([{from: 0, to: 100 * rate}]), {at: 90 * rate, context: 5 * rate});
  assert.deepEqual(boundary([{from: 0, to: 60 * rate}, {from: 60.1 * rate, to: 100 * rate}]),
    {at: 90 * rate, context: 5 * rate});
  assert.throws(() => parseSpeech("Detected 1 speech segments:"), /구간을 확인하지 못했습니다/);

  const audio = new Int16Array(183 * rate);
  const bounds = [];
  for await (const item of windows([audio.subarray(0, 22000), audio.subarray(22000)],
    async (samples) => [{from: 0, to: samples.length}])) {
    bounds.push([item.start / rate, item.from / rate, item.to / rate, item.samples.length / rate]);
  }
  assert.deepEqual(bounds, [[0, 0, 90, 95], [85, 90, 180, 98], [175, 180, 183, 8]]);
});

test("seam reconciliation keeps a long number whole despite different words in the alternatives", () => {
  const earlier = [{from: 88200, to: 89800, text: "clause one point"},
    {from: 89800, to: 90600, text: "two for"}];
  const complete = {from: 88190, to: 91650, text: "clause 12.3456789 applies."};
  const following = {from: 91800, to: 92500, text: "Next item."};
  assert.deepEqual(stitch(earlier, [complete, following], 90000), [complete, following]);
  assert.deepEqual(stitch([complete], earlier, 90000), [complete]);
  assert.deepEqual(stitch([complete], [], 90000), [complete]);
});

test("authoring separates five-minute headings, long paragraphs and two-second pauses", () => {
  const authoring = makeAuthoring("표본 회의록", {seconds: 600, language: "ko", segments: [
    {from: 0, to: 14000, text: "첫 부분"},
    {from: 15000, to: 30000, text: "합침."},
    {from: 31200, to: 42000, text: "길이로 나눔"},
    {from: 44000, to: 49000, text: "침묵으로 나눔"},
    {from: 300200, to: 301000, text: "다음 목차"},
  ]}, new Date("2026-12-01T12:00:00Z"));
  const blocks = authoring.inputs[0].blocks.slice(2);
  assert.deepEqual(blocks.map((block) => block.text), [
    "00:00", "[00:00:00] 첫 부분 합침.", "[00:00:31] 길이로 나눔", "[00:00:44] 침묵으로 나눔",
    "00:05", "[00:05:00] 다음 목차",
  ]);
  assert.ok(blocks.filter((block) => block.kind === "heading").every((block) => block.level === 2));
});

test("paragraphs pass the 30-second target until sentence end or the 60-second cap", () => {
  const blocks = makeAuthoring("Sample", {language: "en", seconds: 440, segments: [
    {from: 270000, to: 299000, text: "The clause,"},
    {from: 300100, to: 309000, text: "continues here.”"},
    {from: 309100, to: 339000, text: "Still going,"},
    {from: 339100, to: 368000, text: "without a full stop,"},
    {from: 368100, to: 373000, text: "past the cap"},
    {from: 375000, to: 376000, text: "After a pause"},
  ]}).inputs[0].blocks.slice(2);
  assert.deepEqual(blocks.map((block) => block.text), [
    "00:00", "[00:04:30] The clause, continues here.”",
    "00:05", "[00:05:09] Still going, without a full stop,",
    "[00:06:08] past the cap", "[00:06:15] After a pause",
  ]);
});

test("silent sections have no headings and a silent recording is never published", async () => {
  const transcript = {seconds: 3600, language: "en", segments: [
    {from: 300000, to: 301000, text: "First"},
    {from: 1200000, to: 1201000, text: "Next"},
  ]};
  const blocks = makeAuthoring("Sample", transcript).inputs[0].blocks;
  assert.deepEqual(blocks.filter((block) => block.kind === "heading").map((block) => block.text), ["00:05", "00:20"]);
  const dir = await temporary();
  await assert.rejects(createMeeting(unavailableCli, join(dir, "silent.wav"), dir,
    {...transcript, segments: []}, signal(), () => assert.fail("attempted to publish")),
  /말소리를 찾지 못했습니다/);
  await assert.rejects(stat(join(dir, "authoring.json")), {code: "ENOENT"});
});

test("download resumes only matching ranges and publishes only hash-verified bytes", async () => {
  const dir = await temporary();
  const dest = join(dir, "engine.bin");
  const body = Buffer.from("verified bytes");
  const asset = {url: "https://example.invalid/engine.bin", size: body.length,
    sha: createHash("sha256").update(body).digest("hex")};
  await writeFile(dest + ".part", body.subarray(0, 4));
  await assert.rejects(downloadAsset(asset, dest, signal(), () => {},
    async () => new Response(body.subarray(4), {status: 206, headers: {"content-range": "bytes 5-13/14"}})),
  /내려받을 수 없습니다/);
  assert.equal((await stat(dest + ".part")).size, 4);
  await downloadAsset(asset, dest, signal(), () => {}, async (url, request) => {
    assert.equal(url, asset.url);
    assert.equal(request.headers.Range, "bytes=4-");
    return new Response(body.subarray(4), {status: 206, headers: {"content-range": "bytes 4-13/14"}});
  });
  assert.deepEqual(await readFile(dest), body);
  await assert.rejects(downloadAsset({...asset, sha: "wrong"}, dest, signal(), () => {},
    async () => new Response(body)), /검증에 실패/);
  assert.deepEqual(await readFile(dest), body);
  await assert.rejects(stat(dest + ".part"), {code: "ENOENT"});
  await assert.rejects(downloadAsset(asset, dest, signal(), () => {},
    async () => new Response(body.subarray(0, 3))), /다시 시도하면 이어받습니다/);
  assert.deepEqual(await readFile(dest + ".part"), body.subarray(0, 3));
  assert.deepEqual(await readFile(dest), body);
});

test("official authoring launcher uses a new filename and preserves the existing document", async () => {
  const dir = await temporary();
  const fake = join(dir, "cli.mjs");
  await writeFile(fake, [
    'import {writeFile} from "node:fs/promises";',
    'const [command, path] = process.argv.slice(2);',
    'if (command !== "create") process.exit(1);',
    'await writeFile(path, "written", {flag: "wx"});',
    'console.log(JSON.stringify({path}));',
  ].join("\n"));
  const existing = join(dir, "녹음 회의록.md");
  await writeFile(existing, "original");
  const transcript = {seconds: 60, language: "ko", segments: [{from: 0, to: 1000, text: "안녕하세요"}]};
  let began = false;
  const result = await createMeeting({bin: process.execPath, args: [fake]},
    join(dir, "녹음.wav"), dir, transcript, signal(), () => { began = true; });
  assert.ok(began);
  assert.equal(result, join(dir, "녹음 회의록 (2).md"));
  assert.equal(await readFile(existing, "utf8"), "original");
});

test("old Hosts report update required; restart marks a stopped job and sweeps only owned temporary files", async () => {
  const root = await temporary();
  const id = "12345678-1234-1234-1234-123456789abc";
  const dir = join(root, "meeting-jobs", id);
  await mkdir(dir, {recursive: true});
  await writeFile(join(dir, "chunk.wav"), "temporary");
  const unrelated = join(root, "meeting-jobs", "keep");
  await writeFile(unrelated, "unrelated");
  let saved = {job: {id, state: "running", ownerPid: 0, path: "private", message: "전사 중"}, history: []};
  const storage = {
    get: async () => structuredClone(saved),
    set: async (_key, data) => { saved = structuredClone(data); },
  };
  const context = {platform: "win32", cli: unavailableCli, storage};
  const oldHost = activate({...context, storage: {...storage, get: async () => undefined}});
  const blocked = await oldHost.operations.current({});
  assert.equal(blocked.available, false);
  assert.match(blocked.unavailable, /업데이트/);
  const current = await activate({...context, dataDirectory: root}).operations.current({});
  assert.equal(current.state, "failed");
  assert.equal(current.phase, "interrupted");
  assert.equal(current.path, undefined);
  assert.equal(saved.job.state, "failed");
  await assert.rejects(stat(dir), {code: "ENOENT"});
  assert.equal(await readFile(unrelated, "utf8"), "unrelated");
});

test("a live job refuses a second start and keeps the same public job ID", async () => {
  const root = await temporary();
  const id = "12345678-1234-1234-1234-123456789abc";
  const saved = {job: {id, state: "running", ownerPid: process.pid, message: "전사 중"}, history: []};
  const plugin = activate({platform: "win32", cli: unavailableCli, dataDirectory: root,
    storage: {get: async () => structuredClone(saved), set: async () => assert.fail("a second job was saved")}});
  const reply = await plugin.operations.start({path: "unused", language: "en"});
  assert.equal(reply.id, id);
  assert.equal(reply.state, "running");
  assert.match(reply.rejected, /이미 전사 중/);
  const unknown = await plugin.operations.current({id: "missing-id"});
  assert.equal(unknown.id, "missing-id");
  assert.equal(unknown.state, "not_found");
});
