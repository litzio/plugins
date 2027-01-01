export type JiraField = "summary" | "status" | "priority" | "updated" | "project" |
  "issuetype" | "assignee" | "reporter" | "resolution" | "created" | "resolutiondate" |
  "duedate" | "description" | "labels" | "parent" | "subtasks" | "issuelinks" | "attachment";
type Method = "GET" | "POST";
type Metrics = { operation: string; status: number; bytes: number; elapsedMs: number };
type Connector = {
  fetch(id: "jira", path: string, init: {
    method: Method; body?: string; timeoutMs: number; headers: Record<string, string>;
  }): Promise<{ ok: boolean; status: number; headers: Record<string, string>; body: string }>;
};
type CacheItem = { expires: number; value: unknown };

export class JiraError extends Error {
  readonly status: number;
  readonly retryAfter?: number;

  constructor(status: number, reason: string, retryAfter?: number) {
    super(reason);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const MAX_BODY = 2 * 1024 * 1024;
const MAX_ACTIVE = 3;
const MAX_CACHE = 16;
const MAX_QUEUE = 24;
// One answer may take 8 seconds. Litzio ends an operation call after 10 seconds with its own wording, so waiting
// for a slot, the request and a quick retry together stop at 9: the person then reads, in their language, that
// Jira was slow and not that it could not be reached.
const REQUEST_TIMEOUT = 8000;
const TOTAL_TIMEOUT = 9000;
const MAX_REASON = 180;
const messages: Readonly<Record<number, string>> = {
  400: "Check the search expression.",
  401: "Reconnect Jira in Settings → Account connections.",
  403: "The current account lacks permission.",
  404: "The Jira resource is unavailable.",
  429: "Jira is limiting requests. Try again later.",
};

function retryDelay(value: string | null, now: number): number {
  if (!value) return 0;
  const seconds = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

function readPayload({ status, body }: { status: number; body: string }) {
  const bytes = Buffer.byteLength(body);
  if (bytes > MAX_BODY) throw new JiraError(status, "The Jira response exceeded the size limit.");
  try {
    return { data: JSON.parse(body), bytes };
  } catch {
    throw new JiraError(status, "The Jira response was not JSON.");
  }
}

// Jira explains a rejected JQL in errorMessages. Only its first line is shown, without control characters.
function searchReason(body: string): string | null {
  if (body.length > 64 * 1024) return null;
  try {
    const reasons = JSON.parse(body)?.errorMessages;
    const first = Array.isArray(reasons) ? reasons[0] : null;
    if (typeof first !== "string") return null;
    const line = first.split(/[\r\n]+/).map(part => part.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim())
      .find(Boolean);
    if (!line) return null;
    return line.length > MAX_REASON ? line.slice(0, MAX_REASON - 1) + "…" : line;
  } catch {
    return null;
  }
}

function timeout() {
  return new DOMException("The Jira request timed out.", "TimeoutError");
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export class JiraClient {
  readonly #connections: Connector;
  readonly #observe: (metric: Metrics) => void;
  readonly #lifetime = new AbortController();
  readonly #cache = new Map<string, CacheItem>();
  readonly #receivedAt = new WeakMap<object, string>();
  readonly #active = new Map<string, { promise: Promise<unknown>; controller: AbortController; subscribers: number }>();
  readonly #queue: Array<() => void> = [];
  #slots = 0;
  #cooldown = 0;
  #authGeneration = 0;

  constructor(connections: Connector, observe: (metric: Metrics) => void = () => {}) {
    this.#connections = connections;
    this.#observe = observe;
  }

  dispose() {
    this.#lifetime.abort();
    this.#cache.clear();
  }

  retrievedAt(value: object) {
    return this.#receivedAt.get(value);
  }

  myself(signal?: AbortSignal, refresh = false) {
    return this.#request("identity", "myself", undefined, 60_000, signal, refresh);
  }

  userPicker(query: string, signal?: AbortSignal) {
    const term = query.trim();
    if (Array.from(term).length < 2) return Promise.resolve({ users: [] });
    if (term.length > 100) throw new JiraError(400, "The user search term is too long.");
    const params = new URLSearchParams({ query: term, maxResults: "15", showAvatar: "false" });
    return this.#request("user-picker", "user/picker?" + params, undefined, 300_000, signal);
  }

  projectPicker(query: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ query: query.trim(), maxResults: "15" });
    return this.#request("project-picker", "projects/picker?" + params, undefined, 1_800_000, signal);
  }

  projects(signal?: AbortSignal) {
    return this.#request("projects", "project", undefined, 1_800_000, signal);
  }

  lookup(field: "status" | "priority" | "issuetype" | "labels", query: string, signal?: AbortSignal) {
    const route = field === "labels" ? "jql/autocompletedata/suggestions?" +
      new URLSearchParams({ fieldName: field, fieldValue: query }) : field;
    return this.#request("filter-metadata", route, undefined, 1_800_000, signal);
  }

  search(input: { jql: string; fields: readonly JiraField[]; startAt?: number; maxResults?: number; refresh?: boolean }, signal?: AbortSignal) {
    const { jql, fields, startAt = 0, maxResults = 50, refresh } = input;
    if (!jql.trim() || jql.length > 8192 || !Number.isSafeInteger(startAt) || startAt < 0 ||
        !Number.isInteger(maxResults) || maxResults < 1 || maxResults > 50 || !fields.length) {
      throw new JiraError(400, "Check the Jira search range.");
    }
    const projected = [...new Set(fields)];
    const params = new URLSearchParams({ jql, fields: projected.join(","), startAt: String(startAt), maxResults: String(maxResults) });
    if (params.toString().length < 1600) {
      return this.#request("search", "search?" + params, undefined, 60_000, signal, refresh);
    }
    return this.#request("search", "search", { jql, fields: projected, startAt, maxResults }, 60_000, signal, refresh);
  }

  comments(key: string, range: { startAt?: number; maxResults?: number; newestFirst?: boolean }, signal?: AbortSignal, refresh = false) {
    const { startAt = 0, maxResults = 20, newestFirst = false } = range;
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key) || !Number.isSafeInteger(startAt) || startAt < 0 ||
        !Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) {
      throw new JiraError(400, "Check the issue key.");
    }
    const route = "issue/" + key + "/comment?maxResults=" + maxResults + "&startAt=" + startAt + (newestFirst ? "&orderBy=-created" : "");
    return this.#request("comments", route, undefined, 60_000, signal, refresh);
  }

  detail(key: string, section: "overview" | "attachments" | "history", signal?: AbortSignal, refresh = false) {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw new JiraError(400, "Check the issue key.");
    const route = "issue/" + key;
    if (section === "history") return this.#request("history", route + "?fields=summary&expand=changelog", undefined, 60_000, signal, refresh);
    const fields = section === "attachments"
      ? "attachment" : "summary,description,project,status,priority,assignee,reporter,created,updated,duedate,resolutiondate,labels,parent,subtasks,issuelinks";
    return this.#request(section, route + "?fields=" + fields, undefined, 60_000, signal, refresh);
  }

  async #slot(signal: AbortSignal) {
    signal.throwIfAborted();
    if (this.#slots < MAX_ACTIVE) {
      this.#slots++;
      return;
    }
    if (this.#queue.length >= MAX_QUEUE) throw new JiraError(0, "Jira request queue is full.");
    await new Promise<void>((resolve, reject) => {
      const enter = () => {
        signal.removeEventListener("abort", abort);
        resolve();
      };
      const abort = () => {
        const index = this.#queue.indexOf(enter);
        if (index >= 0) this.#queue.splice(index, 1);
        reject(signal.reason);
      };
      this.#queue.push(enter);
      signal.addEventListener("abort", abort, { once: true });
    });
  }

  async #request(operation: string, route: string, body: unknown, ttl: number, signal?: AbortSignal, refresh = false) {
    this.#lifetime.signal.throwIfAborted();
    signal?.throwIfAborted();
    const method: Method = body === undefined ? "GET" : "POST";
    const json = body === undefined ? undefined : JSON.stringify(body);
    const key = method + " " + route + (json ?? "");
    if (!refresh) {
      const saved = this.#cache.get(key);
      if (saved && saved.expires > Date.now()) return saved.value;
    }
    let entry = this.#active.get(key);
    if (!entry || entry.controller.signal.aborted) {
      const controller = new AbortController();
      const authGeneration = this.#authGeneration;
      const requestSignal = AbortSignal.any([controller.signal, this.#lifetime.signal]);
      const promise = this.#run(operation, route, method, json, requestSignal).then(value => {
        requestSignal.throwIfAborted();
        if (authGeneration !== this.#authGeneration) throw new JiraError(401, messages[401]);
        this.#cache.delete(key);
        this.#cache.set(key, { expires: Date.now() + ttl, value });
        while (this.#cache.size > MAX_CACHE) {
          const oldest = this.#cache.keys().next().value;
          if (oldest !== undefined) this.#cache.delete(oldest);
        }
        return value;
      }).finally(() => {
        if (this.#active.get(key)?.controller === controller) this.#active.delete(key);
      });
      entry = { promise, controller, subscribers: 0 };
      this.#active.set(key, entry);
    }
    const shared = entry;
    shared.subscribers++;
    try {
      if (!signal) return await shared.promise;
      return await new Promise<unknown>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        shared.promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
        if (signal.aborted) abort();
      });
    } finally {
      shared.subscribers--;
      if (!shared.subscribers && this.#active.get(key) === shared) shared.controller.abort();
    }
  }

  async #run(operation: string, route: string, method: Method, body: string | undefined, signal: AbortSignal) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(TOTAL_TIMEOUT)]);
    const expired = new Promise<never>((_resolve, reject) => {
      if (deadline.aborted) reject(deadline.reason);
      else deadline.addEventListener("abort", () => reject(deadline.reason), { once: true });
    });
    expired.catch(() => {});
    await this.#slot(deadline);
    try {
      for (let attempt = 0; ; attempt++) {
        deadline.throwIfAborted();
        if (this.#cooldown > Date.now()) throw new JiraError(429, messages[429], this.#cooldown);
        const start = performance.now();
        let status = 0;
        let bytes = 0;
        try {
          // The connector cannot be cancelled, so the total limit is raced against it.
          const response = await Promise.race([this.#connections.fetch("jira", "/rest/api/2/" + route, {
            method, body, timeoutMs: REQUEST_TIMEOUT,
            headers: { Accept: "application/json", ...(body && { "Content-Type": "application/json" }) },
          }), expired]);
          deadline.throwIfAborted();
          status = response.status;
          if (!response.ok) {
            if (status === 401) {
              this.#authGeneration++;
              this.#cache.clear();
            }
            if (status === 429) this.#cooldown = Date.now() + (retryDelay(response.headers["retry-after"] ?? response.headers["Retry-After"], Date.now()) || 1000);
            const reason = (status === 400 && operation === "search" && searchReason(response.body)) ||
              (messages[status] ?? "Jira did not return the requested resource.");
            throw new JiraError(status, reason, status === 429 ? this.#cooldown : undefined);
          }
          const result = readPayload(response);
          bytes = result.bytes;
          if (result.data && typeof result.data === "object") this.#receivedAt.set(result.data, new Date().toISOString());
          return result.data;
        } catch (error) {
          if (deadline.aborted) throw deadline.reason;
          // The connector reports its own time limit as a network failure. Elapsed time tells the two apart.
          const slow = !status && ((error as { name?: unknown } | null)?.name === "TimeoutError" ||
            performance.now() - start >= REQUEST_TIMEOUT - 100);
          if (error && typeof error === "object" && "code" in error && String(error.code).startsWith("connection_")) {
            if (error.code === "connection_expired" || error.code === "connection_not_configured") {
              this.#authGeneration++;
              this.#cache.clear();
            }
            if (!slow || error.code !== "connection_unavailable") throw error;
          }
          // A second slow attempt cannot finish inside the total limit, so a timeout is not retried.
          if (slow) throw timeout();
          if (attempt || (status && ![502, 503, 504].includes(status))) {
            throw error instanceof JiraError ? error : new JiraError(0, "Jira could not be reached.");
          }
        } finally {
          this.#observe({ operation, status, bytes, elapsedMs: performance.now() - start });
        }
        await wait(180 + Math.random() * 120, deadline);
      }
    } finally {
      const next = this.#queue.shift();
      if (next) next();
      else this.#slots--;
    }
  }
}
