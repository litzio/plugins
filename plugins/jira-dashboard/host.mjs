import { createHash } from "node:crypto";
import { PluginPublicError } from "@litzio/plugin-sdk";
import { JiraClient, JiraError } from "./jira.ts";
import { translator } from "./messages.mjs";
import { createWorkspace } from "./workspace.mjs";

const guidance = {
  connection_not_configured: "Connect Jira in Settings → Account connections.",
  connection_expired: "Reconnect Jira in Settings → Account connections.",
  connection_unavailable: "Unable to reach Jira.",
  connection_invalid_request: "The request is unavailable. Try again.",
};

function publicError(error, t) {
  const code = error?.status === 401 ? "connection_expired" : error?.code;
  if (Object.hasOwn(guidance, code)) return new PluginPublicError(code, t(guidance[code]));
  const message = error instanceof JiraError ? error.message
    : error?.name === "TimeoutError" ? "The Jira request timed out."
      : error?.name === "AbortError" ? "The Jira request was cancelled." : "Unable to reach Jira.";
  return new PluginPublicError(error instanceof JiraError && error.status ? "jira_http_" + error.status : "jira_unavailable", t(message));
}

export function activate({ connections }) {
  const operations = new Map();
  let session;
  let generation = 0;

  async function configuration() {
    const { configured, status, baseUrl, accountName } = await connections.status("jira");
    const key = configured && status === "connected" && baseUrl ? JSON.stringify([baseUrl, accountName]) : null;
    if ((session?.key ?? null) !== key) {
      session?.client.dispose();
      session = undefined;
      generation++;
      if (key) {
        const base = new URL(baseUrl.replace(/\/+$/, "") + "/");
        const client = new JiraClient(connections);
        session = { key, base, client, workspace: createWorkspace(client, base) };
      }
    }
    return { configured, status, generation };
  }

  async function run(input, operation) {
    const state = await configuration();
    if (state.status === "needs_reauth") throw new PluginPublicError("connection_expired", guidance.connection_expired);
    if (!session) throw new PluginPublicError("connection_not_configured", guidance.connection_not_configured);
    // A screen may still have filters or issue keys from the previous account.
    if (input?.generation !== undefined && input.generation !== state.generation) throw new DOMException("", "AbortError");
    const result = await operation(session.workspace, session.base);
    if ((await configuration()).generation !== state.generation) throw new DOMException("", "AbortError");
    return result;
  }

  async function connection({ language } = {}) {
    const t = translator(language);
    try {
      const user = await run({}, workspace => workspace.identity(undefined, true));
      return { ok: true, message: t("Connected as {0}", user.name).slice(0, 300) };
    } catch (error) {
      return { ok: false, message: publicError(error, t).message };
    }
  }

  async function invoke(operation, input) {
    const t = translator(input?.language);
    const { requestId } = input ?? {};
    if (operations.size >= 32 || typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{1,110}$/.test(requestId) || operations.has(requestId)) {
      throw new PluginPublicError("jira_request", t("The request is unavailable. Try again."));
    }
    const controller = new AbortController();
    operations.set(requestId, controller);
    try {
      return await run(input, async (workspace, base) => {
        const { signal } = controller;
        signal.throwIfAborted();
        if (operation === "identity") {
          const account = await workspace.identity(signal);
          const preferenceScope = createHash("sha256").update(JSON.stringify([base.href, account.key])).digest("hex");
          return { ...account, preferenceScope };
        }
        if (operation === "lookup") return workspace.lookup(input.field, input.query, signal);
        return workspace[operation](input, signal);
      });
    } catch (error) {
      throw publicError(error, t);
    } finally {
      operations.delete(requestId);
    }
  }

  return {
    status: () => ({ available: true, message: session ? "Jira configured" : "Demo available" }),
    operations: {
      connection: input => connection(input),
      configuration: async input => {
        try { return await configuration(); }
        catch (error) { throw publicError(error, translator(input?.language)); }
      },
      identity: input => invoke("identity", input),
      "search-issues": input => invoke("agentSearch", { ...input, requestId: "agent-" + crypto.randomUUID() }),
      search: input => invoke("search", input),
      overview: input => invoke("overview", input),
      lookup: input => invoke("lookup", input),
      detail: input => invoke("detail", input),
      cancel: ({ requestId }) => { operations.get(requestId)?.abort(); return { ok: true }; },
    },
    dispose() {
      for (const controller of operations.values()) controller.abort();
      session?.client.dispose();
    },
  };
}
