import { connector } from "./fixtures/connector.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { JiraClient } from "../jira.ts";
import { createWorkspace } from "../workspace.mjs";
import { fixtureServer } from "./fixtures/jira-server.mjs";

test("scope, six-request Overview, shared pagination, independent lazy detail tabs", async t => {
  const calls = [];
  const metrics = [];
  const server = fixtureServer(calls);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const client = new JiraClient(connector(origin, "fixture-jira-pat"), entry => metrics.push(entry));
  t.after(() => client.dispose());
  const workflow = createWorkspace(client, origin + "/");
  const filters = { project: ["AT"] };
  const before = calls.length;
  assert.equal(await workflow.overview({ filters: {} }), null);
  assert.equal(calls.length, before);
  const overview = await workflow.overview({ filters });
  assert.equal(overview.total, 63);
  assert.equal(overview.sample.length, 50);
  assert.equal(overview.counts.unresolved, 42);
  assert.equal(overview.counts.resolved, 21);
  assert.ok(overview.due.length > 0);
  assert.equal(calls.length, 6);
  assert.equal(calls.filter(call => call.maxResults === 1).length, 4);
  const first = await workflow.search({ filters });
  assert.equal(first.rows.length, 50);
  assert.ok(overview.at);
  assert.equal(first.at, overview.at);
  assert.equal(calls.length, 6);
  const next = await workflow.search({ filters, startAt: first.received });
  assert.equal(next.rows.length, 13);
  assert.equal(next.rows[0].id, "AT-51");
  assert.equal(calls.length, 7);
  assert.equal((await workflow.detail({ key: "AT-1", tab: "Overview" })).description, "Review the release workflow.");
  assert.equal(calls.length, 8);
  assert.equal((await workflow.detail({ key: "AT-1", tab: "Comments" })).comments.length, 1);
  assert.equal((await workflow.detail({ key: "AT-1", tab: "History" })).history.length, 1);
  const attachments = (await workflow.detail({ key: "AT-1", tab: "Attachments" })).attachments;
  assert.equal(attachments.length, 1);
  assert.equal(attachments[0].size, "42 B");
  const combined = await workflow.search({ filters: { project: ["AT"], metric: ["assigned", "unresolved"] } });
  assert.ok(combined.rows.length > 0);
  const users = await workflow.lookup("assignee", "sam");
  assert.deepEqual(users.map(user => user.id), ["sam.rivera", "srivera.ops"]);
  assert.deepEqual(users.map(user => user.name), ["Sam Rivera", "Sam Rivera"]);
  assert.ok(metrics.every(metric => metric.bytes < 150 * 1024));
  // The Korean status names carry Jira's category, which colours the badge and orders the board.
  assert.deepEqual(first.rows.slice(0, 3).map(row => [row.status, row.statusCategory]),
    [["완료", "done"], ["진행 중", "indeterminate"], ["할 일", "new"]]);
  assert.equal(overview.counts.active, 21);
  t.diagnostic(JSON.stringify({ count: metrics.length, totalBodyBytes: metrics.reduce((sum, metric) => sum + metric.bytes, 0),
    overviewBodyBytes: metrics.slice(0, 6).reduce((sum, metric) => sum + metric.bytes, 0),
    overviewRequests: metrics.slice(0, 6).map(metric => ({ bytes: metric.bytes, elapsedMs: Math.round(metric.elapsedMs) })) }));
});

async function fixture(t, calls = []) {
  const server = fixtureServer(calls);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const client = new JiraClient(connector(origin, "fixture-jira-pat"));
  t.after(() => client.dispose());
  return createWorkspace(client, origin + "/");
}

test("#231 Overview ignores conditions that only the Issues tab shows", async t => {
  const calls = [];
  const workflow = await fixture(t, calls);
  const scope = await workflow.overview({ filters: { project: ["AT"], metric: ["assigned"] } });
  assert.equal(scope.total, 31);
  const before = calls.length;
  // Overdue, a status and a keyword were set in Issues. Overview still answers for project and Only my issues.
  const hidden = await workflow.overview({ filters: {
    project: ["AT"], metric: ["overdue", "assigned", "unresolved"], status: ["완료"], summary: ["workflow"], due: ["2026-11-01", ""],
  } });
  assert.deepEqual({ ...hidden, at: null }, { ...scope, at: null });
  assert.equal(calls.length, before);
  // The same conditions do narrow the Issues search.
  assert.equal((await workflow.search({ filters: { project: ["AT"], status: ["완료"] } })).total, 21);
});

test("#231 comments come newest first and earlier pages follow, with or without orderBy support", async t => {
  for (const key of ["AT-2", "AT-3", "AT-4"]) {
    const calls = [];
    const workflow = await fixture(t, calls);
    const shown = [];
    let startAt = 0, pages = 0;
    while (startAt !== null) {
      const page = await workflow.detail({ key, tab: "Comments", startAt });
      shown.push(...page.comments.map(comment => comment.text));
      startAt = page.next;
      pages++;
    }
    assert.equal(pages, 3, key);
    assert.deepEqual(shown, Array.from({ length: 45 }, (_, index) => "Comment " + (45 - index)), key);
    // One request a page when the server orders. Otherwise one probe, then the count (read twice: once with the
    // first page, once for the later ones) and a request for each page counted from the end.
    assert.equal(calls.length, key === "AT-2" ? 3 : 6, key);
    // Once a server is known not to order, the next issue does not ask it again.
    if (key !== "AT-2") {
      const before = calls.length;
      assert.equal((await workflow.detail({ key: "AT-5", tab: "Comments" })).comments[0].text, "Comment 45");
      assert.equal(calls.length, before + 2, key);
    }
  }
  const single = await (await fixture(t)).detail({ key: "AT-1", tab: "Comments" });
  assert.deepEqual([single.comments.length, single.next], [1, null]);
});

test("#231 Refresh reads an open detail again instead of its cached copy", async t => {
  const calls = [];
  const workflow = await fixture(t, calls);
  for (const tab of ["Overview", "Comments", "Attachments", "History"]) {
    await workflow.detail({ key: "AT-1", tab });
    const cached = calls.length;
    await workflow.detail({ key: "AT-1", tab });
    assert.equal(calls.length, cached, tab);
    await workflow.detail({ key: "AT-1", tab, refresh: true });
    assert.equal(calls.length, cached + 1, tab);
  }
});
