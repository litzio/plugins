import { systemField } from "./list.mjs";

export const MIN_WIDTH = 72, MAX_WIDTH = 1440;
export const clampWidth = width => Math.min(MAX_WIDTH,Math.max(MIN_WIDTH,Math.round(width)));

// Keep the primary field key across role changes. A pair sorts by the same key as before.
export function listColumns(fields, roles, g) {
  const columns = [], used = new Set();
  function add(field, size, kind, second, label = field?.title) {
    if (!field || used.has(field)) return;
    used.add(field);
    if (second) used.add(second);
    columns.push({key:field.key, label, size, field, second, kind,
      initiallyHidden:!kind && systemField(field) && field!==roles.created});
  }
  if (roles.dated) columns.push({key:":status", label:g.roles.status, size:110, kind:"status"});
  else add(roles.status,110,"status");
  if (roles.canDelay) columns.push({key:":delay", label:g.delay, size:g.delay.length>4 ? 114 : 88, kind:"delay"});
  add(roles.title || fields.find(f => f.name==="ID" || f.key==="ID"),195,"title");
  add(roles.owner,126,"owner");
  add(roles.task,176,"task",roles.kpi);
  function dates(start,end,label,kind) {
    if (start && end) add(end,145,kind,start,label);
    else add(start || end,120,kind);
  }
  dates(roles.planStart,roles.planEnd,g.plan,"plan");
  dates(roles.actualStart,roles.actualEnd,g.actual,"actual");
  for (const f of [...fields].sort((a,b) => Number(systemField(a))-Number(systemField(b)))) {
    add(f,f.type==="Note" ? 230 : 136);
  }
  return columns;
}

const record = v => v && typeof v==="object" && !Array.isArray(v);
const keys = v => Array.isArray(v) && v.every(k => typeof k==="string" && k.length) && new Set(v).size===v.length;
function valid(v) {
  return record(v) && keys(v.order) && v.order.length && keys(v.hidden) && record(v.widths) &&
    v.hidden.every(k => v.order.includes(k)) && Object.entries(v.widths).every(([k,w]) =>
      v.order.includes(k) && Number.isInteger(w) && w===clampWidth(w));
}

// Only explicit changes are written. Keep missing keys in the snapshot for when they return.
export function columnLayout(columns, saved) {
  const byKey = new Map(columns.map(c => [c.key,c]));
  const state = valid(saved) ? saved : {
    order:columns.map(c => c.key), hidden:columns.filter(c => c.initiallyHidden).map(c => c.key), widths:{},
  };
  const order = [...new Set([...state.order,...byKey.keys()])];
  const all = order.filter(k => byKey.has(k)).map(k => {
    const c=byKey.get(k);
    return {...c, hidden:c.kind!=="title" && state.hidden.includes(k),
      width:Object.hasOwn(state.widths,k) ? state.widths[k] : c.size};
  });
  return {all, shown:all.filter(c => !c.hidden), state:{order,hidden:state.hidden,widths:state.widths}};
}

export function tableWidths({shown,state},space) {
  const total=shown.reduce((sum,c) => sum+c.width,0);
  const sizes=shown.map(c => c.width+(c.kind==="title" && !Object.hasOwn(state.widths,c.key) ? Math.max(0,space-total):0));
  const pinIndex=shown.findIndex((c,i) => c.kind==="title" && sizes[i]<=space/2);
  return {sizes,pinIndex};
}

export function headerSort(sort,roles) {
  if (sort.direction) return sort;
  switch (sort.key==="default" ? roles.defaultSort : sort.key) {
    case "late": return {key:":delay",direction:-1};
    case "end": return {key:roles.planEnd?.key,direction:1};
    case "desc": return {key:roles.planEnd?.key,direction:-1};
    case "owner": return {key:roles.owner?.key,direction:1};
    case "status": return {key:roles.dated ? ":status" : roles.status?.key,direction:1};
    default: return {};
  }
}

export function moveColumn(order,key,target,after) {
  if (key===target) return order;
  const next=order.filter(k => k!==key);
  next.splice(next.indexOf(target)+Number(after),0,key);
  return next.every((k,i) => order[i]===k) ? order : next;
}

export function withColumns(prefs,screen,value) {
  const columns={...(record(prefs?.columns) ? prefs.columns : {})};
  if (value) columns[screen]=value;
  else delete columns[screen];
  const next={...prefs,columns};
  if (!Object.keys(columns).length) delete next.columns;
  return next;
}
