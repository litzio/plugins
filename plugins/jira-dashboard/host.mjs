import { createHash } from "node:crypto";
import { PluginPublicError } from "@litzio/plugin-sdk";
import { JiraClient, JiraError, normalizeBaseUrl } from "./jira.ts";
import { translator } from "./messages.mjs";
import { createWorkspace } from "./workspace.mjs";

export function activate(context) {
  const token = context.secrets?.pat?.trim();
  const rawUrl = context.settings.baseUrl;
  const operations = new Map();
  let client, workspace, connectionUrl, invalidUrl = false;
  if (rawUrl) {
    try {
      const base = normalizeBaseUrl(rawUrl, false, true);
      if (token) {
        client = new JiraClient(base.href, { origin: base.origin, token }, { allowHttp: true });
        workspace = createWorkspace(client, base);
        connectionUrl = base.href;
      }
    } catch { invalidUrl = true; }
  }

  function message(error, t) {
    return t(error instanceof JiraError ? error.message
      : error?.name === "TimeoutError" ? "The Jira request timed out."
        : error?.name === "AbortError" ? "The Jira request was cancelled." : "Unable to reach Jira.");
  }

  async function connection({ language } = {}) {
    const t = translator(language);
    if (!workspace) return { ok: false, message: t(invalidUrl ? "Check the Jira Base URL." : "Enter the Base URL and PAT in plugin settings.") };
    try {
      const user = await workspace.identity(undefined, true);
      return { ok: true, message: t("Connected as {0}", user.name).slice(0, 300) };
    } catch (error) {
      return { ok: false, message: message(error, t) };
    }
  }

  async function invoke(operation, input) {
    const t = translator(input?.language);
    if (!workspace) throw new PluginPublicError("jira_setup", t("Enter the Base URL and PAT in plugin settings."));
    const { requestId } = input ?? {};
    if (operations.size >= 32 || typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{1,110}$/.test(requestId) || operations.has(requestId)) {
      throw new PluginPublicError("jira_request", t("The request is unavailable. Try again."));
    }
    const controller = new AbortController();
    operations.set(requestId, controller);
    try {
      return await operation(input, controller.signal);
    } catch (error) {
      const code = error instanceof JiraError && error.status ? "jira_http_" + error.status : "jira_unavailable";
      throw new PluginPublicError(code, message(error, t));
    } finally {
      operations.delete(requestId);
    }
  }

  return {
    status: () => ({ available: true, message: workspace ? "Jira configured" : "Demo available" }),
    operations: {
      connection: input => connection(input),
      configuration: () => ({ configured: Boolean(workspace), invalidUrl }),
      identity: input => invoke(async (_input, signal) => {
        const account = await workspace.identity(signal);
        const preferenceScope = createHash("sha256").update(JSON.stringify([connectionUrl, account.key])).digest("hex");
        return { ...account, preferenceScope };
      }, input),
      "search-issues": input => invoke(workspace?.agentSearch, { ...input, requestId: "agent-" + crypto.randomUUID() }),
      search: input => invoke(workspace?.search, input),
      overview: input => invoke(workspace?.overview, input),
      lookup: input => invoke(({ field, query }, signal) => workspace.lookup(field, query, signal), input),
      detail: input => invoke(workspace?.detail, input),
      cancel: ({ requestId }) => { operations.get(requestId)?.abort(); return { ok: true }; },
    },
    dispose() {
      for (const controller of operations.values()) controller.abort();
      client?.dispose();
    },
  };
}
