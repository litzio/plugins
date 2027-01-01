import assert from "node:assert/strict";
import { once } from "node:events";
import { registerHooks } from "node:module";
import test from "node:test";
import { fixtureServer } from "./fixtures/jira-server.mjs";
import { connector } from "./fixtures/connector.mjs";

// Host provides the SDK at activation. Only its public error constructor is needed here.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "@litzio/plugin-sdk") return next(specifier, context);
    return { shortCircuit: true, url: "data:text/javascript,export class PluginPublicError extends Error { constructor(code,message){super(message);this.code=code} }" };
  },
});
const { activate } = await import("../host.mjs");
hooks.deregister();

async function serve(t) {
  const server = fixtureServer([]);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return "http://127.0.0.1:" + server.address().port;
}

test("session login, cookie-only issuance and PAT revocation", async t => {
  const origin = await serve(t);
  const tokens = origin + "/rest/pat/latest/tokens";
  const myself = origin + "/rest/api/2/myself";
  assert.match(await (await fetch(origin)).text(), /action="\/login"/);
  assert.equal((await fetch(myself)).status, 401);
  assert.equal((await fetch(tokens, { method: "POST" })).status, 401);
  const login = await fetch(origin + "/login", { method: "POST", redirect: "manual" });
  const cookie = login.headers.get("set-cookie");
  assert.doesNotMatch(cookie, /expires|max-age/i);
  const headers = { Cookie: cookie.split(";")[0] };
  assert.equal((await fetch(myself, { headers })).status, 200);
  const { id, rawToken } = await (await fetch(tokens, { method: "POST", headers })).json();
  const auth = { Authorization: "Bearer " + rawToken };
  assert.equal((await fetch(myself, { headers: auth })).status, 200);
  assert.equal((await fetch(tokens + "/" + id, { method: "DELETE", headers: auth })).status, 204);
  assert.equal((await fetch(myself, { headers: auth })).status, 401);
});

test("one activation follows connection, replacement, expiration, recovery and disconnect", async t => {
  const a = await serve(t), b = await serve(t);
  let state = { configured: false, status: "disconnected" };
  const connections = {
    status: async id => { assert.equal(id, "jira"); return state; },
    fetch: (...args) => connector(state.baseUrl, "fixture-jira-pat").fetch(...args),
  };
  const plugin = activate({ connections });
  t.after(() => plugin.dispose());
  const ops = plugin.operations;
  const input = { requestId: "test", language: "ko" };
  assert.match((await ops.connection(input)).message, /계정 연결/);
  await assert.rejects(ops.identity(input), { code: "connection_not_configured" });
  state = { configured: true, baseUrl: a, status: "connected", accountName: "A" };
  const { generation } = await ops.configuration();
  assert.equal((await ops.connection(input)).ok, true);
  const first = await ops.identity(input);
  assert.equal((await ops.search(input)).rows[0].url, a + "/browse/AT-1");
  assert.equal((await ops.search({ ...input, jql: 'summary ~ "' + "a".repeat(1800) + '"' })).rows[0].summary, "Review workflow 1");
  assert.equal((await ops["search-issues"]({ project: "AT" })).issues.length, 20);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const original = connections.fetch;
  connections.fetch = async (...args) => {
    const response = await original(...args);
    started.resolve();
    await release.promise;
    return response;
  };
  const pending = ops.search({ ...input, refresh: true });
  await started.promise;
  state.baseUrl = b;
  release.resolve();
  await assert.rejects(pending, /취소/);
  connections.fetch = original;
  await assert.rejects(ops.search({ ...input, generation }), /취소/);
  assert.notEqual((await ops.identity(input)).preferenceScope, first.preferenceScope);
  assert.equal((await ops.search(input)).rows[0].url, b + "/browse/AT-1");
  state.accountName = "B";
  const send = connections.fetch;
  for (const code of ["connection_expired", "connection_not_configured"]) {
    connections.fetch = async () => { throw Object.assign(Error("hidden"), { code }); };
    await assert.rejects(ops.search(input), { code });
  }
  state.status = "needs_reauth";
  assert.match((await ops.connection(input)).message, /다시 연결/);
  await assert.rejects(ops.identity(input), { code: "connection_expired" });
  connections.fetch = send;
  state.status = "connected";
  assert.equal((await ops.search(input)).rows.length, 50);
  state = { configured: false, status: "disconnected" };
  await assert.rejects(ops.search(input), { code: "connection_not_configured" });
});
