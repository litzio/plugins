import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { report } from "../report.mjs";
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
  const finish = async (name, input = {}) => { await operations[name](input); for (;;) { const view = await operations.results({}); if (!view.run.running) return view; await new Promise(done => setTimeout(done, 5)); } };
  return { ...server, signed, kept, operations, finish, dispose: plugin.dispose };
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

test("Shared Documents도 기본 문서함으로 쓰고 다른 문서함은 건너뛴다", async t => {
  let root = "/personal/haneul_contoso_com/Shared Documents";
  const run = setup(t, { override: ({ method, path }) => method === "GET" && path.endsWith("/web/lists")
    ? Response.json({ value: [{ RootFolder: { ServerRelativeUrl: root } }] }) : undefined });
  await run.operations.configure({ myUrl: MY });
  assert.equal(by(await run.finish("run-write"), "write-folder").state, "ok");
  root = "/personal/haneul_contoso_com/Archive";
  run.log.length = 0;
  const view = await run.finish("run-write");
  assert.equal(by(view, "write-folder").state, "skipped");
  assert.match(by(view, "write-folder").summary, /기본 문서함/);
  assert.ok(!run.log.some(({ path }) => path.includes("/Folders/")));
});

const creating = (path, method) => method === "POST" && (path.includes("/Folders/AddUsingPath") || path.endsWith("/web/lists"));
for (const created of [true, false]) {
  test(`만들기 시간 초과 뒤 실제로 ${created ? "생긴 자료만 정리한다" : "생기지 않았으면 없음을 확인한다"}`, async t => {
    const run = setup(t);
    run.folders.add("/personal/haneul_contoso_com/Documents/litzio-sp-probe-123");
    run.lists.set("other", { name: "litzio-sp-probe-123" });
    t.mock.method(globalThis, "fetch", async (url, init) => {
      if (!creating(new URL(url).pathname, init.method)) return run.fetch(url, init);
      if (created) await run.fetch(url, init);
      throw new DOMException("", "TimeoutError");
    });
    await run.operations.configure({ myUrl: MY });
    const view = await run.finish("run-write");
    assert.deepEqual([...run.folders], ["/personal/haneul_contoso_com/Documents/litzio-sp-probe-123"]);
    assert.deepEqual([...run.lists.keys()], ["other"]);
    for (const id of ["write-clean-files", "write-clean-list"]) assert.equal(by(view, id).state, "ok");
    for (const id of ["write-folder", "write-list"]) assert.match(by(view, id).summary, /60초/);
    for (const id of ["write-upload", "write-item"]) assert.equal(by(view, id).state, "skipped");
    assert.equal(run.log.filter(({ path }) => path.endsWith("/recycle()")).length, created ? 2 : 0);
    assert.deepEqual(view.run.leftover, []);
  });
}

for (const [id, status] of [["folder", 502], ["list", 504]]) {
  test(`${id === "folder" ? "폴더" : "목록"} 생성 뒤 HTTP ${status}가 오면 이름으로 찾아 정리한다`, async t => {
    const run = setup(t);
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const response = await run.fetch(url, init), path = new URL(url).pathname;
      if (creating(path, init.method) && path.includes("/Folders/") === (id === "folder")) return new Response(null, { status });
      return response;
    });
    await run.operations.configure({ myUrl: MY });
    const view = await run.finish("run-write");
    assert.equal(by(view, "write-" + id).http, status);
    assert.equal(by(view, id === "folder" ? "write-upload" : "write-column").state, "skipped");
    assert.deepEqual([run.folders.size, run.lists.size], [0, 0]);
    assert.ok(run.log.some(r => r.method === "GET" && r.path.includes(id === "folder" ? "GetFolderByServerRelativePath" : "GetByTitle")));
    assert.deepEqual(view.run.leftover, []);
  });
}

test("만들기 HTTP 503 뒤 조회도 거절되면 폴더와 목록 이름을 모두 알린다", async t => {
  const run = setup(t, { override: ({ path, method }) => {
    if (creating(path, method)) return new Response(null, { status: 503 });
    if (path.includes("GetFolderByServerRelativePath") || path.includes("GetByTitle")) return new Response(null, { status: 403 });
  } });
  await run.operations.configure({ myUrl: MY });
  const view = await run.finish("run-write");
  assert.equal(view.run.leftover.length, 2);
  assert.ok(view.run.leftover[0].endsWith("/" + view.run.leftover[1]));
  assert.ok(!run.log.some(r => r.path.endsWith("/recycle()")));
});

test("폴더 확인이 HTTP 200과 Exists false를 돌려주면 남은 폴더가 없다", async t => {
  const run = setup(t, { override: ({ path }) => {
    if (path.includes("/Folders/AddUsingPath")) throw new DOMException("", "TimeoutError");
    if (path.includes("GetFolderByServerRelativePath")) return Response.json({ Exists: false });
  } });
  await run.operations.configure({ myUrl: MY });
  const view = await run.finish("run-write");
  assert.deepEqual(view.run.leftover, []);
  assert.equal(by(view, "write-clean-files").summary, "남은 폴더 없음");
  const lookup = run.log.filter(r => r.path.includes("GetFolderByServerRelativePath"));
  assert.equal(lookup.length, 1);
  assert.ok(new URL(lookup[0].url).searchParams.get("$select").split(",").includes("Exists"));
});

const both = { my: MY, site: SITE, writeMy: true, writeSite: true };
const writes = view => view.results.filter(r => r.id.startsWith("write-"));
const mutations = log => log.filter(({ method, path }) => method === "POST" &&
  !["contextinfo", "$batch", "GetChanges", "RenderListDataAsStream", "SP.UI.ApplicationPages.ClientPeoplePickerWebServiceInterface.clientPeoplePickerSearchUser"].includes(path.split("/").at(-1)));

test("진단은 화면 전용이며 확인한 주소가 바뀌면 시작하지 않는다", async t => {
  const { operations } = JSON.parse(await readFile(new URL("../litzio-plugin.json", import.meta.url), "utf8"));
  assert.ok(!operations.some(op => op.id === "diagnose" || op.id === "run-site-write"));
  assert.deepEqual(operations.find(op => op.id === "run-write").inputSchema, { type: "object", properties: {}, additionalProperties: false });
  const run = setup(t);
  assert.equal(run.operations["run-site-write"], undefined);
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  for (const input of [{ ...both, site: SITE + "2" }, { ...both, my: MY + "2" }]) await assert.rejects(run.operations.diagnose(input), /바뀌/);
  assert.deepEqual(run.log, []);
});

test("진단 한 번으로 주소, 읽기, OneDrive와 팀 사이트 쓰기를 차례로 마치고 각각 정리한다", async t => {
  const run = setup(t), before = [...run.files.keys()];
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  const view = await run.finish("diagnose", both);
  assert.deepEqual(run.log.slice(0, 2).map(r => r.url.split("?")[0]), [MY + "/_api/web", SITE + "/_api/web"]);
  assert.equal(run.log.filter(r => r.path.endsWith("/_api/web")).length, 2);
  assert.equal(view.run.total, 75);
  assert.equal(view.results.length, 75);
  assert.equal(new Set(view.results.map(r => r.id)).size, 75);
  assert.ok(view.results.every(r => !["waiting", "running"].includes(r.state)));
  assert.equal(by(view, "my-read").state, "ok");
  assert.equal(by(view, "site-rights").state, "ok");
  assert.equal(writes(view).length, 30);
  assert.deepEqual(writes(view).filter(r => r.state !== "ok"), []);
  assert.deepEqual([...new Set(writes(view).map(r => r.group))], ["파일 쓰기", "목록 쓰기", "팀 사이트 파일 쓰기", "팀 사이트 목록 쓰기"]);
  const posts = mutations(run.log), team = posts.findIndex(r => r.url.startsWith(SITE + "/"));
  assert.ok(team > 0 && posts.slice(0, team).every(r => r.url.startsWith(MY + "/")));
  assert.ok(posts.slice(team).every(r => r.url.startsWith(SITE + "/")));
  assert.ok(posts[team].path.includes("/sites/power/Shared Documents/litzio-sp-probe-"));
  assert.ok(posts[team - 1].path.endsWith("/recycle()"));
  assert.deepEqual([run.folders.size, run.lists.size, view.run.leftover.length], [0, 0, 0]);
  assert.deepEqual([...run.files.keys()], before);
  run.log.length = 0;
  const my = await run.finish("run-write", both);
  assert.ok(run.log.length > 0 && run.log.every(r => r.url.startsWith(MY + "/")));
  assert.deepEqual(writes(my).filter(r => r.id.startsWith("write-site-")), writes(view).slice(15));
  assert.equal(writes(my).filter(r => r.state === "ok").length, 30);
});

test("체크를 끈 곳에 쓰지 않고 이전 결과를 지운다. 둘 다 끄면 읽기만 한다", async t => {
  const run = setup(t);
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  await run.finish("diagnose", both);
  for (const [writeMy, writeSite] of [[true, false], [false, true], [false, false]]) {
    run.log.length = 0;
    const view = await run.finish("diagnose", { ...both, writeMy, writeSite });
    assert.equal(view.run.total, writeMy || writeSite ? 60 : 45);
    assert.equal(by(view, "site-web").state, "ok");
    assert.equal(by(view, "base-web").state, "ok");
    for (const r of writes(view)) assert.equal(r.state, (r.id.startsWith("write-site-") ? writeSite : writeMy) ? "ok" : "waiting");
    assert.ok(mutations(run.log).every(r => r.url.startsWith(SITE + "/") ? writeSite : writeMy));
  }
});

for (const bad of [MY, SITE]) {
  test(`${bad === MY ? "OneDrive" : "팀 사이트"}가 열리지 않으면 그곳에는 더 요청하지 않고 다른 쪽은 계속한다`, async t => {
    const run = setup(t, { override: ({ url }) => url.href.startsWith(bad + "/") ? new Response(null, { status: bad === MY ? 403 : 404 }) : undefined });
    await run.operations.configure({ myUrl: MY, siteUrl: SITE });
    const view = await run.finish("diagnose", both);
    assert.equal(by(view, bad === MY ? "base-web" : "site-web").state, bad === MY ? "denied" : "missing");
    assert.equal(run.log.filter(r => r.url.startsWith(bad + "/")).length, 1);
    for (const r of writes(view)) assert.equal(r.state, r.id.startsWith("write-site-") === (bad === SITE) ? "skipped" : "ok");
    assert.equal(by(view, bad === MY ? "my-libraries" : "site-libraries").state, "skipped");
    assert.equal(by(view, bad === MY ? "site-libraries" : "my-libraries").state, "ok");
    assert.deepEqual(view.run.leftover, []);
  });
}

test("팀 사이트 주소가 없으면 팀 쓰기 묶음 없이 진단하고 실행 중 재시작과 주소 변경을 거절한다", async t => {
  const run = setup(t);
  await run.operations.configure({ myUrl: MY });
  const input = { my: MY, site: null, writeMy: true, writeSite: false };
  const start = await run.operations.diagnose(input);
  assert.equal(start.run.running, true);
  assert.equal(start.run.total, 60);
  await Promise.all(["diagnose", "run", "run-write", "configure"].map(name => assert.rejects(run.operations[name](input), { code: "busy" })));
  while ((await run.operations.results()).run.running) await new Promise(done => setTimeout(done, 5));
  const view = await run.operations.results();
  assert.equal(writes(view).length, 15);
  assert.ok(writes(view).every(r => r.state === "ok"));
  assert.ok(!run.log.some(r => r.url.startsWith(SITE)));
});

test("결과 복사는 진단 시각, 버전, 안 되는 기능과 전체 표를 담고 이름, 파일명, 주소는 싣지 않는다", async t => {
  const run = setup(t);
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  const view = await run.finish("diagnose", both);
  const text = report({ ...view, run: { startedAt: new Date(2026, 11, 28, 11, 43, 59).toISOString() } });
  assert.ok(text.startsWith("# SharePoint 진단 · 2026-12-28 11:43 · 플러그인 0.3.0\n\n가능 70 · 안 됨 2 · 건너뜀 3"));
  const failures = text.split("## 안 되는 기능\n\n")[1].split("\n\n## 전체 결과")[0];
  assert.equal(failures.split("\n").length, 2);
  assert.match(failures, /팀 사이트 · 사이트 페이지 목록 · 없음 · HTTP 404/);
  assert.match(failures, /목록 · 변경 알림\(웹훅\) 구독 보기 · 권한 없음 · HTTP 403 · -2147024891, System.UnauthorizedAccessException/);
  assert.match(text, /팀 사이트 · 가능 8 · 안 됨 1 · 건너뜀 3/);
  assert.match(text, /팀 사이트 파일 쓰기 · 가능 9 · 안 됨 0 · 건너뜀 0/);
  assert.match(text, /\| 구분 \| 항목 \| 결과 \| HTTP \| 시간\(ms\) \| 오류 코드 \|/);
  assert.equal(text.split("\n").filter(line => line.startsWith("| ")).length, 77);
  assert.doesNotMatch(text, /김하늘|이바다|contoso|https:|_api|전원 설계팀|설계 검토|효율 측정|\.txt|litzio-sp-probe-/);
  assert.match(report({ ...view, results: [by(view, "base-web")] }), /## 안 되는 기능\n\n없음/);
});

test("v2.0 거절 코드와 SharePoint 오류 식별자를 안 되는 기능 목록과 전체 표에 모두 복사한다", async t => {
  const run = setup(t, { siteDriveError: "accessDenied" });
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  const view = await run.finish("diagnose", { ...both, writeMy: false, writeSite: false });
  const drive = by(view, "site-drive");
  assert.equal(drive.code, "accessDenied");
  for (const code of [drive.code, "notAllowed", "-2147024891, System.UnauthorizedAccessException", "SPQueryThrottledException",
    "Error_2.read-only", "403, Contoso.Error_Code-3", "-1"]) {
    const [list, table] = report({ ...view, results: [{ ...drive, code }] }).split("## 전체 결과");
    assert.ok(list.trimEnd().endsWith(`권한 없음 · HTTP 403 · ${code}`), code);
    assert.ok(table.includes(`| ${code} |\n`), code);
  }
});

test("오류 코드에 주소, 이메일 또는 문장이 있으면 목록과 표에서 비운다", () => {
  for (const code of [SITE, "haneul@contoso.com", "Access denied", "403, " + MY, "403, haneul@contoso.com", null]) {
    const result = { group: "팀 사이트", title: "사이트 열기", state: "denied", http: 403, ms: 5, code };
    const [list, table] = report({ results: [result], run: { startedAt: new Date(0).toISOString() }, version: "0.3.0", leftovers: [] }).split("## 전체 결과");
    assert.ok(list.trimEnd().endsWith("권한 없음 · HTTP 403"));
    assert.ok(table.includes("| 팀 사이트 | 사이트 열기 | 권한 없음 | 403 | 5 |  |\n"));
  }
});

test("만들기가 403으로 거절되면 뒤 항목과 정리를 건너뛰고 남았다고 하지 않는다", async t => {
  const run = setup(t, { override: ({ path, method }) => creating(path, method) ? new Response(null, { status: 403 }) : undefined });
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  for (const name of ["run-write", "diagnose"]) {
    const view = await run.finish(name, both);
    const rows = writes(view).filter(r => r.id.startsWith("write-site-") === (name === "diagnose"));
    assert.deepEqual(rows.filter(r => r.state !== "skipped").map(r => r.state), ["denied", "denied"]);
    assert.deepEqual(view.run.leftover, []);
  }
  assert.ok(!run.log.some(r => r.path.includes("litzio-sp-probe-") && !creating(r.path, r.method)));
});

test("연결이 끊긴 뒤 조회가 거절되거나 이름이 다르면 정리하지 않고 장소와 이름을 알린다", async t => {
  const run = setup(t, { override: ({ path, method }) => {
    if (creating(path, method)) throw new TypeError("network");
    if (path.includes("GetFolderByServerRelativePath")) return new Response(null, { status: 403 });
    if (path.includes("GetByTitle")) return Response.json({ Id: "other", Title: "litzio-sp-probe-123" });
  } });
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  for (const [operation, place] of [["run-write", "내 OneDrive"], ["diagnose", "팀 사이트"]]) {
    const view = await run.finish(operation, { ...both, writeMy: false });
    assert.deepEqual(view.leftovers.at(-1), [place, view.run.leftover]);
    const [folder, name] = view.run.leftover;
    assert.match(name, /^litzio-sp-probe-\d+$/);
    assert.ok(folder.endsWith("/" + name));
  }
  assert.ok(!run.log.some(r => r.path.endsWith("/recycle()")));
});

test("팀 사이트 정리에 실패하면 그 사이트의 폴더와 목록을 알린다", async t => {
  const run = setup(t, { override: ({ path }) => path.endsWith("/recycle()") ? new Response(null, { status: 403 }) : undefined });
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  const view = await run.finish("diagnose", { ...both, writeMy: false });
  assert.deepEqual(view.leftovers, [["팀 사이트", view.run.leftover]]);
  assert.deepEqual(view.run.leftover, [...run.folders, ...[...run.lists.values()].map(list => list.name)]);
  assert.equal(view.run.leftover.length, 2);
  const text = report(view);
  for (const kind of ["폴더", "목록"]) assert.ok(text.includes(`팀 사이트 · ${kind} \`${view.run.leftover[1]}\``));
  assert.doesNotMatch(text, /contoso|\/sites\/|Shared Documents|\/personal\/|김하늘|설계 검토/);
  const my = await run.finish("run-write");
  assert.deepEqual(my.leftovers, [["팀 사이트", view.run.leftover], ["내 OneDrive", my.run.leftover]]);
});

test("GET은 20초, POST는 60초로 제한한다", async t => {
  const run = setup(t);
  const timeout = t.mock.method(AbortSignal, "timeout", () => new AbortController().signal);
  await run.operations.configure({ myUrl: MY, siteUrl: SITE });
  await run.finish("run-write");
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments[0]), run.log.map(r => r.method === "GET" ? 20_000 : 60_000));
});

for (const folder of [true, false]) {
  test(`진단 도중 종료하면 새 쓰기를 멈추고 이미 만든 ${folder ? "폴더를" : "목록을"} 정리한다`, async t => {
    const run = setup(t);
    let stopping;
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const result = await run.fetch(url, init), path = new URL(url).pathname;
      if (creating(path, init.method) && path.includes("/Folders/") === folder) stopping = run.dispose();
      return result;
    });
    await run.operations.configure({ myUrl: MY, siteUrl: SITE });
    const view = await run.finish("diagnose", both);
    assert.ok(stopping);
    await stopping;
    const posts = mutations(run.log);
    assert.ok(creating(posts.at(-2).path, "POST") && posts.at(-1).path.endsWith("/recycle()"));
    assert.ok(posts.every(r => r.url.startsWith(MY + "/")));
    assert.deepEqual([run.folders.size, run.lists.size, view.run.leftover.length], [0, 0, 0]);
  });
}
