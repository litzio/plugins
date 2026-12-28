import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { fakeSharePoint, MY, SITE } from "./fake.mjs";

// SDK는 리치오가 실행할 때 제공하므로 시험에서는 오류 형식만 대신한다.
registerHooks({ resolve: (name, context, next) => name === "@litzio/plugin-sdk"
  ? { shortCircuit: true, url: "data:text/javascript,export class PluginPublicError extends Error{constructor(code,message){super(message);this.code=code}}" }
  : next(name, context) });
const { activate } = await import("../host.mjs");
const { sameTenant, targets, webOf } = await import("../client.mjs");

function setup(t, options = {}, signIn = async () => "FedAuth=a") {
  const server = fakeSharePoint(options), signed = [], kept = new Map();
  t.mock.method(globalThis, "fetch", server.fetch);
  const login = { signIn: (...args) => { signed.push(args); return signIn(...args); }, dispose() {} };
  const plugin = activate({ dataDirectory: ".", storage: { get: async key => kept.get(key), set: async (key, value) => { kept.set(key, value); } } }, { login, find: options.find ?? (() => ({ my: [], sites: [] })) });
  const { operations } = plugin;
  const finish = async name => { await operations[name]({}); for (;;) { const view = await operations.results({}); if (!view.run.running) return view; await new Promise(done => setTimeout(done, 5)); } };
  return { ...server, signed, kept, operations, finish };
}
const by = (view, id) => view.results.find(result => result.id === id);

test("주소창과 공유 링크의 주소를 사이트 주소로 줄인다", () => {
  assert.equal(webOf(`${MY}/_layouts/15/onedrive.aspx?id=%2Fx`), MY);
  assert.equal(webOf("https://contoso.sharepoint.com/:f:/s/power/Eabc?e=1"), SITE);
  assert.equal(webOf("https://contoso.sharepoint.com/:x:/r/sites/power/_layouts/15/Doc.aspx"), SITE);
  assert.equal(webOf("https://contoso-my.sharepoint.com/:w:/g/personal/haneul_contoso_com/Eabc"), MY);
  assert.equal(webOf("https://contoso.sharepoint.com/"), "https://contoso.sharepoint.com");
  for (const bad of ["", "http://contoso.sharepoint.com/sites/a", "https://sharepoint.com.example.com/sites/a"]) assert.throws(() => webOf(bad), { code: "url" });
  assert.throws(() => targets({ myUrl: SITE }), { code: "url" });
  assert.throws(() => targets({ myUrl: MY, siteUrl: "https://other.sharepoint.com/sites/a" }), { code: "url" });
  assert.equal(sameTenant(MY, SITE), true);
});

test("읽기 확인은 되는 것과 막힌 것을 나누고 아무것도 바꾸지 않는다", async t => {
  const run = setup(t);
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  const view = await run.finish("run");
  const read = view.results.filter(result => !result.id.startsWith("write-"));
  assert.deepEqual(read.filter(result => result.state !== "ok").map(result => [result.id, result.state]),
    [["site-read", "skipped"], ["site-versions", "skipped"], ["site-pdf", "skipped"], ["site-pages", "missing"], ["list-webhooks", "denied"]]);
  assert.match(by(view, "my-read").summary, /2\.0KB 전체를 받음/);
  assert.match(by(view, "my-pdf").summary, /PDF/);
  assert.equal(by(view, "list-webhooks").http, 403);
  assert.ok(view.results.filter(result => result.id.startsWith("write-")).every(result => result.state === "waiting"));
  assert.ok(run.log.every(({ verb }) => verb === "GET" || verb === "POST"));
  const posts = run.log.filter(({ method }) => method === "POST").map(({ path }) => path.split("/").at(-1));
  assert.deepEqual([...new Set(posts)].sort(), ["$batch", "GetChanges", "RenderListDataAsStream", "SP.UI.ApplicationPages.ClientPeoplePickerWebServiceInterface.clientPeoplePickerSearchUser", "contextinfo"]);
  assert.equal(run.signed.length, 2, "주소의 서버마다 한 번만 로그인한다");
});

test("쿠키는 같은 회사 SharePoint로만 보낸다", async t => {
  const run = setup(t);
  await run.operations.configure({ myUrl: MY });
  await run.finish("run");
  const media = run.log.filter(({ url }) => url.includes("media.example.net"));
  assert.equal(media.length, 1);
  assert.equal(media[0].cookie, undefined);
  await assert.rejects(run.operations.call({ url: "https://other.sharepoint.com/_api/web" }), { code: "url" });
  await assert.rejects(run.operations.call({ url: "https://example.com/_api/web" }), { code: "url" });
});

test("쓰기 확인은 임시 폴더와 목록 안에서만 쓰고 정리한다", async t => {
  const run = setup(t), before = [...run.files.keys()];
  await run.operations.configure({ myUrl: MY });
  const view = await run.finish("run-write");
  const write = view.results.filter(result => result.id.startsWith("write-"));
  assert.deepEqual(write.filter(result => result.state !== "ok"), []);
  assert.deepEqual([...run.files.keys()], before);
  assert.deepEqual([run.folders.size, run.lists.size, view.run.leftover.length], [0, 0, 0]);
});

test("중간에 실패해도 정리하고, 정리하지 못하면 남은 이름을 알린다", async t => {
  let blocked = path => path.includes("/Files/AddUsingPath");
  const run = setup(t, { override: ({ path }) => blocked(path) ? new Response("{}", { status: 403 }) : undefined });
  await run.operations.configure({ myUrl: MY });
  let view = await run.finish("run-write");
  assert.equal(by(view, "write-upload").state, "denied");
  assert.equal(by(view, "write-check").state, "skipped");
  assert.equal(by(view, "write-clean-files").state, "ok");
  assert.equal(run.folders.size, 0);
  blocked = path => path.endsWith("/recycle()");
  view = await run.finish("run-write");
  assert.equal(view.run.leftover.length, 2);
  assert.ok(view.run.leftover.every(name => name.includes("litzio-sp-probe-")));
});

test("만료된 쿠키는 한 번 다시 로그인하고, 로그인이 안 되면 반복하지 않는다", async t => {
  let valid = "FedAuth=old", count = 0;
  const run = setup(t, { override: ({ headers }) => headers.Cookie && headers.Cookie !== valid ? new Response(null, { status: 401 }) : undefined }, async () => ++count === 1 ? "FedAuth=old" : "FedAuth=new");
  await run.operations.configure({ myUrl: MY });
  await run.finish("run");
  valid = "FedAuth=new";
  assert.equal(by(await run.finish("run"), "base-me").state, "ok");
  assert.equal(count, 2);

  const failed = setup(t, {}, async () => { throw new Error("비밀 정보"); });
  await failed.operations.configure({ myUrl: MY });
  const view = await failed.finish("run");
  assert.equal(by(view, "base-me").state, "login");
  assert.equal(failed.signed.length, 1);
  assert.doesNotMatch(JSON.stringify(view), /비밀 정보/);
});

test("직접 호출은 상대 주소와 전체 주소를 GET으로 부르고 응답을 돌려준다", async t => {
  const run = setup(t);
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  for (const [input, title] of [[{ url: "_api/web" }, "김하늘"], [{ url: "/_api/web", base: "site" }, "전원 설계팀"], [{ url: `${SITE}/_api/web` }, "전원 설계팀"]]) {
    const { id } = await run.operations.call(input);
    let answer;
    do { await new Promise(done => setTimeout(done, 5)); answer = await run.operations["call-status"]({ id }); } while (answer.state === "running");
    assert.equal(answer.state, "succeeded");
    assert.equal(JSON.parse(answer.body).Title, title);
  }
  assert.equal((await run.operations["call-status"]({ id: "none" })).state, "not_found");
});

test("주소만 저장하고 쿠키는 저장하지 않는다", async t => {
  const run = setup(t);
  await assert.rejects(run.operations.run({}), { code: "target" });
  await run.operations.configure({ myUrl: `${MY}/_layouts/15/onedrive.aspx` });
  await run.finish("run");
  assert.deepEqual([...run.kept.keys()], ["target"]);
  assert.doesNotMatch(JSON.stringify([...run.kept]), /FedAuth/);
});

const { addresses } = await import("../accounts.mjs");
const second = MY.replace("haneul", "bada");
const account = url => ({ ServiceEndpointUri: url + "/_api" });
const library = (url, LibraryType) => ({ UrlNamespace: url + "/Documents/", LibraryType });

test("업무 계정 주소를 우선하고 중복과 공유받은 OneDrive를 제외한다", () => {
  assert.deepEqual(addresses([account(MY), account(MY), library(second, "mysite")]).my, [MY]);
  assert.deepEqual(addresses([library(second), library(second, "shared")]).my, []);
});

test("빈 Business1이면 mysite만 쓰고 개인용 계정은 제외한다", () => {
  assert.deepEqual(addresses([{}, { ServiceEndpointUri: "" }, library(MY, "mysite")]).my, [MY]);
  assert.deepEqual(addresses([library("https://d.docs.live.net", "personal")]), { my: [], sites: [] });
});

test("깨진 값은 건너뛰고 팀 사이트는 경로로 골라 조직을 구분한다", () => {
  const team = SITE.replace("sites", "teams"), other = SITE.replace("contoso", "contoso2");
  const found = addresses([null, account("bad"), account(MY + "/%"), account(SITE), library(MY, "mysite"),
    library(SITE), library(SITE + "/docs"), library(team, "mysite"), library(other)]);
  assert.deepEqual(found, { my: [MY], sites: [SITE, team, other] });
  assert.deepEqual(found.sites.filter(site => sameTenant(MY, site)), [SITE, team]);
});

test("업무 계정 하나면 run이 바로 읽고 팀 사이트는 저장하지 않는다", async t => {
  let calls = 0;
  const run = setup(t, { find: () => { calls++; return addresses([account(MY), library(SITE)]); } });
  const view = await run.finish("run");
  assert.equal(by(view, "base-web").state, "ok");
  assert.equal(view.target.site, null);
  assert.deepEqual(run.kept.get("target"), { myUrl: MY, siteUrl: "" });
  assert.equal(calls, 1);
});

test("업무 계정이 여럿이면 고르지 않고 주소 창에서 다시 찾는다", async t => {
  let rows = [account(MY), account(second)];
  const run = setup(t, { find: () => addresses(rows) });
  const view = await run.operations.results({});
  assert.equal(view.multiple, true);
  assert.equal(view.target, null);
  await assert.rejects(run.operations.run({}), { code: "target" });
  rows = [account(second)];
  assert.deepEqual((await run.operations.accounts({})).my, [second]);
  assert.equal(run.kept.size, 0);
});

test("저장된 주소가 자동으로 찾은 주소보다 우선한다", async t => {
  const run = setup(t, { find: () => addresses([account(second)]) });
  run.kept.set("target", { myUrl: MY, siteUrl: SITE });
  assert.equal((await run.operations.results({})).target.my, MY);
  assert.deepEqual((await run.operations.accounts({})).my, [second]);
  assert.equal((await run.operations.results({})).target.site, SITE);
});

test("찾기에 실패해도 주소를 직접 넣을 수 있다", async t => {
  const run = setup(t, { find: async () => { throw new Error("찾기 실패"); } });
  assert.equal((await run.operations.results({})).target, null);
  assert.deepEqual(await run.operations.accounts({}), { my: [], sites: [] });
  assert.equal((await run.operations.configure({ myUrl: MY })).target.my, MY);
});
