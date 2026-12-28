import assert from "node:assert/strict";
import test from "node:test";
import { completionValue, day, isClosed, isoDay, listRoles, listRow, localDate, monday, weeklyCounts, weeklyRows } from "../list.mjs";

const field = (key, type="DateTime", title=key) => ({ key, type, title });
const title = field("Title","Text","행사");
const status = { ...field("Status","Choice","상태"), editable:true, choices:["접수","완료"] };
const due = field("DueDate");
const today = "2026-12-28";
const full = [title, status, due, field("시작일"), field("ActualStart"), field("실제 종료일")];

test("표시 이름과 내부 이름, 형식에 맞는 열을 찾고 보통 선택 열은 상태로 간주하지 않는다", () => {
  for (const name of ["할당 대상","Assigned To","AssignedTo","담당자","처리자"]) {
    const person = field("Person","User",name);
    const roles = listRoles([title, field("Author","User"), field("Other","User"), person, field("Priority","Choice"),field("DueDate","Text")]);
    assert.equal(roles.title,title);
    assert.equal(roles.owner,person);
    assert.equal(roles.status,null);
    assert.equal(roles.planEnd,null);
    assert.equal(roles.hasStatus,false);
  }
  const roles = listRoles([field("A","DateTime","희망 완료일"),field("Created"),field("ActualStartDate")]);
  assert.equal(roles.planEnd.key,"A");
  assert.equal(roles.created.key,"Created");
  assert.equal(roles.planStart,null);
  assert.equal(roles.dated,false);
});

test("명시적 없음, 사라진 열, 형식 변경, 날짜 중복 배정", () => {
  assert.equal(listRoles(full,{planEnd:null}).planEnd,null);
  assert.equal(listRoles(full,{planEnd:"Deleted"}).planEnd,due);
  assert.equal(listRoles(full,{planEnd:"Title"}).planEnd,due);
  const roles = listRoles(full,{planStart:"DueDate",status:null});
  assert.equal(roles.planStart,due);
  assert.equal(roles.planEnd,null);
  assert.equal(roles.hasStatus,true);
});

test("실제 날짜 쌍은 상태 열보다 우선하고 시작 지연과 마감 초과를 구분한다", () => {
  const roles = listRoles(full);
  const row = changes => listRow({시작일:"2026-12-25", DueDate:today, Status:"완료", ...changes},roles,today);
  assert.equal(row({}).status,"Delay_Start");
  assert.equal(row({}).delay,3);
  assert.equal(row({}).overdue,false);
  assert.equal(row({ActualStart:today}).status,"OnTrack_Start");
  assert.equal(row({ActualStart:today,DueDate:"2026-12-27"}).status,"Delay_End");
  assert.equal(row({DueDate:"2026-12-27"}).overdue,true);
  assert.equal(row({"실제 종료일":today}).done,true);
  assert.equal(row({시작일:null}).status,"No Plan");
});

test("어제·오늘·내일 마감에서 시작 기록과 무관하게 마감 지남을 먼저 판정한다", () => {
  const roles=listRoles(full);
  const yesterday="2026-12-27", tomorrow="2026-12-29";
  const rows=[];
  for (const ActualStart of [null,"2026-12-26"]) {
    for (const DueDate of [yesterday,today,tomorrow]) {
      const r=listRow({시작일:"2026-12-25",ActualStart,DueDate},roles,today);
      const overdue=DueDate===yesterday;
      const status=overdue ? "Delay_End" : ActualStart ? "OnTrack_Start" : "Delay_Start";
      assert.equal(r.status,status);
      assert.equal(r.icon,status);
      assert.equal(r.overdue,overdue);
      assert.equal(r.delay,overdue ? 1 : ActualStart ? 0 : 3);
      rows.push(r);
    }
  }
  const done=listRow({DueDate:yesterday,"실제 종료일":today},roles,today);
  assert.equal(done.status,"OnTrack_Comp");
  assert.equal(done.delay,0);
  assert.equal(done.overdue,false);
  rows.push(done);
  assert.equal(rows.filter(r => r.delay>0).length,4);
  const first=monday(yesterday);
  const {bars}=weeklyCounts(rows,"end",first,2);
  assert.deepEqual(bars.map(b => [b.total,b.overdue,b.rest,b.done]),[[3,2,0,1],[4,0,4,0]]);
  assert.deepEqual(weeklyRows(rows,"end",{week:first,part:"overdue"}),rows.filter(r => r.overdue));
});

test("계획 날짜가 하나뿐이면 지난 마감만 지연으로 센다", () => {
  const roles=listRoles(full);
  for (const ActualStart of [null,today]) {
    for (const [시작일,DueDate,late] of [["2026-12-25",null,false],[null,"2026-12-26",true],
      [null,today,false],[null,"2026-12-29",false]]) {
      const r=listRow({시작일,DueDate,ActualStart},roles,today);
      assert.equal(r.status,late ? "Delay_End" : "No Plan");
      assert.equal(r.overdue,late);
      assert.equal(r.delay,late ? 2 : 0);
    }
  }
});

test("먼 미래의 계획도 시작과 마감이 지난 일수로 판정한다", () => {
  const roles=listRoles(full);
  const raw={시작일:"2029-12-30",DueDate:"2030-01-02"};
  assert.equal(listRow(raw,roles,today).status,"OnTrack_Wait");
  assert.equal(listRow(raw,roles,raw.시작일).status,"OnTrack_Wait");
  assert.equal(listRow(raw,roles,"2030-01-01").status,"Delay_Start");
  assert.equal(listRow({...raw,ActualStart:raw.시작일},roles,raw.DueDate).status,"OnTrack_Start");
  const past=listRow(raw,roles,"2030-01-03");
  assert.equal(past.status,"Delay_End");
  assert.equal(past.delay,1);
});

test("원래 상태 값을 유지하고 오늘 마감, 미완료, 완료, 미지정을 구분한다", () => {
  const roles = listRoles([title,status,due]);
  const row = Status => listRow({Status,DueDate:"2026-12-26"},roles,today);
  assert.equal(row("확인 대기").status,"확인 대기");
  assert.equal(row("미완료").delay,2);
  assert.equal(row("완료").delay,0);
  assert.equal(row(null).overdue,true);
  assert.equal(listRow({DueDate:today},roles,today).overdue,false);
  assert.equal(listRow({},roles,today).delay,0);
  for (const name of ["미해결","Not completed","Incomplete","Unresolved","취소 요청"]) assert.equal(isClosed(name),false);
  for (const name of ["Closed","Resolved","Done","반려","종료"]) assert.equal(isClosed(name),true);
});

test("완료 여부를 모르면 지난 마감도 지연으로 보지 않고 주차별 건수만 센다", () => {
  const week = monday(today)-7;
  for (const fields of [[title,due], [title,due,field("StartDate"),field("ActualStart")]]) {
    const roles = listRoles(fields);
    assert.equal(roles.hasStatus,false);
    assert.equal(roles.canDelay,false);
    assert.equal(roles.defaultSort,"end");
    const row = listRow({DueDate:"2026-12-26",StartDate:"2026-12-21"},roles,today);
    assert.equal(row.done,null);
    assert.equal(row.overdue,false);
    assert.equal(row.delay,0);
    assert.deepEqual(weeklyCounts([row],"end",week,1).bars[0],{week,total:1,done:0,overdue:0,rest:0});
  }
  assert.equal(listRoles([title,status,due]).defaultSort,"late");
  assert.equal(listRoles([title]).defaultSort,"original");
});

test("수정할 수 있는 선택 열에서 완료 값이 분명히 하나일 때만 바로 저장한다", () => {
  assert.equal(completionValue(status),"완료");
  for (const patch of [{editable:false},{type:"Text"},{choices:["접수"]},{choices:["접수","완료 예정"]},
    {choices:["완료","취소"]},{choices:["취소"]},{choices:["미완료"]},{choices:["미해결"]}]) {
    assert.equal(completionValue({...status,...patch}),null);
  }
});

test("일요일과 월요일, 연말과 연초, 누락 날짜 및 만든 날짜 기준", () => {
  const first = monday(today);
  assert.equal(isoDay(first),today);
  assert.equal(isoDay(monday("2027-01-03")),today);
  assert.equal(isoDay(monday("2027-01-04")),"2027-01-04");
  assert.equal(monday("2026-12-27"),first-7);
  const rows = [{end:"2027-01-03",done:true},{end:today,overdue:true},{end:"2027-01-04"},{end:null,created:today}];
  const {bars,missing} = weeklyCounts(rows,"end",first,9);
  assert.equal(missing,1);
  assert.deepEqual(bars[0],{week:first,total:2,done:1,overdue:1,rest:0});
  assert.equal(bars[1].rest,1);
  assert.equal(weeklyCounts(rows,"created",first,13).bars[0].total,1);
  assert.equal(weeklyCounts([],"end",first,13).bars.length,13);
});

test("주 전체와 색 영역별 건수는 같은 조건으로 거른 표의 행 수와 일치한다", () => {
  const created = field("Created");
  const first = monday(today)-7;
  const items = [
    { _id:1, DueDate:"2026-12-27", Status:"완료", "실제 종료일":today },
    { _id:2, DueDate:"2026-12-27", Status:"접수" },
    { _id:3, DueDate:today, 시작일:"2026-12-22" },
    { _id:4, DueDate:null },
    { _id:5, DueDate:today, Created:null, Status:"완료" },
  ];
  for (const fields of [full, [title,status,due], [title,due]]) {
    const roles = listRoles([...fields,created]);
    const rows = items.map(item => listRow({Created:"2026-12-21",...item},roles,today));
    for (const base of [rows,rows.filter(r => !r.done),rows.slice(1,3),[]]) {
      for (const basis of ["end","created"]) {
        const {bars} = weeklyCounts(base,basis,first,9);
        for (const {week,...counts} of bars) {
          for (const [part,count] of Object.entries(counts)) {
            assert.equal(weeklyRows(base,basis,{week,part}).length,count);
          }
        }
      }
    }
    const ids = part => weeklyRows(rows,"created",{week:first,part}).map(r => r.key);
    assert.deepEqual(ids("total"),[1,2,3,4]);
    assert.deepEqual(ids("done"),roles.hasStatus ? [1] : []);
    assert.deepEqual(ids("overdue"),roles.hasStatus ? [2] : []);
    assert.deepEqual(ids("rest"),roles.hasStatus ? [3,4] : []);
  }
});

test("날짜만 있는 값과 현지 자정, 일광 절약 시간 전환에서 주차가 밀리지 않는다", () => {
  const previous=process.env.TZ;
  try {
    for (const zone of ["Asia/Seoul","America/Los_Angeles","Europe/Berlin"]) {
      process.env.TZ=zone;
      assert.equal(localDate(today),today);
      assert.equal(localDate(today+"T00:00:00.000Z",true),today);
      assert.equal(localDate(new Date(2026,11,28).toISOString(),true),today);
      assert.equal(monday("2026-03-09")-monday("2026-03-08"),7);
      assert.equal(day("2026-11-02")-day("2026-11-01"),1);
    }
    process.env.TZ="Asia/Seoul";
    assert.equal(localDate("2026-12-27T15:00:00Z",true),today);
  } finally {
    if (previous===undefined) delete process.env.TZ;
    else process.env.TZ=previous;
  }
});
