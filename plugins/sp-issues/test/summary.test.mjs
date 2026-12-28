import test from "node:test";
import assert from "node:assert/strict";
import { day, isoDay, listRoles, listRow } from "../list.mjs";
import { buildSummary, groupLabel, summaryBaseline, summaryPeriod, SUMMARY_TEXT } from "../summary.mjs";

const monday = "2026-12-28";
const date = n => isoDay(day(monday)+n);
const full = ["Task","KPI","Group","Status","StartDate","DueDate","ActualStart","ActualEnd","Modified","Created"];
function summary(items,keys=full,today=monday,period="7",previous) {
  const fields = [{key:"Title",type:"Text"},...keys.map(key => typeof key==="string" ?
    {key,type:["Group","Task","KPI","Status","Owner"].includes(key) ? "Text":"DateTime"} : key)];
  const roles = listRoles(fields);
  const rows = items.map((raw,i) => listRow({_id:i+1,...raw},roles,today));
  return buildSummary(rows,roles,fields,today,summaryPeriod({summaryPeriod:period},previous,today));
}
const ids = (model,key) => model.sections.get(key)?.rows.map(r=>r.key);

for (const [n,name] of [[0,"월요일"],[4,"금요일"],[6,"일요일"]]) test(name+"부터 일요일까지, 다음 월요일부터 일요일까지",()=>{
  const data = Array.from({length:15},(_,i)=>({DueDate:date(i)}));
  const model = summary([...data,{DueDate:date(n),ActualEnd:date(n)}],full,date(n));
  assert.deepEqual(ids(model,"today"),[n+1]);
  assert.deepEqual(ids(model,"week"),[1,2,3,4,5,6,7].slice(n));
  assert.deepEqual(ids(model,"next"),[8,9,10,11,12,13,14]);
  assert.equal(model.metrics.find(x=>x.key==="week"),model.upcoming[0]);
});

test("오늘 포함 7일과 14일, 지연은 예정일 다음 날부터, 완료와 미래 제외",()=>{
  const items = Array.from({length:16},(_,i)=>({DueDate:date(-i),Created:date(1-i)}));
  items.push({DueDate:date(1),StartDate:date(-7)},{DueDate:date(-1),ActualEnd:monday});
  const model=summary(items);
  assert.deepEqual(ids(model,"created"),[2,3,4,5,6,7,8]);
  assert.deepEqual(ids(model,"newLate"),[8,7,6,5,4,3,2,17]);
  assert.deepEqual(ids(model,"newDone"),[18]);
  assert.equal(ids(summary(items,full,monday,"14"),"created").length,14);
});

test("과제 우선, 빈 값은 마지막, 지연 일수 순과 상태, KPI가 하나일 때만 표시",()=>{
  const model=summary([
    {Task:"안내",DueDate:date(2),StartDate:date(-3)},
    {Task:"등록",DueDate:monday},
    {Task:"홍보",DueDate:date(-1),KPI:"20명"},
    {Task:"장소",DueDate:date(-4),Group:"예약",KPI:"10명"},
    {Task:"장소",DueDate:monday,KPI:"20명"},
    {Task:"장소",ActualEnd:monday},
    {Task:"좌석",DueDate:date(1)},
    {Task:"다과",ActualEnd:monday},
    {Task:"행사"},
    {DueDate:date(-9)},
  ]);
  assert.deepEqual(model.groups.map(x=>[x.name,x.state]),[
    ["장소","overdue"],["홍보","overdue"],["등록","today"],["안내","slow"],["행사","undated"],
    ["좌석","clear"],["다과","done"],["","overdue"],
  ]);
  assert.deepEqual(model.groups.map(x=>groupLabel(x,SUMMARY_TEXT.ko)),[
    "마감 넘김 1","마감 넘김 1","오늘 마감 1","시작 늦음 1","마감일 없음 1","넘긴 마감 없음","완료","마감 넘김 1",
  ]);
  const [first,second]=model.groups;
  assert.equal(first.kpi,"");
  assert.equal(second.kpi,"20명");
  assert.equal(first.counts.today,1);
  assert.equal(first.counts.overdue,1);
  assert.equal(first.next.key,5);
  assert.deepEqual(ids(model,first.key),[4,5,6]);
  assert.equal(model.affected,3);
  for(const key of ["overdue","today","undated","done"]){
    const metric=model.metrics.find(x=>x.key===key);
    assert.equal(metric.rows,model.sections.get(key).rows);
    assert.equal(metric.rows.length,model.groups.reduce((n,x)=>n+x.counts[key],0));
  }
});

test("실제 종료일이 없으면 최근에 바뀐 완료 항목의 수정일만 쓰고, 근거가 없으면 생략",()=>{
  const data=[{Group:"행사",Status:"완료",Modified:monday},{Status:"접수",Modified:date(-1)}];
  const model=summary(data,["Group","Status","Modified"]);
  assert.equal(model.group.key,"Group");
  assert.equal(model.upcoming.length,0);
  assert.deepEqual(ids(model,"status:완료"),[1]);
  assert.deepEqual(ids(model,"updatedDone"),[1]);
  const {key,field}=model.sections.get("updatedDone");
  assert.equal(field.key,"Modified");
  assert.equal(SUMMARY_TEXT.ko[key],"최근에 바뀐 완료 항목");
  assert.equal(SUMMARY_TEXT.ko.stamps[key],"수정");
  assert.equal(ids(model,"newDone"),undefined);
  assert.equal(summary(data,["Status"]).recent.length,0);
  const plain=summary(data,["Group","Modified","Created"]);
  assert.deepEqual(plain.recent.map(x=>x.key),["changed"]);
  assert.equal(plain.metrics.length,0);
});

test("마지막으로 본 뒤는 첫 방문에 숨기고 이후 같은 날에도 시각을 구별한다",()=>{
  const seen=new Date(monday+"T11:00:00").getTime();
  const prefs={summaryPeriod:"since"};
  assert.equal(summaryPeriod(prefs,null,monday).period,"7");
  const data=["10:59:59","11:00:00","11:00:01"].map(time=>({Modified:monday+"T"+time}));
  const model=summary(data,["Modified"],monday,"since",seen);
  assert.equal(model.range.since,seen);
  assert.deepEqual(ids(model,"changed"),[3]);
  assert.equal(summaryPeriod({...prefs,summarySeen:seen+1000},seen,monday).since,seen);
});

for (const today of [monday,date(1)]) test(today+" 조회 시 마지막 방문일의 날짜만 있는 완료·시작을 포함한다",()=>{
  const seen=new Date(monday+"T09:00:00").getTime();
  const fields=["DueDate","ActualEnd",{key:"ActualStart",type:"DateTime",dateOnly:true}];
  const model=summary([
    {ActualEnd:date(-1)},{ActualEnd:monday},{ActualStart:monday+"T00:00:00Z"},
    {ActualEnd:monday+"T09:00:00"},{ActualEnd:monday+"T09:00:01"},
    {DueDate:date(-1)},{DueDate:monday},
  ],fields,today,"since",seen);
  assert.deepEqual(ids(model,"newDone"),[5,2]);
  assert.deepEqual(ids(model,"started"),[3]);
  assert.deepEqual(ids(model,"newLate"),today===monday ? [] : [7]);
});

test("목록을 바꿨다가 돌아와도 화면을 닫기 전에는 최초 기준과 첫 방문 여부를 유지한다",()=>{
  const baselines=new Map();
  const seen=new Date(monday+"T09:00:00").getTime();
  assert.equal(summaryBaseline(baselines,"행사",seen),seen);
  assert.equal(summaryBaseline(baselines,"신청",undefined),undefined);
  assert.equal(summaryBaseline(baselines,"행사",seen+1000),seen);
  assert.equal(summaryBaseline(baselines,"신청",seen+2000),undefined);
  assert.equal(summaryBaseline(new Map(),"행사",seen+1000),seen+1000);
});

test("마감일이 없으면 묶음마다 숫자 줄과 같은 선택지 순서로 정렬하고 그 밖의 값은 뒤에 둔다",()=>{
  const status={key:"Status",type:"Choice",choices:["접수","진행","완료"]};
  const items=["보류","진행","접수","확인","완료"].map(Status=>({Group:"안내",Status}));
  const other=["확인","접수","진행","보류"].map(Status=>({Group:"예약",Status}));
  const model=summary([...items,...other],["Group",status]);
  const order=model.metrics.map(x=>x.status);
  assert.deepEqual(order,["접수","진행","완료","보류","확인"]);
  assert.deepEqual([...model.groups[0].statuses.keys()],order);
  assert.deepEqual([...model.groups[1].statuses.keys()],["접수","진행","보류","확인"]);
});

test("묶음 열이 없으면 담당자로 묶지 않고 마감 넘김, 오늘, 시작 늦음만 순서대로 보인다",()=>{
  const model=summary([{DueDate:date(2),StartDate:date(-5)},{DueDate:monday},{DueDate:date(-1)},
    {DueDate:date(1)},{}],[...full.slice(3),"Owner"]);
  assert.equal(model.groups.length,0);
  assert.deepEqual(ids(model,"watch"),[3,2,1]);
});
