import {
  completion, createJql, dateFields, demoDetail, labels, overdue, parseDemoJql,
  people, priorities, projects, schema, searchDemo, shift, statuses, today, types,
} from "./demo.mjs";
import { languageFor, translator } from "./messages.mjs";
import styles from "./style.mjs";
import { persistLast, persistViews, preferenceKey, readPreferences } from "./preferences.mjs";

const navigation = ["Overview", "Issues", "Board", "Analytics", "Saved views"];
const defaultSort = { field: "updated", direction: "DESC" };
const initial = { project: ["AT"], created: [shift(today, -30), shift(today, -1)] };
function formatters(language) {
  const short = new Intl.DateTimeFormat(language, { month: "short", day: "numeric", timeZone: "UTC" });
  return {
    shortDate: date => date ? short.format(new Date(date)) : "—",
    number: new Intl.NumberFormat(language).format,
    rate: new Intl.NumberFormat(language, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format,
  };
}
const defaultColumns = ["id", "summary", "status", "priority", "assignee", "due", "updated"];
const tableColumns = ["id", "summary", "project", "type", "status", "priority", "assignee", "reporter", "created", "due", "updated", "resolved"];
const person = id => people.find(user => user.id === id);
const projectName = key => projects.find(([id]) => id === key)?.[1] ?? key;
const columnNames = { id: "Key", summary: "Summary" };
const metricNames = { active: "In progress", unresolved: "Unresolved", resolved: "Resolved", overdue: "Overdue", assigned: "Assigned to me" };

let requestSequence = 0;
function useJira(React, invoke, operation, args, enabled) {
  const [state, setState] = React.useState({ value: null, error: "", loading: false });
  const serialized = JSON.stringify(args);
  const query = JSON.stringify(Object.fromEntries(Object.entries(args).filter(([key]) => !["refresh", "refreshRevision", "retry", "language"].includes(key))));
  React.useEffect(() => {
    if (!enabled) {
      setState({ value: null, error: "", loading: false });
      return;
    }
    const requestId = "desk-" + Date.now() + "-" + ++requestSequence;
    let active = true, pending = true;
    setState(previous => ({ value: previous.query === query ? previous.value : null, query, error: "", loading: true }));
    invoke(operation, { ...JSON.parse(serialized), requestId }).then(value => {
      if (active) setState({ value, query, error: "", loading: false });
    }, error => {
      if (active) setState(previous => ({ value: ["connection_expired", "connection_not_configured"].includes(error.code) ? null : previous.value,
        query, error: error.message, loading: false, code: error.code }));
    }).finally(() => { pending = false; });
    return () => {
      active = false;
      if (pending) void invoke("cancel", { requestId }).catch(() => {});
    };
  }, [enabled, invoke, operation, serialized, query]);
  return enabled && state.query === query ? state : { value: null, error: "", loading: enabled };
}

function nameFor(t, field, value) {
  if (field === "project") return projectName(value);
  if (["assignee", "reporter"].includes(field)) return person(value)?.name ?? value;
  if (field === "metric") return t(metricNames[value]);
  return value;
}

function Actor({ id, account }) {
  const user = account ?? person(id);
  return user ? <span className="line"><span className="avatar" aria-hidden="true">{user.initials}</span>{user.name}</span> : "—";
}

function Tabs({ t, names, current, select, label }) {
  return <nav aria-label={label}>{names.map(name =>
    <button key={name} type="button" aria-pressed={name === current} onClick={() => select(name)}>{t(name)}</button>
  )}</nav>;
}

function Chart({ t, shortDate, React, sample, from, to, dateAnchor, onPeriod }) {
  const firstDay = from || shift(dateAnchor, -30);
  const lastDay = to || dateAnchor;
  const span = Math.max(1, Math.round((Date.parse(lastDay) - Date.parse(firstDay)) / 86_400_000) + 1);
  const step = Math.max(1, Math.ceil(span / 5));
  const weeks = Array.from({ length: Math.min(5, Math.ceil(span / step)) }, (_, i) => {
    const range = [shift(firstDay, i * step), [lastDay, shift(firstDay, (i + 1) * step - 1)].sort()[0]];
    const counts = ["created", "resolved"].map(field => sample.filter(item => item[field] >= range[0] && item[field] <= range[1]).length);
    return { range, counts };
  });
  const peak = Math.max(1, ...weeks.flatMap(week => week.counts));
  const [hover, setHover] = React.useState(null);
  const percentage = value => value / peak * 85 + 5;
  return <section className="panel pad">
    <div className="between"><div><h2>{t("Issue flow")}</h2><p>{t("{0} most recently updated issues in scope", sample.length)}</p></div>
      <small><span className="accent">■ {t("Created")}</span> <span className="success">■ {t("Resolved")}</span></small></div>
    <div className="chartbody" aria-label={t("Created and resolved issues by period")}>
      <svg className="chartlines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {[0, 1].map(series => <polyline key={series} points={weeks.map((week, i) =>
          [((i + 0.5) / weeks.length) * 100, 100 - percentage(week.counts[series])].join(",")).join(" ")}
          stroke={series ? "var(--j-success)" : "var(--j-accent)"} strokeWidth="2.25" vectorEffect="non-scaling-stroke" fill="none" />)}
      </svg>
      {weeks.map(({ range, counts }, i) => {
        const label = t("{0}–{1}: {2} created, {3} resolved", ...range.map(shortDate), ...counts);
        return <button className="chartcol" key={range[0]} aria-label={t("{0}. Show issues created in this period.", label)}
          onClick={() => onPeriod(range)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
          onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
          <span className="chartpair" aria-hidden="true">
            {counts.map((count, j) => <i key={j} style={{ bottom: percentage(count) + "%" }} />)}
          </span><small>{shortDate(range[0])}</small>
          {hover === i && <span className="panel chart-tip" aria-hidden="true">{label}</span>}
        </button>;
      })}
    </div>
  </section>;
}

function Distribution({ t, number, sample, name, field, open }) {
  const grouped = new Map();
  for (const issue of sample) grouped.set(issue[field], (grouped.get(issue[field]) ?? 0) + 1);
  const entries = [...grouped].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return <section className="panel pad"><h2>{name}</h2><p>{t("{0} retrieved issues", sample.length)}</p>
    <div className="bars">{entries.map(([value, count]) => <button type="button" className="barrow" key={value}
      disabled={!value} onClick={() => open(field, [value])} title={(nameFor(t, field, value) || t("Unassigned")) + ": " + number(count)}>
      <span>{(field === "assignee" && sample.find(issue => issue.assignee === value)?.assigneeUser?.name) || nameFor(t, field, value) || t("Unassigned")}</span>
      <span className="bar" aria-hidden="true"><span style={{ width: (100 * count / entries[0][1]) + "%" }} /></span><b>{number(count)}</b>
    </button>)}</div></section>;
}

function Overview({ t, shortDate, number, rate, React, ui, results, filters, sampleLimit, analyze, open, inspect, analytics, onExtend, live, snapshot }) {
  const sample = live ? snapshot?.sample ?? [] : results.slice(0, sampleLimit);
  const total = live ? snapshot?.total : results.length;
  const resolved = live ? snapshot?.counts.resolved : results.filter(completion).length;
  const over = live ? snapshot?.counts.overdue : results.filter(overdue).length;
  const value = (key, demo) => live ? snapshot?.counts[key] : demo();
  const metrics = [
    ["Total issues", total, null], ["In progress", value("active", () => results.filter(i => ["In progress", "In review"].includes(i.status)).length), "active"],
    ["Unresolved", value("unresolved", () => total - resolved), "unresolved"], ["Resolved", resolved, "resolved"], ["Overdue", over, "overdue"],
    ["Resolution rate", total && resolved != null ? rate(resolved / total) : "—", "resolved"],
    ["Assigned to me", value("assigned", () => results.filter(i => i.assignee === people[0].id).length), "assigned"],
  ];
  const cutoff = live ? new Date().toISOString().slice(0, 10) : today;
  const due = live ? snapshot?.due : results.filter(i => !i.resolved && i.due >= today && i.due <= shift(today, 7)).sort((a, b) => a.due.localeCompare(b.due));
  const byFields = [["Status", "status"], ["Priority", "priority"], ["Issue type", "type"], ["Workload", "assignee"]];
  const item = issue => <button type="button" key={issue.id} className="due" onClick={event => inspect(issue, event.currentTarget)}>
    <span><span className="key">{issue.id}</span><strong>{issue.summary}</strong></span><small>{shortDate(issue.due)}</small></button>;
  return <>
    {!analytics && <div className="panel metrics" aria-label={t("All matching demo issues")}>{metrics.map(([label, count, condition]) =>
      <button key={label} onClick={() => open("metric", condition ? [condition] : [])}><small>{t(label)}</small>
        <span className={condition === "overdue" ? "danger" : ""}>{typeof count === "number" ? number(count) : count ?? "—"}</span></button>)}</div>}
    <div className="hero"><Chart {...{ t, shortDate }} React={React} sample={sample} from={filters.created?.[0]} to={filters.created?.[1]} dateAnchor={cutoff}
      onPeriod={range => open("created", range)} />
      <section className="panel pad"><h2>{t("Due in the next 7 days")}</h2><p>{t("Open issues ordered by due date")}</p>
        {due?.length ? due.slice(0, 3).map(item) : <p>{t(due ? "No issues due in this period." : "Due issues unavailable.")}</p>}
        <ui.Button size="sm" variant="ghost" onClick={() => open("due", [cutoff, shift(cutoff, 7)], "unresolved")}>{t("View due issues →")}</ui.Button>
      </section>
    </div>
    <div className="dist">{byFields.map(([name, field]) => <Distribution key={field} {...{ t, number, name: t(name), field, sample, open }} />)}</div>
    <div className="panel pad between"><h2>{t("Recently updated")}</h2>{(live ? snapshot?.recent ?? [] : results.slice(0, 2)).map(issue =>
      <ui.Button key={issue.id} variant="ghost" onClick={event => inspect(issue, event.currentTarget)}><span className="key">{issue.id}</span> {issue.summary}</ui.Button>)}
      {analytics ? <ui.Button size="sm" onClick={onExtend} disabled={sampleLimit >= 200 || sampleLimit >= (total ?? 0)}>{t("Expand sample →")}</ui.Button>
        : <ui.Button size="sm" onClick={analyze}>{t("Open analytics →")}</ui.Button>}</div>
  </>;
}

function FilterPicker({ t, language, React, ui, invoke, live, field, values, update, close, remember }) {
  const [term, setTerm] = React.useState("");
  const [committed, setCommitted] = React.useState("");
  const [focus, setFocus] = React.useState(0);
  const listId = React.useId();
  const isPeople = ["assignee", "reporter"].includes(field);
  const isDate = dateFields.includes(field);
  const typeValue = field === "summary" || field === "id";
  const searchValue = isPeople || live ? committed : term;
  React.useEffect(() => {
    if (!isPeople && !live) return;
    const timer = setTimeout(() => setCommitted(term.trim()), 350);
    return () => clearTimeout(timer);
  }, [term, isPeople, live]);
  const remote = useJira(React, invoke, "lookup", { field, query: committed, language },
    live && !isDate && !typeValue && (!isPeople || committed.length >= 2) && (field !== "label" || committed.length >= 2));
  const source = isPeople ? people : field === "project" ? projects.map(([id, name]) => ({ id, name }))
    : ({ status: statuses, priority: priorities, type: types, label: labels }[field] ?? []).map(id => ({ id, name: id }));
  const options = live ? remote.value ?? [] : source.filter(user => (user.name + " " + user.id).toLowerCase().includes(searchValue.toLowerCase())).slice(0, 15);
  const limited = isPeople || (live && field === "label");
  const searching = (isPeople || live) && term.trim() !== committed;
  const visible = (limited && term.trim().length < 2) || searching || (remote.loading && !remote.value) || remote.error ? [] : options;
  const toggle = id => update(values.includes(id) ? values.filter(value => value !== id) : [...values, id]);
  function choose(option) { remember(field, option); toggle(option.id); }
  return <section className="panel pad popover" aria-label={t(schema[field][0])} onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); close(); }
  }}>
    <div className="between"><h3>{t(schema[field][0])}</h3><ui.Button variant="ghost" size="sm" onClick={close}>{t("Done")}</ui.Button></div>
    {isDate ? ["From", "To"].map((label, i) => <label key={label}>{t(label)}<input type="date" value={values[i] ?? ""}
      onChange={event => { const range = [values[0] ?? "", values[1] ?? ""]; range[i] = event.target.value; update(range.some(Boolean) ? range : []); }} /></label>)
      : typeValue ? <label>{t(schema[field][0])}<ui.Input value={values[0] ?? ""} onChange={event => update(event.target.value ? [event.target.value] : [])} /></label>
      : <>
        <label>{t(isPeople ? "Search name or ID" : "Find option")}<input autoFocus value={term} role="combobox" aria-autocomplete="list"
          aria-expanded="true" aria-controls={listId} aria-activedescendant={visible[focus] ? listId + "-" + focus : undefined}
          onChange={event => { setTerm(event.target.value); setFocus(0); }} onKeyDown={event => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setFocus(index => Math.max(0, Math.min(visible.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
            }
            if (event.key === "Enter" && visible[focus]) { event.preventDefault(); choose(visible[focus]); }
          }} /></label>
        {visible.length === 0 && <small role="status">{limited && term.trim().length < 2 ? t("Type at least 2 characters") : searching || (remote.loading && !remote.value) ? t("Searching…") : remote.error || t("No matches")}</small>}
        <div id={listId} role="listbox" aria-label={t("{0} matches", t(schema[field][0]))} aria-multiselectable="true">{visible.map((option, i) =>
          <button key={option.id} id={listId + "-" + i} type="button" className="option" role="option" tabIndex={-1}
            aria-selected={values.includes(option.id)} onClick={() => choose(option)} style={focus === i ? { outline: "1px solid var(--j-accent)" } : undefined}>
            {isPeople && <span className="avatar">{option.initials}</span>}
            <span className="display"><strong>{option.name}</strong>{isPeople && <small>{option.id}</small>}</span>{values.includes(option.id) ? "✓" : null}</button>)}</div>
        {isPeople && visible.length > 0 && <small>{t("↑ ↓ Move · Enter Select · Esc Close")}</small>}
      </>}
  </section>;
}

function Filters({ t, shortDate, language, React, ui, invoke, live, draft, setDraft, submit, mode, setMode, jql, setJql, generated, error, save, recent, recall, scopeOnly, remember, known }) {
  const [field, setField] = React.useState("");
  const [add, setAdd] = React.useState(false);
  const [show, setShow] = React.useState(false);
  const [history, setHistory] = React.useState(false);
  const searchInput = React.useRef(null);
  const errorId = React.useId();
  const invalidJql = mode === "JQL" && !scopeOnly && error;
  React.useEffect(() => {
    function focusSearch(event) {
      if (event.key === "/" && !event.altKey && !event.ctrlKey && !event.metaKey &&
          !event.target.closest("input,textarea,select,[contenteditable=true]") && searchInput.current) {
        event.preventDefault();
        searchInput.current.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);
  const patch = (key, values) => setDraft(current => ({ ...current, [key]: values }));
  return <div className="relative">
    <div className="between">
      <div className="line">
        {!scopeOnly && <label className="search"><ui.Input ref={searchInput} aria-label={t("Issue key or summary")} placeholder={t("Issue key or summary  /")}
          value={draft.summary?.[0] ?? ""} onChange={e => patch("summary", e.target.value ? [e.target.value] : [])}
          onKeyDown={e => { if (e.key === "Enter") submit(); }} /></label>}
        {!scopeOnly && <><ui.Button aria-pressed={mode === "Basic"} onClick={() => setMode("Basic")}>{t("Basic")}</ui.Button>
          <ui.Button aria-pressed={mode === "JQL"} onClick={() => { if (mode !== "JQL") setJql(generated); setMode("JQL"); }}>JQL</ui.Button></>}
      </div>
      {!scopeOnly && <div className="line"><ui.Button onClick={() => setHistory(!history)}>{t("Recent")}</ui.Button><ui.Button onClick={save}>{t("Save view")}</ui.Button>
        <ui.Button variant="default" onClick={submit} aria-describedby={error && !invalidJql ? errorId : undefined}>{t("Search")}</ui.Button></div>}
    </div>
    {history && <div className="panel pad" aria-label={t("Recent searches")}>{recent.length ? recent.map((item, i) =>
      <div key={i}><ui.Button variant="ghost" onClick={() => { recall(item); setHistory(false); }}>{item.title}</ui.Button></div>) : <p>{t("No recent searches.")}</p>}</div>}
    {(mode === "Basic" || scopeOnly) && <div className="line" style={{ marginTop: 8 }}>
      {Object.entries(draft).filter(([, values]) => values.length).map(([key, values]) =>
        <span key={key} className="line"><ui.Button size="sm" onClick={() => key === "metric" ? patch(key, []) : setField(key)}>
          {t(schema[key]?.[0] ?? "Scope")} · {values.filter(Boolean).map(value => dateFields.includes(key) ? shortDate(value) : known[key]?.[value] ?? nameFor(t, key, value)).join(dateFields.includes(key) ? " – " : ", ")}</ui.Button>
          <ui.Button variant="ghost" size="sm" aria-label={t("Clear {0}", t(schema[key]?.[0] ?? "Scope"))} onClick={() => patch(key, [])}>×</ui.Button></span>)}
      <ui.Button size="sm" onClick={() => setAdd(!add)}>{t("+ Add filter")}</ui.Button><ui.Button size="sm" variant="ghost" onClick={() => setDraft({})}>{t("Clear")}</ui.Button>
      {scopeOnly ? <ui.Button size="sm" onClick={submit} aria-describedby={error ? errorId : undefined}>{t("Apply scope")}</ui.Button> : <ui.Button size="sm" variant="ghost" onClick={() => setShow(!show)}>{t(show ? "Hide JQL" : "Show JQL")}</ui.Button>}
    </div>}
    {add && <div className="line panel pad" aria-label={t("Available filters")}>{Object.entries(schema).map(([key, [label]]) =>
      <ui.Button key={key} size="sm" onClick={() => { setField(key); setAdd(false); }}>{t(label)}</ui.Button>)}</div>}
    {field && <FilterPicker key={field} {...{ t, language, React, ui, invoke, live, field, remember }} values={draft[field] ?? []} update={values => patch(field, values)} close={() => setField("")} />}
    {mode === "JQL" && !scopeOnly && <label><small>{live ? "JQL" : t("JQL · demo supports basic clauses and ORDER BY")}</small>
      <textarea maxLength={8192} spellCheck="false" aria-invalid={invalidJql ? true : undefined}
        aria-describedby={invalidJql ? errorId : undefined} value={jql} onChange={event => setJql(event.target.value)} /></label>}
    {show && mode === "Basic" && !scopeOnly && <pre style={{ whiteSpace: "pre-wrap" }}>{generated}</pre>}
    <ui.FieldError id={errorId}>{error}</ui.FieldError>
  </div>;
}

function IssueTable({ t, shortDate, React, ui, page, total, received, loading, offset, next, previous, sort, onSort, selected, inspect, exportRows, exporting }) {
  const [visibleColumns, setVisibleColumns] = React.useState(defaultColumns);
  const [compact, setCompact] = React.useState(false);
  const [customize, setCustomize] = React.useState(false);
  const [selection, setSelection] = React.useState(new Set());
  const [widths, setWidths] = React.useState({});
  const allSelected = page.length > 0 && page.every(issue => selection.has(issue.id));
  const select = (ids, include) => setSelection(current => {
    const nextSelection = new Set(current);
    for (const id of ids) { if (include) nextSelection.add(id); else nextSelection.delete(id); }
    return nextSelection;
  });
  const cell = (issue, key) => {
    if (key === "summary") return <button onClick={event => inspect(issue, event.currentTarget)}>{issue.summary}</button>;
    if (key === "id") return <button className="key" onClick={event => inspect(issue, event.currentTarget)}>{issue.id}</button>;
    if (["assignee", "reporter"].includes(key)) return <Actor id={issue[key]} account={issue[key + "User"]} />;
    if (dateFields.includes(key)) return <span className={key === "due" && overdue(issue) ? "danger" : ""}>{shortDate(issue[key])}</span>;
    if (key === "status") return <ui.Status tone={completion(issue) ? "ok" : "neutral"} label={issue.status} />;
    if (key === "project") return issue.projectName ?? nameFor(t, key, issue[key]);
    return nameFor(t, key, issue[key]);
  };
  return <>
    <div className="between jd-count"><h2>{t("{0} results", total)}{selection.size > 0 && <small>{t(" · {0} selected", selection.size)}</small>}</h2>
      <div className="line"><ui.Button size="sm" disabled={exporting || !page.some(issue => selection.has(issue.id))}
        onClick={() => exportRows(page.filter(issue => selection.has(issue.id)))}>{t("Export selected on page")}</ui.Button>
        <ui.Button size="sm" onClick={() => setCustomize(!customize)}>{t("Columns")}</ui.Button>
        <ui.Button size="sm" aria-pressed={compact} onClick={() => setCompact(!compact)}>{t("Compact")}</ui.Button></div></div>
    {customize && <div className="line panel pad" aria-label={t("Column visibility")}>{tableColumns.map(key =>
      <label key={key}><input type="checkbox" checked={visibleColumns.includes(key)} disabled={key === "id"}
        onChange={() => setVisibleColumns(current => current.includes(key) ? current.filter(c => c !== key) : tableColumns.filter(c => c === key || current.includes(c)))} />
        {t(columnNames[key] ?? schema[key][0])}</label>)}</div>}
    {!page.length ? <ui.EmptyState title={t("No matching issues")} description={t("Change the search conditions and try again.")} /> :
      <div className="panel"><div className="tableViewport" tabIndex={0} aria-label={t("Issue search results")}>
        <table className={compact ? "compact" : ""}><thead><tr><th><input type="checkbox" aria-label={t("Select page")} checked={allSelected}
          onChange={() => select(page.map(i => i.id), !allSelected)} /></th>{visibleColumns.map(key =>
          <th key={key} scope="col" aria-sort={sort.field === key ? (sort.direction === "ASC" ? "ascending" : "descending") : undefined}>
            <div className="between" style={{ minWidth: widths[key] }}><button onClick={() => onSort(key)}>{t(columnNames[key] ?? schema[key][0])} {sort.field === key ? (sort.direction === "ASC" ? "↑" : "↓") : ""}</button>
              {customize && <input type="range" min="75" max="460" value={widths[key] ?? (key === "summary" ? 270 : 100)}
                aria-label={t("{0} column width", t(columnNames[key] ?? schema[key][0]))} onChange={e => setWidths(current => ({ ...current, [key]: Number(e.target.value) }))} style={{ width: 62 }} />}
            </div></th>)}{page.some(issue => issue.url) && <th scope="col">Jira</th>}</tr></thead>
          <tbody>{page.map(issue => <tr key={issue.id} aria-selected={selected?.id === issue.id || selection.has(issue.id)}>
            <td><input type="checkbox" aria-label={t("Select {0}", issue.id)} checked={selection.has(issue.id)} onChange={() => select([issue.id], !selection.has(issue.id))} /></td>
            {visibleColumns.map(key => <td key={key}>{cell(issue, key)}</td>)}
            {issue.url && <td><a href={issue.url} target="_blank" rel="noopener noreferrer" aria-label={t("Open {0} in Jira", issue.id)}>↗</a></td>}
          </tr>)}</tbody></table>
      </div><div className="pagination between"><small>{t("{0}–{1} of {2}", offset + 1, offset + page.length, total)}</small><div className="line">
        <ui.Button size="sm" disabled={loading || offset === 0} onClick={previous}>{t("Previous")}</ui.Button><ui.Button size="sm" disabled={loading || !received || offset + received >= total} onClick={next}>{t("Next")}</ui.Button>
      </div></div></div>}
  </>;
}

function Board({ t, shortDate, number, React, ui, page, offset, total, received, loading, next, previous, inspect }) {
  const [expanded, setExpanded] = React.useState({});
  return <>
    <div className="between"><h2>{t("Issues by status")}</h2><small>{t("{0} loaded · {1} matching · Read-only view", page.length, total)}</small></div>
    <div className="columns">{(page.some(issue => issue.url) ? [...new Set(page.map(issue => issue.status).filter(Boolean))] : statuses).map(status => {
      const items = page.filter(issue => issue.status === status);
      const limit = expanded[status] ?? 3;
      return <section className="lane panel" key={status}><header className="between"><h3>{status} · {number(items.length)}</h3><small>{t("{0} shown", Math.min(limit, items.length))}</small></header>
        {items.slice(0, limit).map(issue => <button type="button" className="ticket panel" key={issue.id} onClick={event => inspect(issue, event.currentTarget)}>
          <span className="between"><span className="key">{issue.id}</span><small>{issue.type} · {issue.priority}</small></span><strong>{issue.summary}</strong>
          <span className="between"><span className="avatar" title={(issue.assigneeUser ?? person(issue.assignee))?.name}>{(issue.assigneeUser ?? person(issue.assignee))?.initials}</span>
            <small className={overdue(issue) ? "danger" : ""}>{shortDate(issue.due)}{overdue(issue) ? " · " + t("Overdue") : ""}</small></span></button>)}
        {limit < items.length && <ui.Button size="sm" onClick={() => setExpanded(current => ({ ...current, [status]: limit + 5 }))}>{t("Show {0} more", Math.min(5, items.length - limit))}</ui.Button>}
      </section>;
    })}</div>
    <div className="between"><small>{t("{0}–{1} of {2}", page.length ? offset + 1 : 0, offset + page.length, total)}</small><div className="line">
      <ui.Button size="sm" disabled={loading || !offset} onClick={previous}>{t("Previous")}</ui.Button>
      <ui.Button size="sm" disabled={loading || !received || offset + received >= total} onClick={next}>{t("Next issue page")}</ui.Button>
    </div></div>
  </>;
}

function Details({ t, language, shortDate, React, ui, invoke, live, issue, close, inspect }) {
  const [tab, setTab] = React.useState("Overview");
  const [startAt, setStartAt] = React.useState(0);
  const data = useJira(React, invoke, "detail", { key: issue.id, tab, startAt, language }, live);
  const summary = live ? data.value ?? {} : demoDetail(issue);
  return <aside className="panel pad details" aria-label={t("Issue {0}", issue.id)} tabIndex={-1}
    onKeyDown={event => { if (event.key === "Escape") close(); }}>
    <div className="between"><span className="key">{issue.id} · {issue.projectName ?? projectName(issue.project)}</span>
      <span className="line">{issue.url && <a href={issue.url} target="_blank" rel="noopener noreferrer">{t("Open in Jira ↗")}</a>}
        <ui.Button size="sm" variant="ghost" onClick={close} autoFocus>{t("Close")}</ui.Button></span></div>
    <h2>{issue.summary}</h2>
    <div className="line"><ui.Status tone={completion(issue) ? "ok" : "neutral"} label={issue.status} /><span>{issue.priority}</span>
      {overdue(issue) && <span className="danger">{t("Overdue")} · {shortDate(issue.due)}</span>}</div>
    <Tabs t={t} label={t("Issue detail")} names={["Overview", "Comments", "Attachments", "History"]} current={tab} select={name => { setTab(name); setStartAt(0); }} />
    <div className="detail-content">
    {data.error || (data.loading && !data.value) ? <ui.InPlaceStatus tone={data.error ? "error" : "info"}>{data.error || t("Loading issue details…")}</ui.InPlaceStatus> : <>
    {tab === "Overview" && <>
      <dl>{[["Assignee", <Actor id={issue.assignee} account={issue.assigneeUser} />], ["Reporter", <Actor id={issue.reporter} account={issue.reporterUser} />], ...["created", "updated", "due", "resolved"].map(key =>
        [schema[key][0], shortDate(issue[key])])].map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>)}</dl>
      <section><h3>{t("Description")}</h3><p>{summary.description}</p></section>
      <section><h3>{t("Labels")}</h3><p>{live ? (summary.labels ?? issue.labels ?? []).join(", ") : issue.label}</p></section>
      <section><h3>{t("Related issues")}</h3>{[["Parent", summary.parent], ["Related", summary.related]].filter(([, row]) => row).map(([relation, row]) =>
        <ui.Button key={relation} size="sm" variant="ghost" onClick={() => inspect(row)}>{t(relation)} · {row.id} · {row.summary}</ui.Button>)}
        {summary.relationships?.map((row, i) => <a key={i} href={row.url} target="_blank" rel="noopener noreferrer">{row.role} · {row.key} · {row.summary}</a>)}</section>
    </>}
    {tab === "Comments" && summary.comments?.map((comment, index) => <section key={index}><strong>{comment.author} · {shortDate(comment.date)}</strong><p>{comment.text}</p></section>)}
    {tab === "Comments" && summary.next != null && <ui.Button size="sm" disabled={data.loading} onClick={() => setStartAt(summary.next)}>{t("Next comments")}</ui.Button>}
    {tab === "Attachments" && <section>{summary.attachments?.map((file, i) => <p key={i}>{file.name} · {live ? file.size : t("{0} KB", file.size)}</p>)}</section>}
    {tab === "History" && summary.history?.map((entry, index) => <section key={index}><small>{shortDate(entry.date)}</small><p>{entry.text}</p></section>)}
    {tab === "History" && summary.historyLimited && <small>{t("Open Jira for the full history.")}</small>}
    {!data.loading && !data.error && ((tab === "Comments" && summary.comments?.length === 0) || (tab === "Attachments" && summary.attachments?.length === 0) ||
      (tab === "History" && summary.history?.length === 0)) && <ui.InPlaceStatus>{t("No entries.")}</ui.InPlaceStatus>}
    </>}
    </div>
  </aside>;
}

export default function Screen(props) {
  const { React, invoke, ui, openAccountConnections } = props;
  const [live, setLive] = React.useState(true);
  const [retry, setRetry] = React.useState(0);
  const [state, setState] = React.useState(null);
  const language = languageFor(props.language);
  const t = translator(language);
  // Settings can close inside the same window without a browser focus event.
  React.useEffect(() => {
    if (!live) return;
    let active = true, pending = false;
    async function check() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const next = await invoke("configuration", {});
        if (active) setState(old => old?.status === next.status && old.generation === next.generation ? old : next);
      } catch {
        if (active) setState({ status: "unavailable" });
      } finally { pending = false; }
    }
    check();
    const timer = setInterval(check, 1500);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [invoke, live, retry]);
  const generation = state?.generation;
  const request = React.useCallback(async (operation, input) => {
    try { return await invoke(operation, { ...input, generation }); }
    catch (error) {
      if (["connection_not_configured", "connection_expired"].includes(error.code)) {
        setState(old => old?.generation === generation
          ? { generation, status: error.code === "connection_expired" ? "needs_reauth" : "disconnected" } : old);
      }
      throw error;
    }
  }, [invoke, generation]);
  const identity = useJira(React, request, "identity", { generation, retry, language }, live && state?.status === "connected");
  const storageKey = preferenceKey(live, identity.value?.preferenceScope);
  const retryConnection = () => setRetry(current => current + 1);
  const changeSource = () => { setState(null); setLive(!live); };
  if (live && (!state || (!storageKey && identity.loading))) return <LoadingPreferences t={t} ui={ui} />;
  if (live && state.status !== "connected") {
    const expired = state.status === "needs_reauth";
    const unavailable = state.status === "unavailable";
    const label = t(unavailable ? "Jira unavailable" : expired ? "Reauthentication required" : "Not connected");
    return <ui.ScreenLayout description={t("Jira issue trends and filters")}
      status={<ui.Status tone={expired || unavailable ? "error" : "neutral"} label={label} />}
      actions={<><ui.Button variant="ghost" onClick={changeSource}>{t("Use demo")}</ui.Button>
        <ui.Button onClick={retryConnection}>{t("Refresh")}</ui.Button></>}>
      <style>{styles}</style>
      <div className="jd"><div className="line">
        <p>{t(unavailable ? "Unable to reach Jira." : expired ? "Reconnect Jira in Settings → Account connections." : "Connect Jira in Settings → Account connections.")}</p>
        {!unavailable && openAccountConnections && <ui.Button variant="default"
          onClick={() => openAccountConnections({ service: "jira", connect: true })}>{t(expired ? "Reconnect" : "Connect Jira")}</ui.Button>}
      </div></div>
    </ui.ScreenLayout>;
  }
  return <DashboardPreferences key={storageKey ?? "jira"} {...props} invoke={request}
    {...{ live, identity, storageKey, language, t, retryConnection, changeSource }} />;
}

function LoadingPreferences({ ui, t }) {
  return <ui.ScreenLayout status={<ui.Status tone="progress" label={t("Loading dashboard preferences")} />} />;
}

function DashboardPreferences(props) {
  const { React, ui, storage, storageKey, t } = props;
  const [preferences, setPreferences] = React.useState(null);
  React.useEffect(() => {
    let active = true;
    readPreferences(storage, storageKey).then(value => {
      if (active) setPreferences(value);
    });
    return () => { active = false; };
  }, [storage, storageKey]);
  return preferences ? <Dashboard {...props} preferences={preferences} /> : <LoadingPreferences t={t} ui={ui} />;
}

function Dashboard({ t, language, React, ui, invoke, live, identity, storage, storageKey, preferences, retryConnection, changeSource, saveDocument, pickPath }) {
  const { shortDate, number, rate } = formatters(language);
  const [storageFailures, setStorageFailures] = React.useState(preferences.failures);
  function savePreference(name, write, value) {
    write(storage, storageKey, value).then(
      () => setStorageFailures(current => ({ ...current, [name]: false })),
      () => {
        const id = crypto.randomUUID();
        setStorageFailures(current => ({ ...current, [name]: id }));
      },
    );
  }
  const last = preferences.last;
  const startScope = live ? {} : initial;
  const [screen, setScreen] = React.useState(last?.screen ?? (live ? "Issues" : "Overview"));
  const [filters, setFilters] = React.useState(last?.filters ?? startScope);
  const [draft, setDraft] = React.useState(last?.filters ?? startScope);
  const [sort, setSort] = React.useState(last?.sort ?? defaultSort);
  const [mode, setMode] = React.useState(last?.rawJql ? "JQL" : "Basic");
  const [jql, setJql] = React.useState(last?.rawJql ?? "");
  const [error, setError] = React.useState(null);
  const [sortFailure, setSortFailure] = React.useState(null);
  const [recent, setRecent] = React.useState([]);
  const [saved, setSaved] = React.useState(preferences.views);
  const [offset, setOffset] = React.useState(0);
  const [pageHistory, setPageHistory] = React.useState([]);
  const [activeJql, setActiveJql] = React.useState(last?.rawJql ?? "");
  const [pendingJql, setPendingJql] = React.useState(null);
  const [known, setKnown] = React.useState({});
  const [refresh, setRefresh] = React.useState(0);
  const [sampleLimit, setSampleLimit] = React.useState(50);
  const [selected, setSelected] = React.useState(null);
  const [refreshed, setRefreshed] = React.useState("");
  const [exporting, setExporting] = React.useState(false);
  const [exportStatus, setExportStatus] = React.useState(null);
  const trigger = React.useRef(null);
  const activeScope = screen === "Overview" || screen === "Analytics";
  const hasProject = Boolean(filters.project?.length);
  const ready = live && Boolean(identity.value);
  const overview = useJira(React, invoke, "overview", { language, filters, refresh: Boolean(refresh), refreshRevision: refresh, extended: sampleLimit > 50 },
    ready && activeScope && hasProject);
  const queried = useJira(React, invoke, "search", { language, filters, sort, startAt: offset, jql: activeJql, refresh: Boolean(refresh), refreshRevision: refresh },
    ready && !activeScope && screen !== "Saved views");
  const results = React.useMemo(() => live ? [] : searchDemo(filters, sort), [live, filters, sort]);
  const page = live ? queried.value?.rows ?? [] : results.slice(offset, offset + 50);
  const total = live ? queried.value?.total ?? 0 : results.length;
  const received = live ? queried.value?.received ?? 0 : page.length;
  const network = activeScope ? overview : queried;
  const [jqlEdited, setJqlEdited] = React.useState(false);
  const jqlRejected = !activeScope && Boolean(activeJql) && network.code === "jira_http_400";
  const refreshError = network.value && network.error && !jqlRejected;
  const generated = createJql(draft, sort, live);

  React.useEffect(() => {
    if (!pendingJql || pendingJql.rawJql !== activeJql) return;
    if (queried.value) savePreference("last", persistLast, pendingJql);
    if (queried.value || queried.error) setPendingJql(null);
  }, [pendingJql, activeJql, queried.value, queried.error, storageKey]);

  function inspect(issue, element) {
    if (!selected && element) trigger.current = element;
    setSelected(issue);
  }
  function close() {
    setSelected(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function apply(filters, sort, remember, rawJql = "", target = screen) {
    setFilters(filters);
    setDraft(filters);
    setSort(sort);
    setOffset(0);
    setPageHistory([]);
    setActiveJql(rawJql);
    setRefresh(current => rawJql && rawJql === activeJql ? current + 1 : 0);
    setSelected(null);
    setError(null);
    setSortFailure(null);
    setJqlEdited(false);
    const applied = { filters, sort, rawJql, screen: target };
    setPendingJql(live && rawJql ? applied : null);
    if (!live || !rawJql) savePreference("last", persistLast, applied);
    if (remember) {
      const title = rawJql || createJql(filters, sort, live);
      setRecent(list => [{ filters, sort, title, rawJql }, ...list.filter(item => item.title !== title)].slice(0, 8));
    }
  }
  function submit() {
    setError(null);
    try {
      if (!activeScope && mode === "JQL") {
        if (live) {
          if (!jql.trim()) throw new Error("Enter a JQL expression.");
          apply(filters, sort, true, jql.trim());
          return;
        }
        const parsed = parseDemoJql(jql);
        apply(parsed.filters, parsed.sort, true);
      } else {
        const invalid = dateFields.some(field => draft[field]?.[0] && draft[field]?.[1] && draft[field][0] > draft[field][1]);
        if (invalid) throw new Error("The end date must be on or after the start date.");
        apply(draft, sort, true);
      }
    } catch (e) { setError(e); }
  }
  function drill(field, values, metric) {
    const next = { ...filters, [field]: values };
    if (metric) next.metric = [metric];
    setScreen("Issues");
    setMode("Basic");
    apply(next, sort, true, "", "Issues");
  }
  function changeScreen(name) { setScreen(name); setSelected(null); setError(null); setRefresh(0); }
  function recall(item) {
    apply(item.filters, item.sort, false, item.rawJql, "Issues");
    setMode(item.rawJql ? "JQL" : "Basic");
    if (item.rawJql) setJql(item.rawJql);
    setScreen("Issues");
  }
  function save() {
    const title = activeJql || createJql(filters, sort, live);
    if (!saved.some(item => item.title === title)) updateViews([...saved, { title, filters, sort, rawJql: activeJql }]);
    setScreen("Saved views");
  }
  function updateViews(views) {
    setSaved(views);
    savePreference("views", persistViews, views);
  }
  async function exportRows(rows) {
    const id = crypto.randomUUID();
    setExporting(true);
    setExportStatus(null);
    try {
      const destination = await pickPath({ kind: "folder" });
      if (!destination) return;
      const title = t(live ? "Jira issue review" : "Jira issue review · demo");
      const table = [["Key", "Summary", "Status", "Assignee", "Due"].map(label => t(label)),
        ...rows.map(issue => [issue.id, issue.summary, issue.status, (issue.assigneeUser ?? person(issue.assignee))?.name ?? "", issue.due])];
      const count = t(rows.length === 1 ? "{0} selected issue" : "{0} selected issues", rows.length);
      const result = await saveDocument({ name: (live ? "jira-review-" : "jira-demo-review-") + Date.now() + ".md", folder: destination.path, open: true,
        authoring: { title, inputs: [{ key: "review", blocks: [
          { kind: "paragraph", text: live ? count : t("Demo data · {0}", count) },
          { kind: "table", rows: table },
        ] }] } });
      setExportStatus({ id, severity: "info", message: result.opening?.status === "refused" ? "Report saved. Open it from the selected folder." : "Report saved." });
    } catch (error) {
      if (error?.name !== "AbortError") setExportStatus({ id, severity: "error", message: "Could not save the report. Check the open folder and try again." });
    } finally {
      setExporting(false);
    }
  }
  const resultsProps = { t, shortDate, number, React, ui, page, total, offset, inspect, received, loading: network.loading,
    previous: () => { setOffset(pageHistory.at(-1) ?? 0); setPageHistory(current => current.slice(0, -1)); setRefresh(0); setSelected(null); },
    next: () => { if (!received) return; setPageHistory(current => [...current, offset]); setOffset(offset + received); setRefresh(0); setSelected(null); } };
  function remember(field, option) {
    setKnown(current => ({ ...current, [field]: { ...current[field], [option.id]: option.name } }));
  }
  const connected = live && identity.value;
  const status = live ? connected ? t("Connected as {0}", identity.value.name) : t(identity.loading ? "Connecting" : "Jira unavailable") : t("Demo data");
  return <ui.ScreenLayout details={filters.project?.map(value => known.project?.[value] ?? projectName(value)).join(", ")} description={t("Jira issue trends and filters")}
    status={<ui.Status tone={connected ? "ok" : identity.error ? "error" : "neutral"} label={status} />}
    actions={<><ui.Button variant="ghost" onClick={changeSource}>{t(live ? "Use demo" : "Use Jira")}</ui.Button>
      <ui.Button onClick={() => {
        setRefreshed(new Date());
        if (live && !connected) retryConnection();
        setRefresh(current => current + 1);
      }}>{t("Refresh")}</ui.Button></>}>
    <style>{styles}</style>
    <div className="jd">
      <ui.Notifications items={[
        storageFailures.last && { id: storageFailures.last === true ? "last-search" : storageFailures.last, severity: "warning", message: "Could not restore or remember the last search." },
        storageFailures.views && { id: storageFailures.views === true ? "saved-views" : storageFailures.views, severity: "warning", message: "Could not restore or remember saved views." },
        exportStatus, sortFailure,
      ].filter(Boolean).map(item => ({ ...item, message: t(item.message) }))} />
      <Tabs t={t} label={t("Dashboard views")} names={navigation} current={screen} select={changeScreen} />
      {screen === "Saved views" ? <section className="panel pad"><h2>{t("Saved views")}</h2><p>{t(storageKey && !storageFailures.views ? "Stored on this Litzio Host" : "Available for this session")}</p>
        {saved.length ? saved.map(item => <div key={item.title} className="between"><ui.Button variant="ghost" onClick={() => recall(item)}>{item.title}</ui.Button>
          <ui.Button size="sm" onClick={() => updateViews(saved.filter(other => other !== item))}>{t("Remove")}</ui.Button></div>) : <p>{t("No saved views.")}</p>}</section>
        : <>
          <Filters {...{ t, shortDate, language, React, ui, invoke, live, jql, generated, submit, mode, draft, save, recent, recall, remember, known }}
            setMode={value => { setError(null); setMode(value); }}
            setDraft={value => { setError(null); setDraft(value); }}
            setJql={value => { setError(null); setJqlEdited(true); setJql(value); }}
            error={(error ? t(error.messageKey ?? error.message, ...(error.messageArgs ?? [])) : "") || (mode === "JQL" && jqlRejected && !jqlEdited ? network.error : "")} scopeOnly={activeScope} />
          {live && activeScope && activeJql && <small>{t("Advanced JQL is applied in Issues and Board. This view uses the project scope.")}</small>}
          {live && (!activeScope || hasProject) && <small className="jd-retrieved" role="status">{refreshError ? <ui.InPlaceStatus tone="error">{network.error}</ui.InPlaceStatus> : network.loading ? t("Loading Jira results…")
            : network.value?.at && !network.error ? t("Retrieved · {0}", new Date(network.value.at).toLocaleString(language, { timeZone: "Asia/Seoul" })) : null}</small>}
          {!live && activeScope && <small>{t("{0} matching demo issues · Snapshot {1}", results.length, shortDate(today))}{refreshed && t(" · refreshed {0}", refreshed.toLocaleTimeString(language, { timeZone: "Asia/Seoul" }))}</small>}
          {live && !identity.error && !identity.loading && activeScope && !hasProject && <div className="panel pad"><h2>{t("Choose a Jira project")}</h2><p>{t("Open Add filter, select Project, then apply the scope.")}</p></div>}
          {(!live || identity.loading || identity.error || (ready && (hasProject || !activeScope))) &&
          <div className={selected ? "work split" : "work"}>
            <div className="jd results">
              {identity.error || (!network.value && network.error && (!jqlRejected || mode !== "JQL")) ?
                <ui.InPlaceStatus tone="error">{identity.error || network.error}</ui.InPlaceStatus>
                : identity.loading ?
                  <ui.InPlaceStatus>{t("Loading Jira results…")}</ui.InPlaceStatus>
                : !network.value && live ? null
                : activeScope ? <Overview {...{ t, shortDate, number, rate, React, ui, results, filters, sampleLimit, inspect, live }} snapshot={overview.value} analytics={screen === "Analytics"}
                analyze={() => changeScreen("Analytics")} open={drill} onExtend={() => { setSampleLimit(200); setRefresh(0); }} />
                : screen === "Board" ? <Board key={offset + createJql(filters, sort, live)} {...resultsProps} />
                : <IssueTable {...resultsProps} {...{ exportRows, exporting }} sort={sort} selected={selected}
                  onSort={field => {
                    if (activeJql) {
                      setSortFailure({ id: crypto.randomUUID(), severity: "error", message: "Edit ORDER BY in the advanced search to sort these results." });
                      return;
                    }
                    const sorting = { field, direction: sort.field === field && sort.direction === "ASC" ? "DESC" : "ASC" };
                    setSort(sorting);
                    savePreference("last", persistLast, { filters, sort: sorting, screen });
                    setOffset(0); setPageHistory([]); setRefresh(0);
                  }} />}
            </div>
            {selected && <Details key={selected.id} {...{ t, shortDate, language, React, ui, invoke, live, inspect, close }} issue={selected} />}
          </div>}
        </>}
    </div>
  </ui.ScreenLayout>;
}
