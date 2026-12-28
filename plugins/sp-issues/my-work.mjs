import { cell, day, listRow, monday, completionValue } from "./list.mjs";

export function target(row) {
  return {endpoint:row.endpoint,...(row.listId && {listId:row.listId})};
}

export function workRow(raw,source,roles,today,g,t) {
  const r = listRow(raw,roles,today);
  r.source = source;
  r.roles = roles;
  r.listId = source.listId;
  r.endpoint = source.list.endpoint;
  r.identity = JSON.stringify([r.endpoint,r.key]);
  r.action ||= roles.title ? g.untitled : "#"+r.key;
  r.owner ||= g.missing;
  r.label = roles.dated ? g.labels[r.status] : r.status || t.none;
  return r;
}

export function stageFor(r) {
  if (!r || r.done) return null;
  const {dated,actualStart,actualEnd,status} = r.roles;
  if (dated) return r.actualStart ? actualEnd : actualStart;
  return completionValue(status) && (r.raw[status.key]==null || status.fillIn || status.choices.includes(r.raw[status.key])) ? status : null;
}

export function restoreTabs(prefs, roles, pending) {
  const schedule = roles.planStart && roles.planEnd;
  const saved = prefs.tab ?? prefs.view;
  // Before Summary, even a list that never opened Overview saved a default subtab.
  const legacy = saved==="overview" ? prefs.sub : saved;
  const child = prefs.overviewSub ?? legacy;
  const sub = child==="timeline" && schedule ? "timeline" :
    roles.planEnd && ["timeline","weekly"].includes(child) ? "weekly" : "summary";
  const tab = ["timeline","weekly","overview"].includes(saved) ? "overview"
    : ["list","work"].includes(saved) ? saved
    : pending===undefined ? null : roles.hasStatus && pending ? "work" : "list";
  return { tab, sub };
}

export function assignments(rows, owner, userId, picked) {
  if (!owner) return { reason:"noOwner", options:[], mine:new Set() };
  const text = owner.type === "Text";
  const choices = new Map(), members = new Map();
  let groups = false, untyped = false;
  // MS-WSSFO3 2.2.1.1.13: users and site groups share one ID space per site collection.
  const selected = typeof picked==="string" ? picked.replace(/^group:/,"id:") : null;
  for (const r of rows) {
    const value = cell(r.raw,owner);
    const people = text ? (value ? [{name:value}] : []) : r.raw._members?.[owner.key] || [];
    const keys = [];
    for (const p of people) {
      if (!text && (!p.id || p.id!==userId)) {
        if (p.group===true) groups = true;
        else if (!p.id || p.group===null) untyped = true;
      }
      if (!text && !p.id) continue;
      const key = text ? "text:"+p.name : "id:"+p.id;
      keys.push(key);
      if (p.name) choices.set(key,p.name);
    }
    members.set(r,keys);
  }
  const manual = choices.get(selected);
  const key = manual ? selected : userId && !text ? "id:"+userId : null;
  const mine = new Set(rows.filter(r => members.get(r).includes(key)));
  const uncertain = groups || untyped;
  const reason = manual ? null : text ? "notPerson" : !userId ? "noUser"
    : uncertain && !mine.size ? "groups" : null;
  const names = Map.groupBy(choices.values(),name => name);
  const options = [...choices].map(([value,label]) => ({
    value, label:names.get(label).length===1 ? label : label+" · #"+value.split(":")[1],
  }));
  return { mine, reason, groups, untyped, uncertain:uncertain && !manual, options, selected, manual:manual && options.find(o => o.value===selected).label };
}

export function mergeWork(rows, roles, user, others, today) {
  const assignment = assignments(rows,roles.owner,user);
  const mine = [...assignment.mine,...others.rows.filter(r =>
    r.raw._members?.[r.roles.owner.key]?.some(p => p.id === r.source.user))];
  const full = groupWork(mine,{planEnd:true},today);
  const shown = others.held?.length ? mine.filter(r => !others.held.includes(r.listId)) : mine;
  const work = shown===mine ? full : groupWork(shown,{planEnd:true},today);
  return {assignment,work,waiting:mine.length-shown.length,pending:full.pending};
}

export function groupWork(mine, roles, today) {
  const pending = [], completed = [];
  for (const r of mine) {
    if (r.done === true) completed.push(r);
    if (r.done === false) pending.push(r);
  }
  const recent = r => String(r.actualEnd || r.raw.Modified || r.created || "");
  completed.sort((a,b) => recent(b).localeCompare(recent(a)) || b.key-a.key);
  const groups = new Map();
  if (roles.planEnd) {
    for (const key of ["overdue","today","week","later","undated"]) groups.set(key,[]);
    pending.sort((a,b) => (a.end || "9999").localeCompare(b.end || "9999"));
  }
  const next = monday(today)+7;
  for (const r of pending) {
    const key = !roles.planEnd ? (roles.dated ? (r.actualStart ? "active":"waiting") : "status:"+r.status)
      : !r.end ? "undated" : r.end<today ? "overdue" : r.end===today ? "today" : day(r.end)<next ? "week":"later";
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(r);
  }
  return { groups, completed, pending:[...groups.values()].flat() };
}

// Total counts and a page of top-level comments have different units. A full
// first page with a continuation is only a lower bound, never an exact count.
export function pageCount(result) {
  if (!Array.isArray(result?.comments) || result.cursor) return null;
  return { source:"page", n:result.comments.length };
}

export async function checkComments(ids, batch, read, active, concurrency=4) {
  const counts = await batch().catch(() => null);
  const found = new Map(), queue = [];
  for (const id of ids) {
    const n = counts?.[id];
    if (Number.isSafeInteger(n) && n>=0) found.set(id,{source:"total",n});
    else if (queue.length<30) queue.push(id);
  }
  async function worker() {
    while (active() && queue.length) {
      const id = queue.shift();
      const value = pageCount(await read(id).catch(() => null));
      if (value) found.set(id,value);
    }
  }
  await Promise.all(Array.from({length:concurrency},worker));
  return { found, failed:ids.length-found.size };
}

export function compareComments(previous, current) {
  const same = previous?.source===current.source;
  const n = same ? Math.min(previous.n,current.n) : current.n;
  return { seen:{source:current.source,n}, unread:current.n-n };
}

export function readCount(observed, n, more, posted) {
  if (observed?.source==="total") return {source:"total",n:Math.max(n,observed.n+Number(posted))};
  return more ? null : {source:"page",n};
}

// Store the address once per list. The last checked list has priority when
// trimming the combined history across all registered lists.
export function rememberComments(saved, endpoint, updates, limit=5000) {
  const lists = new Map(Object.entries(saved || {}));
  const current = new Map(lists.get(endpoint));
  for (const [id,value] of updates) {
    current.delete(id);
    if (value) current.set(id,value);
  }
  lists.delete(endpoint);
  lists.set(endpoint,[...current]);
  let excess = [...lists.values()].reduce((n,entries) => n+entries.length,0)-limit;
  for (const [list,entries] of lists) {
    if (excess<=0) break;
    if (entries.length<=excess) lists.delete(list);
    else lists.set(list,entries.slice(excess));
    excess -= entries.length;
  }
  return Object.fromEntries(lists);
}
