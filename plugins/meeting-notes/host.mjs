import {randomUUID} from "node:crypto";
import {mkdir, readdir, realpath, rmdir, stat, unlink} from "node:fs/promises";
import {basename, isAbsolute, join} from "node:path";
import {PluginPublicError} from "@litzio/plugin-sdk";
import {inspectAudio} from "./audio.mjs";
import {createMeeting} from "./document.mjs";
import {engineDirectory, engineAvailable, engineDownloadBytes, MeetingError, offlineEngineHint, prepareEngine} from "./engine.mjs";
import {hasNvidia, cpuThreads} from "./hardware.mjs";
import {transcribe} from "./transcribe.mjs";

const storageKey = "meetings-v1";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const tempNames = ["chunk.wav", "chunk.json", "authoring.json"];
const missing = {id: "", state: "not_found", message: "전사 대기 중"};
const isRunning = (job) => job?.state === "running" || job?.state === "queued";
const interrupted = "리치오가 종료되어 전사가 중단됐습니다. 같은 녹음으로 다시 시작할 수 있습니다.";

function dataDirectory(context) {
  return typeof context.dataDirectory === "string" && isAbsolute(context.dataDirectory) ? context.dataDirectory : undefined;
}

async function localPath(path, folder = false) {
  const local = (value) => isAbsolute(value) && !/^[\\/]{2}/.test(value);
  if (!local(path)) throw new MeetingError("이 PC에 저장된 파일이나 폴더를 선택하세요.");
  try {
    const resolved = await realpath(path);
    if (!local(resolved)) throw new Error();
    const info = await stat(resolved);
    if (!(folder ? info.isDirectory() : info.isFile())) throw new Error();
    return resolved;
  } catch {
    throw new MeetingError(folder ? "전사 엔진 폴더를 열 수 없습니다." : "녹음 파일을 열 수 없습니다.");
  }
}

function publicJob(job) {
  if (!job) return missing;
  const {path, ownerPid, language, sourceFolder, ...view} = job;
  return view;
}

function failure(error, phase) {
  return error instanceof MeetingError ? error.message : error?.code === "ENOSPC"
    ? "디스크 공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요."
    : phase === "setup" ? "전사 엔진을 준비하지 못했습니다. " + offlineEngineHint
      : "전사를 마치지 못했습니다. 녹음 파일과 저장 폴더를 확인하세요.";
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === "EPERM"; }
}

async function cleanup(dir) {
  if (!dir) return;
  for (const name of tempNames) {
    try { await unlink(join(dir, name)); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  try { await rmdir(dir); } catch (error) { if (error.code !== "ENOENT") throw error; }
}

export function activate(context) {
  const data = dataDirectory(context);
  const unavailable = context.platform !== "win32" || process.arch !== "x64"
    ? "회의록은 Windows x64에서 사용할 수 있습니다."
    : !data || !context.cli ? "회의록을 사용하려면 플러그인 SDK 0.31.0 이상을 포함한 리치오로 업데이트하세요." : null;
  const engineDir = data && engineDirectory(data);
  const jobs = data && join(data, "meeting-jobs");
  const storage = context.storage;
  const nvidia = !unavailable && hasNvidia();
  let active, disposing = false, queue = Promise.resolve();
  let ready;
  function serial(task) {
    const pending = queue.then(task);
    queue = pending.catch(() => {});
    return pending;
  }

  async function load() {
    const saved = await storage.get(storageKey) ?? {job: null, history: []};
    if (!active && isRunning(saved.job) && !processAlive(saved.job.ownerPid)) {
      delete saved.job.ownerPid;
      saved.job = {...saved.job, state: "failed", phase: "interrupted", message: interrupted};
      await storage.set(storageKey, saved);
    }
    return saved;
  }

  async function sweep(saved) {
    if (!jobs || isRunning(saved.job)) return;
    const entries = await readdir(jobs, {withFileTypes: true}).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return [];
    });
    for (const entry of entries) {
      if (entry.isDirectory() && uuid.test(entry.name)) {
        await cleanup(join(jobs, entry.name)).catch(() => {});
      }
    }
  }

  async function state(saved, id) {
    const current = active?.job ?? saved.job;
    const job = id && current?.id !== id ? saved.history.find((item) => item.id === id) : current;
    if (ready === undefined) ready = !unavailable && await engineAvailable(engineDir).catch(() => false);
    const downloadBytes = !unavailable ? await engineDownloadBytes(engineDir, await nvidia).catch(() => undefined) : undefined;
    return {...(job ? publicJob(job) : {...missing, id: id ?? ""}),
      available: !unavailable, unavailable, ready, downloadBytes, history: saved.history.map(publicJob)};
  }

  async function run(task, sourceFolder) {
    const {job, controller, directory} = task;
    const {signal} = controller;
    try {
      await mkdir(directory, {recursive: true});
      const useNvidia = await nvidia;
      await cpuThreads();
      const engine = await prepareEngine(engineDir, sourceFolder, signal, (progress, message) => {
        Object.assign(job, {phase: "setup", progress, message});
      }, {nvidia: useNvidia});
      ready = true;
      Object.assign(job, {phase: "transcribe", progress: 0, processed: 0, message: "녹음을 전사하는 중"});
      const transcript = await transcribe(job.path, directory, engine, task.language, signal, (processed, elapsed) => {
        const expected = Math.max(job.seconds, processed);
        Object.assign(job, {processed, progress: Math.min(0.99, processed / expected),
          remaining: processed > 0 ? Math.ceil(elapsed / processed * (expected - processed)) : null});
      });
      const path = await createMeeting(context.cli, job.path, directory, transcript, signal, () => {
        task.committing = true;
        Object.assign(job, {phase: "save", message: "회의록을 저장하는 중"});
      });
      const {seconds, elapsedSeconds, decodeMs, inferenceMs, backend} = transcript;
      Object.assign(job, {state: "succeeded", phase: "succeeded", message: "회의록을 만들었습니다.",
        result: {path, seconds, elapsedSeconds, secondsPerMinute: elapsedSeconds / seconds * 60,
          decodeSeconds: decodeMs / 1000, inferenceSeconds: inferenceMs / 1000, backend,
          ...(engine.gpuWarning ? {gpuWarning: engine.gpuWarning} : {})}});
    } catch (error) {
      if (signal.aborted) {
        Object.assign(job, {state: task.stopping ? "failed" : "cancelled",
          phase: task.stopping ? "interrupted" : "cancelled",
          message: task.stopping ? interrupted : "전사를 취소했습니다."});
      } else {
        Object.assign(job, {state: "failed", phase: "failed", message: failure(error, job.phase)});
      }
    } finally {
      // Clear temporary audio and transcription JSON even when a partial write was aborted.
      try { await cleanup(directory); }
      catch { job.cleanupPending = true; }
      await serial(async () => {
        const saved = task.saved;
        delete job.ownerPid;
        saved.job = job;
        if (job.result) {
          saved.history = [publicJob(job), ...saved.history].slice(0, 12);
        }
        while (saved.history.length && Buffer.byteLength(JSON.stringify(saved), "utf8") > 60 * 1024) {
          saved.history.pop();
        }
        try { await storage.set(storageKey, saved); }
        finally { if (active === task) active = undefined; }
      });
    }
  }

  const guard = () => {
    if (unavailable) throw new MeetingError(unavailable);
    if (disposing) throw new MeetingError("회의록 플러그인을 다시 불러오는 중입니다.");
  };

  async function start(saved, {path, language, sourceFolder}) {
    try {
      guard();
      if (active || isRunning(saved.job)) {
        return {...publicJob(active?.job ?? saved.job), rejected: "이미 전사 중입니다. 현재 전사가 끝난 뒤 다시 시도하세요."};
      }
      await sweep(saved);
      const input = await localPath(path);
      const {seconds} = await inspectAudio(input);
      const folder = sourceFolder ? await localPath(sourceFolder, true) : undefined;
      const job = {id: randomUUID(), ownerPid: process.pid, path: input, name: basename(input), language,
        state: "running", phase: "setup", message: "전사 엔진을 확인하는 중", started: Date.now(),
        seconds, processed: 0, progress: 0, ...(folder ? {sourceFolder: folder} : {})};
      const task = {job, language, saved, directory: join(jobs, job.id), controller: new AbortController()};
      saved.job = job;
      await storage.set(storageKey, saved);
      active = task;
      task.done = run(task, folder).catch(() => {});
      return state(saved);
    } catch (error) {
      return {...missing, state: "failed", message: failure(error), rejected: failure(error)};
    }
  }

  return {
    status: () => ({available: !unavailable, message: unavailable ?? "사용 가능"}),
    operations: {
      current: ({id}) => serial(async () => {
        const saved = await load();
        if (!unavailable) await sweep(saved);
        return state(saved, id);
      }),
      recent: () => serial(async () => {
        const saved = await load();
        return {history: saved.history.map(publicJob)};
      }),
      "inspect-audio": ({path}) => serial(async () => {
        try {
          guard();
          return await inspectAudio(await localPath(path));
        } catch (error) { return {message: failure(error)}; }
      }),
      start: (input) => serial(async () => {
        const reply = await start(await load(), input);
        if (reply.rejected) throw new PluginPublicError("start_rejected", reply.rejected);
        return reply;
      }),
      retry: ({id}) => serial(async () => {
        const saved = await load();
        if (saved.job?.id !== id || !["failed", "cancelled"].includes(saved.job.state)) {
          return {...missing, rejected: "다시 전사할 녹음을 찾을 수 없습니다."};
        }
        const {path, language, sourceFolder} = saved.job;
        return start(saved, {path, language, sourceFolder});
      }),
      cancel: ({id}) => serial(async () => {
        const saved = await load();
        if (active?.job.id === id && isRunning(active.job) && !active.committing) {
          active.job.message = "전사를 취소하는 중";
          active.job.phase = "cancelling";
          active.controller.abort();
        }
        return state(saved, id);
      }),
    },
    async dispose() {
      disposing = true;
      await queue;
      if (!active) return;
      const task = active;
      if (!task.committing) {
        task.stopping = true;
        task.controller.abort();
      }
      await task.done;
    },
  };
}
