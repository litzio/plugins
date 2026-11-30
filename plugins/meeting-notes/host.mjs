import {randomUUID} from "node:crypto";
import {basename, dirname, join} from "node:path";

const preparationMs = 10000;
const transcriptionMs = 24000;

function statusOf(job, now) {
  if (!job) return {id: "", state: "not_found", message: "전사 대기 중"};
  const elapsed = Math.max(0, now - job.started);
  const base = {id: job.id, name: basename(job.path), started: job.started};
  if (job.cancelled) return {...base, state: "cancelled", message: "전사를 취소했습니다."};
  if (job.needsSetup && elapsed < preparationMs) {
    return {...base, state: "running", phase: "setup", progress: elapsed / preparationMs,
      message: job.local ? "준비 파일을 확인하는 중" : "엔진과 모델을 내려받는 중"};
  }
  const transcribing = elapsed - (job.needsSetup ? preparationMs : 0);
  if (base.name === "실패 예시.m4a" && transcribing >= 3000) {
    return {...base, state: "failed", message: "녹음 파일을 읽을 수 없습니다. 파일을 확인하고 다시 시도하세요."};
  }
  if (transcribing < transcriptionMs) {
    return {...base, state: "running", phase: "transcribe", progress: transcribing / transcriptionMs,
      remaining: Math.ceil((transcriptionMs - transcribing) / 1000), message: "녹음을 전사하는 중"};
  }
  return {...base, state: "succeeded", message: "회의록을 만들었습니다.",
    result: {path: join(dirname(job.path), "회의록 예시.md"), secondsPerMinute: 16}};
}

export function activate({storage}) {
  let tail = Promise.resolve();
  function transaction(task) {
    const next = tail.then(task);
    tail = next.catch(() => {});
    return next;
  }
  async function read() {
    return (await storage.get("prototype")) ?? {job: null, history: [], ready: false};
  }
  const response = (data) => {
    const status = statusOf(data.job, Date.now());
    const ready = data.ready || ["succeeded", "failed"].includes(status.state);
    return {...status, history: data.history, ready};
  };
  return {
    status: () => ({available: true, message: "회의록 화면 시연"}),
    operations: {
      current: () => transaction(async () => response(await read())),
      start: ({path, sourceFolder}) => transaction(async () => {
        const data = await read();
        const prior = statusOf(data.job, Date.now());
        if (prior.state === "running") return response(data);
        if (prior.state === "succeeded") {
          data.history = [prior, ...data.history].slice(0, 10);
        }
        if (prior.state === "succeeded" || prior.state === "failed") {
          data.ready = true;
        }
        data.job = {id: randomUUID(), path, local: Boolean(sourceFolder),
          started: Date.now(), needsSetup: !data.ready};
        await storage.set("prototype", data);
        return response(data);
      }),
      cancel: ({id}) => transaction(async () => {
        const data = await read();
        const current = statusOf(data.job, Date.now());
        if (current.id === id && current.state === "running") {
          if (current.phase === "transcribe") data.ready = true;
          data.job.cancelled = true;
          await storage.set("prototype", data);
        }
        return response(data);
      }),
    },
    dispose() {},
  };
}
