import { createServer } from "node:http";

const author = { name: "sam.rivera", key: "user-1", displayName: "Sam Rivera" };
const other = { name: "srivera.ops", key: "user-2", displayName: "Sam Rivera" };
const project = { key: "AT", name: "Atlas Platform" };
// Status names are Korean on purpose: only statusCategory.key says what a status means.
const statuses = [
  { name: "완료", statusCategory: { key: "done" } },
  { name: "진행 중", statusCategory: { key: "indeterminate" } },
  { name: "할 일", statusCategory: { key: "new" } },
];
const rows = Array.from({ length: 63 }, (_, index) => ({
  key: "AT-" + (index + 1), fields: { summary: "Review workflow " + (index + 1), project,
    status: statuses[index % 3],
    issuetype: { name: "Task" }, priority: { name: "High" }, assignee: index % 2 ? author : other,
    reporter: other, created: "2026-11-21", updated: "2026-11-26",
    resolutiondate: index % 3 === 0 ? "2026-11-25" : null, duedate: "2026-11-26",
    description: "Review the release workflow.", labels: ["review"], attachment: [{ filename: "fixture.txt", size: 42 }],
  },
}));

export function fixtureServer(calls, token = "fixture-jira-pat") {
  const sessions = new Set();
  const tokens = new Map();
  let sequence = 0;
  const send = (response, status, value) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  return createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/test-requests") return send(response, 200, calls);
    const method = request.method;
    const cookie = request.headers.cookie?.split(/; */).find(part => part.startsWith("JSESSIONID="));
    const loggedIn = sessions.has(cookie);
    if (method === "GET" && url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return response.end(loggedIn ? "<p>Signed in</p>" :
        '<form method="post" action="/login"><button>Sign in to mock Jira</button></form>');
    }
    if (method === "POST" && url.pathname === "/login") {
      const session = "JSESSIONID=" + crypto.randomUUID();
      sessions.add(session);
      return response.writeHead(303, { Location: "/", "Set-Cookie": session + "; Path=/; HttpOnly; SameSite=Lax" }).end();
    }
    if (method === "POST" && url.pathname === "/rest/pat/latest/tokens") {
      if (!loggedIn) return send(response, 401, {});
      const id = String(++sequence);
      const rawToken = crypto.randomUUID();
      tokens.set(id, rawToken);
      return send(response, 201, { id, rawToken });
    }
    const authorized = request.headers.authorization === "Bearer " + token ||
      [...tokens.values()].some(value => request.headers.authorization === "Bearer " + value);
    const revoke = url.pathname.match(/^\/rest\/pat\/latest\/tokens\/(\d+)$/);
    if (method === "DELETE" && revoke) {
      if (!loggedIn && !authorized) return send(response, 401, {});
      if (!tokens.delete(revoke[1])) return send(response, 404, {});
      return response.writeHead(204).end();
    }
    if (method === "GET" && loggedIn && url.pathname === "/rest/api/2/myself") return send(response, 200, author);
    if (method === "POST" && url.pathname === "/rest/api/2/search" && authorized) {
      let body = "";
      for await (const chunk of request) body += chunk;
      try {
        for (const [key, value] of Object.entries(JSON.parse(body))) url.searchParams.set(key, String(value));
      } catch { return send(response, 400, {}); }
    }
    const jql = url.searchParams.get("jql") ?? "";
    const maxResults = Number(url.searchParams.get("maxResults")) || 50;
    calls.push({ method, path: url.pathname, maxResults, jqlPresent: Boolean(jql) });
    if (!authorized) return send(response, 401, {});
    const path = url.pathname.replace("/rest/api/2/", "");
    if (path === "myself") return send(response, 200, author);
    if (path === "projects/picker") return send(response, 200, { projects: [project] });
    if (path === "user/picker") return send(response, 200, { users: url.searchParams.get("query") === "sam" ? [author, other] : [] });
    if (path === "search") {
      if (/BROKEN/.test(jql)) {
        return send(response, 400, { errorMessages: ["Field 'BROKEN' does not exist or you do not have permission to view it."], errors: {} });
      }
      if (!jql) return send(response, 400, {});
      const startAt = Number(url.searchParams.get("startAt")) || 0;
      const candidates = rows.filter(row => (
        (!jql.includes('assignee = "srivera.ops"') || row.fields.assignee === other) &&
        (!jql.includes("resolution IS EMPTY") || !row.fields.resolutiondate) &&
        (!jql.includes("assignee = currentUser()") || row.fields.assignee === author) &&
        (!jql.includes('statusCategory = "In Progress"') || row.fields.status.statusCategory.key === "indeterminate") &&
        (!jql.includes('status = "완료"') || row.fields.status.name === "완료")
      ));
      const due = jql.includes("endOfDay");
      const matches = due ? candidates.slice(0, 3) : candidates;
      const fields = (url.searchParams.get("fields") || "").split(",");
      const issues = matches.slice(startAt, startAt + maxResults).map(row => ({
        key: row.key, fields: Object.fromEntries(fields.filter(field => Object.hasOwn(row.fields, field)).map(field => [field, row.fields[field]])),
      }));
      return send(response, 200, { total: matches.length, issues, startAt, maxResults });
    }
    const thread = path.match(/^issue\/AT-(\d+)\/comment$/);
    if (thread) {
      // AT-1 has one comment and AT-2 has 45. AT-3 rejects orderBy and AT-4 ignores it, as older servers do.
      const issue = Number(thread[1]);
      if (issue === 1) return send(response, 200, { total: 1, comments: [{ author, created: "2026-11-26", body: "Reviewed the workflow." }] });
      const order = url.searchParams.get("orderBy");
      if (order && issue === 3) return send(response, 400, { errorMessages: ["orderBy is not supported."] });
      const all = Array.from({ length: 45 }, (_, index) => ({
        author, created: new Date(Date.UTC(2026, 9, 1 + index, 9)).toISOString(), body: "Comment " + (index + 1),
      }));
      if (order === "-created" && issue !== 4) all.reverse();
      const startAt = Number(url.searchParams.get("startAt")) || 0;
      return send(response, 200, { total: all.length, startAt, maxResults, comments: all.slice(startAt, startAt + maxResults) });
    }
    const row = rows.find(row => path === "issue/" + row.key);
    if (row) return send(response, 200, { ...row, changelog: { total: 1,
      histories: [{ created: "2026-11-26", items: [{ field: "status", toString: "Done" }] }] } });
    send(response, 404, {});
  });
}
