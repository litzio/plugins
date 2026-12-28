import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { assignments } from "../my-work.mjs";
import { mergeComments } from "../comments.mjs";

// 리치오 없이 실행한다. 시험 중에는 로그인 창도 실제로 열 수 없다.
registerHooks({ resolve(name, context, next) {
  if (name === "@litzio/plugin-sdk") return { shortCircuit: true,
    url: "data:text/javascript,export class PluginPublicError extends Error{constructor(code,message){super(message);this.code=code}}" };
  if (name === "node:child_process") return { shortCircuit: true,
    url: "data:text/javascript,export function spawn(){throw Error('Unexpected login')} export {spawn as execFile}" };
  return next(name, context);
} });
const { activate } = await import("../host.mjs");
const site = "https://contoso.sharepoint.com/sites/events";
const page = site + "/Lists/Tasks/AllItems.aspx";
const api = site + "/_api/web/GetList('/sites/events/Lists/Tasks')/items";
const cookie = "FedAuth=test-only";

function setup(t, { settings = { authMode: "cookie" }, next, failure } = {}) {
  const calls = [], saved = new Map();
  const row = { Id: 1, Title: "일정 확인", "odata.etag": '"1"' };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const headers = new Headers(init.headers);
    calls.push({ url, headers, redirect: init.redirect, method: init.method, body: init.body });
    if (failure) return failure();
    if (url.includes("/fields?")) return Response.json({ value: [{ InternalName: "Title", TypeAsString: "Text" }] });
    if (url.endsWith("/contextinfo")) return Response.json({ FormDigestValue: "digest" });
    if (url.includes("/items(1)")) {
      if (init.method === "GET") return Response.json(row);
      if (headers.get("if-match") !== row["odata.etag"]) return new Response(null, { status: 412 });
      Object.assign(row, JSON.parse(init.body), { "odata.etag": '"2"' });
      return new Response(null, { status: 204 });
    }
    if (url.includes("/items?")) return Response.json({ value: [row], ...next });
    if (url.includes("/lists?")) return Response.json({ value: [
      { Title: "행사", RootFolder: { ServerRelativeUrl: "/sites/events/Lists/Tasks" } },
    ] });
    return Response.json({ Title: "행사", ItemCount: 1 });
  });
  const open = () => {
    const plugin = activate({ settings, storage: saved, secrets: { cookie } });
    t.after(() => plugin.dispose());
    return plugin.operations;
  };
  return { op: open(), open, calls, saved, row };
}

async function finish(read) {
  for (let i = 0; i < 50; i++) {
    const result = await read();
    if (result.state !== "running") return result;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail("작업이 끝나지 않았습니다.");
}

test("처음과 마지막 목록 제거 후에는 로그인과 외부 요청 없이 주소 등록을 안내한다", async t => {
  const manifest = JSON.parse(await readFile(new URL("../litzio-plugin.json", import.meta.url)));
  assert.equal(manifest.settingsSchema.properties.itemsUrl.default, "");
  const { op, calls } = setup(t, { settings: {} });
  const check = async () => {
    assert.equal((await op.config()).endpoint, null);
    for (const name of ["connection", "probe"]) {
      const result = await op[name]();
      assert.equal(result.ok, false);
      assert.match(result.message, /목록 주소를 등록/);
    }
    for (const name of ["items", "refresh", "discover-lists", "browser-login", "signin"]) {
      await assert.rejects(op[name]({}), { code: "missing_url", message: /목록 주소를 등록/ });
    }
    assert.equal((await op["browser-state"]()).state, "idle");
    assert.equal(calls.length, 0);
  };
  await check();
  const { added } = await op["add-list"]({ url: page });
  await op["remove-list"]({ id: added });
  await check();
});

test("페이지 주소를 정규화하고 저장한 선택을 복원하며 마지막 목록을 빼면 설정 주소를 쓴다", async t => {
  const fallback = api.replace("Tasks", "Notes");
  const { op, open, calls } = setup(t, { settings: { authMode: "cookie", itemsUrl: fallback } });
  assert.equal((await op.config()).endpoint, fallback);
  const view = await op["add-list"]({ url: page + "?view=1#top", pageUrl: page + "?view=1#top" });
  assert.equal(view.lists[0].itemsUrl, api);
  assert.equal(view.lists[0].pageUrl, page);
  assert.equal((await op["add-list"]({ url: api })).lists.length, 1);
  assert.equal(calls.length, 0);
  const restored = open();
  assert.equal((await restored.config()).endpoint, api);
  const result = await finish(() => restored.items());
  assert.equal(result.list.title, "행사");
  assert.equal(result.items[0].Title, "일정 확인");
  assert.equal(result.items[0]._etag, '"1"');
  assert.equal(calls.length, 3);
  await restored["remove-list"]({ id: view.current });
  assert.equal((await restored.config()).endpoint, fallback);
});

test("읽은 ETag로 수정하고 이미 바뀐 버전은 412로 거절한다", async t => {
  const { op, calls, row } = setup(t);
  await op["add-list"]({ url: page });
  const [item] = (await finish(() => op.items())).items;
  const save = async (Title, etag = item._etag) => {
    const job = await op["update-item"]({ id: item._id, etag, values: { Title } });
    return finish(() => op["update-status"]({ id: job.id }));
  };
  await assert.rejects(save("변경", "*"), { code: "missing_etag" });
  const saved = await save("확인 완료");
  assert.equal(saved.result.item._etag, '"2"');
  assert.equal(saved.result.item.Title, "확인 완료");
  const conflict = await save("늦은 수정");
  assert.equal(conflict.code, "conflict");
  assert.equal(row.Title, "확인 완료");
  const writes = calls.filter(c => c.headers.get("x-http-method") === "MERGE");
  assert.deepEqual(writes.map(c => c.headers.get("if-match")), ['"1"', '"1"']);
  assert.ok(writes.every(c => c.headers.get("x-requestdigest") === "digest"));
});

test("쿠키는 목록 출처에서만 사용하고 다른 출처의 다음 페이지와 사이트 검색은 차단한다", async t => {
  const other = site.replace(".com/", ".com:8443/");
  const { op, open, calls, saved } = setup(t, { next: { "odata.nextLink": other } });
  const { added } = await op["add-list"]({ url: page });
  assert.equal((await finish(() => op.items())).code, "invalid_page");
  const job = await op["create-items"]({ uniqueKey: "Title", items: [{ values: { Title: "추가" } }] });
  assert.equal((await finish(() => op["job-status"]({ id: job.id }))).code, "invalid_page");
  await op["discover-lists"]({ siteUrl: site });
  const found = await finish(() => op["discover-state"]());
  assert.equal(found.lists[0].itemsUrl, api);
  await op["discover-lists"]({ siteUrl: other });
  assert.equal((await finish(() => op["discover-state"]())).state, "failed");
  await op["remove-list"]({ id: added });
  const again = open();
  await again["add-list"]({ url: other + "/Lists/Tasks" });
  await assert.rejects(again.items(), { code: "secret_origin" });
  assert.ok(calls.length > 0);
  assert.ok(calls.every(c => new URL(c.url).origin === new URL(site).origin &&
    c.headers.get("cookie") === cookie && c.redirect === "manual"));
  assert.ok(!JSON.stringify([...saved]).includes(cookie));
});

test("서버가 오류에 쿠키를 포함해도 진단 결과로 전달하지 않는다", async t => {
  const { op } = setup(t, { failure: () => Response.json({
    "odata.error": { message: { value: cookie } },
  }, { status: 500 }) });
  await op["add-list"]({ url: page });
  const result = await op.probe();
  assert.equal(result.httpStatus, 500);
  assert.ok(!JSON.stringify(result).includes(cookie));
});

const target = { endpoint:api, id:1 };
const commentsUrl = api + "(1)/Comments";
const expandedUrl = commentsUrl + "?$expand=replies";

test("상세에서만 댓글을 읽고, 멘션·답글과 한 번만 푼 이스케이프를 글자로 돌려준다", async t => {
  const { op, calls } = setup(t, { failure: () => {
    if (!calls.at(-1).url.includes("/Comments")) return Response.json({value:[]});
    if (calls.at(-1).url === expandedUrl) return Response.json({ value:[
      { id:1, createdDate:"2026-12-27T00:00:00Z", text:"첫 글" },
      { id:"2", createdDate:"2026-12-28T00:00:00Z", author:{name:"행사 운영",email:"hidden"},
        text:"@mention{1} @mention{0} @mention{2}\n&lt;script&gt; &amp;lt; &#39; &#x22; &#99999999;",
        mentions:[{name:"접수"},{name:"안내"}], replies:{results:[{text:"<script>확인</script>"}]} },
    ], "odata.nextLink":"?start=2" });
    return Response.json({ d:{results:[{id:1},{id:3,createdDate:"?",mentions:{}}]} });
  } });
  await op["add-list"]({url:page});
  await finish(() => op.items());
  assert.ok(calls.every(c => !c.url.includes("/Comments")));
  const first = await op.comments(target);
  assert.equal(calls.at(-1).url,expandedUrl);
  assert.equal(calls.at(-1).method,"GET");
  assert.equal(calls.at(-1).headers.get("cookie"),cookie);
  assert.equal(first.comments[1].author,"행사 운영");
  assert.equal(first.comments[1].text,"@안내 @접수 @mention{2}\n<script> &lt; ' \" &#99999999;");
  assert.equal(first.comments[1].replies[0].text,"<script>확인</script>");
  assert.ok(!JSON.stringify(first).includes("hidden"));
  const second = await op.comments({...target,cursor:first.cursor});
  assert.equal(calls.at(-1).url,commentsUrl+"?start=2");
  assert.deepEqual(mergeComments(first.comments,second.comments).map(r => r.id),["2","1","3"]);
  assert.equal(second.comments[1].created,null);
  assert.equal((await op.comments({...target,id:2,cursor:first.cursor})).error,"invalid_page");
});

test("첫 쪽의 답글 확장만 400에서 한 번 되돌리고 다음 쪽 주소는 그대로 쓴다", async t => {
  const next = commentsUrl + "?start=3";
  const { op, calls } = setup(t,{failure:() => {
    if (calls.length === 2) return Response.json({value:[{id:1,replyCount:2}],"@odata.nextLink":next});
    return new Response(null,{status:400});
  }});
  await op["add-list"]({url:page});
  const first = await op.comments(target);
  assert.equal(first.comments[0].missingReplies,2);
  assert.deepEqual(calls.map(c => c.url),[expandedUrl,commentsUrl]);
  assert.deepEqual(await op.comments({...target,cursor:first.cursor}),{error:"failed"});
  assert.deepEqual(calls.map(c => c.url),[expandedUrl,commentsUrl,next]);
  assert.deepEqual(await op.comments(target),{error:"failed"});
  assert.deepEqual(calls.slice(3).map(c => c.url),[expandedUrl,commentsUrl]);
  assert.ok(calls.every(c => c.method==="GET"));
});

test("답글 수가 정수이고 받은 답글보다 많을 때만 차이를 안내한다", async t => {
  const replies = [{text:"입구 오른쪽입니다."}];
  const { op } = setup(t,{failure:() => Response.json({value:[
    {replyCount:3,replies:{results:replies}}, {replyCount:1,replies}, {replyCount:0,replies},
    {replies}, {replyCount:null}, {replyCount:"3",replies}, {replyCount:1.5}, {replyCount:2,replies:[]},
  ]})});
  await op["add-list"]({url:page});
  const { comments } = await op.comments(target);
  assert.deepEqual(comments.map(c => c.missingReplies),[2,0,0,0,0,0,0,2]);
  assert.equal(comments[0].replies[0].text,replies[0].text);
});

test("댓글은 서버가 반환한 같은 출처의 다음 페이지만 허용한다", async t => {
  const other = commentsUrl.replace(".com/",".com:8443/");
  const { op, calls } = setup(t,{failure:() => Response.json({value:[], "@odata.nextLink":other})});
  await op["add-list"]({url:page});
  assert.deepEqual(await op.comments(target),{error:"invalid_page"});
  assert.deepEqual(await op.comments({...target,cursor:other}),{error:"invalid_page"});
  assert.deepEqual(calls.map(c => c.url),[expandedUrl]);
});

test("빈 댓글을 거절하고 digest를 기다리는 동안 목록이 바뀌어도 처음 항목에 한 번만 쓴다", async t => {
  const text = "행사장 확인\n완료";
  const started = Promise.withResolvers(), digest = Promise.withResolvers();
  const { op, calls } = setup(t,{failure:() => {
    if (calls.at(-1).url.endsWith("/contextinfo")) { started.resolve(); return digest.promise; }
    return Response.json({id:3,text,author:{name:"행사 안내"}},{status:201});
  }});
  await op["add-list"]({url:page});
  const post = text => op["add-comment"]({...target,text});
  for (const input of [""," \n\t",null]) assert.equal((await post(input)).error,"empty");
  assert.equal(calls.length,0);
  const pending = post(text);
  await started.promise;
  await op["add-list"]({url:page.replace("Tasks","Notes"),select:true});
  digest.resolve(Response.json({FormDigestValue:"digest"}));
  assert.equal((await pending).comment.text,text);
  assert.equal((await post(text)).error,"changed");
  assert.deepEqual(calls.map(c => c.url),[site+"/_api/contextinfo",commentsUrl]);
  assert.ok(calls.every(c => c.method==="POST" && c.headers.get("cookie")===cookie && c.redirect==="manual"));
  assert.equal(calls[1].headers.get("x-requestdigest"),"digest");
  assert.deepEqual(JSON.parse(calls[1].body),{text});
});

test("권한·미지원·시간 초과를 구별하고 불확실한 쓰기를 재시도하거나 오류에 내용을 싣지 않는다", async t => {
  let status;
  const { op, calls } = setup(t,{failure:() => {
    if (calls.at(-1).url.endsWith("/contextinfo")) return Response.json({FormDigestValue:"digest"});
    if (!status) throw new DOMException("행사 안내","TimeoutError");
    return Response.json({text:"행사 안내",author:{name:"행사 운영"}},{status});
  }});
  await op["add-list"]({url:page});
  for (const [code,error] of [[401,"auth"],[403,"forbidden"],[404,"unavailable"],[0,"timeout"],[500,"failed"]]) {
    status = code;
    const readStart = calls.length;
    assert.deepEqual(await op.comments(target),{error});
    assert.deepEqual(calls.slice(readStart).map(c => c.url),[expandedUrl]);
    const before = calls.length;
    assert.deepEqual(await op["add-comment"]({...target,text:"행사 안내"}),{error:!status || status===500 ? "uncertain" : error});
    assert.equal(calls.slice(before).filter(c => c.url===commentsUrl).length,1);
  }
});

test("댓글 쓰기에서 400을 받아도 확장이나 재시도 없이 한 번만 보낸다", async t => {
  const { op, calls } = setup(t,{failure:() => calls.at(-1).url.endsWith("/contextinfo")
    ? Response.json({FormDigestValue:"digest"}) : new Response(null,{status:400})});
  await op["add-list"]({url:page});
  assert.deepEqual(await op["add-comment"]({...target,text:"접수대 확인"}),{error:"rejected"});
  assert.deepEqual(calls.map(c => c.url),[site+"/_api/contextinfo",commentsUrl]);
});

test("digest 시간 초과는 미전송이며 POST 응답을 해석할 수 없으면 저장 여부를 단정하지 않는다", async t => {
  const { op, calls } = setup(t,{failure:() => {
    if (calls.length === 1) throw new DOMException("행사 안내","TimeoutError");
    if (calls.at(-1).url.endsWith("/contextinfo")) return Response.json({FormDigestValue:"digest"});
    return new Response("행사 안내",{status:201,headers:{"content-type":"application/json"}});
  }});
  await op["add-list"]({url:page});
  const post = () => op["add-comment"]({...target,text:"행사 안내"});
  assert.deepEqual(await post(),{error:"rejected"});
  assert.equal(calls.length,1);
  assert.deepEqual(await post(),{error:"uncertain"});
  assert.equal(calls.filter(c => c.url===commentsUrl).length,1);
});

test("사람 열에서 ID와 연락처를 구분하고 추가 속성을 지원하지 않으면 기존 표시 이름 조회로 돌아간다", async t => {
  let fallback = false;
  const queries = [];
  const { op, calls } = setup(t, { failure: () => {
    const url = calls.at(-1).url;
    if (url.includes("/fields?")) return Response.json({ value: [
      { InternalName:"AssignedTo", Title:"할당 대상", TypeAsString:"User" },
      { InternalName:"Helpers", Title:"지원", TypeAsString:"UserMulti" },
    ] });
    if (url.includes("/items?")) {
      queries.push(url);
      if (fallback && url.includes("/EMail")) return new Response(null, { status:400 });
      const AssignedTo = { Title:"행사 운영" };
      if (!fallback) Object.assign(AssignedTo, { EMail:"team@contoso.sharepoint.com", Department:"접수" });
      return Response.json({ value:[{ Id:1, AssignedTo, AssignedToId:11, Helpers:[{Title:"행사 안내"}] }] });
    }
    return Response.json({ Title:"행사", ItemCount:1 });
  } });
  await op["add-list"]({ url:page });
  const result = await finish(() => op.items());
  assert.equal(result.items[0]._users.AssignedTo,11);
  assert.equal(result.items[0]._contacts.AssignedTo.department,"접수");
  assert.equal(result.items[0].Helpers,"행사 안내");
  assert.equal(result.fields.find(f => f.name==="Helpers").editable,false);
  assert.match(queries[0],/AssignedTo\/EMail,AssignedTo\/Department/);
  assert.doesNotMatch(queries[0],/Helpers\/EMail/);
  fallback = true;
  await op.refresh();
  const restored = await finish(() => op.items());
  assert.equal(queries.length,4);
  assert.match(queries[1],/AssignedTo\/Name/);
  assert.doesNotMatch(queries[2],/\/Name/);
  assert.match(queries[2],/AssignedTo\/EMail,AssignedTo\/Department/);
  assert.doesNotMatch(queries[3],/\/(Name|EMail|Department)/);
  assert.equal(restored.items[0].AssignedTo,"행사 운영");
  assert.equal(restored.diagnostics.expanded,true);
  assert.equal(restored.diagnostics.contacts,false);
});

test("그룹 허용 열에서 사람 정보 확장이 거절돼도 내 ID로 배정을 찾고 종류 미상도 고를 수 있다", async t => {
  const {op,calls}=setup(t,{failure:()=>{
    const url=calls.at(-1).url;
    if (url.includes("/fields?")) return Response.json({value:[
      {InternalName:"AssignedTo",TypeAsString:"User",SelectionMode:1},
    ]});
    if (url.includes("/currentuser?")) return Response.json({Id:7});
    if (/AssignedTo\/(Name|EMail|Department)/.test(url)) return new Response(null,{status:400});
    if (url.includes("/items?")) return Response.json({value:[
      {Id:1,AssignedToId:7,AssignedTo:{Title:"행사 운영"}},
      {Id:2,AssignedToId:8,AssignedTo:{Title:"행사 안내"}},
    ]});
    return Response.json({Title:"행사",ItemCount:2});
  }});
  await op["add-list"]({url:page});
  const {items,fields}=await finish(()=>op.items());
  const {id}=await op["current-user"]({endpoint:api});
  const owner=fields.find(f=>f.key==="AssignedTo");
  const rows=items.map(raw=>({raw}));
  assert.equal(owner.allowGroups,true);
  assert.equal(items[0]._members.AssignedTo[0].group,null);
  assert.deepEqual([...assignments(rows,owner,id).mine],[rows[0]]);
  assert.deepEqual([...assignments(rows,owner,id,"id:8").mine],[rows[1]]);
});

test("Name만 거절되면 연락처를 유지하고 저장 후에도 같은 속성으로 다시 읽는다", async t => {
  const {op,calls}=setup(t,{failure:()=>{
    const {url,method}=calls.at(-1);
    if (url.includes("/fields?")) return Response.json({value:[
      {InternalName:"Title",TypeAsString:"Text"},
      {InternalName:"AssignedTo",TypeAsString:"User",SelectionMode:1},
    ]});
    if (url.includes("/Name")) return new Response(null,{status:400});
    if (url.endsWith("/contextinfo")) return Response.json({FormDigestValue:"digest"});
    if (method==="POST") return new Response(null,{status:204});
    const item={Id:1,AssignedToId:7,AssignedTo:{Title:"행사 운영",EMail:"team@contoso.sharepoint.com",Department:"접수"}};
    if (url.includes("/items?")) return Response.json({value:[item]});
    if (url.includes("/items(1)?")) return Response.json(item);
    return Response.json({Title:"행사",ItemCount:1});
  }});
  await op["add-list"]({url:page});
  const result=await finish(()=>op.items());
  const job=await op["update-item"]({...target,etag:'"1"',values:{Title:"행사장 확인"}});
  const saved=await finish(()=>op["update-status"](job));
  for (const row of [result.items[0],saved.result.item]) {
    assert.deepEqual(row._contacts.AssignedTo,{email:"team@contoso.sharepoint.com",department:"접수"});
  }
  const queries=calls.filter(c=>c.method==="GET" && c.url.includes("/items"));
  assert.equal(queries.length,3);
  assert.match(queries[0].url,/AssignedTo\/Name/);
  for (const {url} of queries.slice(1)) {
    assert.doesNotMatch(url,/AssignedTo\/Name/);
    assert.match(url,/AssignedTo\/EMail,AssignedTo\/Department/);
  }
});

test("화면 전용 사용자·댓글 수 조회는 목록과 분리하고 400이나 값 누락 시 목록을 유지한다", async t => {
  const manifest = JSON.parse(await readFile(new URL("../litzio-plugin.json",import.meta.url)));
  for (const name of ["current-user","comment-counts"]) {
    assert.equal(manifest.operations.find(o=>o.id===name).assistant,false);
  }
  let mode="ok";
  const {op,calls}=setup(t,{failure:()=>{
    const url=calls.at(-1).url;
    if (url.includes("/currentuser?")) return Response.json({Id:7});
    if (url.includes("/fields?")) return Response.json({value:[{InternalName:"AssignedTo",TypeAsString:"UserMulti"}]});
    if (url.includes("OData__CommentCount")) {
      if (mode==="400") return new Response(null,{status:400});
      return Response.json({value:[{Id:1,OData__CommentCount:mode==="ok"?4:null},{Id:9,OData__CommentCount:10}]});
    }
    if (url.includes("/items?")) return Response.json({value:[
      {Id:1,AssignedToId:{results:[5,7]},AssignedTo:{results:[{Title:"행사 안내",PrincipalType:8},{Title:"행사 운영"}]}},
      {Id:2,AssignedToId:[7],AssignedTo:[{Title:"행사 운영"}]},
    ]});
    return Response.json({Title:"행사"});
  }});
  await op["add-list"]({url:page});
  const result=await finish(()=>op.items());
  assert.match(calls.at(-1).url,/AssignedToId/);
  assert.ok(!calls.some(c=>c.url.includes("CommentCount")));
  assert.deepEqual(result.items[0]._members.AssignedTo.map(p=>[p.id,p.group]),[[5,true],[7,false]]);
  assert.equal((await op["current-user"](target)).id,7);
  assert.deepEqual(await op["comment-counts"](target),{counts:{1:4}});
  assert.match(calls.at(-1).url,/\$select=Id,OData__CommentCount.*\$top=2/);
  mode="400";
  assert.deepEqual(await op["comment-counts"](target),{});
  mode="missing";
  assert.deepEqual(await op["comment-counts"](target),{counts:{}});
  assert.deepEqual(await op.items(),result);
});

test("화면 저장·되돌리기의 목록 주소는 선택 사항이며 전환 전후의 다른 목록에 쓰지 않는다", async t => {
  const manifest=JSON.parse(await readFile(new URL("../litzio-plugin.json",import.meta.url)));
  const schema=manifest.operations.find(o=>o.id==="update-item").inputSchema;
  assert.equal(schema.properties.endpoint.type,"string");
  assert.ok(!schema.required.includes("endpoint"));
  const started=Promise.withResolvers(), digest=Promise.withResolvers();
  const {op,calls}=setup(t,{failure:()=>{
    const url=calls.at(-1).url;
    if (url.endsWith("/contextinfo")) { started.resolve(); return digest.promise; }
    if (url.includes("/fields?")) return Response.json({value:[{InternalName:"Title",TypeAsString:"Text"}]});
    return Response.json({value:[]});
  }});
  await op["add-list"]({url:page});
  await finish(()=>op.items());
  const input={...target,etag:'"1"',values:{Title:"행사 준비"}};
  const job=await op["update-item"](input);
  await started.promise;
  await op["add-list"]({url:page.replace("Tasks","Notes"),select:true});
  digest.resolve(Response.json({FormDigestValue:"digest"}));
  assert.equal((await finish(()=>op["update-status"](job))).code,"changed");
  const retry=await op["update-item"](input);
  assert.equal((await finish(()=>op["update-status"](retry))).code,"changed");
  assert.ok(!calls.some(c=>c.headers.get("x-http-method")==="MERGE"));
});

const alternate = page.replace("events","welcome");
const staff = [
  {InternalName:"Title",TypeAsString:"Text"},
  {InternalName:"Staff",TypeAsString:"User",SelectionMode:1},
  {InternalName:"Status",TypeAsString:"Choice",Choices:["접수","완료"]},
];
const eventItem = (id,owner) => ({Id:id,Title:"행사 안내",StaffId:owner,Staff:{Title:"행사 운영"},Status:"접수","odata.etag":'"1"'});
async function register(op,url) {
  const {added,lists}=await op["add-list"]({url});
  return {listId:added,endpoint:lists.find(l=>l.id===added).itemsUrl,home:api,session:"screen",request:"first"};
}
async function loadWork(op,input) {
  await op["work-list"](input);
  return finish(()=>op["work-list"]({...input,poll:true}));
}

test("등록 목록별 열 연결과 사이트별 사용자 ID를 적용하고 같은 사이트의 조회와 열 정보를 재사용한다",async t=>{
  const {op,calls}=setup(t,{failure:()=>{
    const {url}=calls.at(-1);
    if (url.includes("/fields?")) return Response.json({value:[{InternalName:"Owner",TypeAsString:"User"},...staff]});
    if (url.includes("/currentuser?")) return Response.json({Id:url.includes("/welcome/")?19:7});
    if (url.includes("/items?")) return Response.json({value:[eventItem(1,7),{...eventItem(2,19),Staff:{Title:"행사 운영",PrincipalType:8}}]});
    return Response.json({Title:"행사 준비"});
  }});
  const home=await register(op,page);
  const first=await register(op,alternate);
  const second=await register(op,alternate.replace("Tasks","Notes"));
  const third=await register(op,page.replace("Tasks","Notes"));
  await finish(()=>op.items());
  const read=async input=>(await loadWork(op,{...input,roles:{owner:"Staff"}})).result.items.map(r=>r._id);
  assert.deepEqual(await Promise.all([op["current-user"]({endpoint:home.endpoint,session:home.session}),read(first),read(second),read(third)]),[{id:7},[2],[2],[1]]);
  assert.equal(calls.filter(c=>c.url.includes("currentuser")).length,2);
  const queries=calls.filter(c=>c.url.includes("/items?")).slice(1);
  assert.equal(queries.length,3);
  for (const {url} of queries) {
    const params=new URL(url).searchParams;
    assert.equal(params.get("$filter"),"StaffId eq "+(url.includes("/welcome/")?19:7));
    assert.equal(params.get("$top"),"500");
  }
  await op.refresh();
  await finish(()=>op.items());
  assert.deepEqual(await read({...first,request:"next"}),[2]);
  assert.equal(calls.filter(c=>c.url.includes("welcome") && c.url.includes("/fields?")).length,2);
  assert.equal(calls.filter(c=>c.url.includes("welcome") && c.url.includes("currentuser")).length,2);
  assert.equal((await op.lists()).current,home.listId);
});

test("거르기 오류만 최근 항목으로 대체하고 Name·연락처·확장을 차례로 뺀다",async t=>{
  const {op,calls}=setup(t,{settings:{authMode:"cookie",maxItems:2},failure:()=>{
    const {url}=calls.at(-1);
    if (url.includes("/fields?")) return Response.json({value:staff});
    if (url.includes("/currentuser?")) return Response.json({Id:7});
    if (url.includes("/items?")) {
      if (url.includes("$filter")) return new Response(null,{status:400});
      return Response.json({value:[eventItem(3,7),eventItem(2,8),eventItem(1,7)]});
    }
    return Response.json({Title:"행사 준비"});
  }});
  await register(op,page);
  const next=await register(op,alternate);
  await finish(()=>op.items());
  const {result}=await loadWork(op,next);
  assert.equal(result.diagnostics.recent,2);
  assert.equal(result.diagnostics.truncated,true);
  assert.deepEqual(result.items.map(r=>r._id),[3]);
  const queries=calls.filter(c=>c.url.startsWith(next.endpoint+"?")).map(c=>c.url);
  assert.deepEqual(queries.map(q=>["/Name","/EMail","$expand","$filter"].map(k=>q.includes(k))),[
    [true,true,true,true],[false,true,true,true],[false,false,true,true],[false,false,false,true],[true,true,true,false],
  ]);
  assert.ok(queries.every(q=>q.includes("$top=2&$orderby=Id desc")));
});

test("시간 초과·권한·삭제·일반 오류·제외·색인 거부와 정상 목록은 서로 독립이다",async t=>{
  const {op,calls}=setup(t,{failure:()=>{
    const {url}=calls.at(-1);
    if (url.includes("/fields?")) return Response.json({value:url.includes("Missing")?staff.slice(0,1):url.includes("Unknown")?staff.slice(0,2):staff});
    if (url.includes("/currentuser?")) return Response.json({Id:7});
    if (url.includes("/items?")) {
      if (url.includes("Slow")) throw new DOMException("","TimeoutError");
      for(const status of [403,404,500]) if(url.includes("Fail"+status)) return new Response(null,{status});
      if(url.includes("Limit") && url.includes("$filter")) return Response.json({"odata.error":{code:"-2147024860, Microsoft.SharePoint.SPQueryThrottledException"}},{status:500});
      return Response.json({value:[eventItem(1,7)]});
    }
    return Response.json({Title:"행사 준비"});
  }});
  await register(op,page);
  const inputs=[];
  for(const list of ["Slow","Fail403","Fail404","Fail500","Missing","Unknown","Limit","Notes"]) {
    inputs.push(await register(op,page.replace("Tasks",list)));
  }
  const before=await finish(()=>op.items());
  const results=await Promise.all(inputs.map(input=>loadWork(op,input)));
  assert.deepEqual(results.map(r=>r.code || r.result.excluded || r.result.diagnostics.recent || r.state),
    ["timeout","auth_rejected","list_not_found","sharepoint_error","noOwner","unknown",1,"succeeded"]);
  assert.deepEqual(await op.items(),before);
  assert.equal(calls.filter(c=>c.url.includes("/items?") && !c.url.includes("$filter")).length,2);
});

test("등록되지 않은 목록, ID·주소 불일치, 다른 출처는 인증과 읽기·쓰기 전에 차단한다",async t=>{
  const {op,calls}=setup(t);
  const home=await register(op,page);
  const next=await register(op,alternate);
  const foreign=await register(op,alternate.replace(".com/",".com:8443/"));
  await finish(()=>op.items());
  const before=calls.length;
  for(const input of [foreign,{...next,listId:"missing"},{...next,endpoint:home.endpoint}]) {
    const data={...input,id:1,etag:'"1"',values:{Title:"안내"},query:"행사",text:"확인"};
    for(const name of ["work-list","work-update","work-people"]) await assert.rejects(op[name](data),{code:input===foreign?"secret_origin":"changed"});
    for(const name of ["comments","add-comment"]) assert.ok((await op[name](data)).error);
    assert.deepEqual(await op["comment-counts"](data),{});
  }
  assert.equal(calls.length,before);
  const manifest=JSON.parse(await readFile(new URL("../litzio-plugin.json",import.meta.url)));
  for(const name of ["screen-list","work-list","work-update","work-people"]) assert.equal(manifest.operations.find(o=>o.id===name).assistant,false);
});

test("연 목록 포함 10개, 동시에 3개, 다른 목록마다 최대 500건을 넘지 않는다",async t=>{
  let active=0,peak=0;
  const {op,calls}=setup(t,{failure:async()=>{
    const {url}=calls.at(-1);
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    if(url.includes("/fields?")) return Response.json({value:staff});
    if(url.includes("/currentuser?")) return Response.json({Id:7});
    if(url.includes("/items?")) return Response.json({value:Array.from({length:500},(_,i)=>eventItem(i+1,7)),
      ...(url.includes("$filter") && {"odata.nextLink":"?page=2"})});
    return Response.json({Title:"행사 준비"});
  }});
  await register(op,page);
  const inputs=[];
  for(let i=1;i<=10;i++) inputs.push(await register(op,page.replace("Tasks","Tasks"+i)));
  await finish(()=>op.items());
  await assert.rejects(op["work-list"](inputs.pop()),{code:"changed"});
  const results=await Promise.all(inputs.map(input=>loadWork(op,input)));
  assert.equal(peak,3);
  assert.ok(results.every(r=>r.result.items.length===500 && r.result.diagnostics.truncated));
  assert.ok(!calls.some(c=>c.url.includes("page=2")));
});

test("같은 번호의 수정·완료·되돌리기·사람 검색·댓글은 지정한 목록에만 적용한다",async t=>{
  const row=eventItem(1,8);
  let version=1;
  const {op,calls}=setup(t,{failure:()=>{
    const {url,method,body}=calls.at(-1);
    if (url.includes("/fields?")) return Response.json({value:staff});
    if (url.includes("/currentuser?")) return Response.json({Id:8});
    if (url.includes("OData__CommentCount")) return Response.json({value:[{Id:1,OData__CommentCount:2}]});
    if (url.endsWith("/contextinfo")) return Response.json({FormDigestValue:"digest"});
    if (url.includes("PickerSearchUser")) return Response.json({value:"[]"});
    if (url.includes("/Comments")) return Response.json(method==="POST"?{text:"확인"}:{value:[]});
    if (url.includes("/items(1)")) {
      if (method==="GET") return Response.json(row);
      Object.assign(row,JSON.parse(body),{"odata.etag":JSON.stringify(String(++version))});
      return new Response(null,{status:204});
    }
    if (url.includes("/items?")) return Response.json({value:[row]});
    return Response.json({Title:"행사 준비"});
  }});
  const home=await register(op,page);
  const input=await register(op,alternate);
  const before=await finish(()=>op.items());
  const start=calls.length;
  const {result}=await loadWork(op,input);
  let item=result.items[0];
  const dest={listId:input.listId,endpoint:input.endpoint,id:1};
  for (const values of [{Title:"입구 안내"},{Status:"완료"},{Status:"접수"}]) {
    const job=await op["work-update"]({...dest,values,etag:item._etag});
    const saved=await finish(()=>op["update-status"](job));
    assert.equal(saved.state,"succeeded");
    item=saved.result.item;
    for (const [key,value] of Object.entries(values)) assert.equal(item[key],value);
  }
  await op["work-people"]({...dest,query:"행사"});
  assert.deepEqual(await op["comment-counts"](dest),{counts:{1:2}});
  assert.deepEqual(await op.comments(dest),{comments:[]});
  assert.equal((await op["add-comment"]({...dest,text:"확인"})).comment.text,"확인");
  assert.equal((await op.lists()).current,home.listId);
  assert.deepEqual(await op.items(),before);
  const requests=calls.slice(start);
  assert.ok(requests.every(c=>c.url.startsWith(site.replace("events","welcome")+"/")));
  assert.ok(requests.some(c=>c.url.includes("PickerSearchUser")));
  assert.ok(requests.some(c=>c.url===input.endpoint+"(1)/Comments" && c.method==="POST"));
  assert.deepEqual(requests.filter(c=>c.headers.has("if-match")).map(c=>c.headers.get("if-match")),['"1"','"2"','"3"']);
});

test("다른 목록 저장 중 선택을 전환해도 최초 등록에만 쓰고, 등록을 빼면 중단한다",async t=>{
  for (const remove of [false,true]) {
    const started=Promise.withResolvers(), digest=Promise.withResolvers();
    const {op,calls}=setup(t,{failure:()=>{
      const {url,method}=calls.at(-1);
      if (url.includes("/fields?")) return Response.json({value:staff});
      if (url.endsWith("/contextinfo")) { started.resolve(); return digest.promise; }
      if (method==="POST") return new Response(null,{status:204});
      return Response.json(eventItem(1,7));
    }});
    await register(op,page);
    const input=await register(op,alternate);
    const third=await register(op,page.replace("Tasks","Notes"));
    const job=await op["work-update"]({...input,id:1,values:{Title:"접수 안내"},etag:'"1"'});
    await started.promise;
    await op["select-list"]({id:third.listId});
    if (remove) await op["remove-list"]({id:input.listId});
    digest.resolve(Response.json({FormDigestValue:"digest"}));
    const saved=await finish(()=>op["update-status"](job));
    assert.equal(saved.code || saved.state,remove?"changed":"succeeded");
    assert.deepEqual(calls.filter(c=>c.headers.has("if-match")).map(c=>c.url),remove?[]:[input.endpoint+"(1)"]);
  }
});

test("전환·삭제·로그아웃 전에 시작한 할 일 결과를 나중에 꺼낼 수 없다",async t=>{
  for(const action of ["select-list","remove-list","signout"]) {
    const started=Promise.withResolvers(),pending=Promise.withResolvers();
    const {op,calls}=setup(t,{failure:()=>{
      const {url}=calls.at(-1);
      if(url.includes("/fields?")) return Response.json({value:staff});
      if(url.includes("/currentuser?")) return Response.json({Id:7});
      if(url.includes("/items?") && url.includes("welcome")) {started.resolve();return pending.promise;}
      return Response.json({value:[]});
    }});
    await register(op,page);
    const input=await register(op,alternate);
    await finish(()=>op.items());
    await op["work-list"](input);
    await started.promise;
    await op[action]({id:input.listId});
    pending.resolve(Response.json({value:[eventItem(1,7)]}));
    await new Promise(resolve=>setImmediate(resolve));
    await assert.rejects(op["work-list"]({...input,poll:true}),{code:"changed"});
  }
});

async function screenList(op, refresh=false, session="screen") {
  await op["screen-list"]({session,refresh});
  return finish(()=>op["screen-list"]({session}));
}

const choicesOf = result => result.fields.find(f=>f.key==="Status").choices;
const eventFields = choices => Response.json({value:[...staff.slice(0,2),{...staff[2],Choices:choices}]});

test("새로 고침으로 연 목록과 다른 목록의 새 선택지를 읽고 범위·목록 전환 때 재사용한다",async t=>{
  let choices=["접수","완료"];
  const {op,calls}=setup(t,{failure:()=>{
    const {url}=calls.at(-1);
    if (url.includes("/fields?")) return eventFields(choices);
    if (url.includes("/currentuser?")) return Response.json({Id:7});
    return Response.json({value:[eventItem(1,7)]});
  }});
  await register(op,page);
  const other=await register(op,alternate);
  const reads=()=>calls.filter(c=>c.url.includes("/fields?")).length;
  assert.deepEqual(choicesOf(await screenList(op)),choices);
  assert.deepEqual(choicesOf((await loadWork(op,other)).result),choices);
  choices=["접수","검토 중","완료"];
  assert.deepEqual(choicesOf(await screenList(op,true)),choices);
  assert.deepEqual(choicesOf((await loadWork(op,{...other,request:"refresh"})).result),choices);
  assert.equal(reads(),4);
  await loadWork(op,{...other,request:"scope"});
  await op["select-list"]({id:other.listId});
  assert.deepEqual(choicesOf(await screenList(op)),choices);
  assert.equal(reads(),4);
  await screenList(op,true,"new");
  assert.equal(reads(),5);
});

test("항목 조회가 실패한 목록을 다시 읽으면 그 목록의 열만 갱신한다",async t=>{
  let fail=true;
  const {op,calls}=setup(t,{failure:()=>{
    const {url}=calls.at(-1);
    if (url.includes("/fields?")) return eventFields(fail?["접수","완료"]:["접수","보류","완료"]);
    if (url.includes("/currentuser?")) return Response.json({Id:7});
    if (fail && url.includes("/welcome/") && url.includes("/items?")) return new Response(null,{status:403});
    return Response.json({value:[eventItem(1,7)]});
  }});
  await register(op,page);
  const other=await register(op,alternate);
  const third=await register(op,page.replace("Tasks","Notes"));
  await screenList(op);
  await loadWork(op,third);
  assert.equal((await loadWork(op,other)).code,"auth_rejected");
  fail=false;
  const start=calls.length;
  const retry=await loadWork(op,{...other,request:"retry"});
  assert.deepEqual(choicesOf(retry.result),["접수","보류","완료"]);
  assert.deepEqual(choicesOf((await loadWork(op,{...third,request:"scope"})).result),["접수","완료"]);
  assert.deepEqual(choicesOf(await screenList(op)),["접수","완료"]);
  const fields=calls.slice(start).filter(c=>c.url.includes("/fields?"));
  assert.equal(fields.length,1);
  assert.ok(fields[0].url.includes("/welcome/"));
});

test("새로 고침 전 열 조회가 뒤늦게 성공하거나 실패해도 새 선택지를 유지한다",async t=>{
  for (const status of [200,403]) {
    const started=Promise.withResolvers(),old=Promise.withResolvers();
    let first=true;
    const {op,calls}=setup(t,{failure:()=>{
      const {url}=calls.at(-1);
      if (url.includes("/fields?")) {
        if (first && url.includes("/welcome/")) {first=false;started.resolve();return old.promise;}
        return eventFields(["접수","검토 중","완료"]);
      }
      if (url.includes("/currentuser?")) return Response.json({Id:7});
      return Response.json({value:[eventItem(1,7)]});
    }});
    await register(op,page);
    const other=await register(op,alternate);
    await screenList(op);
    await op["work-list"](other);
    await started.promise;
    await screenList(op,true);
    const next=await loadWork(op,{...other,request:"refresh"});
    assert.deepEqual(choicesOf(next.result),["접수","검토 중","완료"]);
    old.resolve(status===200 ? eventFields(["접수","완료"]) : new Response(null,{status}));
    await new Promise(resolve=>setImmediate(resolve));
    await op["select-list"]({id:other.listId});
    assert.deepEqual(choicesOf(await screenList(op)),["접수","검토 중","완료"]);
    assert.equal(calls.filter(c=>c.url.includes("/welcome/") && c.url.includes("/fields?")).length,2);
  }
});
