import assert from "node:assert/strict";
import test from "node:test";
import { clampWidth, columnLayout, headerSort, listColumns, moveColumn, tableWidths, withColumns } from "../columns.mjs";
import { listRoles } from "../list.mjs";

const field=(key,type="Text") => ({key,type,title:key});
const fields=[field("ID","Counter"),field("Title"),field("Status","Choice"),field("StartDate","DateTime"),
  field("DueDate","DateTime"),field("Owner"),field("Tasks"),field("KPI"),field("Place"),
  field("Modified","DateTime"),field("Author","User")];
const labels={roles:{status:"상태"},delay:"지연",plan:"계획",actual:"실제"};
const build=(fields,roles) => listColumns(fields,listRoles(fields,roles),labels);
const columns=build(fields);
const keys=arr => arr.map(c => c.key);
const {state}=columnLayout(columns);

test("자동 순서, 계획과 과제의 병합, 시스템 열과 제목 대체", () => {
  const {shown,all}=columnLayout(columns);
  assert.deepEqual(keys(shown),["Status",":delay","Title","Owner","Tasks","DueDate","Place"]);
  assert.deepEqual(keys(all.filter(c => c.hidden)),["ID","Modified","Author"]);
  assert.equal(shown[4].second.key,"KPI");
  assert.equal(shown[5].second.key,"StartDate");
  assert.equal(shown[2].width,195);
  assert.deepEqual(keys(columnLayout(build([fields[0]])).shown),["ID"]);
  assert.ok(columnLayout(build(fields,{owner:"Author"})).shown.some(c => c.key==="Author"));
});

test("새 열은 끝에 보이고 사라진 열은 저장 순서와 숨김, 너비를 유지한다", () => {
  const saved={order:moveColumn(state.order,"Place","Status",false),hidden:["Place","Title"],widths:{Place:255,Owner:195}};
  const changed=build([field("Entry"),...fields.filter(f => f.key!=="Place")]);
  const layout=columnLayout(changed,saved);
  assert.equal(layout.shown.at(-1).key,"Entry");
  assert.equal(layout.shown.find(c => c.key==="Owner").width,195);
  assert.ok(layout.shown.some(c => c.key==="Title"));
  assert.ok(!keys(layout.all).includes("Place"));
  const restored=columnLayout(columns,layout.state);
  assert.equal(restored.all[0].key,"Place");
  assert.equal(restored.all[0].hidden,true);
  assert.equal(restored.all[0].width,255);
  assert.deepEqual(saved.order,state.order.toSpliced(6,1).toSpliced(0,0,"Place"));
});

test("열 연결 변경으로 날짜와 과제가 풀렸다 합쳐져도 남은 열의 설정을 지킨다", () => {
  const saved={order:moveColumn(state.order,"Owner","DueDate",true),hidden:["Tasks","Place"],widths:{DueDate:242,Owner:172}};
  const split=columnLayout(build(fields,{planStart:null,owner:"KPI"}),saved);
  assert.deepEqual(keys(split.shown).slice(-2),["KPI","StartDate"]);
  assert.equal(split.shown.find(c => c.key==="DueDate").width,242);
  assert.ok(split.all.find(c => c.key==="Tasks").hidden);
  const joined=columnLayout(columns,split.state);
  assert.deepEqual(keys(joined.all),saved.order);
  assert.equal(joined.shown.find(c => c.key==="Owner").width,172);
  assert.ok(joined.all.find(c => c.key==="Place").hidden);
});

test("형식이 틀리면 일부만 적용하지 않고 초기화하고 너비 범위를 제한한다", () => {
  const base={...state,hidden:["Owner"]};
  for (const saved of [null,[],{},42,{...base,order:["Owner","Owner"]},{...base,order:[]},
    {...base,hidden:["Other"]},{...base,hidden:"Owner"},{...base,widths:[]},
    ...[0,1441,NaN,Infinity,"101",121.1,null].map(Owner => ({...base,widths:{Owner}}))]) {
    assert.deepEqual(columnLayout(columns,saved).state,state);
  }
  assert.equal(clampWidth(0),72);
  assert.equal(clampWidth(9999),1440);
});

test("남는 폭과 고정 한계는 제목에만 적용하고 직접 정한 너비를 늘리지 않는다", () => {
  const layout=columnLayout(columns);
  const widths=layout.shown.map(c => c.width);
  const total=widths.reduce((a,b) => a+b);
  assert.deepEqual(tableWidths(layout,390),{sizes:widths,pinIndex:2});
  assert.equal(tableWidths(layout,389).pinIndex,-1);
  assert.deepEqual(tableWidths(layout,total+100).sizes,widths.with(2,295));
  const custom=columnLayout(columns,{...state,widths:{Title:205}});
  assert.deepEqual(tableWidths(custom,total+100).sizes,widths.with(2,205));
});

test("정렬 칸의 기본값과 선택도 해당 머리글 방향에 반영한다", () => {
  const roles=listRoles(fields);
  assert.deepEqual(headerSort({key:"default"},roles),{key:":delay",direction:-1});
  assert.deepEqual(headerSort({key:"desc"},roles),{key:"DueDate",direction:-1});
  assert.deepEqual(headerSort({key:"status"},roles),{key:"Status",direction:1});
  assert.deepEqual(headerSort({key:"original"},roles),{});
  assert.deepEqual(headerSort({key:"end",direction:-1},roles),{key:"end",direction:-1});
});

test("화면별 저장과 초기화에서 기존 보기, 묶음, 역할과 다른 화면 설정을 보존한다", () => {
  const existing={view:"weekly",group:"Place",roles:{owner:"Owner"},columns:{other:{widths:{Place:200}}}};
  const next=withColumns(existing,"list",state);
  assert.deepEqual(next,{...existing,columns:{...existing.columns,list:state}});
  assert.deepEqual(withColumns(next,"list",null),existing);
  assert.deepEqual(withColumns(withColumns(undefined,"list",state),"list",null),{});
});
