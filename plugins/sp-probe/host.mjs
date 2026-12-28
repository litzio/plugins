import { join } from "node:path";
import { PluginPublicError } from "@litzio/plugin-sdk";
import { READ, SITE_WRITE, Skip, WRITE } from "./checks.mjs";
import { createClient, ProbeError, sameTenant, targets, verify, webOf } from "./client.mjs";
import { findAccounts } from "./accounts.mjs";
import { createLogin } from "./login.mjs";
import manifest from "./litzio-plugin.json" with { type: "json" };

const SAMPLE = 6000, CALL_LIMIT = 200_000;
const publicMessage = error => error instanceof PluginPublicError || error instanceof ProbeError ? error.message : "예상하지 못한 응답이라 처리하지 못했습니다.";

export function activate(context, { login = createLogin(join(context.dataDirectory, "edge-profile"), verify), find = findAccounts } = {}) {
  const client = createClient(login);
  let target = null, loaded, work, run = { kind: null, running: false, startedAt: null, finishedAt: null, leftover: [] }, disposed = false;
  let signing = { running: false, message: "" }, call = { id: null, state: "not_found", message: "호출 기록이 없습니다." }, sequence = 0;
  const results = new Map(), leftovers = new Map();

  let multiple = false;
  async function discover() {
    try { return await find(); } catch { return { my: [], sites: [] }; }
  }
  const ready = () => loaded ??= Promise.resolve(context.storage.get("target")).then(async saved => {
    try { if (saved) target = { ...targets(saved), ...saved }; } catch {}
    if (target) return;
    const { my } = await discover();
    multiple = my.length > 1;
    if (my.length === 1) await configure({ myUrl: my[0] });
  });
  const required = () => { if (!target) throw new PluginPublicError("target", "먼저 내 OneDrive 주소를 넣으세요."); return target; };
  const blank = check => ({ id: check.id, group: check.group, title: check.title, unlisted: !!check.unlisted, state: "waiting", summary: "", method: "GET", url: null, http: null, ms: null, code: null, sample: null });
  const view = () => ({
    target: target && { myUrl: target.myUrl, siteUrl: target.siteUrl, my: target.my, site: target.site },
    version: manifest.version, multiple, run, signing, signedIn: !!target && client.signedIn(target.my), leftovers: [...leftovers],
    results: [...READ, ...WRITE, ...(target?.site ? SITE_WRITE : [])].map(check => results.get(check.id) ?? blank(check)),
  });

  async function perform(check, web, found, stamp) {
    const entry = { ...blank(check), state: "running" }, begin = performance.now();
    results.set(check.id, entry);
    if (!web) return Object.assign(entry, { state: "skipped", summary: "사이트 주소를 넣으면 확인합니다." });
    const request = async (base, path, options = {}) => {
      if (disposed && !check.cleanup) throw new Skip("진단이 중단되었습니다.");
      Object.assign(entry, { url: `${base}/${path}`, method: options.method ?? "GET" });
      const answer = await client.request(base, path, options);
      entry.http = answer.http;
      entry.sample = answer.bytes ? `(바이트 ${answer.bytes.length}개)` : (answer.text ?? JSON.stringify(answer.data, null, 2) ?? "").slice(0, SAMPLE);
      return answer;
    };
    const tools = { web, found, stamp, request,
      get: async (path, accept) => (await request(web, path, accept ? { accept } : {})).data,
      post: async (path, json) => (await request(web, path, { method: "POST", json })).data,
      call: async (path, options = {}) => (await request(web, path, { method: "POST", ...options })).data };
    try { Object.assign(entry, { summary: await check.run(tools), state: "ok" }); }
    catch (error) {
      if (error instanceof Skip) Object.assign(entry, { state: "skipped", summary: error.message });
      else Object.assign(entry, { state: error instanceof ProbeError ? error.state : "failed", summary: publicMessage(error), http: error.http ?? entry.http, code: error.code ?? null });
    }
    entry.ms = Math.round(performance.now() - begin);
  }

  function start(kind, input = {}) {
    const { my, site } = required(), diagnose = kind === "diagnose";
    if (run.running) throw new PluginPublicError("busy", "확인이 끝난 뒤 다시 시도하세요.");
    if (signing.running) throw new PluginPublicError("busy", "로그인이 끝난 뒤 다시 시도하세요.");
    if (diagnose && (input.my !== my || input.site !== site)) throw new PluginPublicError("target", "주소가 바뀌었습니다. 주소를 다시 확인하세요.");
    client.retry();
    const read = kind !== "write", writeMy = kind === "write" || (diagnose && input.writeMy === true), writeSite = diagnose && site && input.writeSite === true;
    const total = (read ? READ.length : 0) + (writeMy ? WRITE.length : 0) + (writeSite ? SITE_WRITE.length : 0);
    const current = { kind, total, running: true, startedAt: new Date().toISOString(), finishedAt: null, leftover: [] };
    run = current;
    if (diagnose) { results.clear(); leftovers.clear(); }
    else for (const check of read ? READ : WRITE) results.delete(check.id);
    const stamp = current.startedAt.replace(/\D/g, ""), blocked = new Set();
    const webFor = check => check.web === "site" ? site : check.web === "any" ? site ?? my : my;

    async function sequenceOf(checks) {
      const found = {};
      for (const check of checks) {
        if (disposed && !(check.cleanup && found.leftover)) continue;
        const web = webFor(check);
        if (blocked.has(web)) results.set(check.id, { ...blank(check), state: "skipped", summary: "사이트를 열지 못했습니다." });
        else await perform(check, web, found, stamp);
      }
      return found.leftover;
    }

    work = (async () => {
      let reads = read ? READ : [];
      if (diagnose) {
        const first = reads.filter(check => check.id === "base-web" || check.id === "site-web");
        await Promise.all(first.map(check => sequenceOf([check])));
        for (const check of first) if (webFor(check) && results.get(check.id)?.state !== "ok") blocked.add(webFor(check));
        reads = reads.filter(check => !first.includes(check));
      }
      // 읽기는 묶음끼리 함께 돌리고, 쓰기는 장소별로 한 묶음씩 정리까지 마친다.
      await Promise.all(Object.values(Object.groupBy(reads, check => check.group)).map(sequenceOf));
      for (const [place, checks] of [["내 OneDrive", writeMy && WRITE], ["팀 사이트", writeSite && SITE_WRITE]]) {
        if (!checks || disposed) continue;
        const left = [];
        for (const group of Object.values(Object.groupBy(checks, check => check.group))) {
          const name = await sequenceOf(group);
          if (name) left.push(name);
        }
        current.leftover.push(...left);
        if (left.length) leftovers.set(place, left);
        else leftovers.delete(place);
      }
    })().finally(() => Object.assign(current, { running: false, finishedAt: new Date().toISOString() }));
    return view();
  }

  function startCall(input) {
    const { my, site } = required();
    if (call.state === "running") throw new PluginPublicError("busy", "앞선 호출이 끝난 뒤 다시 시도하세요.");
    const raw = String(input?.url ?? "").trim();
    if (!raw) throw new PluginPublicError("url", "호출할 주소를 넣으세요. 예: _api/web/lists");
    const base = input?.base === "site" ? site : my;
    if (!base) throw new PluginPublicError("target", "사이트 주소를 먼저 넣으세요.");
    const full = /^https?:/i.test(raw);
    const web = full ? webOf(raw) : base;
    if (!sameTenant(my, web)) throw new PluginPublicError("url", "OneDrive와 같은 회사의 주소만 호출할 수 있습니다.");
    const url = full ? new URL(raw).href : `${web}/${raw.replace(/^\/+/, "")}`;
    const current = { id: `c${++sequence}`, state: "running", message: "호출하는 중", url, http: null, ms: null, body: null }, begin = performance.now();
    call = current;
    client.retry();
    void client.request(web, url).then(({ http, data, text }) => {
      const body = text ?? JSON.stringify(data, null, 2) ?? "";
      Object.assign(current, { state: "succeeded", http, body: body.slice(0, CALL_LIMIT), message: body.length > CALL_LIMIT ? "응답이 길어 앞부분만 보여 줍니다." : "응답을 받았습니다." });
    }).catch(error => Object.assign(current, { state: "failed", http: error.http ?? null, message: publicMessage(error) }))
      .finally(() => { current.ms = Math.round(performance.now() - begin); });
    return { id: current.id, state: "queued", message: "호출을 시작했습니다." };
  }

  async function configure(input) {
    if (run.running) throw new PluginPublicError("busy", "확인이 끝난 뒤 주소를 바꾸세요.");
    const saved = { myUrl: String(input?.myUrl ?? "").trim(), siteUrl: String(input?.siteUrl ?? "").trim() };
    const next = targets(saved);
    if (target && (next.my !== target.my || next.site !== target.site)) { results.clear(); leftovers.clear(); run = { kind: null, running: false, leftover: [] }; }
    target = { ...next, ...saved };
    await context.storage.set("target", saved);
    return view();
  }

  function openLogin() {
    const { my, site } = required();
    if (signing.running || run.running) return view();
    signing = { running: true, message: "Edge 창에서 회사 계정으로 로그인하세요." };
    void (async () => { for (const web of new Map([my, site].filter(Boolean).map(web => [new URL(web).origin, web])).values()) await client.signIn(web); })()
      .then(() => { signing = { running: false, message: "" }; }, error => { signing = { running: false, message: publicMessage(error) }; });
    return view();
  }

  // 리치오가 실행하지 않고 읽을 수 있도록 작업 이름을 그대로 적는다. 화면 전용 작업은 신분증에 선언하지 않는다.
  return {
    operations: {
      results: async () => { await ready(); return view(); },
      configure: async input => { await ready(); return configure(input); },
      run: async () => { await ready(); return start("read"); },
      "run-write": async () => { await ready(); return start("write"); },
      diagnose: async input => { await ready(); return start("diagnose", input); },
      call: async input => { await ready(); return startCall(input); },
      "call-status": input => input?.id === call.id ? call : { id: String(input?.id ?? ""), state: "not_found", message: "호출 기록이 없습니다." },
      accounts: async () => discover(),
      login: async () => { await ready(); return openLogin(); },
    },
    status: () => ({ available: true, message: "준비됨" }),
    async dispose() { disposed = true; login.dispose(); try { await work; } finally { client.clear(); } },
  };
}
