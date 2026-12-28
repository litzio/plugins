const DATE = ["DateTime"];
export const ROLE_TYPES = {
  title: ["Text", "Choice", "Lookup"], status: ["Choice", "Text", "Lookup"],
  owner: ["User", "UserMulti", "Text"], planStart: DATE, planEnd: DATE, actualStart: DATE, actualEnd: DATE,
};
const patterns = {
  title: /^(title|subject|name|제목|조치|항목명|이름)$/,
  status: /^(.*상태|진행상황|진행단계|status|state|issuestatus|taskstatus|progress)$/,
  owner: /^(assignedto|assignees?|owner|담당자?|할당대상|처리자|책임자|관리자)$/,
  planStart: /^(시작(일|날짜)?|계획시작일?|시작예정일|계획시작날짜|착수일|plan(ned)?start(date)?|start(date)?)$/,
  planEnd: /^(종료(예정)?일|계획종료일?|계획종료날짜|마감(일|날짜)?|기한|희망완료일|완료예정일|종료날짜|plan(ned)?end(date)?|due(date)?|deadline|end(date)?)$/,
  actualStart: /^(실제시작일?|실제착수일|actualstart(date)?)$/,
  actualEnd: /^(실제(종료|완료)일?|actual(end|finish)(date)?)$/,
};
const names = f => [f.title, f.key, f.name].filter(Boolean).map(n => n.replace(/_x0020_|[\s_-]/gi, "").toLowerCase());
const matches = (f, pattern) => names(f).some(n => pattern.test(n));
export const accepts = (role, f) => ROLE_TYPES[role].includes(f.type);
export const systemField = f => ["ID", "Author", "Editor", "Modified", "Created"].includes(f.name || f.key);
export const groupable = f => /^(Choice|MultiChoice|Text|Boolean|User|UserMulti|Lookup|LookupMulti)$/.test(f.type);

export function listRoles(fields, overrides = {}) {
  const roles = {};
  const used = new Set();
  // Reserve explicit assignments before matching aliases. A date column cannot write to two roles.
  for (const key of Object.keys(ROLE_TYPES)) {
    if (overrides[key] === null) roles[key] = null;
    const field = fields.find(f => f.key === overrides[key] && accepts(key, f));
    if (field && !used.has(field)) {
      roles[key] = field;
      used.add(field);
    }
  }
  for (const key of ["actualStart", "actualEnd", "planStart", "planEnd", "status", "owner", "title"]) {
    if (key in roles) continue;
    const candidates = fields.filter(f => !used.has(f) && accepts(key, f) && !systemField(f));
    const match = (key === "title" && candidates.find(f => f.key === "Title")) ||
      candidates.find(f => matches(f, patterns[key])) ||
      (key === "owner" && candidates.find(f => /^User/.test(f.type))) ||
      (key === "title" && candidates.find(f => f.type === "Text"));
    roles[key] = match || null;
    if (match) used.add(match);
  }
  const extra = fields.filter(f => !used.has(f) && groupable(f));
  roles.task = extra.find(f => matches(f, /^(과제|tasks?)$/));
  roles.group = extra.find(f => matches(f, /^(구분|group)$/));
  roles.kpi = extra.find(f => matches(f, /kpi/));
  roles.created = fields.find(f => f.type === "DateTime" && matches(f, /^(created|만든날짜|생성일)$/));
  roles.dated = !!(roles.actualStart && roles.actualEnd);
  roles.hasStatus = roles.dated || !!roles.status;
  roles.canDelay = roles.hasStatus && !!roles.planEnd;
  roles.defaultSort = roles.canDelay ? "late" : roles.planEnd ? "end" : "original";
  return roles;
}

const CLOSED = /close[ds]?|done|resolved|complete[d]?|cancel(l?ed)?|reject(ed)?|duplicate|won't fix|by design|완료|종료|해결|닫힘|취소|반려|복제|정상 동작|수정 안 함/i;
// A cancellation or rejection closes an item but is not a safe one-click completion.
const definitive = /^(closed?|done|resolved|completed?|완료|종료|해결|닫힘|처리 완료|조치 완료)$/i;
export const isClosed = value => CLOSED.test(value) && !/미\s*(완료|해결|종료)|(완료|해결|종료|취소)\s*(요청|대기|예정|필요)|incomplete|unresolved|not\s+(done|closed|complete)|reopen/i.test(value);

export function completionValue(field) {
  if (!field?.editable || field.type !== "Choice") return null;
  const choices = field.choices?.filter(isClosed) || [];
  return choices.length === 1 && definitive.test(choices[0].trim()) ? choices[0] : null;
}

export const pad = n => String(n).padStart(2, "0");
export function localDate(value, dateOnly = false) {
  if (!value) return "";
  const d = new Date(value);
  if (!Number.isFinite(+d)) return "";
  if (typeof value === "string" && (/^\d{4}-\d\d-\d\d$/.test(value) ||
      (dateOnly && /T00:00:00(?:\.0+)?(?:Z|[+-]\d\d:\d\d)?$/.test(value)))) return value.slice(0, 10);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

// Calendar arithmetic on already localized days, independent of DST.
export const day = iso => iso ? Date.parse(iso) / 86400000 : null;
export const isoDay = n => new Date(n * 86400000).toISOString().slice(0, 10);
export const monday = iso => iso ? day(iso) - (new Date(iso).getUTCDay() + 6) % 7 : null;
export const cell = (row, f) => f?.type === "DateTime" ? localDate(row[f.key], f.dateOnly)
  : f ? String(row[f.key] ?? "").trim() : "";

function dateStatus(r, today) {
  if (r.actualEnd) return "OnTrack_Comp";
  if (!r.start || !r.end) return "No Plan";
  if (r.end > "2028-12-31") return "Delay_Expect";
  if (!r.actualStart) return r.start < today ? "Delay_Start" : "OnTrack_Wait";
  return r.end < today ? "Delay_End" : "OnTrack_Start";
}

export function listRow(raw, roles, today) {
  const r = { raw, key: raw._id, action: cell(raw, roles.title), owner: cell(raw, roles.owner),
    start: cell(raw, roles.planStart), end: cell(raw, roles.planEnd), created: cell(raw, roles.created),
    actualStart: cell(raw, roles.actualStart), actualEnd: cell(raw, roles.actualEnd) };
  r.status = roles.dated ? dateStatus(r, today) : cell(raw, roles.status);
  r.done = roles.dated ? !!r.actualEnd : roles.status ? isClosed(r.status) : null;
  r.overdue = r.done === false && !!r.end && r.end < today;
  const lateStart = roles.dated && r.status === "Delay_Start";
  r.delay = lateStart || r.overdue ? day(today) - day(lateStart ? r.start : r.end) : 0;
  r.icon = roles.dated ? r.status : r.done ? "OnTrack_Comp" :
    /보류|대기|hold|wait/i.test(r.status) ? "Delay_Start" :
    /진행|처리중|처리 중|progress|active/i.test(r.status) ? "OnTrack_Start" : "OnTrack_Wait";
  return r;
}

function weeklyPart(r) {
  return r.done === null ? null : r.done ? "done" : r.overdue ? "overdue" : "rest";
}

export function weeklyRows(rows, basis, {week, part}) {
  return rows.filter(r => monday(r[basis]) === week && (part === "total" || weeklyPart(r) === part));
}

export function weeklyCounts(rows, basis, first, size) {
  const bars = Array.from({length: size}, (_, i) => ({ week:first + i * 7, total:0, done:0, overdue:0, rest:0 }));
  let missing = 0;
  for (const r of rows) {
    const week = monday(r[basis]);
    if (week === null) { missing++; continue; }
    const bar = bars[(week - first) / 7];
    if (bar) {
      bar.total++;
      const part = weeklyPart(r);
      if (part) bar[part]++;
    }
  }
  return { bars, missing };
}
