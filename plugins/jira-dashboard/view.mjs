// Screen rules that need no browser, so they are checked by unit tests.

// Jira groups every workflow status into one of three categories, whatever the status is called.
const categoryOrder = { new: 0, indeterminate: 1, "": 2, done: 3 };
const categoryOf = (category, resolved) => Object.hasOwn(categoryOrder, category) && category ? category : resolved ? "done" : "";

export function statusTone(category, resolved = false) {
  return { new: "", indeterminate: "progress", done: "done" }[categoryOf(category, resolved)] ?? "";
}

// Board columns: to do, in progress, done. Statuses of one category are ordered by name.
export function boardLanes(rows, language) {
  const lanes = new Map();
  for (const row of rows) {
    if (!row.status) continue;
    const category = categoryOf(row.statusCategory, row.isResolved ?? Boolean(row.resolved));
    if (!lanes.has(row.status) || (!lanes.get(row.status) && category)) lanes.set(row.status, category);
  }
  return [...lanes].map(([status, category]) => ({ status, category }))
    .sort((a, b) => categoryOrder[a.category] - categoryOrder[b.category] ||
      a.status.localeCompare(b.status, language, { numeric: true }));
}

const priorityNames = {
  critical: ["highest", "blocker", "critical", "urgent", "긴급", "최상", "가장 높음", "치명적", "심각", "차단"],
  high: ["high", "major", "높음", "상", "주요", "중요"],
  medium: ["medium", "normal", "보통", "중간", "중"],
  low: ["low", "minor", "낮음", "하", "사소"],
  lowest: ["lowest", "trivial", "최하", "가장 낮음"],
};
const priorityLevels = new Map(Object.entries(priorityNames).flatMap(([level, names]) => names.map(name => [name, level])));
// null for a name this list does not know. The badge then shows the name without a made-up grade.
export function priorityLevel(name) {
  return priorityLevels.get(String(name ?? "").trim().toLowerCase()) ?? null;
}

// Two searches are the same when their conditions are, not when their titles are.
export function queryKey({ filters = {}, sort, rawJql = "", periodPreset } = {}) {
  if (rawJql.trim()) return JSON.stringify(["jql", rawJql.trim()]);
  const entries = Object.entries(filters).filter(([, values]) => values?.length)
    .map(([field, values]) => [field, field === "created" && periodPreset ? [periodPreset]
      : ["created", "updated", "resolved", "due", "summary"].includes(field) ? values : [...values].sort()])
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([entries, sort?.field, sort?.direction]);
}

export function uniqueName(base, taken) {
  const names = new Set(taken);
  if (!names.has(base)) return base;
  for (let number = 2; ; number++) {
    const candidate = `${base} (${number})`;
    if (!names.has(candidate)) return candidate;
  }
}
