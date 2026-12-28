import { cell, day, isoDay, localDate, monday } from "./list.mjs";

// A missing first visit is also a baseline. Keep it until the screen closes.
export function summaryBaseline(baselines, listKey, saved) {
  if (!baselines.has(listKey)) baselines.set(listKey,saved);
  return baselines.get(listKey);
}

export function summaryPeriod(prefs, previous, today) {
  const since = Number.isFinite(previous) && previous > 0 ? previous : null;
  const period = since && prefs?.summaryPeriod === "since" ? "since" :
    prefs?.summaryPeriod === "14" ? "14" : "7";
  const from = period === "since" ? localDate(since) : isoDay(day(today) + 1 - Number(period));
  return { period, since, from };
}

const dueOrder = (a,b) => (a.end || "9999").localeCompare(b.end || "9999");
const lateStart = r => !r.overdue && r.delay > 0;
function priority(r,today) {
  if (r.done) return 5;
  if (r.overdue) return 0;
  if (r.end === today) return 1;
  if (lateStart(r)) return 2;
  return r.end ? 4 : 3;
}

function groupFacts(key, name, rows, roles, today) {
  const values = new Set(rows.map(r => cell(r.raw,roles.kpi)).filter(Boolean));
  const counts = {
    overdue:rows.filter(r => r.overdue).length,
    today:rows.filter(r => !r.done && r.end === today).length,
    slow:rows.filter(lateStart).length,
    undated:rows.filter(r => !r.done && !r.end).length,
    done:rows.filter(r => r.done).length,
  };
  const first = rows[0], rank = priority(first,today);
  const state = ["overdue","today","slow","undated","clear","done"][rank];
  const next = rows.reduce((best,r) =>
    !r.done && r.end >= today && (!best || r.end < best.end) ? r : best, null);
  return {key, name, rows, state, counts, next, first:rank < 4 ? first : null,
    kpi:values.size === 1 ? [...values][0] : "", statuses:roles.planEnd ? null : Map.groupBy(rows,r => cell(r.raw,roles.status))};
}

function changes(rows,roles,modified,today,{period,since,from}) {
  const result = [];
  function add(key, field, select) {
    const stamps = new Map();
    for (const r of rows) {
      if (!select(r)) continue;
      const date = field ? cell(r.raw,field) : isoDay(day(r.overdue ? r.end : r.start)+1);
      if (!date || date < from || date > today) continue;
      const timed = field && !field.dateOnly && String(r.raw[field.key]).includes("T");
      const stamp = timed ? Date.parse(r.raw[field.key]) : new Date(date+"T00:00:00").getTime();
      // A date-only value may be later on the visit day. Delays start exactly at midnight.
      if (period === "since" && (!field || timed) && stamp <= since) continue;
      stamps.set(r,stamp);
    }
    const items = [...stamps.keys()];
    if (field) items.sort((a,b) => stamps.get(b)-stamps.get(a));
    result.push({key,field,rows:items});
  }
  if (!roles.hasStatus || (!roles.planEnd && !roles.status)) {
    if (modified) add("changed",modified,() => true);
    return result;
  }
  if (roles.canDelay) add("newLate",null,r => r.delay > 0);
  if (roles.actualEnd) add("newDone",roles.actualEnd,r => r.done);
  else if (modified) add("updatedDone",modified,r => r.done);
  if (roles.actualStart) add("started",roles.actualStart,r => !r.done);
  if (roles.created) add("created",roles.created,() => true);
  return result;
}

export function buildSummary(rows,roles,fields,today,range) {
  const group = roles.task || roles.group;
  const modified = fields.find(f => f.type === "DateTime" && (f.name || f.key) === "Modified");
  const note = fields.find(f => /^(비고|메모|notes?|remarks?|memo)$/i.test(f.title) || /^(notes?|remarks?|memo)$/i.test(f.key));
  const ordered = [...rows].sort((a,b) => priority(a,today)-priority(b,today) || b.delay-a.delay || dueOrder(a,b));
  const groups = [];
  if (group) {
    for (const [name,items] of Map.groupBy(ordered,r => cell(r.raw,group))) {
      groups.push(groupFacts("group:"+name,name,items,roles,today));
    }
    // Map insertion order already follows the most urgent item in each group.
    groups.sort((a,b) => Number(!a.name)-Number(!b.name));
  }

  const metrics = [], upcoming = [];
  let watch;
  if (roles.planEnd) {
    const open = ordered.filter(r => !r.done);
    const due = open.filter(r => r.end >= today).sort(dueOrder);
    const mondayNext = monday(today)+7;
    const week = {key:"week",from:today,to:isoDay(mondayNext-1),rows:due.filter(r => day(r.end)<mondayNext)};
    upcoming.push(week,{key:"next",from:isoDay(mondayNext),to:isoDay(mondayNext+6),
      rows:due.filter(r => day(r.end)>=mondayNext && day(r.end)<mondayNext+7)});
    if (roles.canDelay) metrics.push({key:"overdue",rows:open.filter(r => r.overdue)});
    metrics.push({key:"today",rows:week.rows.filter(r => r.end === today)},week);
    const missing = open.filter(r => !r.end);
    if (missing.length) metrics.push({key:"undated",rows:missing});
    if (roles.hasStatus) metrics.push({key:"done",rows:ordered.filter(r => r.done)});
    if (!group) watch = {key:"watch",rows:open.filter(r => r.delay || r.end === today)};
  } else if (roles.status) {
    const statuses = Map.groupBy(ordered,r => cell(r.raw,roles.status));
    const choices = roles.status.choices || [];
    for (const value of new Set([...choices,...statuses.keys()])) {
      metrics.push({key:"status:"+value,status:value,rows:statuses.get(value) || []});
    }
    const order = new Map(metrics.map(({status},i) => [status,i]));
    for (const x of groups) {
      x.statuses = new Map([...x.statuses].sort(([a],[b]) => order.get(a)-order.get(b)));
    }
  }
  const recent = changes(ordered,roles,modified,today,range);
  const sections = new Map([...metrics,...groups,...recent,...upcoming].map(s => [s.key,s]));
  if (watch) sections.set(watch.key,watch);
  return {group,groups,metrics,watch,recent,upcoming,sections,note,range,total:rows.length,
    affected:groups.filter(x => x.counts.overdue).length};
}

export const SUMMARY_TEXT = {
  ko:{
    summary:"요약", overdue:"마감 넘김", today:"오늘 마감", week:"이번 주 마감", undated:"마감일 없음", done:"완료",
    slow:"시작 늦음", clear:"넘긴 마감 없음", first:"먼저 볼 일", nextDue:"다음 마감", watch:"살펴볼 이슈",
    recent:"달라진 것", newLate:"새로 늦어짐", newDone:"새로 완료", updatedDone:"최근에 바뀐 완료 항목",
    started:"새로 시작", created:"새로 등록", changed:"바뀐 항목", upcoming:"다가오는 마감", next:"다음 주",
    stamps:{newDone:"완료",updatedDone:"수정",started:"시작",created:"등록",changed:"수정"},
    periods:{"7":"지난 7일","14":"지난 14일",since:"마지막으로 본 뒤"},
    back:"목록으로", unavailable:"이 목록을 읽지 못해 요약을 표시할 수 없습니다.", none:"이 기간에 달라진 것이 없습니다.",
    emptyDue:"마감이 없습니다.", emptyWatch:"지연되거나 오늘 마감인 이슈가 없습니다.",
    more:n => "나머지 "+n+"건 보기", moreGroups:n => "나머지 "+n+"개 보기", by:name => name+"별",
    affected:(name,n) => name+" "+n+"개", truncated:n => "최근 "+n+"건 기준",
    late:n => n+"일 넘김", lateStart:n => "시작 "+n+"일 늦음",
  },
  en:{
    summary:"Summary", overdue:"Past due", today:"Due today", week:"Due this week", undated:"No due date", done:"Done",
    slow:"Late start", clear:"None past due", first:"Check first", nextDue:"Next due", watch:"Issues to check",
    recent:"Changes", newLate:"New delays", newDone:"Newly completed", updatedDone:"Recently updated completed items",
    started:"Newly started", created:"Newly added", changed:"Updated items", upcoming:"Upcoming deadlines", next:"Next week",
    stamps:{newDone:"completed",updatedDone:"updated",started:"started",created:"added",changed:"updated"},
    periods:{"7":"Last 7 days","14":"Last 14 days",since:"Since last visit"},
    back:"Back to list", unavailable:"Could not read this list to show a summary.", none:"No changes in this period.",
    emptyDue:"Nothing due.", emptyWatch:"No issues delayed or due today.",
    more:n => "Show "+n+" more", moreGroups:n => "Show "+n+" more groups", by:name => "By "+name,
    affected:(name,n) => name+" · "+n, truncated:n => "Based on the latest "+n+" items",
    late:n => n+"d overdue", lateStart:n => "Start "+n+"d late",
  },
};

export function groupLabel({state,counts},text) {
  return state==="clear" || state==="done" ? text[state] : text[state]+" "+counts[state];
}
