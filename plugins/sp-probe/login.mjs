// 플러그인 전용 Edge 프로필로 로그인하고 SharePoint 쿠키를 메모리에만 둔다.
import { spawn } from "node:child_process";
import { access, mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { PluginPublicError } from "@litzio/plugin-sdk";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function findEdge() {
  for (const root of [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean)) {
    const exe = join(root, "Microsoft", "Edge", "Application", "msedge.exe");
    try { await access(exe); return exe; } catch {}
  }
  throw new PluginPublicError("edge_missing", "Microsoft Edge를 찾을 수 없습니다.");
}

function devtools(url) {
  const ws = new WebSocket(url), pending = new Map();
  let id = 0;
  ws.onmessage = event => {
    const message = JSON.parse(event.data), waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) waiter?.reject(new Error(message.error.message)); else waiter?.resolve(message.result);
  };
  return {
    opened: new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("devtools")); }),
    send(method) {
      const current = ++id;
      ws.send(JSON.stringify({ id: current, method, params: {} }));
      return new Promise((resolve, reject) => {
        pending.set(current, { resolve, reject });
        setTimeout(() => { if (pending.delete(current)) reject(new Error("devtools timeout")); }, 5000);
      });
    },
    close() { try { ws.close(); } catch {} },
  };
}

const matches = (cookie, host) => {
  const domain = String(cookie.domain || "").replace(/^\./, "").toLowerCase();
  return host === domain || host.endsWith("." + domain);
};

/** verify(web, cookie)는 그 쿠키로 web을 읽은 HTTP 상태를 돌려준다. */
export function createLogin(profile, verify) {
  let last, running, chain = Promise.resolve(), disposed = false;

  async function stop(job) {
    try { await job.client?.send("Browser.close"); } catch {}
    job.client?.close();
    const child = job.child;
    for (let i = 0; i < 20 && child && child.exitCode === null && !child.signalCode; i++) await sleep(100);
    if (child && child.exitCode === null) child.kill();
  }

  async function open(web, visible, job) {
    const exe = await findEdge();
    await mkdir(profile, { recursive: true });
    await rm(join(profile, "DevToolsActivePort"), { force: true });
    const child = spawn(exe, [`--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check",
      ...(visible ? ["--new-window", `--app=${web}`] : ["--headless=new", web])], { windowsHide: !visible, stdio: "ignore" });
    job.child = child;
    let exited = false;
    child.on("exit", () => { exited = true; });
    child.on("error", () => { exited = true; });
    let port, path;
    for (let i = 0; i < 60 && !port && !exited && !job.cancelled; i++) {
      await sleep(250);
      try { [port, path] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/); } catch {}
    }
    if (job.cancelled) throw new PluginPublicError("cancelled", "로그인을 취소했습니다.");
    if (!port && exited) throw new PluginPublicError("edge_handoff", "로그인용 Edge가 바로 닫혔습니다. 열려 있는 로그인 창이 있으면 닫고 다시 시도하세요.");
    if (!port) throw new PluginPublicError("edge_failed", "로그인용 Edge에 연결하지 못했습니다. 회사 정책이 Edge 원격 제어를 막고 있을 수 있습니다.");
    job.client = devtools(`ws://127.0.0.1:${port}${path}`);
    await job.client.opened;
    const host = new URL(web).hostname.toLowerCase(), deadline = Date.now() + (visible ? 300_000 : 30_000);
    let refused = 0;
    while (Date.now() < deadline) {
      if (job.cancelled) throw new PluginPublicError("cancelled", "로그인을 취소했습니다.");
      if (exited) throw new PluginPublicError("login_closed", "로그인 창이 닫혔습니다.");
      const { cookies = [] } = await job.client.send("Storage.getCookies").catch(() => ({}));
      const mine = cookies.filter(cookie => matches(cookie, host));
      if (mine.some(cookie => cookie.name === "FedAuth" || cookie.name === "SPOIDCRL")) {
        const header = mine.map(cookie => `${cookie.name}=${cookie.value}`).join("; ");
        const status = await verify(web, header);
        // 로그인은 됐지만 그 사이트의 권한이 없는 경우다. 항목마다 권한 없음으로 보이도록 쿠키를 받아들인다.
        if (status === 200 || (status === 403 && ++refused >= 4)) return header;
      }
      await sleep(1000);
    }
    throw new PluginPublicError("login_required", visible ? "로그인 시간이 지났습니다." : "Windows 계정 자동 로그인이 끝나지 않았습니다. ‘로그인 창 열기’로 직접 로그인하세요.");
  }

  async function attempt(web, visible) {
    if (disposed) throw new PluginPublicError("cancelled", "로그인을 취소했습니다.");
    const job = { cancelled: false };
    running = job;
    try { return await open(web, visible, job); }
    finally { last = stop(job); await last; if (running === job) running = undefined; }
  }

  return {
    /** 프로필이 하나라 로그인은 한 번에 하나씩 한다. */
    signIn(web, visible = false) {
      const result = chain.then(() => attempt(web, visible).catch(async error => {
        if (error?.code !== "edge_handoff") throw error;
        await sleep(1500);
        return attempt(web, visible);
      }));
      chain = result.catch(() => {});
      return result;
    },
    dispose() { disposed = true; if (running) { running.cancelled = true; running.child?.kill(); } },
  };
}
