import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { JiraClient } from "../jira.ts";

import { connector } from "./fixtures/connector.mjs";

function testClient({ send, observe }) {
  return new JiraClient({
    async fetch(id, path, init) {
      assert.equal(id, "jira");
      assert.match(path, /^\/rest\/api\/2\//);
      assert.equal(new Headers(init.headers).has("authorization"), false);
      const response = await send(new URL(path, "https://jira.example.com"), init);
      return { ok: response.ok, status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
    },
  }, observe);
}

test("connector receives relative paths and JSON for long JQL", async () => {
  const jql = "x".repeat(1800);
  const client = testClient({ send: async (url, request) => {
    assert.equal(url.pathname, "/rest/api/2/search");
    assert.equal(request.method, "POST");
    assert.equal(JSON.parse(request.body).jql, jql);
    return Response.json({ total: 1 });
  } });
  assert.equal((await client.search({ jql, fields: ["summary"] })).total, 1);
});

test("picker threshold, fixed limit, duplicate search and TTL hits", async () => {
  const metrics = [];
  const client = testClient({
    observe: metric => metrics.push(metric),
    send: async url => {
      assert.equal(url.pathname, "/rest/api/2/user/picker");
      assert.equal(url.searchParams.get("maxResults"), "15");
      assert.equal(url.searchParams.get("showAvatar"), "false");
      assert.equal(url.searchParams.get("query"), "sam");
      await delay(8);
      return Response.json({ users: [{ name: "sam.rivera" }, { name: "srivera.ops" }] });
    },
  });
  assert.deepEqual(await client.userPicker("s"), { users: [] });
  const replies = await Promise.all([client.userPicker("sam"), client.userPicker(" sam ")]);
  assert.deepEqual(replies[0], replies[1]);
  assert.deepEqual(await client.userPicker("sam"), replies[0]);
  assert.equal(metrics.length, 1);
  assert.deepEqual(Object.keys(metrics[0]).sort(), ["bytes", "elapsedMs", "operation", "status"]);
});

test("cancelling a consumer keeps the shared transport alive", async () => {
  const client = testClient({ send: async (_url, { signal }) => {
    await delay(25, undefined, { signal });
    return Response.json({ username: "demo" });
  } });
  const controller = new AbortController();
  const cancelled = client.myself(controller.signal);
  const active = client.myself();
  controller.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
  assert.deepEqual(await active, { username: "demo" });
});

test("limits concurrency, ready requests retain their own pagination", async () => {
  let running = 0;
  let peak = 0;
  const client = testClient({ send: async url => {
    peak = Math.max(peak, ++running);
    await delay(20);
    running--;
    return Response.json({ startAt: Number(url.searchParams.get("startAt")) });
  } });
  const replies = await Promise.all(Array.from({ length: 7 }, (_, startAt) =>
    client.search({ jql: 'project = "AT"', fields: ["summary"], startAt })));
  assert.equal(peak, 3);
  assert.deepEqual(replies.map(row => row.startAt), [0, 1, 2, 3, 4, 5, 6]);
});

test("Retry-After limits subsequent work without repeated calls", async () => {
  let calls = 0;
  const client = testClient({ send: async () => {
    calls++;
    return new Response(null, { status: 429, headers: { "Retry-After": "10" } });
  } });
  await assert.rejects(client.myself(), { status: 429 });
  await assert.rejects(client.userPicker("sam"), { status: 429 });
  assert.equal(calls, 1);
});

test("400, 401, 403 and 404 keep response text out of errors", async () => {
  for (const status of [400, 401, 403, 404]) {
    const client = testClient({ send: async () => new Response("private-response", { status }) });
    await assert.rejects(client.myself(), error => error.status === status && !error.message.includes("private-response"));
  }
});

const search = { jql: "project = AT AND nope = 1", fields: ["summary"] };
const rejected = (status, body) => testClient({ send: async () => Response.json(body, { status }) }).search(search);

test("#231 a rejected search shows the first line of Jira's own reason", async () => {
  const reason = "Field 'nope' does not exist or you do not have permission to view it.";
  await assert.rejects(rejected(400, { errorMessages: [reason, "second-message"], errors: { jql: "private-detail" } }),
    error => error.status === 400 && error.message === reason);
  // Only the first line, with control characters removed and at most 180 characters.
  await assert.rejects(rejected(400, { errorMessages: ["\u0007Error in the\tJQL Query:\u0000 unexpected ')'.\r\n  at com.example.Parser(stack)"] }),
    { message: "Error in the JQL Query: unexpected ')'." });
  await assert.rejects(rejected(400, { errorMessages: ["x".repeat(500)] }),
    error => error.message.length === 180 && error.message === "x".repeat(179) + "…");
});

test("#231 the general wording stays when Jira gives no usable reason, and for every other failure", async () => {
  const general = { message: "Check the search expression." };
  for (const body of [{}, { errorMessages: [] }, { errorMessages: [" \n\u0000 "] }, { errorMessages: [{ text: "private-object" }] },
    { errorMessages: "private-string" }, { errors: { jql: "private-detail" } }, ["private-array"]]) {
    await assert.rejects(rejected(400, body), error => error.status === 400 && error.message === general.message, JSON.stringify(body));
  }
  await assert.rejects(testClient({ send: async () => new Response("private <html>", { status: 400 }) }).search(search), general);
  // The reason is read for a 400 search only. Other statuses and other requests never echo the response.
  const secret = { errorMessages: ["private-response"] };
  for (const status of [401, 403, 404, 500]) {
    await assert.rejects(rejected(status, secret), error => error.status === status && !error.message.includes("private"));
  }
  const client = testClient({ send: async () => Response.json(secret, { status: 400 }) });
  for (const call of [() => client.myself(), () => client.userPicker("sam"), () => client.detail("AT-1", "overview"),
    () => client.comments("AT-1", { newestFirst: true })]) {
    await assert.rejects(call(), error => error.status === 400 && !error.message.includes("private"));
  }
});

test("#231 a slow Jira is reported as a timeout, not as an unreachable server", async () => {
  // The connector names its time limit. A second slow attempt would not fit in the call, so there is no retry.
  let calls = 0;
  const slow = new JiraClient({ fetch: async () => { calls++; throw Object.assign(new Error("hidden"), { name: "TimeoutError" }); } });
  await assert.rejects(slow.search(search), { name: "TimeoutError", message: "The Jira request timed out." });
  assert.equal(calls, 1);
  // A refused connection fails at once and keeps the connector's own code.
  calls = 0;
  const down = new JiraClient({ fetch: async () => { calls++; throw Object.assign(new Error("hidden"), { code: "connection_unavailable" }); } });
  await assert.rejects(down.search(search), { code: "connection_unavailable" });
  assert.equal(calls, 1);
  const broken = new JiraClient({ fetch: async () => { throw new Error("hidden"); } });
  await assert.rejects(broken.search(search), { status: 0, message: "Jira could not be reached." });
});

test("#231 each request may take 8 seconds", async () => {
  const limits = [];
  const client = new JiraClient({ fetch: async (_id, _path, init) => {
    limits.push(init.timeoutMs);
    return { ok: true, status: 200, headers: {}, body: "{}" };
  } });
  await client.search(search);
  await client.myself();
  assert.deepEqual(limits, [8000, 8000]);
});

test("a temporary gateway failure gets one bounded retry", async () => {
  let calls = 0;
  const client = testClient({ send: async () => {
    calls++;
    return calls === 1 ? new Response(null, { status: 503 }) : Response.json({ key: "account" });
  } });
  assert.deepEqual(await client.myself(), { key: "account" });
  assert.equal(calls, 2);
});

test("a connector redirect is rejected without a second request", async t => {
  let visits = 0;
  const server = createServer((request, response) => {
    visits++;
    assert.equal(request.url, "/rest/api/2/myself");
    response.writeHead(302, { Location: "/receive" }).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const client = new JiraClient(connector(origin, "fixture-token"));
  await assert.rejects(client.myself(), { status: 302 });
  assert.equal(visits, 1);
});

test("existing WireMock Jira contract", { skip: !process.env.JIRA_DASHBOARD_MOCK_ORIGIN }, async t => {
  const origin = process.env.JIRA_DASHBOARD_MOCK_ORIGIN;
  const token = ["mock", "jira", "token"].join("-");
  const observe = metric => t.diagnostic(JSON.stringify(metric));
  const client = new JiraClient(connector(origin, token), observe);
  t.after(() => client.dispose());
  assert.equal((await client.myself()).key, "mock-user-a-key");
  const query = {
    jql: "assignee = currentUser() ORDER BY updated DESC",
    fields: ["summary", "status", "priority", "updated", "assignee", "reporter", "resolution", "created", "resolutiondate"],
    maxResults: 2,
  };
  const first = await client.search(query);
  assert.equal(first.total, 4);
  assert.deepEqual(first.issues.map(issue => issue.key), ["MOCK-1", "MOCK-2"]);
  assert.strictEqual(await client.search(query), first);
  const second = await client.search({ ...query, startAt: first.startAt + first.issues.length });
  assert.deepEqual(second.issues.map(issue => issue.key), ["MOCK-6", "MOCK-8"]);
  await assert.rejects(client.userPicker("mock"), { status: 404 });
});
