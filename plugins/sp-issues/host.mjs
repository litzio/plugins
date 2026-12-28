import { PluginPublicError } from "@litzio/plugin-sdk";
import { listRoles } from "./list.mjs";
import { assignments } from "./my-work.mjs";
import { comment, commentRows } from "./comments.mjs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { access, mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const LOGIN = "https://login.microsoftonline.com";
const GUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DEFAULT_URL = "";
const ADDRESS_HINT = "SharePoint 이슈에서 목록 주소를 등록하거나 설정에 목록 항목 주소를 입력하세요.";
const SYSTEM_FIELDS = new Set(["ID", "Created", "Modified", "Author", "Editor"]);
const SKIP_FIELDS = new Set(["ContentType", "Attachments", "Edit", "LinkTitle", "LinkTitleNoMenu", "DocIcon",
  "ItemChildCount", "FolderChildCount", "AppAuthor", "AppEditor", "_ColorTag", "ComplianceAssetId",
  "_ComplianceTag", "_ComplianceTagWrittenTime", "_ComplianceTagUserId", "_IsRecord", "_UIVersionString"]);
const SKIP_TYPES = new Set(["Computed", "Attachments", "ContentTypeId", "File", "Guid", "ThreadIndex", "WorkflowStatus"]);
const PEOPLE = /^(User|UserMulti|Lookup|LookupMulti)$/;
const EDITABLE = new Set(["Text", "Note", "Choice", "Number", "Currency", "DateTime", "User", "Boolean"]);
const PAGE = 500;
const REQUEST_TIMEOUT = 8000;
const EMPTY_OAUTH = { state: "idle", message: "", token: null, refresh: null, expiresAt: 0, account: null, origin: null };

function parseEndpoint(raw) {
  if (!String(raw || "").trim()) throw new PluginPublicError("missing_url", ADDRESS_HINT);
  let url;
  try { url = new URL(String(raw || "").trim()); } catch {
    throw new PluginPublicError("invalid_url", "설정의 목록 항목 주소가 올바른 URL이 아닙니다. .../_api/web/GetList('<목록 경로>')/items 형식으로 입력하세요.");
  }
  const marker = url.pathname.toLowerCase().indexOf("/_api/");
  if (url.protocol !== "https:" || !/\.sharepoint\.com$/i.test(url.hostname) || marker < 0) {
    throw new PluginPublicError("invalid_url", "목록 항목 주소는 https://contoso.sharepoint.com/.../_api/... 형식이어야 합니다.");
  }
  const listMatch = decodeURIComponent(url.pathname).match(/GetList\('([^']+)'\)/i);
  const listApi = url.origin + url.pathname.replace(/\/items\/?$/i, "");
  return {
    origin: url.origin,
    web: url.origin + url.pathname.slice(0, marker),
    listApi,
    itemsApi: listApi + "/items",
    listPath: listMatch ? listMatch[1] : null,
    display: url.origin + decodeURIComponent(url.pathname),
  };
}

async function readSecret(context, id) {
  const store = context.secrets;
  if (!store) return "";
  try {
    const value = typeof store.get === "function" ? await store.get(id) : store[id];
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
}

function settingsOf(context) {
  const s = context.settings || {};
  return {
    itemsUrl: String(s.itemsUrl || DEFAULT_URL).trim(),
    authMode: ["browser", "cookie", "token", "oauth"].includes(s.authMode) ? s.authMode : "browser",
    clientId: String(s.clientId || "").trim(),
    tenant: String(s.tenant || "organizations").trim() || "organizations",
    maxItems: Number.isInteger(s.maxItems) ? Math.min(Math.max(s.maxItems, 1), 5000) : 2000,
  };
}

function launch(url) {
  if (new URL(url).origin !== LOGIN) throw new Error("origin");
  return promisify(execFile)("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true });
}

function base64url(buffer) {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function findEdge() {
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  for (const root of roots) {
    const candidate = join(root, "Microsoft", "Edge", "Application", "msedge.exe");
    try { await access(candidate); return candidate; } catch {}
  }
  return null;
}

function devtools(url) {
  const ws = new WebSocket(url);
  const pending = new Map();
  let id = 0;
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  };
  const opened = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("devtools"));
  });
  return {
    opened,
    send(method, params = {}) {
      const current = ++id;
      ws.send(JSON.stringify({ id: current, method, params }));
      return new Promise((resolve, reject) => {
        pending.set(current, { resolve, reject });
        setTimeout(() => { if (pending.delete(current)) reject(new Error("devtools timeout")); }, 5000);
      });
    },
    close() { try { ws.close(); } catch {} },
  };
}

function cookieMatches(cookie, host) {
  const domain = String(cookie.domain || "").replace(/^\./, "").toLowerCase();
  return host === domain || (cookie.domain?.startsWith(".") && host.endsWith("." + domain));
}

// Accepts a REST items URL or a list page URL (…/Lists/Name/AllItems.aspx) and returns the REST items URL.
function normalizeListUrl(raw, webUrl) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch {
    throw new PluginPublicError("invalid_url", "SharePoint 목록 주소를 붙여 넣으세요. 예: https://contoso.sharepoint.com/sites/<사이트>/Lists/<목록>/AllItems.aspx");
  }
  if (url.protocol !== "https:" || !/\.sharepoint\.com$/i.test(url.hostname)) {
    throw new PluginPublicError("invalid_url", "SharePoint의 HTTPS 주소를 입력하세요. 예: https://contoso.sharepoint.com");
  }
  const path = decodeURIComponent(url.pathname);
  if (/\/_api\//i.test(path)) {
    const endpoint = parseEndpoint(url.origin + url.pathname);
    if (!endpoint.listPath && !/\/lists\(/i.test(path)) {
      throw new PluginPublicError("invalid_url", "REST 주소는 .../_api/web/GetList('<목록 경로>')/items 형식이어야 합니다.");
    }
    return endpoint.display.replace(/\/items\/?$/i, "") + "/items";
  }
  if (!webUrl && !/\/Lists\/[^/]+/i.test(path) && !/\/Forms\/[^/]+\.aspx$/i.test(path)) {
    throw new PluginPublicError("site_url", "사이트 주소입니다. 이 사이트에 있는 목록을 보여 드릴 수 있습니다.");
  }
  const listPath = path.replace(/\/(Forms\/)?[^/]+\.aspx$/i, "").replace(/\/+$/, "");
  const at = listPath.search(/\/Lists\/[^/]+$/i);
  let web = webUrl ? decodeURIComponent(new URL(webUrl).pathname).replace(/\/+$/, "")
    : at >= 0 ? listPath.slice(0, at) : listPath.replace(/\/[^/]+$/, "");
  if (!listPath || listPath === web) {
    throw new PluginPublicError("invalid_url", "목록 주소를 찾지 못했습니다. 목록을 연 상태의 주소(…/Lists/<목록>/AllItems.aspx)를 붙여 넣으세요.");
  }
  return `${url.origin}${web}/_api/web/GetList('${listPath.replace(/'/g, "''")}')/items`;
}

function siteWeb(raw) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch {
    throw new PluginPublicError("invalid_url", "SharePoint 사이트 주소를 붙여 넣으세요. 예: https://contoso.sharepoint.com/sites/<사이트>");
  }
  if (url.protocol !== "https:" || !/\.sharepoint\.com$/i.test(url.hostname)) {
    throw new PluginPublicError("invalid_url", "SharePoint의 HTTPS 주소를 입력하세요. 예: https://contoso.sharepoint.com");
  }
  const path = decodeURIComponent(url.pathname)
    .replace(/\/(SitePages|Pages|_layouts|Lists|Shared Documents|Forms)(\/.*)?$/i, "")
    .replace(/\/[^/]+\.aspx$/i, "").replace(/\/+$/, "");
  return { origin: url.origin, web: path };
}

function siteLabel(itemsUrl) {
  try {
    const url = new URL(itemsUrl);
    const web = decodeURIComponent(url.pathname).split("/_api/")[0];
    return `${url.hostname.split(".")[0]}${web}`;
  } catch {
    return "";
  }
}

// A copied page URL can include sign-in parameters or sharing tokens.
function pageAddress(raw, itemsUrl) {
  if (!raw) return null;
  try {
    const page = new URL(raw);
    return page.origin === new URL(itemsUrl).origin ? page.origin + page.pathname : null;
  } catch { return null; }
}

const LIST_CLASSES = ["STS_List_GenericList", "STS_List_IssueTracking", "STS_List_Tasks", "STS_List_GanttTasks",
  "STS_List_Events", "STS_List_Contacts", "STS_List_Announcements", "STS_List_Links"];
const HIDDEN_LISTS = /^(TaxonomyHiddenList|User Information List|Workflow Tasks|Workflow History|appdata|appfiles|Composed Looks)$/i;

function searchRows(data) {
  const rows = data?.PrimaryQueryResult?.RelevantResults?.Table?.Rows;
  const list = Array.isArray(rows) ? rows : rows?.results || [];
  return list.map(row => {
    const cells = Array.isArray(row.Cells) ? row.Cells : row.Cells?.results || [];
    return Object.fromEntries(cells.map(c => [c.Key, c.Value]));
  });
}

function nextPage(data, endpoint) {
  const link = data["odata.nextLink"] || data["@odata.nextLink"];
  if (!link) return null;
  const url = new URL(link, endpoint.itemsApi);
  if (url.protocol !== "https:" || url.origin !== endpoint.origin || url.username || url.password) {
    throw new PluginPublicError("invalid_page", "다음 페이지 주소가 목록과 다른 출처여서 요청을 중단했습니다.");
  }
  return url.href;
}

export function activate(context) {
  let oauth = { ...EMPTY_OAUTH };
  let job = null;

  // Registered lists and the current selection live in plugin storage; settings.itemsUrl is the fallback.
  let registry = { loaded: false, lists: [], current: null };

  async function ready() {
    if (registry.loaded) return;
    let lists = [];
    let current = null;
    try {
      lists = (await context.storage?.get("lists")) || [];
      current = (await context.storage?.get("current")) || null;
    } catch {}
    lists = Array.isArray(lists) ? lists.filter(l => l?.id && l?.itemsUrl) : [];
    if (!lists.some(l => l.id === current)) current = lists[0]?.id || null;
    registry = { loaded: true, lists: lists.map(l => ({ ...l, pageUrl: pageAddress(l.pageUrl, l.itemsUrl) })), current };
  }

  async function persist() {
    await context.storage?.set("lists", registry.lists);
    await context.storage?.set("current", registry.current);
  }

  function cfgOf() {
    const cfg = settingsOf(context);
    const active = registry.lists.find(l => l.id === registry.current);
    return active ? { ...cfg, itemsUrl: active.itemsUrl } : cfg;
  }

  function registryView() {
    return { current: registry.current, lists: registry.lists.map(({ id, title, site, itemsUrl, pageUrl }) => ({ id, title, site, itemsUrl, pageUrl })) };
  }

  function listId(itemsUrl) {
    return createHash("sha1").update(itemsUrl.toLowerCase()).digest("hex").slice(0, 12);
  }

  function stopJob() {
    if (!job) return;
    clearTimeout(job.timer);
    job.server?.close();
    job.server?.closeAllConnections?.();
    job = null;
  }

  function oauthView() {
    return { state: oauth.state, message: oauth.message, signedIn: Boolean(oauth.token), account: oauth.account,
      expiresAt: oauth.token ? new Date(oauth.expiresAt).toISOString() : null };
  }

  async function tokenRequest(tenant, body) {
    const response = await fetch(`${LOGIN}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      const code = String(data.error_description || data.error || "").match(/AADSTS\d+/)?.[0];
      throw new Error(code ? `${code} (Entra 로그인 오류 코드)` : `토큰 요청 실패 (HTTP ${response.status})`);
    }
    return data;
  }

  function storeToken(data, origin) {
    oauth.token = data.access_token;
    oauth.refresh = data.refresh_token || oauth.refresh;
    oauth.expiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    oauth.origin = origin;
    try {
      const claims = JSON.parse(Buffer.from(data.access_token.split(".")[1], "base64url").toString("utf8"));
      oauth.account = claims.upn || claims.unique_name || claims.preferred_username || null;
    } catch {
      oauth.account = null;
    }
  }

  function fail(current, message) {
    if (job !== current) return;
    oauth = { ...oauth, state: "failed", message };
    stopJob();
  }

  function startSignIn() {
    if (job) return oauthView();
    const cfg = cfgOf();
    const endpoint = parseEndpoint(cfg.itemsUrl);
    if (!GUID.test(cfg.clientId)) {
      oauth = { ...oauth, state: "failed", message: "설정에 Entra 앱 클라이언트 ID(GUID)를 입력하세요." };
      return oauthView();
    }
    if (cfg.tenant !== "organizations" && !GUID.test(cfg.tenant) && !/^[a-z0-9.-]+\.[a-z]+$/i.test(cfg.tenant)) {
      oauth = { ...oauth, state: "failed", message: "테넌트는 organizations, 테넌트 GUID 또는 도메인이어야 합니다." };
      return oauthView();
    }
    const scope = `${endpoint.origin}/AllSites.Read offline_access`;
    const state = randomUUID();
    const verifier = base64url(randomBytes(32));
    const challenge = base64url(createHash("sha256").update(verifier).digest());
    const current = { timer: null, server: null };
    job = current;
    oauth = { ...oauth, state: "running", message: "브라우저에서 로그인하세요." };
    current.timer = setTimeout(() => fail(current, "로그인 시간이 지났습니다."), 180000);
    const server = createServer(async (req, res) => {
      const query = new URLSearchParams((req.url || "").split("?")[1] || "");
      if (req.method !== "GET" || query.get("state") !== state) { res.writeHead(400).end(); return; }
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Connection: "close" });
      res.end("리치오로 돌아가 결과를 확인하세요. 이 탭은 닫아도 됩니다.");
      if (job !== current) return;
      try {
        const code = query.get("code");
        if (!code) {
          const reason = String(query.get("error_description") || query.get("error") || "").match(/AADSTS\d+/)?.[0];
          throw new Error(reason ? `${reason} (Entra 로그인 오류 코드)` : "로그인이 거부되었습니다.");
        }
        const data = await tokenRequest(cfg.tenant, { client_id: cfg.clientId, grant_type: "authorization_code", code,
          redirect_uri: `http://localhost:${server.address().port}`, code_verifier: verifier, scope });
        if (job !== current) return;
        storeToken(data, endpoint.origin);
        oauth = { ...oauth, state: "succeeded", message: "로그인됨" };
        stopJob();
      } catch (error) {
        fail(current, String(error?.message || "로그인 실패"));
      }
    });
    current.server = server;
    server.on("error", () => fail(current, "로컬 리디렉션 서버를 열 수 없습니다."));
    server.listen(0, "127.0.0.1", () => {
      const params = new URLSearchParams({ client_id: cfg.clientId, response_type: "code", response_mode: "query",
        redirect_uri: `http://localhost:${server.address().port}`, scope, state, code_challenge: challenge,
        code_challenge_method: "S256", prompt: "select_account" });
      launch(`${LOGIN}/${encodeURIComponent(cfg.tenant)}/oauth2/v2.0/authorize?${params}`)
        .catch(() => fail(current, "브라우저를 열 수 없습니다."));
    });
    return oauthView();
  }

  // Browser mode: a dedicated Edge profile in the plugin data directory signs in with the Windows work account
  // (or the user, in a visible window) and the SharePoint cookies are kept in memory only.
  let browser = { state: "idle", message: "", cookies: {}, signedInAt: null, visible: false };
  let browserJob = null;
  let lastEdge = null;

  async function waitForPreviousEdge() {
    const child = lastEdge;
    if (!child || child.exitCode !== null || child.signalCode) return;
    await Promise.race([new Promise(resolve => child.once("exit", resolve)), sleep(5000)]);
    if (child.exitCode === null && !child.signalCode) {
      child.kill();
      await sleep(700);
    }
  }

  function dropCookie(origin) {
    const { [origin]: _, ...rest } = browser.cookies;
    return rest;
  }

  function profileDir() {
    return join(context.dataDirectory || join(tmpdir(), "litzio-sp-issues"), "edge-profile");
  }

  function browserView() {
    return { state: browser.state, message: browser.message, signedIn: Object.keys(browser.cookies).length > 0,
      signedInAt: browser.signedInAt, visible: browser.visible };
  }

  function stopBrowser(job) {
    if (!job) return;
    job.cancelled = true;
    job.client?.send("Browser.close").catch(() => {});
    job.client?.close();
    const child = job.child;
    if (child && child.exitCode === null) setTimeout(() => { if (child.exitCode === null) child.kill(); }, 2000);
  }

  async function captureCookies(endpoint, visible, job) {
    try {
      return await launchAndCapture(endpoint, visible, job);
    } catch (error) {
      if (error?.code !== "edge_handoff" || job.cancelled) throw error;
      job.child = null;
      job.client = null;
      await sleep(1500);
      try {
        return await launchAndCapture(endpoint, visible, job);
      } catch (retry) {
        if (retry?.code !== "edge_handoff") throw retry;
        throw new PluginPublicError("edge_busy", "로그인용 Edge가 아직 닫히지 않았습니다. 열려 있는 ‘SharePoint 로그인’ Edge 창이 있으면 닫고 잠시 뒤 다시 시도하세요.");
      }
    }
  }

  async function launchAndCapture(endpoint, visible, job) {
    await waitForPreviousEdge();
    const exe = await findEdge();
    if (!exe) throw new PluginPublicError("edge_missing", "Microsoft Edge를 찾을 수 없습니다. Edge를 설치하거나 다른 인증 방식을 고르세요.");
    const dir = profileDir();
    await mkdir(dir, { recursive: true });
    await rm(join(dir, "DevToolsActivePort"), { force: true });
    const page = endpoint.listPath ? endpoint.origin + endpoint.listPath : endpoint.origin;
    const args = [`--user-data-dir=${dir}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check",
      ...(visible ? ["--new-window", `--app=${page}`] : ["--headless=new", page])];
    const child = spawn(exe, args, { windowsHide: !visible, stdio: "ignore" });
    job.child = child;
    lastEdge = child;
    let exited = false;
    child.on("exit", () => { exited = true; });
    child.on("error", () => { exited = true; });
    try {
      let port, path;
      for (let i = 0; i < 60 && !port; i++) {
        if (job.cancelled || exited) break;
        await sleep(250);
        try { [port, path] = (await readFile(join(dir, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/); } catch {}
      }
      if (job.cancelled) throw new PluginPublicError("cancelled", "로그인을 취소했습니다.");
      if (!port && exited) throw new PluginPublicError("edge_handoff", "Edge가 바로 종료되었습니다.");
      if (!port) throw new PluginPublicError("edge_failed", "로그인용 Edge에 연결하지 못했습니다(15초). Edge를 모두 닫고 다시 시도하세요. 계속되면 회사 정책이 Edge 원격 제어를 막고 있는지 IT에 확인하세요.");
      const client = devtools(`ws://127.0.0.1:${port}${path}`);
      job.client = client;
      await client.opened;
      const host = new URL(endpoint.origin).hostname.toLowerCase();
      const deadline = Date.now() + (visible ? 300000 : 30000);
      let lastStatus = null;
      while (Date.now() < deadline) {
        if (job.cancelled) throw new PluginPublicError("cancelled", "로그인을 취소했습니다.");
        if (exited) throw new PluginPublicError("login_closed", "로그인 창이 닫혔습니다. 다시 로그인하세요.");
        const { cookies = [] } = await client.send("Storage.getCookies").catch(() => ({}));
        const mine = cookies.filter(c => cookieMatches(c, host));
        if (mine.some(c => c.name === "FedAuth" || c.name === "SPOIDCRL")) {
          const header = mine.map(c => `${c.name}=${c.value}`).join("; ");
          const stats = { requests: 0, ms: 0, lastStatus: null, timeout: 5000 };
          try {
            await sp(`${endpoint.listApi}?$select=Title`, { Cookie: header }, stats);
            return header;
          } catch {
            lastStatus = stats.lastStatus;
          }
        }
        await sleep(1500);
      }
      throw new PluginPublicError(lastStatus === 403 ? "no_permission" : "login_timeout", lastStatus === 403
        ? "로그인은 되었지만 이 목록을 읽을 권한이 없습니다(HTTP 403)."
        : visible ? "로그인 시간이 지났습니다. 다시 시도하세요." : "Windows 계정 자동 로그인이 끝나지 않았습니다.");
    } finally {
      stopBrowser(job);
    }
  }

  async function browserSignIn(endpoint, visible) {
    if (browserJob) throw new PluginPublicError("busy", "이미 로그인 중입니다.");
    const job = { cancelled: false };
    browserJob = job;
    browser = { ...browser, state: "running", visible,
      message: visible ? "Edge 창에서 회사 계정으로 로그인하세요." : "Windows 계정으로 자동 로그인 중" };
    try {
      const cookie = await captureCookies(endpoint, visible, job);
      if (browserJob !== job) throw new PluginPublicError("cancelled", "로그인을 취소했습니다.");
      browser = { state: "succeeded", message: "로그인됨", cookies: { ...browser.cookies, [endpoint.origin]: cookie },
        signedInAt: new Date().toISOString(), visible };
      return cookie;
    } catch (error) {
      if (browserJob === job) {
        browser = { ...browser, state: "failed", cookies: dropCookie(endpoint.origin),
          message: error instanceof PluginPublicError ? error.message : "로그인하지 못했습니다." };
      }
      throw error;
    } finally {
      if (browserJob === job) browserJob = null;
    }
  }

  function startVisibleSignIn() {
    if (browserJob) return browserView();
    const endpoint = parseEndpoint(cfgOf().itemsUrl);
    browserSignIn(endpoint, true).catch(() => {});
    return browserView();
  }

  async function authHeaders(cfg, endpoint) {
    if (cfg.authMode === "browser") {
      return browser.cookies[endpoint.origin] ? { Cookie: browser.cookies[endpoint.origin] } : null;
    }
    if (cfg.authMode === "cookie" || cfg.authMode === "token") {
      const secret = await readSecret(context, cfg.authMode);
      if (!secret) return null;
      // Keep the origin even when the last list is removed. Never store the secret here.
      const configured = settingsOf(context).itemsUrl;
      const key = cfg.authMode + "Origin";
      const saved = await context.storage?.get(key);
      const origin = configured ? parseEndpoint(configured).origin : saved || parseEndpoint(cfg.itemsUrl).origin;
      if (origin !== endpoint.origin) {
        throw new PluginPublicError("secret_origin", "쿠키·토큰을 사용할 목록의 주소를 플러그인 설정에 지정하세요. 다른 출처로는 보내지 않습니다.");
      }
      if (saved !== origin) await context.storage?.set(key, origin);
      return cfg.authMode === "cookie" ? { Cookie: secret.replace(/^cookie:\s*/i, "") }
        : { Authorization: "Bearer " + secret.replace(/^bearer\s+/i, "") };
    }
    if (!oauth.token || oauth.origin !== endpoint.origin) return null;
    if (Date.now() > oauth.expiresAt - 120000) {
      if (!oauth.refresh) return null;
      try {
        const data = await tokenRequest(cfg.tenant, { client_id: cfg.clientId, grant_type: "refresh_token",
          refresh_token: oauth.refresh, scope: `${endpoint.origin}/AllSites.Read offline_access` });
        storeToken(data, endpoint.origin);
      } catch {
        oauth = { ...EMPTY_OAUTH, state: "failed", message: "로그인이 만료되었습니다. 다시 로그인하세요." };
        return null;
      }
    }
    return { Authorization: `Bearer ${oauth.token}` };
  }

  function authMissing(cfg) {
    if (cfg.authMode === "browser") {
      return new PluginPublicError("login_required", "아직 SharePoint에 로그인하지 않았습니다. 새로 고침을 누르면 Windows 계정으로 자동 로그인합니다.");
    }
    const text = cfg.authMode === "cookie"
      ? "SharePoint 쿠키 비밀 값이 없습니다. 플러그인 설정에서 SharePoint 쿠키를 입력하세요."
      : cfg.authMode === "token"
        ? "Bearer 토큰 비밀 값이 없습니다. 플러그인 설정에서 토큰을 입력하세요."
        : "Entra 앱 로그인이 필요합니다. 화면의 로그인 버튼을 누르세요.";
    return new PluginPublicError("auth_required", text);
  }

  async function sp(url, headers, stats, init = {}) {
    const started = Date.now();
    let response;
    try {
      response = await fetch(url, {
        method: init.method || "GET",
        body: init.body,
        headers: { Accept: "application/json;odata=nometadata", ...headers },
        redirect: "manual",
        signal: AbortSignal.timeout(stats.timeout || REQUEST_TIMEOUT),
      });
    } catch (error) {
      stats.lastStatus = null;
      const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
      throw new PluginPublicError(timeout ? "timeout" : "network", timeout
        ? "SharePoint 응답이 제한 시간 안에 오지 않았습니다. 잠시 뒤 다시 시도하세요."
        : "SharePoint에 연결할 수 없습니다. 네트워크·프록시 설정을 확인하세요.");
    }
    stats.requests += 1;
    stats.lastStatus = response.status;
    stats.ms += Date.now() - started;
    if (response.status >= 300 && response.status < 400) {
      throw new PluginPublicError("auth_rejected", `SharePoint가 로그인 페이지로 돌려보냈습니다(HTTP ${response.status}). 쿠키나 토큰이 만료되었는지 확인하세요.`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new PluginPublicError("auth_rejected", `SharePoint가 인증을 거부했습니다(HTTP ${response.status}). 쿠키·토큰이 만료되었거나 이 목록에 대한 권한이 없습니다.`);
    }
    if (response.status === 404) {
      throw new PluginPublicError("list_not_found", "목록이나 항목을 찾을 수 없습니다(HTTP 404). 설정의 목록 항목 주소를 확인하거나 목록을 새로 고치세요.");
    }
    if (response.status === 412) {
      throw new PluginPublicError("conflict", "그사이 다른 곳에서 이 이슈가 바뀌었습니다. 새로 고친 뒤 다시 수정하세요. 이번 변경은 저장하지 않았습니다.");
    }
    if (!response.ok) {
      const error = new PluginPublicError("sharepoint_error", `SharePoint 요청 실패(HTTP ${response.status})`);
      error.httpStatus = response.status;
      if (response.status === 500) {
        const body = await response.json().catch(() => null);
        const code = body?.error?.code || body?.["odata.error"]?.code;
        error.threshold = /SPQueryThrottledException|-2147024860/.test(String(code));
      }
      throw error;
    }
    if (response.status === 204) return null;
    if (!(response.headers.get("content-type") || "").includes("json")) {
      throw new PluginPublicError("auth_rejected", "SharePoint가 JSON 대신 로그인 페이지를 돌려보냈습니다. 쿠키나 토큰을 다시 입력하세요.");
    }
    return response.json();
  }

  async function readList(endpoint, headers, stats) {
    const list = await sp(`${endpoint.listApi}?$select=Title,ItemCount,Id,LastItemModifiedDate`, headers, stats);
    return { title: list.Title ?? null, itemCount: Number.isInteger(list.ItemCount) ? list.ItemCount : null,
      lastModified: list.LastItemModifiedDate ?? null };
  }

  async function readFields(endpoint, headers, stats) {
    // Full field objects carry Choices, DisplayFormat and RichText for the edit form.
    const data = await sp(`${endpoint.listApi}/fields?$filter=Hidden eq false`, headers, stats);
    const out = [];
    for (const f of data.value || []) {
      const name = f.InternalName;
      if (!name || SKIP_FIELDS.has(name) || SKIP_TYPES.has(f.TypeAsString)) continue;
      if (f.ReadOnlyField && !SYSTEM_FIELDS.has(name)) continue;
      if (out.some(x => x.name === name)) continue;
      const type = f.TypeAsString || "Text";
      const choices = Array.isArray(f.Choices) ? f.Choices : Array.isArray(f.Choices?.results) ? f.Choices.results : null;
      out.push({ name, key: f.EntityPropertyName || name, title: f.Title || name, type,
        editable: !f.ReadOnlyField && !SYSTEM_FIELDS.has(name) && EDITABLE.has(type),
        ...(type.startsWith("User") && { allowGroups: f.SelectionMode === 1 }),
        required: Boolean(f.Required), choices, fillIn: Boolean(f.FillInChoice),
        dateOnly: type === "DateTime" ? f.DisplayFormat === 0 : undefined, richText: type === "Note" ? Boolean(f.RichText) : undefined });
    }
    if (!out.some(f => f.name === "ID")) out.unshift({ name: "ID", key: "ID", title: "ID", type: "Counter", editable: false });
    return out;
  }

  function itemQuery(fields, expand, single = false, { contacts, loginNames } = {}) {
    const select = ["Id"];
    const expansions = [];
    for (const f of fields) {
      if (f.name === "ID") continue;
      if (PEOPLE.test(f.type) && expand) {
        select.push(`${f.key}/Title`);
        expansions.push(f.key);
        if (f.type.startsWith("User")) select.push(`${f.key}Id`);
        if (loginNames && f.type.startsWith("User")) select.push(f.key + "/Name");
        if (contacts && f.type === "User" && f.editable) select.push(`${f.key}/EMail`, `${f.key}/Department`);
      } else if (PEOPLE.test(f.type)) {
        select.push(`${f.key}Id`);
      } else {
        select.push(f.key);
      }
    }
    const params = single ? [] : [`$top=${PAGE}`, "$orderby=Id desc"];
    params.push(`$select=${select.join(",")}`);
    if (expansions.length) params.push(`$expand=${expansions.join(",")}`);
    return params.join("&");
  }

  function toRow(item, fields, expanded) {
    const row = { _id: item.Id ?? item.ID, _etag: item["odata.etag"] ?? null, _users: {} };
    for (const f of fields) {
      const raw = f.name === "ID" ? (item.Id ?? item.ID)
        : PEOPLE.test(f.type) && !expanded ? item[`${f.key}Id`] : item[f.key];
      row[f.key] = display(f, raw, expanded);
      if (f.type.startsWith("User")) {
        const many = f.type === "UserMulti";
        const array = v => Array.isArray(v) ? v : v?.results || (v == null ? [] : [v]);
        const ids = array(item[f.key + "Id"]);
        const people = expanded ? array(raw) : [];
        const members = Array.from({length:Math.max(ids.length, people.length)}, (_, i) => {
          const person = people[i];
          const id = person?.Id ?? ids[i];
          const type = person?.PrincipalType;
          // A column allowing groups says nothing about the kind of a particular ID.
          let group = null;
          if (person?.IsGroup === true || [2,4,8,"DistributionList","SecurityGroup","SharePointGroup"].includes(type)
              || /^c:/i.test(person?.Name)) group = true;
          else if (person?.IsGroup === false || type === 1 || type === "User" || /^i:/i.test(person?.Name)
              || !f.allowGroups) group = false;
          return { id:Number.isSafeInteger(id) && id > 0 ? id : null, name:person?.Title || "", group };
        });
        row._members ??= {};
        row._members[f.key] = members;
        if (!many) row._users[f.key] = members[0]?.id ?? null;
      }
      if (f.type === "User" && f.editable && expanded && raw?.Title) {
        row._contacts ??= {};
        row._contacts[f.key] = { email: raw.EMail || "", department: raw.Department || "" };
      }
    }
    return row;
  }

  function display(field, raw, expanded) {
    if (raw === null || raw === undefined) return null;
    if (/^(User|Lookup)$/.test(field.type)) return expanded ? raw?.Title ?? null : String(raw);
    if (/^(UserMulti|LookupMulti)$/.test(field.type)) {
      const values = Array.isArray(raw) ? raw : raw?.results || [];
      return values.map(v => (expanded ? v?.Title : v)).filter(v => v !== null && v !== undefined).join(", ") || null;
    }
    if (Array.isArray(raw)) return raw.join(", ") || null;
    if (typeof raw === "object") {
      if ("Url" in raw) return raw.Description || raw.Url || null;
      if ("Label" in raw) return raw.Label || null;
      if (Array.isArray(raw.results)) return raw.results.join(", ") || null;
      return null;
    }
    if (field.type === "Note" && typeof raw === "string") {
      if (!field.richText) return raw.slice(0, 8000) || null;
      return raw.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&")
        .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 8000) || null;
    }
    return raw;
  }

  async function readItems(endpoint, headers, fields, max, stats, warnings, filter = "") {
    let expanded = true;
    let loginNames = fields.some(f => f.type.startsWith("User"));
    let contacts = fields.some(f => f.type === "User" && f.editable);
    const firstPage = () => endpoint.itemsApi + "?" + itemQuery(fields, expanded, false, { contacts, loginNames })
      .replace("$top=" + PAGE, "$top=" + Math.min(max, PAGE)) + filter;
    let next = firstPage();
    const rows = [];
    let pages = 0, truncated = false;
    const withEtag = { ...headers, Accept: "application/json;odata=minimalmetadata" };
    while (next && rows.length < max) {
      let data;
      try {
        data = await sp(next, withEtag, stats);
      } catch (error) {
        if (pages === 0 && expanded && error.httpStatus === 400) {
          if (loginNames) loginNames = false;
          else if (contacts) contacts = false;
          else {
            expanded = false;
            warnings.push("사람·조회 필드를 펼칠 수 없어 ID 값으로 표시합니다.");
          }
          next = firstPage();
          continue;
        }
        throw error;
      }
      pages += 1;
      for (const item of data.value || []) {
        if (rows.length >= max) { truncated = true; break; }
        rows.push(toRow(item, fields, expanded));
      }
      next = nextPage(data, endpoint);
    }
    return { rows, pages, truncated: truncated || Boolean(next), expanded, contacts, loginNames };
  }

  async function probe() {
    const started = Date.now();
    const cfg = cfgOf();
    const base = { ok: false, stage: "config", authMode: cfg.authMode, authReady: false, endpoint: "",
      httpStatus: null, elapsedMs: 0, listTitle: null, itemCount: null, fieldCount: null, sampleCount: null };
    let endpoint;
    try { endpoint = parseEndpoint(cfg.itemsUrl); } catch (error) {
      return { ...base, message: error.message };
    }
    base.endpoint = endpoint.display;
    const stats = { requests: 0, ms: 0, lastStatus: null, timeout: 3000 };
    let headers;
    try { headers = await authHeaders(cfg, endpoint); } catch (error) {
      return { ...base, stage: "auth", message: error instanceof PluginPublicError ? error.message : "인증 설정을 확인하세요." };
    }
    if (!headers) {
      // An anonymous call still proves the address is reachable and shows how SharePoint asks for credentials.
      let message = authMissing(cfg).message;
      try { await sp(`${endpoint.listApi}?$select=Title`, {}, stats); } catch (error) {
        message += stats.lastStatus ? ` 인증 없이 호출하면 HTTP ${stats.lastStatus}로 응답하므로 주소에는 도달합니다.` : ` ${error.message}`;
      }
      return { ...base, stage: "auth", httpStatus: stats.lastStatus, elapsedMs: Date.now() - started, message };
    }
    const result = { ...base, authReady: true, stage: "list" };
    try {
      const list = await readList(endpoint, headers, stats);
      Object.assign(result, { listTitle: list.title, itemCount: list.itemCount, stage: "fields" });
      const fields = await readFields(endpoint, headers, stats);
      Object.assign(result, { fieldCount: fields.length, stage: "items" });
      const sample = await sp(`${endpoint.itemsApi}?$top=5&$select=Id`, headers, stats);
      result.sampleCount = (sample.value || []).length;
      return { ...result, ok: true, stage: "done", httpStatus: stats.lastStatus, elapsedMs: Date.now() - started,
        message: `조회 성공: '${list.title}' 목록, 항목 ${list.itemCount ?? "?"}건, 필드 ${fields.length}개` };
    } catch (error) {
      return { ...result, httpStatus: stats.lastStatus, elapsedMs: Date.now() - started,
        message: error instanceof PluginPublicError ? error.message : "알 수 없는 오류로 조회하지 못했습니다." };
    }
  }

  let snapshot = null;
  let load = { state: "idle", message: "", startedAt: null, run: 0 };

  function loadView() {
    const base = { state: load.state, message: load.message, startedAt: load.startedAt };
    if (load.state === "failed" && load.code) base.code = load.code;
    return snapshot ? { ...base, ...snapshot } : base;
  }

  async function refresh(input = {}, session, reloadFields = false) {
    if (load.state === "running") return loadView();
    const cfg = cfgOf();
    const endpoint = parseEndpoint(cfg.itemsUrl);
    const headers = await authHeaders(cfg, endpoint);
    if (cfgOf().itemsUrl !== cfg.itemsUrl) return loadView();
    const browserMode = cfg.authMode === "browser";
    if (!headers && !(browserMode && !browserJob)) throw authMissing(cfg);
    clearWork();
    if (reloadFields) fieldCache.clear();
    const run = load.run + 1;
    load = { state: "running", message: headers ? "SharePoint에서 읽는 중" : "Windows 계정으로 자동 로그인 중",
      startedAt: new Date().toISOString(), run };
    const silent = message => browserSignIn(endpoint, false).catch(error => {
      if (["no_permission", "edge_missing", "edge_failed", "edge_busy"].includes(error?.code)) throw error;
      throw new PluginPublicError("login_required", message);
    });
    const work = async () => {
      if (!browserMode) return items(cfg, endpoint, headers, input, session);
      let cookie = headers?.Cookie;
      if (!cookie) {
        cookie = await silent("Windows 계정 자동 로그인에 실패했습니다. ‘SharePoint 로그인’을 눌러 Edge 창에서 로그인하세요.");
        if (load.run === run) load = { ...load, message: "SharePoint에서 읽는 중" };
      }
      try {
        return await items(cfg, endpoint, { Cookie: cookie }, input, session);
      } catch (error) {
        if (!headers || error?.code !== "auth_rejected") throw error;
        // The kept cookie expired: sign in again silently once.
        browser = { ...browser, cookies: dropCookie(endpoint.origin) };
        const renewed = await silent("로그인이 만료되어 자동으로 다시 로그인하지 못했습니다. ‘SharePoint 로그인’을 누르세요.");
        return items(cfg, endpoint, { Cookie: renewed }, input, session);
      }
    };
    work().then(result => {
      if (load.run !== run) return;
      snapshot = result;
      load = { ...load, state: "succeeded", message: `${result.items.length}건을 읽었습니다.` };
      const active = registry.lists.find(l => l.id === registry.current);
      if (active && result.list.title && active.title !== result.list.title) {
        active.title = result.list.title;
        persist().catch(() => {});
      }
    }).catch(error => {
      if (load.run !== run) return;
      load = { ...load, state: "failed", code: error instanceof PluginPublicError ? error.code : "failed",
        message: error instanceof PluginPublicError ? error.message : "알 수 없는 오류로 읽지 못했습니다." };
    });
    return loadView();
  }

  async function items(cfg, endpoint, headers, input, session) {
    const started = Date.now();
    const max = Number.isInteger(input?.maxItems) ? Math.min(Math.max(input.maxItems, 1), 5000) : cfg.maxItems;
    const stats = { requests: 0, ms: 0, lastStatus: null };
    const warnings = [];
    const list = await readList(endpoint, headers, stats);
    const fields = await screenFields(session,endpoint,headers,stats);
    const read = await readItems(endpoint, headers, fields, max, stats, warnings);
    return {
      list: { ...list, endpoint: endpoint.display,
        formBase: endpoint.listPath ? `${endpoint.origin}${endpoint.listPath}/DispForm.aspx?ID=` : null },
      fields,
      items: read.rows,
      diagnostics: { authMode: cfg.authMode, requests: stats.requests, pages: read.pages, httpStatus: stats.lastStatus,
        serverMs: stats.ms, elapsedMs: Date.now() - started, truncated: read.truncated, max, warnings,
        expanded: read.expanded, contacts: read.contacts, loginNames: read.loginNames, fetchedAt: new Date().toISOString() },
    };
  }

  // Editing: SharePoint needs a form digest for every write; it stays valid for ~30 minutes.
  let digest = { value: null, expiresAt: 0, cookie: null };
  const updates = new Map();
  let updateSeq = 0;

  async function writeAuth(cfg, endpoint) {
    let headers = await authHeaders(cfg, endpoint);
    if (!headers && cfg.authMode === "browser" && !browserJob) {
      headers = { Cookie: await browserSignIn(endpoint, false).catch(() => {
        throw new PluginPublicError("login_required", "Windows 계정 자동 로그인에 실패했습니다. ‘SharePoint 로그인’을 누르세요.");
      }) };
    }
    if (!headers) throw authMissing(cfg);
    return headers;
  }

  async function formDigest(endpoint, headers, stats) {
    const marker = headers.Cookie || headers.Authorization;
    if (digest.value && digest.web === endpoint.web && digest.cookie === marker && Date.now() < digest.expiresAt) return digest.value;
    const info = await sp(`${endpoint.web}/_api/contextinfo`, headers, stats, { method: "POST" });
    const seconds = Number(info?.FormDigestTimeoutSeconds) || 1800;
    digest = { web: endpoint.web, value: info?.FormDigestValue, expiresAt: Date.now() + (seconds - 120) * 1000, cookie: marker };
    if (!digest.value) throw new PluginPublicError("sharepoint_error", "SharePoint 쓰기 확인 값(Request Digest)을 받지 못했습니다.");
    return digest.value;
  }

  // Optional reads have their own lifetime. A new snapshot invalidates pending
  // results. Reuse columns across list switches, but not explicit refreshes.
  const workLists = new Map(), fieldCache = new Map(), siteUsers = new Map();
  const queue = [];
  let activeReads = 0;
  function clearWork() {
    workLists.clear();
    siteUsers.clear();
  }

  async function limited(read) {
    if (activeReads >= 3) await new Promise(resolve => queue.push(resolve));
    else activeReads++;
    try { return await read(); }
    finally {
      if (queue.length) queue.shift()();
      else activeReads--;
    }
  }

  function currentUser(endpoint, headers, session) {
    const key = endpoint.web;
    if (!siteUsers.has(key) || siteUsers.get(key).session !== session) {
      const request = sp(endpoint.web + "/_api/web/currentuser?$select=Id", headers, { requests:0, ms:0, timeout:6000 })
        .then(user => {
          if (!Number.isSafeInteger(user?.Id) || user.Id < 1) throw new PluginPublicError("noUser", "로그인한 사용자를 확인하지 못했습니다.");
          return user.Id;
        });
      siteUsers.set(key,{session,request});
      request.catch(() => { if (siteUsers.get(key)?.request === request) siteUsers.delete(key); });
    }
    return siteUsers.get(key).request;
  }

  function changed() {
    return new PluginPublicError("changed", "목록이 바뀌었습니다. 이슈를 다시 여세요.");
  }

  // Never turn a screen-supplied URL into a request. Resolve both the ID
  // and the address against the registration and keep this target through awaits.
  function targetOf({listId, endpoint:expected} = {}) {
    const cfg = cfgOf();
    if (listId === undefined) {
      const endpoint = parseEndpoint(cfg.itemsUrl);
      if (expected !== undefined && expected !== endpoint.display) throw changed();
      return { cfg, endpoint, source:snapshot?.list.endpoint === endpoint.display ? snapshot : null,
        check() { if (expected !== undefined && cfgOf().itemsUrl !== cfg.itemsUrl) throw changed(); } };
    }
    const entry = registry.lists.find(l => l.id === listId);
    if (!entry || entry.itemsUrl !== expected) throw changed();
    const endpoint = parseEndpoint(entry.itemsUrl);
    if (endpoint.display !== expected) throw changed();
    if (endpoint.origin !== parseEndpoint(cfg.itemsUrl).origin) {
      throw new PluginPublicError("secret_origin", "다른 출처의 목록에는 인증 정보를 보내지 않습니다.");
    }
    return { cfg:{...cfg,itemsUrl:entry.itemsUrl}, endpoint, source:workLists.get(listId)?.result,
      check() { if (!registry.lists.includes(entry)) throw changed(); } };
  }

  function screenFields(session,endpoint,headers,stats) {
    if (!session) return readFields(endpoint,headers,stats);
    const key = endpoint.display;
    let cached = fieldCache.get(key);
    if (cached?.session !== session) {
      cached = {session,fields:readFields(endpoint,headers,stats)};
      fieldCache.set(key,cached);
      cached.fields.catch(() => { if (fieldCache.get(key) === cached) fieldCache.delete(key); });
    }
    return cached.fields;
  }

  async function readWork(input, target, active) {
    const {cfg,endpoint} = target;
    const {session} = input;
    if (!active()) throw changed();
    const headers = await authHeaders(cfg,endpoint);
    if (!active()) throw changed();
    if (!headers) throw authMissing(cfg);
    const stats = {requests:0, ms:0};
    const fields = await screenFields(session,endpoint,headers,stats);
    const roles = listRoles(fields,input.roles);
    if (!roles.owner) return {excluded:"noOwner"};
    if (roles.owner.type === "Text") return {excluded:"notPerson"};
    if (!roles.hasStatus) return {excluded:"unknown"};
    if (!active()) throw changed();
    const user = await currentUser(endpoint,headers,session);
    if (!active()) throw changed();
    const max = Math.min(500,cfg.maxItems);
    const filter = "&$filter=" + encodeURIComponent(roles.owner.key + "Id eq " + user);
    const read = query => readItems(endpoint,headers,fields,max,stats,[],query);
    let data, recent;
    try { data = await read(filter); }
    catch (error) {
      // SharePoint can reject multi-user filters or unindexed queries.
      if (!(error.httpStatus === 400 || error.threshold) || !active()) throw error;
      data = await read("");
      recent = data.rows.length;
    }
    const {rows,expanded,contacts,loginNames,truncated} = data;
    const match = assignments(rows.map(raw => ({raw})),roles.owner,user);
    return {
      fields, items:[...match.mine].map(r => r.raw), user,
      list:{endpoint:endpoint.display, formBase:endpoint.listPath ? endpoint.origin + endpoint.listPath + "/DispForm.aspx?ID=" : null},
      diagnostics:{expanded,contacts,loginNames,truncated:truncated || rows.length===max, recent,
        uncertain:match.uncertain, groups:match.groups, untyped:match.untyped},
    };
  }

  // Poll by request ID so a slow or paged query doesn't hold a screen RPC open.
  function workList(input) {
    const {listId,request} = input;
    const target = targetOf(input);
    const allowed = registry.lists.filter(l => l.id !== registry.current).slice(0,9);
    if (load.state==="running" || input.home !== parseEndpoint(cfgOf().itemsUrl).display || !allowed.some(l => l.id === listId)
        || !snapshot && load.state !== "failed") throw changed();
    let job = workLists.get(listId);
    if (!job || job.request !== request) {
      if (input.poll) throw changed();
      if (job?.state === "failed") fieldCache.delete(target.endpoint.display);
      job = {request,state:"running"};
      workLists.set(listId,job);
      const active = () => workLists.get(listId) === job;
      limited(() => readWork(input,target,active)).then(result => {
        if (active()) Object.assign(job,{state:"succeeded",result});
      },error => {
        if (active()) Object.assign(job,{state:"failed",code:error instanceof PluginPublicError ? error.code : "failed"});
      });
    }
    return {state:job.state, ...(job.result && {result:job.result}), ...(job.code && {code:job.code})};
  }

  async function workInfo(input, counts) {
    const {cfg,endpoint,source} = targetOf(input);
    if (!source?.items || endpoint.display !== input.endpoint) return {};
    const headers = await authHeaders(cfg, endpoint);
    if (!headers) return {};
    const stats = { requests: 0, ms: 0, timeout: 6000 };
    if (!counts) return { id:await currentUser(endpoint,headers,input.session) };
    const ids = new Set(source.items.map(r => r._id));
    const result = {};
    if (input.listId !== undefined) {
      // Include only already matched IDs, even when the assignee filter failed.
      const keys = [...ids];
      while (keys.length) {
        const filter = keys.splice(0,60).map(id => "Id eq " + id).join(" or ");
        const data = await sp(endpoint.itemsApi + "?$select=Id,OData__CommentCount&$filter=" + encodeURIComponent(filter),headers,stats);
        collect(data.value || []);
      }
      return {counts:result};
    }
    function collect(items) {
      for (const item of items) {
        const raw = item.OData__CommentCount;
        const n = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
        if (ids.has(item.Id) && Number.isSafeInteger(n) && n >= 0) result[item.Id] = n;
      }
    }
    let left = ids.size;
    let url = endpoint.itemsApi + "?$select=Id,OData__CommentCount&$orderby=Id desc&$top=" + left;
    while (left && url) {
      const data = await sp(url, headers, stats);
      if (!data?.value?.length) break;
      collect(data.value.slice(0,left));
      left = Math.max(0, left - data.value.length);
      url = nextPage(data, endpoint);
    }
    return { counts:result };
  }


  // Keep continuation URLs inside the Host. Only accept a cursor issued for this item.
  const commentPages = new Map();
  async function itemComments({ listId, endpoint: expected, id, cursor, text } = {}, write = false) {
    if (!Number.isSafeInteger(id) || id < 1) return { error: "invalid_id" };
    if (write && (typeof text !== "string" || !text.trim())) return { error: "empty" };
    const stats = { requests: 0, ms: 0, lastStatus: null, timeout: 6000 };
    let posting = false;
    try {
      const {cfg,endpoint,check} = targetOf({listId,endpoint:expected});
      if (endpoint.display !== expected) return { error: "changed" };
      const url = `${endpoint.itemsApi}(${id})/Comments`;
      const page = commentPages.get(cursor);
      if (!write && cursor != null && page?.item !== url) return { error: "invalid_page" };
      const headers = await writeAuth(cfg, endpoint);
      if (write) {
        const digest = await formDigest(endpoint, headers, stats);
        if (listId !== undefined) check();
        posting = true;
        const result = await sp(url, { ...headers, "Content-Type": "application/json;odata=nometadata",
          "X-RequestDigest": digest }, stats, { method: "POST", body: JSON.stringify({ text }) });
        return { comment: comment(result?.d ?? result, text) };
      }
      let data;
      try {
        data = await sp(page?.url || url + "?$expand=replies", headers, stats);
      } catch (err) {
        if (page || err?.httpStatus !== 400) throw err;
        data = await sp(url, headers, stats);
      }
      const body = data?.d ?? data;
      const comments = commentRows(body);
      if (!comments) return { error: "failed" };
      const next = nextPage({ "odata.nextLink": body["odata.nextLink"] || body["@odata.nextLink"] || body.__next },
        { ...endpoint, itemsApi: url });
      if (!next) return { comments };
      const token = randomUUID();
      if (commentPages.size >= 100) commentPages.delete(commentPages.keys().next().value);
      commentPages.set(token, { item: url, url: next });
      return { comments, cursor: token };
    } catch (err) {
      // Never relay SharePoint error bodies, JSON parse errors or submitted text.
      const status = stats.lastStatus;
      if (err?.code === "changed") return { error:"changed" };
      if (status === 403 || err?.code === "no_permission") return { error: "forbidden" };
      if (status === 404 || status === 405 || status === 501) return { error: "unavailable" };
      if (["auth_rejected", "auth_required", "login_required", "secret_origin"].includes(err?.code)) return { error: "auth" };
      if (posting && !(status >= 400 && status < 500 && status !== 408)) return { error: "uncertain" };
      if (err?.code === "invalid_page") return { error: "invalid_page" };
      if (!write && (status === 408 || err?.code === "timeout")) return { error: "timeout" };
      return { error: write ? "rejected" : "failed" };
    }
  }

  async function searchPeople(input = {}) {
    const query = String(input?.query || "").trim();
    if (query.length < 2) return { people: [] };
    const {cfg,endpoint} = targetOf(input);
    const headers = await writeAuth(cfg, endpoint);
    const stats = { requests: 0, ms: 0, lastStatus: null, timeout: 4000 };
    const requestDigest = await formDigest(endpoint, headers, stats);
    const data = await sp(`${endpoint.web}/_api/SP.UI.ApplicationPages.ClientPeoplePickerWebServiceInterface.clientPeoplePickerSearchUser`,
      { ...headers, "Content-Type": "application/json;odata=nometadata", "X-RequestDigest": requestDigest }, stats, {
        method: "POST",
        body: JSON.stringify({ queryParams: { AllowEmailAddresses: true, AllowMultipleEntities: false, AllUrlZones: false,
          MaximumEntitySuggestions: 8, PrincipalSource: 15, PrincipalType: 1, QueryString: query.slice(0, 100) } }),
      });
    let entries = [];
    try { entries = JSON.parse(data?.value || "[]"); } catch {}
    return { people: entries.filter(e => e?.Key).map(e => ({ key: e.Key, name: e.DisplayText || e.Key,
      email: e.EntityData?.Email || "", department: e.EntityData?.Department || "" })) };
  }

  function toPayload(fields, values) {
    const payload = {};
    const users = [];
    for (const [key, value] of Object.entries(values || {})) {
      const field = fields.find(f => f.key === key);
      if (!field) throw new PluginPublicError("unknown_field", `'${key}' 필드가 목록에 없습니다. items 결과의 fields[].key를 쓰세요.`);
      if (!field.editable) throw new PluginPublicError("read_only_field", `'${field.title}' 필드는 이 플러그인에서 고칠 수 없습니다.`);
      const empty = value === null || value === "";
      if (empty && field.required) throw new PluginPublicError("required_field", `'${field.title}'은(는) 비울 수 없습니다.`);
      if (field.type === "User") {
        if (empty) payload[`${key}Id`] = null;
        else if (Number.isInteger(value)) payload[`${key}Id`] = value;
        else if (typeof value === "string") users.push({ key, login: value });
        else throw new PluginPublicError("invalid_value", `'${field.title}'에는 사람 검색 결과의 key나 이메일을 넣으세요.`);
        continue;
      }
      if (empty) { payload[key] = null; continue; }
      if (field.type === "Choice") {
        if (typeof value !== "string" || (!field.fillIn && field.choices && !field.choices.includes(value))) {
          throw new PluginPublicError("invalid_choice", `'${field.title}'은(는) ${(field.choices || []).join(", ")} 중 하나여야 합니다.`);
        }
        payload[key] = value;
      } else if (field.type === "Number" || field.type === "Currency") {
        const number = typeof value === "number" ? value : Number(value);
        if (!Number.isFinite(number)) throw new PluginPublicError("invalid_value", `'${field.title}'에는 숫자를 넣으세요.`);
        payload[key] = number;
      } else if (field.type === "Boolean") {
        if (typeof value !== "boolean") throw new PluginPublicError("invalid_value", `'${field.title}'에는 true 또는 false를 넣으세요.`);
        payload[key] = value;
      } else if (field.type === "DateTime") {
        const date = new Date(value);
        if (typeof value !== "string" || Number.isNaN(date.getTime())) {
          throw new PluginPublicError("invalid_value", `'${field.title}'에는 ISO 날짜(예: 2026-12-31T00:00:00+09:00)를 넣으세요.`);
        }
        payload[key] = date.toISOString();
      } else if (field.type === "Note" && field.richText) {
        const escaped = String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        payload[key] = `<div>${escaped.split(/\r?\n/).join("<br>")}</div>`;
      } else {
        if (typeof value !== "string") throw new PluginPublicError("invalid_value", `'${field.title}'에는 글자를 넣으세요.`);
        if (field.type === "Text" && value.length > 255) throw new PluginPublicError("too_long", `'${field.title}'은(는) 255자까지 넣을 수 있습니다.`);
        payload[key] = value;
      }
    }
    return { payload, users };
  }

  async function runUpdate(job, input) {
    const {cfg,endpoint,source,check:checkTarget} = targetOf(input);
    const headers = await writeAuth(cfg, endpoint);
    const stats = { requests: 0, ms: 0, lastStatus: null, timeout: 6000 };
    const fields = source?.fields || await readFields(endpoint, headers, stats);
    const { payload, users } = toPayload(fields, input.values);
    const requestDigest = await formDigest(endpoint, headers, stats);
    const json = { ...headers, "Content-Type": "application/json;odata=nometadata", "X-RequestDigest": requestDigest };
    for (const user of users) {
      checkTarget();
      const ensured = await sp(`${endpoint.web}/_api/web/ensureuser`, json, stats,
        { method: "POST", body: JSON.stringify({ logonName: user.login }) });
      if (!Number.isInteger(ensured?.Id)) throw new PluginPublicError("unknown_user", "할당할 사람을 SharePoint에서 찾지 못했습니다.");
      payload[`${user.key}Id`] = ensured.Id;
    }
    checkTarget();
    job.message = "SharePoint에 저장 중";
    await sp(`${endpoint.listApi}/items(${input.id})`, { ...json, "X-HTTP-Method": "MERGE", "IF-MATCH": input.etag }, stats,
      { method: "POST", body: JSON.stringify(payload) });
    job.saved = true;
    const expanded = source?.diagnostics?.expanded !== false;
    const item = await sp(`${endpoint.listApi}/items(${input.id})?${itemQuery(fields, expanded, true, source?.diagnostics)}`,
      { ...headers, Accept: "application/json;odata=minimalmetadata" }, stats);
    const row = toRow(item, fields, expanded);
    const current = workLists.get(input.listId);
    if (current?.result === source && source?.items) {
      current.result = {...source,items:source.items.map(r => r._id === row._id ? row : r)};
    }
    if (snapshot?.list.endpoint === endpoint.display) snapshot = { ...snapshot, items: snapshot.items.map(r => (r._id === row._id ? row : r)) };
    return row;
  }

  function startUpdate(input = {}) {
    if (!Number.isInteger(input?.id) || input.id < 1) throw new PluginPublicError("invalid_id", "id에는 items 결과의 이슈 ID(정수)를 넣으세요.");
    if (typeof input?.etag !== "string" || !input.etag.trim() || input.etag.trim() === "*") throw new PluginPublicError("missing_etag", "etag에는 items 결과의 _etag 값을 넣으세요. 다른 곳의 변경을 덮어쓰지 않기 위해 필요합니다.");
    if (!input.values || typeof input.values !== "object" || !Object.keys(input.values).length) {
      throw new PluginPublicError("no_changes", "values에 바꿀 필드를 하나 이상 넣으세요.");
    }
    for (const [id, job] of updates) if (job.state !== "running" && Date.now() - job.at > 600000) updates.delete(id);
    const target = input.listId === undefined ? cfgOf().itemsUrl : targetOf(input).cfg.itemsUrl;
    if ([...updates.values()].some(job => job.state === "running" && job.target === target && job.itemId === input.id)) {
      throw new PluginPublicError("busy", "이 이슈를 저장하는 중입니다. 끝난 뒤 다시 시도하세요.");
    }
    const id = input.listId ? randomUUID() : `u${Date.now().toString(36)}${++updateSeq}`;
    const job = { id, target, itemId: input.id, state: "running", message: "저장 준비 중", at: Date.now(), saved: false };
    updates.set(id, job);
    runUpdate(job, input).then(row => {
      Object.assign(job, { state: "succeeded", message: `#${input.id} 이슈를 저장했습니다.`, result: { item: row } });
    }).catch(error => {
      const message = error instanceof PluginPublicError ? error.message : "알 수 없는 오류로 저장하지 못했습니다.";
      Object.assign(job, job.saved
        ? { state: "succeeded", message: `#${input.id} 이슈를 저장했지만 다시 읽지 못했습니다. 새로 고침하세요.`, result: { item: null } }
        : { state: "failed", message, code: error?.code || "failed" });
    });
    return { id, state: "queued", message: "저장을 시작했습니다." };
  }

  function updateStatus(input = {}) {
    const job = updates.get(String(input?.id || ""));
    if (!job) return { id: String(input?.id || ""), state: "not_found", message: "저장 기록이 없습니다. 목록을 새로 고쳐 실제 값을 확인하세요." };
    const out = { id: job.id, state: job.state, message: job.message };
    if (job.code) out.code = job.code;
    if (job.result) out.result = job.result;
    return out;
  }

  // List registry and discovery
  function resetData() {
    clearWork();
    snapshot = null;
    load = { state: "idle", message: "", startedAt: null, run: load.run + 1 };
  }

  // Background jobs for column creation and bulk item creation.
  const jobs = new Map();
  let jobSeq = 0;

  function startJob(kind, work) {
    for (const [id, j] of jobs) if (j.state !== "running" && Date.now() - j.at > 1800000) jobs.delete(id);
    if ([...jobs.values()].some(j => j.state === "running")) {
      throw new PluginPublicError("busy", "다른 작업이 진행 중입니다. job-status로 끝났는지 확인한 뒤 다시 시도하세요.");
    }
    const id = `${kind}-${Date.now().toString(36)}${++jobSeq}`;
    const entry = { id, state: "running", message: "시작했습니다.", at: Date.now(), result: null };
    jobs.set(id, entry);
    work(entry).then(result => {
      Object.assign(entry, { state: "succeeded", result, message: result?.message || "완료했습니다." });
    }).catch(error => {
      Object.assign(entry, { state: "failed", code: error?.code || "failed",
        message: error instanceof PluginPublicError ? error.message : "알 수 없는 오류로 작업을 끝내지 못했습니다." });
    });
    return { id, state: "queued", message: "작업을 시작했습니다." };
  }

  function jobStatus(input = {}) {
    const entry = jobs.get(String(input?.id || ""));
    if (!entry) return { id: String(input?.id || ""), state: "not_found", message: "작업 기록이 없습니다. 목록을 다시 읽어 실제 상태를 확인하세요." };
    const out = { id: entry.id, state: entry.state, message: entry.message };
    if (entry.code) out.code = entry.code;
    if (entry.result) out.result = entry.result;
    return out;
  }

  const FIELD_TYPES = new Set(["Text", "Note", "Choice", "DateOnly", "DateTime", "Number", "Boolean"]);
  const xml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function fieldXml(spec) {
    const name = String(spec?.name || "");
    if (!/^[A-Za-z][A-Za-z0-9]{1,30}$/.test(name)) throw new PluginPublicError("invalid_field", "name은 영문자로 시작하는 2~31자 영문·숫자여야 합니다.");
    if (!FIELD_TYPES.has(spec?.type)) throw new PluginPublicError("invalid_field", `type은 ${[...FIELD_TYPES].join(", ")} 중 하나여야 합니다.`);
    const title = String(spec?.title || name).slice(0, 255);
    const base = `DisplayName="${xml(title)}" Name="${name}" StaticName="${name}"`;
    switch (spec.type) {
      case "Text": return `<Field Type="Text" ${base} MaxLength="255" />`;
      case "Note": return `<Field Type="Note" ${base} NumLines="6" RichText="FALSE" />`;
      case "Number": return `<Field Type="Number" ${base} />`;
      case "Boolean": return `<Field Type="Boolean" ${base}><Default>0</Default></Field>`;
      case "DateOnly": return `<Field Type="DateTime" ${base} Format="DateOnly" />`;
      case "DateTime": return `<Field Type="DateTime" ${base} Format="DateTime" />`;
      case "Choice": {
        const choices = (Array.isArray(spec.choices) ? spec.choices : []).map(c => `<CHOICE>${xml(c)}</CHOICE>`).join("");
        return `<Field Type="Choice" ${base} FillInChoice="TRUE"><CHOICES>${choices}</CHOICES></Field>`;
      }
    }
  }

  function startEnsureFields(input = {}) {
    const specs = Array.isArray(input?.fields) ? input.fields : [];
    if (!specs.length || specs.length > 30) throw new PluginPublicError("invalid_fields", "fields에 만들 열을 1~30개 넣으세요.");
    const schemas = specs.map(spec => ({ name: spec.name, xml: fieldXml(spec) }));
    return startJob("fields", async entry => {
      const cfg = cfgOf();
      const endpoint = parseEndpoint(cfg.itemsUrl);
      const headers = await ensureAuth(cfg, endpoint);
      const stats = { requests: 0, ms: 0, lastStatus: null };
      const existing = await sp(`${endpoint.listApi}/fields?$select=InternalName`, headers, stats);
      const names = new Set((existing.value || []).map(f => f.InternalName));
      const created = [];
      const skipped = [];
      for (const schema of schemas) {
        if (names.has(schema.name)) { skipped.push(schema.name); continue; }
        entry.message = `열 만드는 중: ${schema.name}`;
        const requestDigest = await formDigest(endpoint, headers, stats);
        await sp(`${endpoint.listApi}/fields/CreateFieldAsXml`,
          { ...headers, "Content-Type": "application/json;odata=nometadata", "X-RequestDigest": requestDigest }, stats,
          { method: "POST", body: JSON.stringify({ parameters: { SchemaXml: schema.xml, Options: 24 } }) });
        created.push(schema.name);
      }
      resetData();
      return { created, skipped, message: `열 ${created.length}개를 만들었습니다${skipped.length ? `(이미 있음 ${skipped.length}개)` : ""}.` };
    });
  }

  function startCreateItems(input = {}) {
    const list = Array.isArray(input?.items) ? input.items : [];
    if (!list.length || list.length > 1000) throw new PluginPublicError("invalid_items", "items에 만들 항목을 1~1000개 넣으세요. 각 항목은 {values:{필드key: 값}} 형식입니다.");
    const uniqueKey = input?.uniqueKey ? String(input.uniqueKey) : null;
    return startJob("items", async entry => {
      const cfg = cfgOf();
      const endpoint = parseEndpoint(cfg.itemsUrl);
      const headers = await ensureAuth(cfg, endpoint);
      const stats = { requests: 0, ms: 0, lastStatus: null };
      const fields = await readFields(endpoint, headers, stats);
      const seen = new Set();
      if (uniqueKey) {
        if (!fields.some(f => f.key === uniqueKey)) throw new PluginPublicError("unknown_field", `uniqueKey '${uniqueKey}' 필드가 목록에 없습니다.`);
        let next = `${endpoint.itemsApi}?$select=${uniqueKey}&$top=5000`;
        while (next) {
          const data = await sp(next, headers, stats);
          for (const item of data.value || []) if (item[uniqueKey]) seen.add(String(item[uniqueKey]));
          next = nextPage(data, endpoint);
        }
      }
      // Validate everything before the first write so a bad row does not leave a half-done import.
      const payloads = list.map((item, index) => {
        try { return toPayload(fields, item?.values); } catch (error) {
          throw new PluginPublicError(error?.code || "invalid_value", `${index + 1}번째 항목: ${error.message}`);
        }
      });
      let created = 0;
      let skipped = 0;
      const failed = [];
      for (let i = 0; i < payloads.length; i++) {
        const { payload, users } = payloads[i];
        const key = uniqueKey ? list[i].values?.[uniqueKey] : null;
        if (key && seen.has(String(key))) { skipped++; continue; }
        entry.message = `항목 만드는 중 ${i + 1}/${payloads.length}`;
        try {
          const requestDigest = await formDigest(endpoint, headers, stats);
          const json = { ...headers, "Content-Type": "application/json;odata=nometadata", "X-RequestDigest": requestDigest };
          for (const user of users) {
            const ensured = await sp(`${endpoint.web}/_api/web/ensureuser`, json, stats, { method: "POST", body: JSON.stringify({ logonName: user.login }) });
            payload[`${user.key}Id`] = ensured?.Id ?? null;
          }
          await sp(`${endpoint.itemsApi}`, json, stats, { method: "POST", body: JSON.stringify(payload) });
          created++;
          if (key) seen.add(String(key));
        } catch (error) {
          failed.push({ index: i, message: error instanceof PluginPublicError ? error.message : "알 수 없는 오류" });
          if (error?.code === "auth_rejected" || failed.length >= 10) break;
        }
      }
      resetData();
      return { created, skipped, failed, message: `${created}건 만듦${skipped ? `, 중복 ${skipped}건 건너뜀` : ""}${failed.length ? `, 실패 ${failed.length}건` : ""}.` };
    });
  }

  async function addList(input = {}) {
    const itemsUrl = normalizeListUrl(input?.url, input?.webUrl);
    parseEndpoint(itemsUrl);
    const id = listId(itemsUrl);
    const existing = registry.lists.find(l => l.id === id);
    const title = String(input?.title || "").trim().slice(0, 120);
    if (existing) {
      if (title) existing.title = title;
    } else {
      registry.lists.push({ id, itemsUrl, title: title || itemsUrl.match(/GetList\('[^']*\/([^/']+)'\)/i)?.[1] || "목록",
        site: String(input?.site || "").trim().slice(0, 120) || siteLabel(itemsUrl), pageUrl: pageAddress(input?.pageUrl, itemsUrl) });
    }
    if (!registry.current || input?.select) {
      if (registry.current !== id) resetData();
      registry.current = id;
    }
    await persist();
    return { ...registryView(), added: id };
  }

  async function removeList(input = {}) {
    const id = String(input?.id || "");
    const entry = registry.lists.find(l => l.id === id);
    if (!entry) throw new PluginPublicError("unknown_list", "등록되지 않은 목록입니다. lists 결과의 id를 쓰세요.");
    workLists.delete(id);
    fieldCache.delete(entry.itemsUrl);
    registry.lists = registry.lists.filter(l => l.id !== id);
    if (registry.current === id) {
      registry.current = registry.lists[0]?.id || null;
      resetData();
    }
    if (!registry.lists.length) {
      discovery = { state: "idle", message: "", lists: [], total: 0, at: null, run: discovery.run + 1 };
    }
    await persist();
    return registryView();
  }

  async function selectList(input = {}) {
    const id = String(input?.id || "");
    if (!registry.lists.some(l => l.id === id)) throw new PluginPublicError("unknown_list", "등록되지 않은 목록입니다. lists 결과의 id를 쓰세요.");
    if (registry.current !== id) {
      registry.current = id;
      resetData();
      await persist();
    }
    return registryView();
  }

  let discovery = { state: "idle", message: "", lists: [], total: 0, at: null, run: 0 };

  function discoveryView() {
    const known = new Set(registry.lists.map(l => l.id));
    return { state: discovery.state, message: discovery.message, total: discovery.total, at: discovery.at, source: discovery.source || null,
      lists: discovery.lists.map(l => ({ ...l, added: known.has(l.id) })) };
  }

  async function ensureAuth(cfg, endpoint) {
    const headers = await authHeaders(cfg, endpoint);
    if (headers) return headers;
    if (cfg.authMode !== "browser") throw authMissing(cfg);
    if (browserJob) throw new PluginPublicError("busy", "다른 로그인이 진행 중입니다. 잠시 뒤 다시 시도하세요.");
    return { Cookie: await browserSignIn(endpoint, false).catch(error => {
      if (["no_permission", "edge_missing", "edge_failed", "edge_busy"].includes(error?.code)) throw error;
      throw new PluginPublicError("login_required", "Windows 계정 자동 로그인에 실패했습니다. ‘SharePoint 로그인’을 누르세요.");
    }) };
  }

  async function runSiteLists(cfg, site) {
    const endpoint = { origin: site.origin, listPath: site.web || null, listApi: `${site.origin}${site.web}/_api/web`, display: site.origin + site.web };
    const headers = await ensureAuth(cfg, endpoint);
    const stats = { requests: 0, ms: 0, lastStatus: null };
    const web = await sp(`${endpoint.listApi}?$select=Title`, headers, stats);
    const data = await sp(`${endpoint.listApi}/lists?$filter=Hidden eq false and BaseType eq 0&$select=Title,LastItemModifiedDate,ItemCount,RootFolder/ServerRelativeUrl&$expand=RootFolder&$top=500`, headers, stats);
    const lists = [];
    for (const l of data.value || []) {
      const folder = l.RootFolder?.ServerRelativeUrl;
      if (!folder || HIDDEN_LISTS.test(l.Title || "")) continue;
      let itemsUrl;
      try { itemsUrl = normalizeListUrl(site.origin + encodeURI(folder), endpoint.display); } catch { continue; }
      lists.push({ id: listId(itemsUrl), itemsUrl, pageUrl: site.origin + folder, title: l.Title || "(제목 없음)",
        site: web?.Title || siteLabel(itemsUrl), modified: l.LastItemModifiedDate || null, count: l.ItemCount ?? null });
    }
    lists.sort((a, b) => String(b.modified || "").localeCompare(String(a.modified || "")));
    return { lists, total: lists.length, source: "site" };
  }

  async function runDiscovery(cfg, root) {
    if (root.site) return runSiteLists(cfg, root.site);
    const headers = await ensureAuth(cfg, root);
    const query = `(${LIST_CLASSES.map(c => `contentclass:${c}`).join(" OR ")})`;
    const found = new Map();
    let total = 0;
    for (let start = 0; start < 2000; start += 500) {
      const url = `${root.searchBase}/_api/search/query?querytext=${encodeURIComponent(`'${query}'`)}` +
        `&selectproperties=${encodeURIComponent("'Title,Path,SiteTitle,SPWebUrl,LastModifiedTime'")}` +
        `&rowlimit=500&startrow=${start}&trimduplicates=false`;
      let data;
      try {
        data = await sp(url, headers, { requests: 0, ms: 0, lastStatus: null });
      } catch (error) {
        if (error?.code === "timeout" || error?.code === "network") throw error;
        throw new PluginPublicError("search_failed", `SharePoint 검색을 쓸 수 없습니다(${error.message}). 목록이 있는 사이트 주소를 ‘주소로 추가’에 붙여 넣으면 그 사이트의 목록을 보여 드립니다.`);
      }
      const rows = searchRows(data);
      total = Number(data?.PrimaryQueryResult?.RelevantResults?.TotalRows) || rows.length;
      for (const row of rows) {
        if (!row.Path) continue;
        let itemsUrl;
        try { itemsUrl = normalizeListUrl(row.Path, row.SPWebUrl || undefined); } catch { continue; }
        const id = listId(itemsUrl);
        if (found.has(id)) continue;
        const rawTitle = String(row.Title || "");
        const prefix = row.SiteTitle ? `${row.SiteTitle} - ` : "";
        const title = (prefix && rawTitle.startsWith(prefix) ? rawTitle.slice(prefix.length) : rawTitle).trim() || "(제목 없음)";
        if (HIDDEN_LISTS.test(title)) continue;
        found.set(id, { id, itemsUrl, pageUrl: pageAddress(row.Path, itemsUrl), title,
          site: row.SiteTitle || siteLabel(itemsUrl), modified: row.LastModifiedTime || null });
      }
      if (rows.length < 500 || start + 500 >= total) break;
    }
    return { lists: [...found.values()].sort((a, b) => String(b.modified || "").localeCompare(String(a.modified || ""))), total, source: "search" };
  }

  function startDiscovery(input = {}) {
    if (discovery.state === "running") return discoveryView();
    const address = input?.siteUrl ? siteWeb(input.siteUrl) : null;
    const site = input.searchAll ? null : address;
    const cfg = cfgOf();
    const active = address ? { origin: address.origin, listPath: address.web,
      web: address.origin + address.web, listApi: address.origin + address.web + "/_api/web" } : parseEndpoint(cfg.itemsUrl);
    const source = site ? "site" : "search";
    if (!input?.refresh && discovery.state === "succeeded" && discovery.source === source && discovery.web === active.web) return discoveryView();
    const root = site ? { site } : { ...active, searchBase: active.web };
    const run = discovery.run + 1;
    discovery = { state: "running", lists: [], total: 0, at: null, web: active.web,
      message: site ? "사이트의 목록을 읽는 중" : "접근 가능한 목록을 찾는 중", run };
    runDiscovery(cfg, root).then(result => {
      if (discovery.run !== run) return;
      discovery = { ...discovery, state: "succeeded", lists: result.lists, total: result.total, at: new Date().toISOString(), source: result.source,
        message: result.source === "site" ? `${result.lists[0]?.site || "사이트"}에서 목록 ${result.lists.length}개를 찾았습니다.` : `목록 ${result.lists.length}개를 찾았습니다.` };
    }).catch(error => {
      if (discovery.run !== run) return;
      discovery = { ...discovery, state: "failed",
        message: error instanceof PluginPublicError ? error.message : "목록을 찾지 못했습니다." };
    });
    return discoveryView();
  }

  return {
    operations: {
      connection: async () => {
        await ready();
        const result = await probe();
        return { ok: result.ok, message: result.message.slice(0, 300) };
      },
      probe: async () => { await ready(); return probe(); },
      items: async input => {
        await ready();
        if (!snapshot && load.state === "idle") return refresh(input);
        return loadView();
      },
      refresh: async input => { await ready(); return refresh(input); },
      "current-user": async input => { await ready(); return limited(() => workInfo(input, false)).catch(() => ({})); },
      "screen-list": async ({session,refresh:force}) => {
        await ready();
        if (force || !snapshot && load.state === "idle") return refresh({},session,force);
        return loadView();
      },
      "work-list": async input => { await ready(); return workList(input); },
      "work-update": async input => { await ready(); if (!input?.listId) throw changed(); return startUpdate(input); },
      "work-people": async input => { await ready(); if (!input?.listId) throw changed(); return searchPeople(input); },
      "comment-counts": async input => { await ready(); return limited(() => workInfo(input, true)).catch(() => ({})); },
      comments: async input => { await ready(); return itemComments(input); },
      "add-comment": async input => { await ready(); return itemComments(input, true); },
      "update-item": async input => { await ready(); return startUpdate({...input,listId:undefined}); },
      "update-status": input => updateStatus(input),
      "search-people": async input => { await ready(); return searchPeople({query:input?.query}); },
      lists: async () => { await ready(); return registryView(); },
      "add-list": async input => { await ready(); return addList(input); },
      "remove-list": async input => { await ready(); return removeList(input); },
      "select-list": async input => { await ready(); return selectList(input); },
      "discover-lists": async input => { await ready(); return startDiscovery(input); },
      "discover-state": async () => { await ready(); return discoveryView(); },
      "ensure-fields": async input => { await ready(); return startEnsureFields(input); },
      "create-items": async input => { await ready(); return startCreateItems(input); },
      "job-status": input => jobStatus(input),
      config: async () => {
        await ready();
        const cfg = cfgOf();
        let endpoint = null;
        try { endpoint = parseEndpoint(cfg.itemsUrl).display; } catch {}
        return { authMode: cfg.authMode, endpoint, hasSettingsUrl: Boolean(settingsOf(context).itemsUrl), hasCookie: Boolean(await readSecret(context, "cookie")),
          hasToken: Boolean(await readSecret(context, "token")), clientIdSet: GUID.test(cfg.clientId),
          maxItems: cfg.maxItems, oauth: oauthView(), browser: browserView(), registry: registryView() };
      },
      "browser-login": async () => { await ready(); return startVisibleSignIn(); },
      "browser-state": () => browserView(),
      "browser-signout": async () => {
        const job = browserJob;
        browserJob = null;
        stopBrowser(job);
        browser = { state: "idle", message: "", cookies: {}, signedInAt: null, visible: false };
        digest = { value: null, expiresAt: 0, cookie: null };
        resetData();
        fieldCache.clear();
        await sleep(job ? 2500 : 0);
        await rm(profileDir(), { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }).catch(() => {});
        return browserView();
      },
      signin: async () => { await ready(); return startSignIn(); },
      "oauth-state": () => oauthView(),
      signout: () => {
        resetData();
        fieldCache.clear();
        stopJob();
        oauth = { ...EMPTY_OAUTH };
        digest = { value: null, expiresAt: 0, cookie: null };
        return oauthView();
      },
    },
    status: () => ({ available: true, message: "준비됨" }),
    dispose() {
      clearWork();
      fieldCache.clear();
      stopJob();
      stopBrowser(browserJob);
      browserJob = null;
      browser = { state: "idle", message: "", cookies: {}, signedInAt: null, visible: false };
      oauth = { ...EMPTY_OAUTH };
      load = { ...load, run: load.run + 1 };
      snapshot = null;
    },
  };
}
