export const schema = {
  project: ["Project", "project"], assignee: ["Assignee", "assignee"], reporter: ["Reporter", "reporter"],
  status: ["Status", "status"], priority: ["Priority", "priority"], type: ["Issue type", "issuetype"],
  label: ["Label", "labels"], id: ["Issue key", "key"], summary: ["Keyword", "summary"],
  created: ["Created", "created"], updated: ["Updated", "updated"], resolved: ["Resolved", "resolutiondate"],
  due: ["Due", "duedate"],
};
// ORDER BY only takes these fields. A filter field is not always sortable.
export const sortFields = {
  id: "key", summary: "summary", project: "project", type: "issuetype", status: "status", priority: "priority",
  assignee: "assignee", reporter: "reporter", created: "created", updated: "updated",
  resolved: "resolutiondate", due: "duedate",
};
export const defaultSort = { field: "updated", direction: "DESC" };
export const dateFields = ["created", "updated", "resolved", "due"];
const quote = value => JSON.stringify(value);

// Jira rejects the whole search when a key does not exist, so terms such as UTF-8 must stay keywords.
const technicalPrefixes = new Set([
  "UTF", "UTC", "GMT", "SHA", "MD", "AES", "RSA", "TLS", "SSL", "HTTP", "ISO", "IEC", "IEEE", "RFC", "CVE",
  "EUC", "CP", "KS", "USB", "MPEG", "MP", "COVID", "WINDOWS",
]);
export function issueKeyFor(term, projects = []) {
  const key = String(term ?? "").trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,15}-\d+$/.test(key)) return null;
  const prefix = key.slice(0, key.lastIndexOf("-"));
  if (projects.length) return projects.some(project => project.toUpperCase() === prefix) ? key : null;
  return technicalPrefixes.has(prefix) ? null : key;
}

export function whereJql(filters, live = false) {
  const countConditions = {
    active: 'statusCategory = "In Progress"', unresolved: "resolution IS EMPTY",
    resolved: "resolution IS NOT EMPTY", overdue: "resolution IS EMPTY AND duedate < startOfDay()",
    assigned: "assignee = currentUser()",
  };
  const parts = Object.entries(filters).flatMap(([field, values]) => {
    if (!values.length) return [];
    if (field === "metric") return values.map(value => countConditions[value]).filter(Boolean);
    const name = schema[field][1];
    if (field === "summary") {
      const term = values[0];
      const key = live && issueKeyFor(term, filters.project ?? []);
      return [key ? "key = " + quote(key) : name + " ~ " + quote(term)];
    }
    if (dateFields.includes(field)) {
      const [from, to] = values;
      const nextDay = live && field !== "due" && to && new Date(Date.parse(to) + 86_400_000).toISOString().slice(0, 10);
      return [from && name + " >= " + quote(from),
        to && (nextDay ? name + " < " + quote(nextDay) : name + " <= " + quote(to))].filter(Boolean);
    }
    if (values.length === 1) return [name + " = " + quote(values[0])];
    return [name + " IN (" + values.map(quote).join(", ") + ")"];
  });
  return parts.join(" AND ");
}

export function createJql(filters, sort, live = false) {
  const where = whereJql(filters, live);
  const sorting = Object.hasOwn(sortFields, sort?.field) && ["ASC", "DESC"].includes(sort.direction) ? sort : defaultSort;
  return (where ? where + " " : "") + "ORDER BY " + sortFields[sorting.field] + " " + sorting.direction;
}

// Overview counts only what its own bar shows: project, created period and "Only my issues".
export function overviewScope(filters) {
  const scope = {};
  if (filters?.project?.length) scope.project = filters.project;
  if (filters?.created?.length) scope.created = filters.created;
  if (filters?.metric?.includes("assigned")) scope.metric = ["assigned"];
  return scope;
}

// An Overview click opens Issues from the Overview scope and adds the clicked condition to it.
export function drillFilters(filters, field, values, metric) {
  const next = overviewScope(filters);
  const metrics = [...(next.metric ?? [])];
  const add = value => { if (value && !metrics.includes(value)) metrics.push(value); };
  if (field === "metric") (values ?? []).forEach(add);
  else if (field && values?.length) next[field] = values;
  add(metric);
  if (metrics.length) next.metric = metrics;
  return next;
}
