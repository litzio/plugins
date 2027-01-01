import assert from "node:assert/strict";

export function connector(origin, token) {
  return {
    async status(id) {
      assert.equal(id, "jira");
      return { configured: true, status: "connected", service: "jira", baseUrl: origin };
    },
    async fetch(id, path, init) {
      assert.equal(id, "jira");
      assert.match(path, /^\/rest\/api\/2\//);
      assert.equal(new Headers(init.headers).has("authorization"), false);
      const response = await fetch(origin + path, { ...init, redirect: "manual",
        headers: { ...init.headers, Authorization: "Bearer " + token } });
      return { ok: response.ok, status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
    },
  };
}
