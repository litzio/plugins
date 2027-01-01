import { periodRange } from "./format.mjs";
import { dateFields, schema, sortFields } from "./jql.mjs";

const root = "litzio.jira-dashboard.v1";
const metrics = new Set(["active", "unresolved", "resolved", "overdue", "assigned"]);
const screens = new Set(["Overview", "Issues", "Board"]);
const viewScreens = new Set(["Issues", "Board"]);

export const defaultColumns = ["id", "summary", "status", "priority", "assignee", "due", "updated"];
export const tableColumns = ["id", "summary", "project", "type", "status", "priority", "assignee", "reporter", "created", "due", "updated", "resolved"];
export const defaultDetailWidth = 440;
export const minColumnWidth = 70;
export const maxColumnWidth = 520;
export const minDetailWidth = 320;
export const maxDetailWidth = 640;

const tableColumnSet = new Set(tableColumns);

export function defaultLayout() {
  return { columns: [...defaultColumns], widths: {}, compact: false, detailWidth: defaultDetailWidth };
}

const empty = () => ({ last: null, views: [], layout: defaultLayout() });

export function preferenceKey(live, scope) {
  if (!live) return root + ".demo";
  return typeof scope === "string" && /^[a-f\d]{64}$/.test(scope) ? root + "." + scope : null;
}

export function normalizeScreen(screen, rawJql = "") {
  if (screen === "Analytics") return "Overview";
  if (screen === "Saved views") return "Issues";
  if (screens.has(screen)) return screen;
  return rawJql ? "Issues" : "Overview";
}

function cleanQuery(value) {
  if (!value?.filters || Array.isArray(value.filters) || typeof value.filters !== "object" ||
      !Object.hasOwn(sortFields, value.sort?.field) || !["ASC", "DESC"].includes(value.sort?.direction)) return null;
  const rawJql = value.rawJql ?? "";
  if (typeof rawJql !== "string" || rawJql.length > 8192) return null;
  const filters = {};
  for (const [field, values] of Object.entries(value.filters)) {
    if ((!Object.hasOwn(schema, field) && field !== "metric") || !Array.isArray(values) ||
        values.length > 30 || values.some(item => typeof item !== "string" || item.length > 220)) return null;
    if (field === "metric" && (values.length > metrics.size || values.some(item => !metrics.has(item)))) return null;
    if (dateFields.includes(field) && (values.length > 2 || values.some(item => item &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(item) || !Number.isFinite(Date.parse(item)))))) return null;
    filters[field] = values;
  }
  const query = { filters, sort: { field: value.sort.field, direction: value.sort.direction }, rawJql };
  // A relative created period ("last 7 days") is kept by name so it can follow the calendar.
  if (filters.created?.length === 2 && periodRange(value.periodPreset, filters.created[1])) query.periodPreset = value.periodPreset;
  return query;
}

// Restores a stored query for today: a relative period is counted again from the current day.
export function resolvePeriod(query, today) {
  const range = query && periodRange(query.periodPreset, today);
  return range ? { ...query, filters: { ...query.filters, created: range } } : query;
}

function cleanLast(value) {
  const query = cleanQuery(value);
  return query ? { ...query, screen: normalizeScreen(value.screen, query.rawJql) } : null;
}

function cleanViews(views) {
  return Array.isArray(views) ? views.flatMap(view => {
    const query = cleanQuery(view);
    if (!query) return [];
    const hasName = typeof view.name === "string" && view.name.trim().length > 0 && view.name.length <= 200;
    const hasTitle = typeof view.title === "string" && view.title.length <= 8192;
    if (!hasName && !hasTitle) return [];
    const title = hasTitle ? view.title : view.name.trim();
    const cleaned = { ...query, title };
    if (hasName) cleaned.name = view.name.trim();
    if (viewScreens.has(view.screen)) cleaned.screen = view.screen;
    else if (view.screen === "Saved views") cleaned.screen = "Issues";
    return [cleaned];
  }) : [];
}

function cleanLayout(value) {
  if (value === undefined) return defaultLayout();
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (!Array.isArray(value.columns) || value.columns.some(col => typeof col !== "string" || !tableColumnSet.has(col))) return null;
  const colSet = new Set(["id", ...value.columns]);
  const columns = tableColumns.filter(col => colSet.has(col));
  if (value.widths !== undefined && (!value.widths || typeof value.widths !== "object" || Array.isArray(value.widths))) return null;
  const widths = {};
  for (const [col, width] of Object.entries(value.widths ?? {})) {
    if (!tableColumnSet.has(col) || typeof width !== "number" || !Number.isFinite(width)) return null;
    widths[col] = Math.round(Math.max(minColumnWidth, Math.min(maxColumnWidth, width)));
  }
  const compact = typeof value.compact === "boolean" ? value.compact : value.compact === undefined ? false : null;
  if (compact === null) return null;
  const detailWidth = value.detailWidth === undefined ? defaultDetailWidth
    : typeof value.detailWidth === "number" && Number.isFinite(value.detailWidth)
      ? Math.round(Math.max(minDetailWidth, Math.min(maxDetailWidth, value.detailWidth)))
      : null;
  if (detailWidth === null) return null;
  return { columns, widths, compact, detailWidth };
}

async function read(storage, key, clean, valid, onError) {
  try {
    const stored = await storage.get(key);
    const raw = stored === undefined ? globalThis.localStorage?.getItem(key) : null;
    const value = stored === undefined ? (raw == null ? undefined : JSON.parse(raw)) : stored;
    if (value === undefined) return clean(undefined);
    const cleaned = clean(value);
    if (!valid(value, cleaned)) onError();
    if (stored === undefined && valid(value, cleaned)) {
      try { await storage.set(key, cleaned); }
      catch { onError(); }
    }
    return cleaned ?? clean(undefined);
  } catch {
    onError();
    return clean(undefined);
  }
}

export async function readPreferences(storage, key) {
  const failures = {};
  if (!key) return { ...empty(), failures };
  const [last, views, layout] = await Promise.all([
    read(storage, key + ".last", cleanLast, (_, value) => value !== null, () => { failures.last = true; }),
    read(storage, key + ".views", cleanViews, (raw, value) => Array.isArray(raw) && raw.length === value.length,
      () => { failures.views = true; }),
    read(storage, key + ".layout", cleanLayout, (_, value) => value !== null, () => { failures.layout = true; }),
  ]);
  return { last, views, layout, failures };
}

export async function persistLast(storage, key, value) {
  if (!key) return;
  const last = cleanLast(value);
  if (!last) throw new Error("Invalid last search");
  await storage.set(key + ".last", last);
}

export async function persistViews(storage, key, views) {
  if (!key) return;
  const cleaned = cleanViews(views);
  if (cleaned.length !== views.length) throw new Error("Invalid saved views");
  await storage.set(key + ".views", cleaned);
}

export async function persistLayout(storage, key, value) {
  if (!key) return;
  const layout = cleanLayout(value);
  if (!layout) throw new Error("Invalid layout preferences");
  await storage.set(key + ".layout", layout);
}
