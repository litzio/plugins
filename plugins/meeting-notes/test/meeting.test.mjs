import {createHash} from "node:crypto";
import {mkdir, mkdtemp, readFile, rm, stat, writeFile} from "node:fs/promises";
import {registerHooks} from "node:module";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {after, test} from "node:test";
import {decodeAudio, inspectAudio, makeResampler, rate, waveBytes} from "../audio.mjs";
import {createMeeting, makeAuthoring} from "../document.mjs";
import {downloadAsset, engineAssets, engineDirectory, engineDownloadBytes, MeetingError, offlineEngineHint,
  removePreviousEngine, runChild} from "../engine.mjs";
import {threadsFor} from "../hardware.mjs";
import {boundary, stitch, timestamps, transcribe, windows} from "../transcribe.mjs";

const hostUrl = new URL("../host.mjs", import.meta.url).href;
const sdk = `export class PluginPublicError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@litzio/plugin-sdk" && context.parentURL === hostUrl) {
      return {shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(sdk)};
    }
    return nextResolve(specifier, context);
  },
});
const {activate} = await import(hostUrl).finally(() => hooks.deregister());

const temporaryFolders = [];
const temporary = async () => {
  const folder = await mkdtemp(join(tmpdir(), "meeting-notes-test-"));
  temporaryFolders.push(folder);
  return folder;
};
after(() => Promise.all(temporaryFolders.map((folder) => rm(folder, {recursive: true, force: true}))));
const signal = () => new AbortController().signal;
const unavailableCli = {bin: process.execPath, args: []};

test("CPU thread budget counts physical cores, discounts E-cores and leaves logical capacity", () => {
  assert.equal(threadsFor([0, 0, 0, 0, 0, 0], 12), 6);
  assert.equal(threadsFor([0, 0, 0, 0, 0, 0], 6), 4);
  assert.equal(threadsFor([3, 3, 0, 0, 0, 0, 0], 9), 4);
  assert.equal(threadsFor([3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0], 16), 6);
  assert.equal(threadsFor([0], 1), 1);
});

test("CUDA is additional for NVIDIA online and optional in the offline folder", async () => {
  const dir = await temporary();
  const base = engineAssets(false);
  const gpu = engineAssets(true);
  assert.deepEqual(engineAssets(true, false), base);
  assert.deepEqual(gpu.slice(0, -1), base);
  assert.equal(gpu.at(-1).name, "crispasr-windows-x86_64-cuda13.zip");
  assert.equal(await engineDownloadBytes(dir, false), 293540348);
  assert.equal(await engineDownloadBytes(dir, true), 908609147);
  await writeFile(join(dir, gpu.at(-1).name + ".part"), "123");
  assert.equal(await engineDownloadBytes(dir, true), 908609144);
});

for (const outcome of ["launch", "memory", "internal CPU"]) {
  test(`CUDA ${outcome} continues on CPU with the correct chunk and engine choice`, async () => {
    const dir = await temporary();
    const path = join(dir, "public.wav");
    await writeFile(path, waveBytes(new Int16Array(310 * rate).fill(1000)));
    const inference = [];
    const segment = (text) => ({text, words: [{offsets: {from: 10000, to: 12000}, text}]});
    const result = await transcribe(path, dir, {exe: "cpu", gpuExe: "cuda", model: "model"},
      "ko", signal(), () => {}, {threads: async () => 6, run: async (bin, args, options) => {
        assert.equal(options.belowNormal, true);
        assert.deepEqual(args.slice(0, 2), ["--backend", "cohere_v2"]);
        assert.equal(args[args.indexOf("-l") + 1], "ko");
        assert.ok(args.includes("-ojf"));
        inference.push(bin);
        const json = args.at(-1) + ".json";
        if (bin === "cuda") {
          assert.ok(!args.includes("-ng"));
          if (outcome === "launch") throw new Error("DLL unavailable");
          if (outcome === "memory") {
            await writeFile(json, JSON.stringify({transcription: [segment("discard")]}));
            return {code: 1, usedGpu: true};
          }
        } else {
          assert.ok(args.includes("-ng"));
          assert.equal(args[args.indexOf("-t") + 1], "6");
          await assert.rejects(stat(json), {code: "ENOENT"});
        }
        await writeFile(json, JSON.stringify({transcription: [segment(bin)]}));
        return {code: 0, usedGpu: false};
      }});
    assert.deepEqual(inference, outcome === "internal CPU" ? ["cuda", "cpu"] : ["cuda", "cpu", "cpu"]);
    assert.deepEqual(result.segments.map((part) => part.text), outcome === "internal CPU" ? ["cuda", "cpu"] : ["cpu", "cpu"]);
    assert.equal(result.backend, "cpu");
  });
}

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

test("PCM cuts use the longest eligible silence, or 300 seconds with overlapping context", async () => {
  const audio = new Int16Array(603 * rate).fill(1000);
  audio.fill(0, 255 * rate, 255.1 * rate);
  assert.deepEqual(boundary(audio), {at: 300 * rate, context: 5 * rate});
  audio.fill(30, 260 * rate, 261 * rate);
  audio.fill(30, 290 * rate, 292 * rate);
  assert.deepEqual(boundary(audio), {at: 291 * rate, context: 0});

  audio.fill(1000);
  const bounds = [];
  for await (const item of windows([audio.subarray(0, 22000), audio.subarray(22000)])) {
    bounds.push([item.start / rate, item.from / rate, item.to / rate, item.samples.length / rate]);
  }
  assert.deepEqual(bounds, [[0, 0, 300, 305], [295, 300, 600, 308], [595, 600, 603, 8]]);
});

test("full JSON retains Korean body spacing across aligned words and uses word times for headings", async () => {
  const json = JSON.parse(await readFile(new URL("./fixtures/nano-ko.json", import.meta.url), "utf8"));
  const segments = timestamps(json.transcription, {start: 290 * rate, samples: {length: 30 * rate}});
  assert.deepEqual(segments.map(({from}) => from), [290200, 290600, 291000, 305000, 305400]);
  const blocks = makeAuthoring("표본", {seconds: 320, language: "ko", segments}).inputs[0].blocks.slice(2);
  assert.deepEqual(blocks.map((block) => block.text), [
    "00:00", "[00:04:50] 한글 띄어쓰기, 그대로예요.", "00:05", "[00:05:05] 다음 안건입니다.",
  ]);
});

test("old files are removed by exact name and supplied folders are preserved", async () => {
  const root = await temporary();
  const legacy = join(root, "whisper-v1.8.6");
  await mkdir(join(legacy, "Release"), {recursive: true});
  await writeFile(join(legacy, "Release", "whisper-cli.exe"), "old");
  const model = join(legacy, "ggml-large-v3-turbo-q5_0.bin");
  await writeFile(model, "old");
  const unknown = join(legacy, "user-file.txt");
  await writeFile(unknown, "keep");
  const external = await temporary();
  const outside = join(external, "ggml-large-v3-turbo-q5_0.bin");
  await writeFile(outside, "keep");
  await removePreviousEngine(root, legacy);
  assert.equal(await readFile(model, "utf8"), "old");
  await removePreviousEngine(root, external);
  assert.equal(await readFile(outside, "utf8"), "keep");
  assert.equal(await readFile(unknown, "utf8"), "keep");
  await assert.rejects(stat(model), {code: "ENOENT"});
  await assert.rejects(stat(join(legacy, "Release")), {code: "ENOENT"});
});

test("abort waits for a running child to exit", async () => {
  const controller = new AbortController();
  let pid;
  await assert.rejects(runChild(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    signal: controller.signal,
    onSpawn: (childPid) => { pid = childPid; controller.abort(); },
  }), {name: "AbortError"});
  assert.ok(pid > 0);
  assert.throws(() => process.kill(pid, 0), {code: "ESRCH"});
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
  const cdn = "https://cdn.example.invalid/engine.bin";
  const requested = [];
  await downloadAsset(asset, dest, signal(), () => {}, async (url, request) => {
    requested.push(url);
    assert.equal(request.headers.Range, "bytes=4-");
    assert.equal(request.redirect, "manual");
    if (url === asset.url) return Response.redirect(cdn, 302);
    return new Response(body.subarray(4), {status: 206, headers: {"content-range": "bytes 4-13/14"}});
  });
  assert.deepEqual(requested, [asset.url, cdn]);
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

test("download failures identify the file, source host and HTTP or network cause", async () => {
  const dir = await temporary();
  const asset = {label: "음성 모델", url: "https://huggingface.co/model.bin", size: 1};
  const dest = join(dir, "model.bin");
  const fail = (code) => async () => {
    throw new TypeError("fetch failed", {cause: Object.assign(new Error("connection failure"), {code})});
  };
  const cdn = "https://cdn.example.invalid/model.bin";
  for (const [fakeFetch, reason, security, host = "huggingface.co"] of [
    [async () => new Response(null, {status: 403}), /HTTP 403/, false],
    [async () => new Response(null, {status: 407}), /프록시 인증.*HTTP 407/, true],
    [fail("ENOTFOUND"), /서버 주소를 찾을 수 없습니다 \(ENOTFOUND\)/, false],
    [fail("SELF_SIGNED_CERT_IN_CHAIN"), /보안 인증서.*\(SELF_SIGNED_CERT_IN_CHAIN\)/, true],
    [async (url) => url === asset.url ? Response.redirect(cdn, 302) : fail("ETIMEDOUT")(),
      /연결 시간이 초과됐습니다 \(ETIMEDOUT\)/, false, "cdn.example.invalid"],
  ]) {
    await assert.rejects(downloadAsset(asset, dest, signal(), () => {}, fakeFetch), (error) => {
      assert.ok(error instanceof MeetingError);
      assert.ok(error.message.startsWith(host + "에서 음성 모델을"));
      assert.match(error.message, reason);
      assert.equal(error.message.includes("보안 장비"), security);
      assert.ok(error.message.endsWith(offlineEngineHint));
      return true;
    });
  }
  let requests = 0;
  await assert.rejects(downloadAsset(asset, dest, signal(), () => {}, async () => {
    requests++;
    return new Response(null, {status: 302, headers: {location: "/model.bin"}});
  }), /주소 이동이 너무 많습니다 \(HTTP 302\)/);
  assert.equal(requests, 21);
});

test("an unexpected engine preparation failure is visible in the job status", {timeout: 5000}, async () => {
  const root = await temporary();
  const path = join(root, "recording.wav");
  await writeFile(path, waveBytes(new Int16Array(rate)));
  await writeFile(engineDirectory(root), "blocks creation of the engine directory");
  let saved;
  const finished = Promise.withResolvers();
  const plugin = activate({platform: "win32", cli: unavailableCli, dataDirectory: root,
    storage: {
      get: async () => structuredClone(saved),
      set: async (_key, data) => {
        saved = structuredClone(data);
        if (saved.job.state === "failed") finished.resolve();
      },
    }});
  try {
    const started = await plugin.operations.start({path, language: "ko"});
    assert.ok(started.id);
    await finished.promise;
    const current = await plugin.operations.current({id: started.id});
    assert.equal(current.state, "failed");
    assert.equal(current.message, "전사 엔진을 준비하지 못했습니다. " + offlineEngineHint);
  } finally {
    await plugin.dispose();
  }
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

test("a second start fails without changing or returning the live job", async () => {
  const root = await temporary();
  const id = "12345678-1234-1234-1234-123456789abc";
  const saved = {job: {id, state: "running", ownerPid: process.pid, message: "전사 중"}, history: []};
  const plugin = activate({platform: "win32", cli: unavailableCli, dataDirectory: root,
    storage: {get: async () => structuredClone(saved), set: async () => assert.fail("a second job was saved")}});
  await assert.rejects(plugin.operations.start({path: "unused", language: "en"}), (error) => {
    assert.equal(error.code, "start_rejected");
    assert.equal(error.message, "이미 전사 중입니다. 현재 전사가 끝난 뒤 다시 시도하세요.");
    assert.equal(error.id, undefined);
    return true;
  });
  const current = await plugin.operations.current({id});
  assert.equal(current.id, id);
  assert.equal(current.state, "running");
  assert.equal(current.message, "전사 중");
  const unknown = await plugin.operations.current({id: "missing-id"});
  assert.equal(unknown.id, "missing-id");
  assert.equal(unknown.state, "not_found");
});
