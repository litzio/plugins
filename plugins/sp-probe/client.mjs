import { PluginPublicError } from "@litzio/plugin-sdk";
import { sameTenant } from "./tenant.mjs";
export { sameTenant };

const TIMEOUT = 20_000;
const JSON_TYPE = "application/json;odata=nometadata";

/** 주소창이나 공유 링크에서 복사한 주소를 사이트 주소로 줄인다. */
export function webOf(raw) {
  let url;
  try { url = new URL(String(raw ?? "").trim()); } catch { throw new PluginPublicError("url", "https://로 시작하는 SharePoint 주소를 넣으세요."); }
  if (url.protocol !== "https:" || !/\.sharepoint\.com$/i.test(url.hostname)) throw new PluginPublicError("url", "https://<회사>.sharepoint.com 주소만 쓸 수 있습니다.");
  const path = decodeURIComponent(url.pathname)
    .replace(/^\/:\w:\/r(?=\/)/, "").replace(/^\/:\w:\/s\//, "/sites/").replace(/^\/:\w:\/t\//, "/teams/").replace(/^\/:\w:\/g(?=\/)/, "");
  const site = path.match(/^\/(sites|teams|personal)\/[^/]+/i)?.[0] ?? "";
  return url.origin + encodeURI(site);
}

export function targets({ myUrl, siteUrl }) {
  const my = webOf(myUrl);
  if (!/\/personal\/[^/]+$/i.test(my)) throw new PluginPublicError("url", "내 OneDrive 주소에는 /personal/<계정>이 들어 있어야 합니다. 브라우저에서 OneDrive를 열고 주소를 복사하세요.");
  const site = String(siteUrl ?? "").trim() ? webOf(siteUrl) : null;
  if (site && !sameTenant(my, site)) throw new PluginPublicError("url", "OneDrive와 같은 회사의 사이트 주소를 넣으세요.");
  return { my, site };
}

/** state: denied 권한 없음, missing 없음, login 로그인 필요, failed 그 밖의 실패 */
export class ProbeError extends Error {
  constructor(state, message, http = null, code = null) { super(message); Object.assign(this, { state, http, code }); }
}

const isLogin = (status, location) => status >= 300 && status < 400 && /login\.microsoftonline|\/_layouts\/15\/Authenticate|\/_forms\/|AccessDenied|\/_login\//i.test(location ?? "");

async function failure(response) {
  const { status } = response;
  const body = await response.json().catch(() => null);
  const error = body?.["odata.error"] ?? body?.error;
  const text = (typeof error?.message === "string" ? error.message : error?.message?.value) ?? "";
  const code = error?.code ? String(error.code).slice(0, 120) : null;
  const detail = text ? `: ${text.slice(0, 300)}` : "";
  if (status === 401) return new ProbeError("login", `로그인이 거부되었습니다${detail}`, status, code);
  if (status === 403) return new ProbeError("denied", `권한이 없습니다${detail}`, status, code);
  if (status === 404 || (status === 400 && /ResourceNotFoundException|InvalidClientQueryException|Cannot find resource/i.test(code + text)))
    return new ProbeError("missing", `대상이나 기능을 찾지 못했습니다${detail}`, status, code);
  return new ProbeError("failed", `요청이 실패했습니다(HTTP ${status})${detail}`, status, code);
}

export function createClient(login) {
  const cookies = new Map(), digests = new Map(), pending = new Map(), refused = new Map();

  function cookie(web) {
    const origin = new URL(web).origin;
    if (cookies.has(origin)) return cookies.get(origin);
    if (refused.has(origin)) throw new ProbeError("login", refused.get(origin));
    if (!pending.has(origin)) pending.set(origin, login.signIn(web).then(value => { cookies.set(origin, value); return value; }, error => {
      const message = error instanceof PluginPublicError ? error.message : "로그인하지 못했습니다.";
      refused.set(origin, message);
      throw new ProbeError("login", message);
    }).finally(() => pending.delete(origin)));
    return pending.get(origin);
  }

  async function send(url, { method = "GET", headers = {}, body, plain } = {}) {
    const timeout = method === "POST" ? 60_000 : TIMEOUT;
    try { return await fetch(url, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(timeout) }); }
    catch (error) {
      const failure = new ProbeError("failed", error?.name === "TimeoutError" ? `${timeout / 1000}초 안에 응답이 없습니다.` : "연결하지 못했습니다. 네트워크와 프록시를 확인하세요.");
      failure.uncertain = method === "POST" && !plain;
      throw failure;
    }
  }

  async function digest(web) {
    const kept = digests.get(web);
    if (kept && Date.now() < kept.until) return kept.value;
    const { data } = await request(web, "_api/contextinfo", { method: "POST", plain: true });
    digests.set(web, { value: data.FormDigestValue, until: Date.now() + (Number(data.FormDigestTimeoutSeconds || 1800) - 120) * 1000 });
    return data.FormDigestValue;
  }

  /** json: 보낼 객체, bytes: 보낼 원문, binary: 응답을 바이트로 받기, redirect: 302를 따라가 받기, plain: 쓰기 확인 값 없이 POST */
  async function request(web, path, { method = "GET", json, bytes, type, headers = {}, binary, redirect, plain, accept = JSON_TYPE } = {}) {
    const url = /^https:/.test(path) ? path : `${web}/${path.replace(/^\//, "")}`;
    for (let again = false; ; again = true) {
      const auth = await cookie(web);
      const response = await send(url, { method, plain, body: bytes ?? (json ? JSON.stringify(json) : undefined), headers: {
        Accept: accept, Cookie: auth, ...(json ? { "Content-Type": JSON_TYPE } : type ? { "Content-Type": type } : {}),
        ...(method !== "GET" && !plain ? { "X-RequestDigest": await digest(web) } : {}), ...headers } });
      const location = response.headers.get("location"), http = response.status;
      if (http === 401 || isLogin(http, location)) {
        // 보관한 쿠키가 만료됐을 수 있어 한 번만 다시 로그인한다.
        if (!again) {
          const origin = new URL(web).origin;
          if (cookies.get(origin) === auth) cookies.delete(origin);
          digests.delete(web);
          continue;
        }
        throw http === 401 ? await failure(response) : new ProbeError("login", "SharePoint가 로그인 페이지로 돌려보냈습니다.", http);
      }
      if (http >= 300 && http < 400) {
        if (!redirect || !location) throw new ProbeError("failed", `다른 주소로 돌려보냈습니다(HTTP ${http}).`, http);
        // 미리 인증된 주소이므로 쿠키를 보내지 않는다.
        const next = await fetch(new URL(location, url), { signal: AbortSignal.timeout(TIMEOUT) }).catch(() => { throw new ProbeError("failed", "변환된 파일을 내려받지 못했습니다.", http); });
        if (!next.ok) throw new ProbeError("failed", `변환된 파일을 내려받지 못했습니다(HTTP ${next.status}).`, next.status);
        return { http: next.status, bytes: Buffer.from(await next.arrayBuffer()) };
      }
      if (!response.ok) {
        const error = await failure(response);
        error.uncertain = method === "POST" && !plain && http >= 500;
        throw error;
      }
      if (binary || redirect) return { http, bytes: Buffer.from(await response.arrayBuffer()) };
      const text = await response.text();
      if (!text) return { http, data: null };
      if (/json/.test(response.headers.get("content-type") ?? "")) return { http, data: JSON.parse(text) };
      return { http, data: null, text };
    }
  }

  return {
    request,
    async signIn(web) {
      const value = await login.signIn(web, true), { origin } = new URL(web);
      cookies.set(origin, value);
      refused.delete(origin);
    },
    retry() { refused.clear(); },
    signedIn: web => cookies.has(new URL(web).origin),
    clear() { cookies.clear(); digests.clear(); refused.clear(); },
  };
}

export async function verify(web, value) {
  try {
    const response = await fetch(`${web}/_api/web?$select=Title`, { headers: { Accept: JSON_TYPE, Cookie: value }, redirect: "manual", signal: AbortSignal.timeout(5000) });
    return response.ok && !/json/.test(response.headers.get("content-type") ?? "") ? 0 : response.status;
  } catch { return 0; }
}
