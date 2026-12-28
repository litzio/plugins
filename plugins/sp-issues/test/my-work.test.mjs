import assert from "node:assert/strict";
import test from "node:test";
import { listRow, listRoles } from "../list.mjs";
import { assignments, checkComments, mergeWork, stageFor, target, workRow, compareComments, groupWork, readCount, rememberComments, restoreTabs } from "../my-work.mjs";

const today = "2026-12-28";
const owner = {key:"AssignedTo",type:"UserMulti"};
const roles = listRoles([owner,{key:"Status",type:"Choice"},{key:"DueDate",type:"DateTime"}]);
const row = (_id,DueDate,people=[],Status="접수") =>
  listRow({_id,DueDate,Status,_members:{AssignedTo:people}},roles,today);

test("어제·오늘·일요일·다음 월요일·마감 없음, 오래된 마감부터, 완료 분리", () => {
  const dates = ["2027-01-04",null,"2026-12-27",today,"2027-01-03","2026-12-10"];
  const rows = dates.map((v,i)=>row(i,v));
  const {groups,pending,completed} = groupWork([...rows,row(6,null,[],"완료")],roles,today);
  assert.deepEqual([...groups.values()].map(list=>list.map(r=>r.key)),[[5,2],[3],[4],[0],[1]]);
  assert.deepEqual(pending.map(r=>r.key),[5,2,3,4,0,1]);
  assert.deepEqual(completed.map(r=>r.key),[6]);
  const plain = groupWork([rows[0],row(7,null,[],"검토 중")],{planEnd:null},today);
  assert.deepEqual([...plain.groups.keys()],["status:접수","status:검토 중"]);
});

test("동명이인과 여러 사람은 ID로만 판정하고 그룹·사람 아닌 열·조회 실패를 구별", () => {
  const person = id=>({name:"행사 안내",id});
  const rows=[row(1,null,[person(1)]), row(2,null,[person(1),person(2)])];
  assert.deepEqual([...assignments(rows,owner,2).mine],[rows[1]]);
  assert.equal(assignments(rows,owner,null).reason,"noUser");
  assert.equal(assignments(rows,null,1).reason,"noOwner");
  assert.equal(assignments(rows,{...owner,type:"Text"},1).reason,"notPerson");
  const group = row(3,null,[{...person(2),group:true}]);
  assert.equal(assignments([group],owner,1).reason,"groups");
  assert.deepEqual([...assignments([group,...rows],owner,2).mine],[group,rows[1]]);
  assert.deepEqual([...assignments(rows,owner,null,"id:2").mine],[rows[1]]);
});

test("종류 판정이 바뀌어도 같은 ID의 저장된 담당자를 복원한다", () => {
  for (const group of [true,false,null]) {
    const entry=row(1,null,[{id:7,name:"행사 운영",group}]);
    for (const picked of ["group:7","id:7"]) {
      const result=assignments([entry],owner,8,picked);
      assert.deepEqual([...result.mine],[entry]);
      assert.equal(result.manual,"행사 운영");
      assert.equal(result.selected,result.options[0].value);
    }
    assert.equal(assignments([entry],owner,7).uncertain,false);
  }
});

test("사용자 확인 중에는 저장된 보기만 복원하고 첫 탭 선택은 보류한다", () => {
  const full={...roles,planStart:{}};
  for (const tab of ["list","overview","work"]) assert.equal(restoreTabs({tab},full,undefined).tab,tab);
  assert.deepEqual(restoreTabs({view:"weekly"},full,undefined),{tab:"overview",sub:"weekly"});
  assert.equal(restoreTabs({},full,undefined).tab,null);
});

test("이전 보기와 마지막 하위 탭, 날짜·상태와 미완료 유무에 따른 첫 보기", () => {
  const full = {...roles,planStart:{}};
  for (const view of ["list","weekly","timeline"]) {
    const result=restoreTabs({view},full,4);
    assert.equal(result.tab,view==="list"?"list":"overview");
    if(view!=="list") assert.equal(result.sub,view);
  }
  assert.deepEqual(restoreTabs({tab:"work",sub:"weekly"},full,0),{tab:"work",sub:"summary"});
  assert.equal(restoreTabs({tab:"list",sub:"timeline"},full,0).sub,"summary");
  assert.equal(restoreTabs({tab:"overview",sub:"timeline"},full,0).sub,"timeline");
  assert.equal(restoreTabs({tab:"work",overviewSub:"weekly"},full,0).sub,"weekly");
  assert.deepEqual(restoreTabs({tab:"overview",overviewSub:"weekly"},{},0),{tab:"overview",sub:"summary"});
  assert.equal(restoreTabs({view:"timeline"},roles,4).sub,"weekly");
  assert.equal(restoreTabs({},roles,4).tab,"work");
  assert.equal(restoreTabs({},roles,0).tab,"list");
  assert.equal(restoreTabs({},{},4).tab,"list");
});

test("댓글 수가 없는 항목만 급한 순으로 30건, 동시 4건, 실패와 불완전한 쪽은 미확인", async () => {
  const ids=Array.from({length:62},(_,i)=>62-i);
  let active=0, peak=0;
  const calls=[];
  const {found,failed}=await checkComments(ids,async()=>({62:0,61:2,60:null}),async id=>{
    calls.push(id);
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    if(id===60) throw Error();
    return {comments:[],cursor:id===59?"more":null};
  },()=>true);
  assert.deepEqual(calls,ids.slice(2,32));
  assert.equal(peak,4);
  assert.equal(found.get(62).n,0);
  assert.equal(found.get(58).source,"page");
  assert.equal(failed,32);
});

test("처음 본 수, 읽기 전 재조회, 내 댓글 제외, 다른 단위의 수, 목록별 저장 상한", () => {
  const total=n=>({source:"total",n});
  const first=compareComments(undefined,total(20));
  assert.equal(first.unread,0);
  const later=compareComments(first.seen,total(22));
  assert.equal(later.unread,2);
  assert.equal(compareComments(later.seen,total(22)).unread,2);
  const posted=readCount(total(22),5,true,true);
  assert.equal(compareComments(posted,total(23)).unread,0);
  assert.equal(compareComments(posted,total(24)).unread,1);
  const page=readCount(null,2,false,false);
  assert.equal(compareComments(page,total(23)).unread,0);
  assert.equal(compareComments(total(1),page).unread,0);
  assert.equal(compareComments(readCount(page,3,false,true),{source:"page",n:3}).unread,0);
  const saved=rememberComments({},"행사",new Map([[1,total(2)],[2,total(3)]]));
  assert.deepEqual(rememberComments(saved,"안내",new Map([[2,total(4)]]),2),{행사:[[2,total(3)]],안내:[[2,total(4)]]});
});

test("다른 목록에서 같은 번호를 가진 행도 자기 사이트의 ID와 열 연결로 분류한다",()=>{
  const g={labels:{Delay_End:"마감 지남",OnTrack_Wait:"예정"},missing:"미지정",untitled:"제목 없음"};
  const make=(endpoint,user,assigned,fields,values)=>workRow({
    _id:1,_members:{AssignedTo:[{id:assigned,group:true}]},...values,
  },{list:{endpoint},listId:endpoint,user},listRoles(fields),today,g,{none:"-"});
  const dates=[owner,{key:"ActualStart",type:"DateTime",editable:true},{key:"ActualEnd",type:"DateTime",editable:true},
    {key:"DueDate",type:"DateTime"}];
  const choices=[owner,{key:"Status",type:"Choice",choices:["접수","완료"],editable:true}];
  const home=make("행사",7,7,dates,{DueDate:"2026-12-27"});
  const next=make("안내",8,8,choices,{Status:"접수"});
  const another=make("접수",9,7,dates,{DueDate:"2026-12-25"});
  const {work}=mergeWork([home],home.roles,7,{rows:[next,another]},today);
  assert.deepEqual(work.pending,[home,next]);
  assert.deepEqual(work.groups.get("undated"),[next]);
  const held=mergeWork([home],home.roles,7,{rows:[next,another],held:["안내"]},today);
  assert.deepEqual(held.work.pending,[home]);
  assert.equal(held.waiting,1);
  assert.deepEqual(held.pending,[home,next]);
  assert.notEqual(home.identity,next.identity);
  assert.equal(stageFor(home).key,"ActualStart");
  assert.equal(stageFor(next).key,"Status");
  assert.equal(stageFor({...next,done:true}),null);
  assert.deepEqual(target(next),{endpoint:"안내",listId:"안내"});
});

test("그룹과 유형 미상은 따로 알리되 사용자 ID가 일치하면 어떤 유형도 빠지지 않는다",()=>{
  for (const group of [true,null,false]) {
    const item=row(1,today,[{id:7,group}]);
    const other=assignments([item],owner,8);
    assert.equal(other.groups,group===true);
    assert.equal(other.untyped,group===null);
    const mine=assignments([item],owner,7);
    assert.equal(mine.uncertain,false);
    assert.ok(mine.mine.has(item));
  }
});

test("여러 목록의 댓글 첫 쪽은 같은 번호도 구분하고 합산 30건을 넘지 않는다",async()=>{
  const ids=["행사","안내","접수"].flatMap(endpoint=>Array.from({length:15},(_,i)=>JSON.stringify([endpoint,i+1])));
  const calls=[];
  const {found,failed}=await checkComments(ids,async()=>({[ids[0]]:3}),async key=>{
    calls.push(key);
    return {comments:[]};
  },()=>true);
  assert.deepEqual(calls,ids.slice(1,31));
  assert.equal(failed,14);
  assert.deepEqual(found.get(ids[0]),{source:"total",n:3});
  assert.deepEqual(found.get(ids[15]),{source:"page",n:0});
});
