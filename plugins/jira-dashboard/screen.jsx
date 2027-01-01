import {
  completion, createJql, dateFields, demoDetail, demoLanes, labels, overdue, parseDemoJql,
  people, priorities, projects, schema, searchDemo, shift, statuses, today, types,
} from "./demo.mjs";
import { createDateFormatter, formatBytes, localDate, periodRange } from "./format.mjs";
import { defaultSort, overviewScope } from "./jql.mjs";
import { languageFor, translator } from "./messages.mjs";
import {
  defaultColumns, defaultDetailWidth, defaultLayout, maxColumnWidth, maxDetailWidth,
  minColumnWidth, minDetailWidth, normalizeScreen, persistLast, persistLayout, persistViews,
  preferenceKey, readPreferences, resolvePeriod, tableColumns,
} from "./preferences.mjs";
import styles from "./style.mjs";
import { applyQuery, drillQuery, leaveJql, patchQuery, resetQuery, typedFilter } from "./query.mjs";
import { boardLanes, priorityLevel, queryKey, statusTone, uniqueName } from "./view.mjs";

const navigation = ["Overview", "Issues", "Board"];
const initial = { filters: { project: ["AT"], created: periodRange("30d", today) }, periodPreset: "30d" };
// The demo dictionaries name demo data only. A live project or account shows what Jira returned, or its key.
const person = (id, live) => live ? undefined : people.find(user => user.id === id);
const projectName = (key, live) => live ? key : projects.find(([id]) => id === key)?.[1] ?? key;
const columnNames = { id: "Key", summary: "Summary" };
const defaultColumnWidths = {
  id: 112, summary: 320, project: 130, type: 88, status: 116, priority: 96,
  assignee: 148, reporter: 148, created: 108, due: 112, updated: 108, resolved: 108,
};
const metricNames = {
  active: "In progress", unresolved: "Unresolved", resolved: "Resolved",
  overdue: "Overdue", assigned: "Assigned to me",
};
const presetMetricSet = new Set(["assigned", "unresolved", "overdue"]);
const filterMenuFields = ["project", "status", "priority", "type", "assignee", "reporter", "label", "created", "updated", "due", "resolved", "id"];

function initialsFor(name) {
  if (!name) return "?";
  return String(name).trim().split(/\s+/).slice(0, 2).map(part => part[0] ?? "").join("").toUpperCase() || "?";
}

function formatters(language, referenceYear) {
  return {
    shortDate: createDateFormatter(language, referenceYear),
    number: new Intl.NumberFormat(language).format,
    rate: new Intl.NumberFormat(language, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format,
  };
}

let requestSequence = 0;
// keep: while another query loads, the previous answer stays (marked stale) so the screen does not blank.
function useJira(React, invoke, operation, args, enabled, keep = false) {
  const [state, setState] = React.useState({ value: null, error: "", loading: false });
  const serialized = JSON.stringify(args);
  const query = JSON.stringify(Object.fromEntries(Object.entries(args).filter(([key]) => !["refresh", "refreshRevision", "retry", "language"].includes(key))));
  React.useEffect(() => {
    if (!enabled) {
      if (!keep) setState({ value: null, error: "", loading: false });
      return;
    }
    const requestId = "desk-" + Date.now() + "-" + ++requestSequence;
    let active = true, pending = true;
    setState(previous => {
      const kept = previous.valueQuery === query || keep;
      return { value: kept ? previous.value : null, valueQuery: kept ? previous.valueQuery : undefined, query, error: "", loading: true };
    });
    invoke(operation, { ...JSON.parse(serialized), requestId }).then(value => {
      if (active) setState({ value, valueQuery: query, query, error: "", loading: false });
    }, error => {
      // A failed refresh keeps its own earlier answer. When Jira rejects the query itself, the list on screen stays
      // as the answer to the query before it, marked stale. After any other failure an older answer would mislead.
      if (active) setState(previous => {
        const kept = previous.value != null && !["connection_expired", "connection_not_configured"].includes(error.code) &&
          (previous.valueQuery === query || (keep && error.code === "jira_http_400"));
        return { value: kept ? previous.value : null, valueQuery: kept ? previous.valueQuery : undefined, query, error: error.message, loading: false, code: error.code };
      });
    }).finally(() => { pending = false; });
    return () => {
      active = false;
      if (pending) void invoke("cancel", { requestId }).catch(() => {});
    };
  }, [enabled, invoke, operation, serialized, query, keep]);
  if (!enabled) return { value: null, error: "", loading: false };
  if (state.query === query) return { ...state, stale: state.value != null && state.valueQuery !== query };
  const value = keep ? state.value ?? null : null;
  return { value, valueQuery: value == null ? undefined : state.valueQuery, error: "", loading: true, stale: value != null };
}

function nameFor(t, field, value, live) {
  if (field === "project") return projectName(value, live);
  if (["assignee", "reporter"].includes(field)) return person(value, live)?.name ?? value;
  if (field === "metric") return t(metricNames[value] ?? value);
  return value;
}

const periodLabels = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "All time" };

// preset is the relative period the person chose. A typed range stays a range even when it spans the same days.
function formatPeriodLabel(t, shortDate, values, preset) {
  if (preset && periodLabels[preset]) return t(periodLabels[preset]);
  const [from, to] = values ?? [];
  if (from && to) return `${shortDate(from)} – ${shortDate(to)}`;
  if (from) return `${shortDate(from)} –`;
  if (to) return `– ${shortDate(to)}`;
  return t("All time");
}

function StatusBadge({ status, category, isDone }) {
  const tone = statusTone(category, isDone);
  return <span className={`jd-status ${tone ? "jd-st-" + tone : ""}`}><span className="jd-sdot" aria-hidden="true" />{status || "—"}</span>;
}

const priorityMarks = { critical: "▲▲", high: "▲", medium: "—", low: "▼", lowest: "▼▼" };
function PriorityBadge({ priority }) {
  const level = priorityLevel(priority);
  return (
    <span className={`jd-prio ${level ? "jd-prio-" + level : ""}`}>
      {level ? <span aria-hidden="true">{priorityMarks[level]}</span> : null}{priority || "—"}
    </span>
  );
}

function Actor({ id, account, live, small = false, emptyLabel = "—" }) {
  const user = account ?? person(id, live);
  if (!user) return <span>{id || emptyLabel}</span>;
  return (
    <span className="jd-actor">
      <span className={`jd-avatar ${small ? "jd-avatar-sm" : ""}`} aria-hidden="true">{user.initials || initialsFor(user.name)}</span>
      <span className="jd-actor-name">{user.name}</span>
    </span>
  );
}

function dueBadgeInfo(t, shortDate, due, cutoff, isDone) {
  if (!due) return { text: "—", cls: "" };
  if (!isDone && due < cutoff) return { text: t("{0} · overdue", shortDate(due)), cls: "jd-due-overdue" };
  if (due === cutoff) return { text: t("Due today"), cls: "jd-due-soon" };
  if (due === shift(cutoff, 1)) return { text: t("Due tomorrow"), cls: "jd-due-soon" };
  return { text: shortDate(due), cls: "" };
}

// Names a view after every active condition, so two different searches do not get the same name.
function buildDefaultViewName(t, { filters, rawJql, periodPreset }, label, shortDate) {
  const clip = (text, limit) => text.length > limit ? text.slice(0, limit - 1) + "…" : text;
  if (rawJql?.trim()) return clip(rawJql.trim().replace(/\s+/g, " "), 40);
  const parts = [];
  for (const field of ["project", "status", "priority", "type", "assignee", "reporter", "label", "id"]) {
    const values = filters[field];
    if (!values?.length) continue;
    const names = values.map(value => label(field, value)).join(", ");
    parts.push(["project", "status", "priority", "assignee", "id"].includes(field) ? names : `${t(schema[field][0])} ${names}`);
  }
  if (filters.metric?.length) parts.push(filters.metric.map(m => t(metricNames[m] ?? m)).join(" · "));
  for (const field of dateFields) {
    if (!filters[field]?.length) continue;
    parts.push(`${t(schema[field][0])} ${formatPeriodLabel(t, shortDate, filters[field], field === "created" ? periodPreset : null)}`);
  }
  if (filters.summary?.[0]) parts.push(`"${filters.summary[0]}"`);
  return parts.length ? clip(parts.join(" · "), 120) : t("All issues");
}

function PeriodPopover({ t, React, values, preset, cutoff, onSelectRange, onClose }) {
  const matched = preset ?? (values?.some(Boolean) ? null : "all");
  const [from, setFrom] = React.useState(values?.[0] ?? "");
  const [to, setTo] = React.useState(values?.[1] ?? "");
  const [err, setErr] = React.useState("");

  function applyCustom() {
    if (from && to && from > to) {
      setErr(t("The end date must be on or after the start date."));
      return;
    }
    setErr("");
    onSelectRange(from || to ? [from, to] : []);
    onClose();
  }

  return (
    <div className="jd-popover" data-jd-popover="1" role="dialog" aria-label={t("Created period")}>
      <div className="jd-popover-head">
        <span>{t("Created period")}</span>
        <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={onClose}>{t("Close")}</button>
      </div>
      <div className="jd-popover-list">
        {Object.entries(periodLabels).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="jd-pop-opt"
            aria-selected={matched === id}
            onClick={() => { onSelectRange(periodRange(id, cutoff) ?? [], id === "all" ? null : id); onClose(); }}
          >
            <span>{t(label)}</span>
            <span aria-hidden="true">{matched === id ? "✓" : ""}</span>
          </button>
        ))}
      </div>
      <div className="jd-pop-date-grid">
        <span className="jd-pop-section" style={{ padding: 0 }}>{t("Custom range")}</span>
        <div className="jd-line jd-nowrap">
          <label style={{ flex: 1 }}>
            {t("From")}
            <input type="date" value={from} onChange={e => { setFrom(e.target.value); setErr(""); }} />
          </label>
          <label style={{ flex: 1 }}>
            {t("To")}
            <input type="date" value={to} onChange={e => { setTo(e.target.value); setErr(""); }} />
          </label>
        </div>
        {err ? <small className="jd-danger" role="alert">{err}</small> : null}
        <div className="jd-between">
          <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={() => { setFrom(""); setTo(""); onSelectRange([]); onClose(); }}>{t("Reset")}</button>
          <button type="button" className="jd-btn jd-btn-primary jd-btn-xs" onClick={applyCustom}>{t("Apply")}</button>
        </div>
      </div>
    </div>
  );
}

function FilterPicker({ t, language, React, invoke, live, field, values, preset, update, close, remember, cutoff }) {
  const [term, setTerm] = React.useState("");
  const [committed, setCommitted] = React.useState("");
  const [focus, setFocus] = React.useState(0);
  const [dateDraft, setDateDraft] = React.useState([values?.[0] ?? "", values?.[1] ?? ""]);
  const [dateErr, setDateErr] = React.useState("");
  // Typed values are a draft. Each applied change searches Jira and is remembered, so typing must not apply.
  const [textDraft, setTextDraft] = React.useState(values?.[0] ?? "");
  const listId = React.useId();

  if (field === "created") {
    return <PeriodPopover t={t} React={React} values={values} preset={preset} cutoff={cutoff} onSelectRange={update} onClose={close} />;
  }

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

  const source = isPeople ? people
    : field === "project" ? projects.map(([id, name]) => ({ id, name }))
      : ({ status: statuses, priority: priorities, type: types, label: labels }[field] ?? []).map(id => ({ id, name: id }));

  const options = live
    ? remote.value ?? []
    : source.filter(item => (item.name + " " + item.id).toLowerCase().includes(searchValue.toLowerCase())).slice(0, 15);
  const limited = isPeople || (live && field === "label");
  const searching = (isPeople || live) && term.trim() !== committed;
  const visible = (limited && term.trim().length < 2) || searching || (remote.loading && !remote.value) || remote.error ? [] : options;

  const toggle = id => update(values.includes(id) ? values.filter(value => value !== id) : [...values, id]);
  function choose(option) {
    remember(field, option);
    toggle(option.id);
  }
  function applyText() {
    const typed = typedFilter(field, textDraft);
    if (typed[0] !== values[0]) update(typed);
    close();
  }

  return (
    <section className="jd-popover" data-jd-popover="1" aria-label={t(schema[field][0])}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <div className="jd-popover-head">
        <span>{t(schema[field][0])}</span>
        <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={typeValue ? applyText : close}>{t("Done")}</button>
      </div>
      {isDate ? (
        <div className="jd-pop-date-grid" style={{ borderTop: 0, paddingTop: 0 }}>
          <label>{t("From")}<input type="date" value={dateDraft[0]} onChange={e => { setDateDraft([e.target.value, dateDraft[1]]); setDateErr(""); }} /></label>
          <label>{t("To")}<input type="date" value={dateDraft[1]} onChange={e => { setDateDraft([dateDraft[0], e.target.value]); setDateErr(""); }} /></label>
          {dateErr ? <small className="jd-danger" role="alert">{dateErr}</small> : null}
          <div className="jd-between">
            <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={() => { update([]); close(); }}>{t("Reset")}</button>
            <button type="button" className="jd-btn jd-btn-primary jd-btn-xs" onClick={() => {
              if (dateDraft[0] && dateDraft[1] && dateDraft[0] > dateDraft[1]) {
                setDateErr(t("The end date must be on or after the start date."));
                return;
              }
              update(dateDraft.some(Boolean) ? dateDraft : []);
              close();
            }}>{t("Apply")}</button>
          </div>
        </div>
      ) : typeValue ? (
        <div className="jd-pop-date-grid" style={{ borderTop: 0, paddingTop: 0 }}>
          <input
            autoFocus
            type="text"
            className="jd-popover-input"
            aria-label={t(schema[field][0])}
            value={textDraft}
            onChange={e => setTextDraft(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); applyText(); } }}
          />
          <div className="jd-between">
            <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={() => { if (values.length) update([]); close(); }}>{t("Reset")}</button>
            <button type="button" className="jd-btn jd-btn-primary jd-btn-xs" onClick={applyText}>{t("Apply")}</button>
          </div>
        </div>
      ) : (
        <>
          <input
            autoFocus
            type="text"
            className="jd-popover-input"
            aria-label={t(isPeople ? "Search name or ID" : "Find option")}
            placeholder={t(isPeople ? "Search name or ID" : "Find option")}
            value={term}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={visible[focus] ? listId + "-" + focus : undefined}
            onChange={e => { setTerm(e.target.value); setFocus(0); }}
            onKeyDown={e => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setFocus(index => Math.max(0, Math.min(visible.length - 1, index + (e.key === "ArrowDown" ? 1 : -1))));
              }
              if (e.key === "Enter" && visible[focus]) {
                e.preventDefault();
                choose(visible[focus]);
              }
            }}
          />
          {visible.length === 0 ? (
            <small role="status" className="jd-pop-hint" style={{ padding: "4px 6px" }}>
              {limited && term.trim().length < 2 ? t("Type at least 2 characters")
                : searching || (remote.loading && !remote.value) ? t("Searching…")
                  : remote.error || t("No matches")}
            </small>
          ) : null}
          <div id={listId} className="jd-popover-list" role="listbox" aria-label={t("{0} matches", t(schema[field][0]))} aria-multiselectable="true">
            {visible.map((option, i) => (
              <button
                key={option.id}
                id={listId + "-" + i}
                type="button"
                className={`jd-pop-opt ${focus === i ? "jd-focused" : ""}`}
                role="option"
                tabIndex={-1}
                aria-selected={values.includes(option.id)}
                onClick={() => choose(option)}
              >
                <span className="jd-pop-person">
                  {isPeople ? <span className="jd-avatar jd-avatar-sm" aria-hidden="true">{option.initials || initialsFor(option.name)}</span> : null}
                  <span className="jd-pop-meta">
                    <span>{option.name}</span>
                    {isPeople ? <small>{option.id}</small> : null}
                  </span>
                </span>
                <span aria-hidden="true">{values.includes(option.id) ? "✓" : ""}</span>
              </button>
            ))}
          </div>
          {isPeople && visible.length > 0 ? <small className="jd-pop-hint">{t("↑ ↓ Move · Enter Select · Esc Close")}</small> : null}
        </>
      )}
    </section>
  );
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
  const rawPeak = Math.max(4, ...weeks.flatMap(week => week.counts));
  const yMax = Math.ceil(rawPeak / 4) * 4;
  const yTicks = [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0];
  const yPos = v => 96 - (v / yMax) * 90;
  const [hover, setHover] = React.useState(null);

  return (
    <section className="jd-panel jd-pad">
      <div className="jd-card-head">
        <div>
          <h3>{t("Issue flow")}</h3>
          <p className="jd-card-sub">{t("Created and resolved by period ({0} recently updated)", sample.length)}</p>
        </div>
        <div className="jd-legend">
          <span><i className="jd-legend-dot" style={{ background: "var(--j-accent)" }} />{t("Created")}</span>
          <span><i className="jd-legend-dot" style={{ background: "var(--j-success)" }} />{t("Resolved")}</span>
        </div>
      </div>
      <div className="jd-chart-wrap" aria-label={t("Created and resolved issues by period")}>
        <div className="jd-chart-yaxis" aria-hidden="true">
          {yTicks.map((tick, idx) => <span key={idx}>{tick}</span>)}
        </div>
        <div className="jd-chart-plot">
          <div className="jd-chart-svgbox">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {[6, 28.5, 51, 73.5, 96].map(y => (
                <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="var(--j-border-soft)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              ))}
              {[0, 1].map(series => (
                <polyline
                  key={series}
                  points={weeks.map((week, i) => `${((i + 0.5) / weeks.length) * 100},${yPos(week.counts[series]).toFixed(1)}`).join(" ")}
                  stroke={series ? "var(--j-success)" : "var(--j-accent)"}
                  strokeWidth="2.2"
                  vectorEffect="non-scaling-stroke"
                  fill="none"
                />
              ))}
            </svg>
            {weeks.map((week, i) => {
              const left = ((i + 0.5) / weeks.length) * 100;
              return (
                <React.Fragment key={week.range[0]}>
                  <span className="jd-chart-dot" style={{ left: `${left}%`, top: `${yPos(week.counts[0])}%` }} aria-hidden="true" />
                  <span className="jd-chart-dot jd-dot-done" style={{ left: `${left}%`, top: `${yPos(week.counts[1])}%` }} aria-hidden="true" />
                </React.Fragment>
              );
            })}
            <div className="jd-chart-xcols">
              {weeks.map(({ range, counts }, i) => {
                const label = t("{0}–{1}: {2} created, {3} resolved", ...range.map(shortDate), ...counts);
                return (
                  <button
                    key={range[0]}
                    type="button"
                    className="jd-chart-col"
                    aria-label={t("{0}. Show issues created in this period.", label)}
                    onClick={() => onPeriod(range)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    onPointerEnter={() => setHover(i)}
                    onPointerLeave={() => setHover(null)}
                  >
                    <span className="jd-chart-guide" aria-hidden="true" />
                    {hover === i ? (
                      <span className="jd-chart-tip" aria-hidden="true">
                        <strong>{shortDate(range[0])} – {shortDate(range[1])}</strong><br />
                        <span className="jd-accent">● {t("Created {0}", counts[0])}</span> · <span className="jd-success">● {t("Resolved {0}", counts[1])}</span>
                      </span>
                    ) : null}
                    <span className="jd-chart-xlabel">{shortDate(range[0])}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Distribution({ t, number, sample, name, field, open, live }) {
  const grouped = new Map();
  const displayNames = new Map();
  for (const issue of sample) {
    const val = issue[field] || "";
    grouped.set(val, (grouped.get(val) ?? 0) + 1);
    if (field === "assignee" && val && !displayNames.has(val)) {
      displayNames.set(val, issue.assigneeUser?.name || person(val, live)?.name || val);
    }
  }
  const nameCounts = new Map();
  if (field === "assignee") {
    if (!live) {
      for (const p of people) nameCounts.set(p.name, (nameCounts.get(p.name) ?? 0) + 1);
    } else {
      for (const display of displayNames.values()) nameCounts.set(display, (nameCounts.get(display) ?? 0) + 1);
    }
  }
  const entries = [...grouped].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const top = entries[0]?.[1] || 1;

  return (
    <section className="jd-panel jd-pad">
      <div className="jd-card-head" style={{ marginBottom: 6 }}>
        <div>
          <h3>{name}</h3>
          <p className="jd-card-sub">{t("Recent sample ({0})", sample.length)}</p>
        </div>
      </div>
      <div className="jd-bars">
        {entries.map(([value, count]) => {
          const display = field === "assignee"
            ? (displayNames.get(value) || nameFor(t, field, value, live) || t("Unassigned"))
            : (nameFor(t, field, value, live) || t("Unassigned"));
          const showSubId = field === "assignee" && value && (nameCounts.get(display) ?? 0) > 1;
          return (
            <button
              key={value || "__unassigned"}
              type="button"
              className="jd-barrow"
              disabled={!value}
              onClick={() => open(field, [value])}
              title={`${display}${showSubId ? ` (${value})` : ""}: ${number(count)}`}
            >
              <span className="jd-bar-name">
                <span>{display}</span>
                {showSubId ? <span className="jd-bar-subid">{value}</span> : null}
              </span>
              <span className="jd-bar" aria-hidden="true"><span style={{ width: `${Math.round((count / top) * 100)}%` }} /></span>
              <span className="jd-bar-count">{number(count)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Overview({
  t, shortDate, number, rate, React, results, filters, sampleLimit, setSampleLimit,
  open, inspect, live, snapshot, gotoIssues, cutoff,
}) {
  const sample = live ? snapshot?.sample ?? [] : results.slice(0, sampleLimit);
  const total = live ? snapshot?.total : results.length;
  const resolved = live ? snapshot?.counts.resolved : results.filter(completion).length;
  const over = live ? snapshot?.counts.overdue : results.filter(overdue).length;
  const value = (key, demo) => live ? snapshot?.counts[key] : demo();

  const metrics = [
    ["Total issues", total, null],
    ["In progress", value("active", () => results.filter(i => i.statusCategory === "indeterminate").length), "active"],
    ["Unresolved", value("unresolved", () => total - resolved), "unresolved"],
    ["Resolved", resolved, "resolved"],
    ["Overdue", over, "overdue"],
    ["Resolution rate", total && resolved != null ? rate(resolved / total) : "—", "resolved"],
    ["Assigned to me", value("assigned", () => results.filter(i => i.assignee === people[0].id).length), "assigned"],
  ];

  const due = live
    ? snapshot?.due
    : results.filter(i => !completion(i) && i.due && i.due >= cutoff && i.due <= shift(cutoff, 7)).sort((a, b) => a.due.localeCompare(b.due));
  const recent = live ? snapshot?.recent ?? [] : results.slice(0, 2);
  const byFields = [["Status", "status"], ["Priority", "priority"], ["Issue type", "type"], ["Workload", "assignee"]];

  return (
    <>
      <div className="jd-panel jd-metrics" role="region" aria-label={t("All matching issues in scope")}>
        {metrics.map(([label, count, condition]) => (
          <button key={label} type="button" className="jd-kpi-btn" onClick={() => open("metric", condition ? [condition] : [])}>
            <span className="jd-kpi-label">{t(label)}<span className="jd-kpi-arrow" aria-hidden="true">↗</span></span>
            <span className={`jd-kpi-val ${condition === "overdue" && count > 0 ? "jd-danger" : ""}`}>
              {typeof count === "number" ? number(count) : count ?? "—"}
            </span>
          </button>
        ))}
      </div>

      <div className="jd-hero">
        <Chart
          t={t}
          shortDate={shortDate}
          React={React}
          sample={sample}
          from={filters.created?.[0]}
          to={filters.created?.[1]}
          dateAnchor={cutoff}
          onPeriod={range => open("created", range)}
        />
        <section className="jd-panel jd-pad" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div className="jd-card-head">
              <div>
                <h3>{t("Due in the next 7 days")}</h3>
                <p className="jd-card-sub">{t("Open issues ordered by due date")}</p>
              </div>
              <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={() => open("due", [cutoff, shift(cutoff, 7)], "unresolved", { field: "due", direction: "ASC" })}>
                {t("View all →")}
              </button>
            </div>
            <div className="jd-due-list">
              {due?.length ? due.slice(0, 3).map(issue => {
                const badge = dueBadgeInfo(t, shortDate, issue.due, cutoff, completion(issue));
                const assignee = issue.assigneeUser ?? person(issue.assignee, live);
                return (
                  <button key={issue.id} type="button" className="jd-due-item" onClick={e => inspect(issue, e.currentTarget, due)}>
                    <div className="jd-due-main">
                      <span className="jd-key">{issue.id}</span>
                      <span className="jd-due-summary">{issue.summary}</span>
                    </div>
                    <div className="jd-due-right">
                      {assignee ? <span className="jd-avatar jd-avatar-sm" title={assignee.name} aria-hidden="true">{assignee.initials || initialsFor(assignee.name)}</span> : null}
                      <span className={`jd-due-tag ${badge.cls}`}>{badge.text}</span>
                    </div>
                  </button>
                );
              }) : <p className="jd-card-sub" style={{ padding: "14px 0" }}>{t(due ? "No issues due in this period." : "Due issues unavailable.")}</p>}
            </div>
          </div>
        </section>
      </div>

      <div className="jd-dist">
        {byFields.map(([label, field]) => (
          <Distribution key={field} t={t} number={number} name={t(label)} field={field} sample={sample} open={open} live={live} />
        ))}
      </div>

      <div className="jd-panel jd-recent">
        <div className="jd-recent-items">
          <strong style={{ fontSize: 13 }}>{t("Recently updated")}</strong>
          {recent.map(issue => (
            <button key={issue.id} type="button" className="jd-recent-link" onClick={e => inspect(issue, e.currentTarget, recent)}>
              <span className="jd-key">{issue.id}</span>
              <span>{issue.summary}</span>
            </button>
          ))}
        </div>
        <button type="button" className="jd-btn" onClick={gotoIssues}>{t("View all issues →")}</button>
      </div>
    </>
  );
}

function IssueTable({
  t, shortDate, number, React, ui, page, total, received, loading, busy, faded, resultKey, live, offset, next, previous,
  sort, onSort, selected, inspect, exportRows, exporting,
  layout, onUpdateLayout, popover, setPopover, onCopyKey,
}) {
  const [selection, setSelection] = React.useState(new Set());
  const viewport = React.useRef(null);
  const visibleColumns = layout.columns;
  const widths = layout.widths;
  const compact = layout.compact;
  // With the detail panel open the summary gives way, so priority and assignee stay in view.
  const defaultWidth = key => key === "summary" && selected ? 200 : defaultColumnWidths[key] ?? 110;

  // The table stays mounted while new results load. When they arrive, checks on the old rows must not carry over.
  React.useEffect(() => {
    setSelection(new Set());
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [resultKey]);

  const pageSelected = page.filter(issue => selection.has(issue.id));
  const allSelected = page.length > 0 && pageSelected.length === page.length;

  const select = (ids, include) => setSelection(current => {
    const nextSelection = new Set(current);
    for (const id of ids) {
      if (include) nextSelection.add(id);
      else nextSelection.delete(id);
    }
    return nextSelection;
  });

  function startColResize(event, key) {
    event.preventDefault();
    event.stopPropagation();
    const th = event.currentTarget.closest("th");
    const startX = event.clientX;
    const startW = widths[key] ?? (th ? Math.round(th.getBoundingClientRect().width) : defaultWidth(key));
    let latestW = startW;

    function onMove(moveEvent) {
      latestW = Math.round(Math.max(minColumnWidth, Math.min(maxColumnWidth, startW + (moveEvent.clientX - startX))));
      onUpdateLayout(current => ({ ...current, widths: { ...current.widths, [key]: latestW } }), false);
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onUpdateLayout(current => ({ ...current, widths: { ...current.widths, [key]: latestW } }), true);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function onColResizeKey(event, key) {
    const currentW = widths[key] ?? defaultWidth(key);
    const delta = event.shiftKey ? 4 : 16;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const nextW = Math.round(Math.max(minColumnWidth, Math.min(maxColumnWidth, currentW + (event.key === "ArrowRight" ? delta : -delta))));
      onUpdateLayout(current => ({ ...current, widths: { ...current.widths, [key]: nextW } }), true);
    } else if (event.key === "Home") {
      event.preventDefault();
      onUpdateLayout(current => {
        const nextWidths = { ...current.widths };
        delete nextWidths[key];
        return { ...current, widths: nextWidths };
      }, true);
    }
  }

  function cell(issue, key) {
    if (key === "id") {
      return (
        <span className="jd-key-cell">
          <button type="button" className="jd-row-link jd-key" onClick={e => { e.stopPropagation(); inspect(issue, e.currentTarget, page); }}>
            {issue.id}
          </button>
          <button
            type="button"
            className="jd-copy-mini"
            title={t("Copy issue key")}
            aria-label={t("Copy issue key")}
            onClick={e => { e.stopPropagation(); onCopyKey(issue.id); }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
          </button>
        </span>
      );
    }
    if (key === "summary") {
      return (
        <button type="button" className="jd-row-link" title={issue.summary} onClick={e => { e.stopPropagation(); inspect(issue, e.currentTarget, page); }}>
          {issue.summary}
        </button>
      );
    }
    if (key === "assignee" || key === "reporter") return <Actor id={issue[key]} account={issue[key + "User"]} live={live} />;
    if (dateFields.includes(key)) return <span className={key === "due" && overdue(issue) ? "jd-danger" : ""}>{shortDate(issue[key])}</span>;
    if (key === "status") return <StatusBadge status={issue.status} category={issue.statusCategory} isDone={completion(issue)} />;
    if (key === "priority") return <PriorityBadge priority={issue.priority} />;
    if (key === "project") return issue.projectName ?? nameFor(t, key, issue[key], live);
    return nameFor(t, key, issue[key], live);
  }

  return (
    <>
      <div className="jd-table-head">
        <div className="jd-table-count">
          <h3>{t("{0} results", total)}</h3>
          {pageSelected.length > 0 ? <small>{t(" · {0} selected on page", pageSelected.length)}</small> : null}
        </div>
        <div className="jd-line">
          <button
            type="button"
            className="jd-btn"
            disabled={exporting || pageSelected.length === 0}
            onClick={() => exportRows(pageSelected)}
          >
            {pageSelected.length > 0 ? t("Export {0} selected", pageSelected.length) : t("Export selected")}
          </button>
          <div className="jd-anchor">
            <button
              type="button"
              data-jd-pop-trigger="1"
              className={`jd-btn ${popover?.type === "columns" ? "jd-btn-active" : ""}`}
              aria-expanded={popover?.type === "columns"}
              onClick={() => setPopover(current => current?.type === "columns" ? null : { type: "columns" })}
            >
              {t("Columns")} ▾
            </button>
            {popover?.type === "columns" ? (
              <div className="jd-popover jd-popover-right" data-jd-popover="1" role="dialog" aria-label={t("Column visibility")} style={{ minWidth: 220 }}>
                <div className="jd-popover-head">
                  <span>{t("Column visibility")}</span>
                  <button
                    type="button"
                    className="jd-btn jd-btn-ghost jd-btn-xs"
                    onClick={() => onUpdateLayout(current => ({ ...current, columns: [...defaultColumns], widths: {} }), true)}
                  >
                    {t("Reset")}
                  </button>
                </div>
                <div className="jd-popover-list" style={{ maxHeight: 380 }}>
                  {tableColumns.map(key => (
                    <label key={key} className="jd-pop-col">
                      <input
                        type="checkbox"
                        checked={visibleColumns.includes(key)}
                        disabled={key === "id"}
                        onChange={() => onUpdateLayout(current => ({
                          ...current,
                          columns: current.columns.includes(key)
                            ? current.columns.filter(c => c !== key)
                            : tableColumns.filter(c => c === key || current.columns.includes(c)),
                        }), true)}
                      />
                      <span>{t(columnNames[key] ?? schema[key][0])}</span>
                      {key === "id" ? <small className="jd-pop-hint" style={{ marginLeft: "auto" }}>{t("Fixed")}</small> : null}
                    </label>
                  ))}
                </div>
                <div className="jd-pop-sep jd-pop-hint">{t("Drag column header borders to resize.")}</div>
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className={`jd-btn ${compact ? "jd-btn-active" : ""}`}
            aria-pressed={compact}
            onClick={() => onUpdateLayout(current => ({ ...current, compact: !current.compact }), true)}
          >
            {t("Compact")}
          </button>
        </div>
      </div>

      <div className={`jd-panel jd-table-card ${faded ? "jd-busy" : ""}`} aria-busy={busy || undefined}>
        {!page.length ? (
          <div className="jd-table-empty">
            <ui.EmptyState title={t("No matching issues")} description={t("Change the search conditions and try again.")} />
          </div>
        ) : (<>
          <div ref={viewport} className="jd-table-viewport" tabIndex={0} aria-label={t("Issue search results")}>
            <table className={`jd-table ${compact ? "jd-compact" : ""}`}>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input type="checkbox" aria-label={t("Select page")} checked={allSelected} onChange={() => select(page.map(i => i.id), !allSelected)} />
                  </th>
                  {visibleColumns.map(key => {
                    const colWidth = widths[key] ?? defaultWidth(key);
                    const label = t(columnNames[key] ?? schema[key][0]);
                    return (
                      <th
                        key={key}
                        scope="col"
                        style={{ minWidth: colWidth, width: widths[key] ? widths[key] : undefined }}
                        aria-sort={sort.field === key ? (sort.direction === "ASC" ? "ascending" : "descending") : undefined}
                      >
                        <div className="jd-th-inner">
                          <button type="button" className="jd-th-sort" onClick={() => onSort(key)}>
                            {label} {sort.field === key ? (sort.direction === "ASC" ? "↑" : "↓") : ""}
                          </button>
                          <span
                            role="separator"
                            aria-orientation="vertical"
                            aria-label={t("{0} column width", label)}
                            aria-valuenow={colWidth}
                            aria-valuemin={minColumnWidth}
                            aria-valuemax={maxColumnWidth}
                            tabIndex={0}
                            className="jd-col-resizer"
                            title={t("Drag column header borders to resize.")}
                            onPointerDown={e => startColResize(e, key)}
                            onKeyDown={e => onColResizeKey(e, key)}
                          />
                        </div>
                      </th>
                    );
                  })}
                  {page.some(issue => issue.url) ? <th scope="col" style={{ width: 44 }}>Jira</th> : null}
                </tr>
              </thead>
              <tbody>
                {page.map(issue => (
                  <tr
                    key={issue.id}
                    data-jd-row={issue.id}
                    aria-selected={selected?.id === issue.id}
                    onClick={e => {
                      if (e.target.closest("input,a,button")) return;
                      inspect(issue, e.currentTarget, page);
                    }}
                  >
                    <td onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={t("Select {0}", issue.id)}
                        checked={selection.has(issue.id)}
                        onChange={() => select([issue.id], !selection.has(issue.id))}
                      />
                    </td>
                    {visibleColumns.map(key => (
                      <td
                        key={key}
                        className={key === "summary" ? "jd-summary-cell" : undefined}
                        style={key === "summary" && (widths.summary || selected) ? { maxWidth: widths.summary ?? 220 } : undefined}
                      >
                        {cell(issue, key)}
                      </td>
                    ))}
                    {issue.url ? (
                      <td onClick={e => e.stopPropagation()}>
                        <a className="jd-ext-link" href={issue.url} target="_blank" rel="noopener noreferrer" aria-label={t("Open {0} in Jira", issue.id)}>↗</a>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="jd-pagination">
            <span>{t("{0}–{1} of {2}", offset + 1, offset + page.length, total)}</span>
            <div className="jd-line">
              <button type="button" className="jd-btn" disabled={loading || offset === 0} onClick={previous}>{t("Previous")}</button>
              <button type="button" className="jd-btn" disabled={loading || !received || offset + received >= total} onClick={next}>{t("Next")}</button>
            </div>
          </div>
        </>)}
      </div>
    </>
  );
}

function Board({ t, language, shortDate, number, React, page, offset, total, received, loading, busy, faded, live, next, previous, inspect, selected }) {
  const [expanded, setExpanded] = React.useState({});
  const lanes = live ? boardLanes(page, language) : demoLanes;

  return (
    <>
      <div className="jd-table-head">
        <div className="jd-table-count">
          <h3>{t("Issues by status")}</h3>
          <small>{t("{0} loaded · {1} matching · Read-only view", page.length, total)}</small>
        </div>
      </div>
      <div className={`jd-board ${faded ? "jd-busy" : ""}`} aria-busy={busy || undefined}>
        {lanes.map(({ status, category }) => {
          const items = page.filter(issue => issue.status === status);
          const limit = expanded[status] ?? 6;
          return (
            <section className="jd-lane" key={status}>
              <header className="jd-lane-head">
                <h4><StatusBadge status={status} category={category} /> <span>{number(items.length)}</span></h4>
                <small>{t("{0} shown", Math.min(limit, items.length))}</small>
              </header>
              <div className="jd-lane-cards">
                {items.slice(0, limit).map(issue => {
                  const assignee = issue.assigneeUser ?? person(issue.assignee, live);
                  return (
                    <button
                      key={issue.id}
                      type="button"
                      data-jd-row={issue.id}
                      className="jd-ticket"
                      aria-selected={selected?.id === issue.id}
                      onClick={e => inspect(issue, e.currentTarget, page)}
                    >
                      <div className="jd-ticket-top">
                        <span className="jd-key">{issue.id}</span>
                        <span>{issue.type} · <PriorityBadge priority={issue.priority} /></span>
                      </div>
                      <div className="jd-ticket-title">{issue.summary}</div>
                      <div className="jd-ticket-foot">
                        <Actor id={issue.assignee} account={assignee} live={live} small emptyLabel={t("Unassigned")} />
                        <span className={overdue(issue) ? "jd-danger" : ""} style={{ whiteSpace: "nowrap" }}>
                          {shortDate(issue.due)}
                        </span>
                      </div>
                    </button>
                  );
                })}
                {limit < items.length ? (
                  <button
                    type="button"
                    className="jd-btn"
                    onClick={() => setExpanded(current => ({ ...current, [status]: limit + 6 }))}
                  >
                    {t("Show {0} more", Math.min(6, items.length - limit))}
                  </button>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
      <div className="jd-between">
        <small>{t("{0}–{1} of {2}", page.length ? offset + 1 : 0, offset + page.length, total)}</small>
        <div className="jd-line">
          <button type="button" className="jd-btn" disabled={loading || !offset} onClick={previous}>{t("Previous")}</button>
          <button type="button" className="jd-btn" disabled={loading || !received || offset + received >= total} onClick={next}>{t("Next issue page")}</button>
        </div>
      </div>
    </>
  );
}

function Details({
  t, language, shortDate, React, ui, invoke, live, issue, list, close, inspect, onCopyKey, width, onResizeWidth,
  tab, setTab, refresh, onPrevious, onNext,
}) {
  const [startAt, setStartAt] = React.useState(0);
  // Comment pages already read, newest first. "Show earlier comments" adds to them.
  const [earlier, setEarlier] = React.useState([]);
  const [dragging, setDragging] = React.useState(false);
  const data = useJira(React, invoke, "detail",
    { key: issue.id, tab, startAt, language, refresh: Boolean(refresh), refreshRevision: refresh }, live);
  const summary = live ? data.value ?? {} : demoDetail(issue);
  const waiting = data.error || (data.loading && !data.value);
  const status = waiting
    ? <ui.InPlaceStatus tone={data.error ? "error" : "info"}>{data.error || t("Loading issue details…")}</ui.InPlaceStatus> : null;

  // A refresh reads the comments again from the newest one.
  React.useEffect(() => { setStartAt(0); setEarlier([]); }, [refresh]);

  function startResize(event) {
    event.preventDefault();
    const startX = event.clientX;
    const startW = width;
    let latestW = startW;
    setDragging(true);
    function onMove(moveEvent) {
      latestW = Math.round(Math.max(minDetailWidth, Math.min(maxDetailWidth, startW - (moveEvent.clientX - startX))));
      onResizeWidth(latestW, false);
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragging(false);
      onResizeWidth(latestW, true);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function onResizeKey(event) {
    const step = event.shiftKey ? 8 : 20;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = event.key === "ArrowLeft" ? step : -step;
      onResizeWidth(Math.round(Math.max(minDetailWidth, Math.min(maxDetailWidth, width + delta))), true);
    } else if (event.key === "Home") {
      event.preventDefault();
      onResizeWidth(defaultDetailWidth, true);
    }
  }

  const labelsList = live ? (summary.labels ?? issue.labels ?? []) : (issue.labels ?? (issue.label ? [issue.label] : []));
  const comments = [...earlier, ...(summary.comments ?? [])];
  const detailTabs = [
    ["Overview", t("Overview")],
    ["Comments", !live && summary.comments ? `${t("Comments")} ${summary.comments.length}` : t("Comments")],
    ["Attachments", !live && summary.attachments ? `${t("Attachments")} ${summary.attachments.length}` : t("Attachments")],
    ["History", t("History")],
  ];

  return (
    <>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("Resize detail panel")}
        aria-valuenow={width}
        aria-valuemin={minDetailWidth}
        aria-valuemax={maxDetailWidth}
        tabIndex={0}
        className={`jd-split-handle ${dragging ? "jd-dragging" : ""}`}
        title={t("Resize detail panel")}
        onPointerDown={startResize}
        onKeyDown={onResizeKey}
      />
      <aside className="jd-panel jd-detail-panel" style={{ width }} aria-label={t("Issue {0}", issue.id)} tabIndex={-1}>
        <div className="jd-detail-top">
          <div className="jd-detail-bar">
            <div className="jd-line jd-nowrap" style={{ overflow: "hidden" }}>
              <span className="jd-key">{issue.id}</span>
              <small style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>· {issue.projectName ?? projectName(issue.project, live)}</small>
              <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={() => onCopyKey(issue.id)}>{t("Copy")}</button>
            </div>
            <div className="jd-line jd-nowrap">
              <button
                type="button"
                className="jd-btn jd-btn-ghost jd-btn-icon"
                title={t("Previous issue (K)")}
                aria-label={t("Previous issue (K)")}
                disabled={!onPrevious}
                onClick={onPrevious ?? undefined}
              >↑</button>
              <button
                type="button"
                className="jd-btn jd-btn-ghost jd-btn-icon"
                title={t("Next issue (J)")}
                aria-label={t("Next issue (J)")}
                disabled={!onNext}
                onClick={onNext ?? undefined}
              >↓</button>
              {issue.url ? (
                <a className="jd-btn jd-btn-ghost jd-btn-xs" style={{ textDecoration: "none" }} href={issue.url} target="_blank" rel="noopener noreferrer">
                  {t("Jira ↗")}
                </a>
              ) : null}
              <button type="button" className="jd-btn jd-btn-ghost jd-btn-icon" title={t("Close")} aria-label={t("Close")} onClick={close}>✕</button>
            </div>
          </div>
          <h3 className="jd-detail-title">{issue.summary}</h3>
          <div className="jd-line">
            <StatusBadge status={issue.status} category={issue.statusCategory} isDone={completion(issue)} />
            <PriorityBadge priority={issue.priority} />
            {overdue(issue) ? <span className="jd-due-tag jd-due-overdue">{t("Overdue")} · {shortDate(issue.due)}</span> : null}
          </div>
        </div>

        <div className="jd-detail-tabs" role="tablist" aria-label={t("Issue detail")}>
          {detailTabs.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setStartAt(0); setEarlier([]); }}>
              {label}
            </button>
          ))}
        </div>

        <div className="jd-detail-body">
          {tab === "Overview" ? (
            <>
              {/* The list already knows these, so they show before the detail request answers. */}
              <dl className="jd-meta-grid">
                <div><dt>{t("Assignee")}</dt><dd><Actor id={issue.assignee} account={issue.assigneeUser} live={live} /></dd></div>
                <div><dt>{t("Reporter")}</dt><dd><Actor id={issue.reporter} account={issue.reporterUser} live={live} /></dd></div>
                {["created", "updated", "due", "resolved"].map(key => (
                  <div key={key}>
                    <dt>{t(schema[key][0])}</dt>
                    <dd className={key === "due" && overdue(issue) ? "jd-danger" : ""}>{shortDate(issue[key])}</dd>
                  </div>
                ))}
              </dl>
              {status ?? (
                <>
                  <section className="jd-detail-sec">
                    <h4>{t("Description")}</h4>
                    <p className="jd-prose">{summary.description || "—"}</p>
                  </section>

                  <section className="jd-detail-sec">
                    <h4>{t("Labels")}</h4>
                    <div className="jd-labels">
                      {labelsList.length ? labelsList.map(lbl => <span key={lbl} className="jd-label-pill">{lbl}</span>) : <small>—</small>}
                    </div>
                  </section>

                  <section className="jd-detail-sec">
                    <h4>{t("Related issues")}</h4>
                    <div className="jd-rel-list">
                      {[["Parent", summary.parent], ["Related", summary.related]].filter(([, row]) => row).map(([relation, row]) => (
                        <button key={relation + row.id} type="button" className="jd-rel-item" onClick={() => inspect(row, null, list)}>
                          <span className="jd-rel-left">
                            <span className="jd-key">{row.id}</span>
                            <span className="jd-rel-summary">{row.summary}</span>
                          </span>
                          <span className="jd-rel-role">{t(relation)}</span>
                        </button>
                      ))}
                      {summary.relationships?.map((row, i) => (
                        <a key={i} className="jd-rel-item" href={row.url} target="_blank" rel="noopener noreferrer">
                          <span className="jd-rel-left">
                            <span className="jd-key">{row.key}</span>
                            <span className="jd-rel-summary">{row.summary}</span>
                          </span>
                          <span className="jd-rel-role">{row.role}</span>
                        </a>
                      ))}
                      {!summary.parent && !summary.related && !summary.relationships?.length ? <small>{t("No entries.")}</small> : null}
                    </div>
                  </section>
                </>
              )}
            </>
          ) : null}

          {tab === "Comments" ? (
            <>
              {comments.map((comment, idx) => (
                <article key={idx} className="jd-comment-card">
                  <div className="jd-comment-head">
                    <span className="jd-actor">
                      <span className="jd-avatar jd-avatar-sm" aria-hidden="true">{initialsFor(comment.author)}</span>
                      <span className="jd-actor-name">{comment.author || t("Unassigned")}</span>
                    </span>
                    <span>{shortDate(comment.date)}</span>
                  </div>
                  <p className="jd-prose">{comment.text}</p>
                </article>
              ))}
              {status}
              {!status && summary.next != null ? (
                <button type="button" className="jd-btn" onClick={() => { setEarlier(comments); setStartAt(summary.next); }}>
                  {t("Show earlier comments")}
                </button>
              ) : null}
            </>
          ) : null}

          {tab === "Attachments" ? status ?? (
            <div className="jd-rel-list">
              {summary.attachments?.map((file, idx) => (
                <div key={idx} className="jd-attach-row">
                  <div className="jd-attach-meta">
                    <strong>{file.name}</strong>
                    <small>{typeof file.size === "number" ? formatBytes(file.size) : file.size}</small>
                  </div>
                  {issue.url ? (
                    <a className="jd-btn jd-btn-xs" style={{ textDecoration: "none" }} href={issue.url} target="_blank" rel="noopener noreferrer">
                      {t("Open in Jira ↗")}
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {tab === "History" ? status ?? (
            <div>
              {summary.history?.map((entry, idx) => (
                <div key={idx} className="jd-hist-row">
                  <small>{shortDate(entry.date)}</small>
                  <p className="jd-prose">{entry.text}</p>
                </div>
              ))}
              {summary.historyLimited ? <small className="jd-pop-hint">{t("Open Jira for the full history.")}</small> : null}
            </div>
          ) : null}

          {!status && (
            (tab === "Comments" && comments.length === 0) ||
            (tab === "Attachments" && summary.attachments?.length === 0) ||
            (tab === "History" && summary.history?.length === 0)
          ) ? <ui.InPlaceStatus>{t("No entries.")}</ui.InPlaceStatus> : null}
        </div>
      </aside>
    </>
  );
}

export default function Screen(props) {
  const { React, invoke, ui, openAccountConnections } = props;
  const [live, setLive] = React.useState(true);
  const [retry, setRetry] = React.useState(0);
  const [state, setState] = React.useState(null);
  const language = languageFor(props.language);
  const t = translator(language);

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
    const statusLabel = t(unavailable ? "Jira unavailable" : expired ? "Reauthentication required" : "Not connected");
    const heading = t(unavailable ? "Unable to reach Jira." : expired ? "Reconnect your Jira account" : "Connect your Jira account to get started");
    const desc = t(unavailable
      ? "Check that the Jira server can be reached, then press Refresh."
      : expired
        ? "Your Jira session expired. Reconnect in Settings → Account connections to continue."
        : "Connect Jira in Settings → Account connections to view project metrics, due issues, and boards.");

    return (
      <ui.ScreenLayout
        description={t("Jira issue trends and filters")}
        status={<ui.Status tone={expired || unavailable ? "error" : "neutral"} label={statusLabel} />}
        actions={
          <>
            <ui.Button variant="ghost" onClick={changeSource}>{t("Use demo")}</ui.Button>
            <ui.Button onClick={retryConnection}>{t("Refresh")}</ui.Button>
          </>
        }
      >
        <style>{styles}</style>
        <div className="jd">
          <div className="jd-empty-connect">
            <div className="jd-panel jd-connect-card">
              <div className="jd-connect-icon" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M8 7v7" /><path d="M12 7v4" /><path d="M16 7v10" />
                </svg>
              </div>
              <h3>{heading}</h3>
              <p>{desc}</p>
              <div className="jd-connect-actions">
                {/* Refresh stays in the screen header only. Without the settings shortcut the text names the path. */}
                {!unavailable && openAccountConnections ? (
                  <ui.Button variant="default" onClick={() => openAccountConnections({ service: "jira", connect: true })}>
                    {t(expired ? "Reconnect" : "Connect Jira")}
                  </ui.Button>
                ) : null}
                <ui.Button onClick={changeSource}>{t("Explore with demo")}</ui.Button>
              </div>
            </div>
          </div>
        </div>
      </ui.ScreenLayout>
    );
  }

  return (
    <DashboardPreferences
      key={storageKey ?? "jira"}
      {...props}
      invoke={request}
      {...{ live, identity, storageKey, language, t, retryConnection, changeSource }}
    />
  );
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

function Dashboard({
  t, language, React, ui, invoke, live, identity, storage, storageKey,
  preferences, retryConnection, changeSource, saveDocument, pickPath,
}) {
  const cutoff = live ? localDate() : today;
  const referenceYear = Number(cutoff.slice(0, 4));
  const { shortDate, number, rate } = formatters(language, referenceYear);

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

  // A remembered "last 7 days" is counted from today, not from the day it was saved.
  const [last] = React.useState(() => resolvePeriod(preferences.last, cutoff));
  const start = last ?? (live ? { filters: {} } : initial);
  const [screen, setScreen] = React.useState(last?.screen ? normalizeScreen(last.screen, last.rawJql) : (live ? "Issues" : "Overview"));
  const [filters, setFilters] = React.useState(start.filters);
  const [periodPreset, setPeriodPreset] = React.useState(start.periodPreset ?? null);
  const [searchDraft, setSearchDraft] = React.useState(last?.filters?.summary?.[0] ?? "");
  const [sort, setSort] = React.useState(last?.sort ?? defaultSort);
  const [mode, setMode] = React.useState(last?.rawJql ? "JQL" : "Basic");
  const [jql, setJql] = React.useState(last?.rawJql ?? "");
  const [error, setError] = React.useState(null);
  const [sortFailure, setSortFailure] = React.useState(null);
  const [recent, setRecent] = React.useState([]);
  const [saved, setSaved] = React.useState(preferences.views);
  const [layout, setLayout] = React.useState(() => preferences.layout ?? defaultLayout());
  const [offset, setOffset] = React.useState(0);
  const [pageHistory, setPageHistory] = React.useState([]);
  const [activeJql, setActiveJql] = React.useState(last?.rawJql ?? "");
  const [pendingJql, setPendingJql] = React.useState(null);
  const [known, setKnown] = React.useState({});
  const [refresh, setRefresh] = React.useState(0);
  const [sampleLimit, setSampleLimit] = React.useState(50);
  const [selected, setSelected] = React.useState(null);
  const [detailList, setDetailList] = React.useState([]);
  const [detailTab, setDetailTab] = React.useState("Overview");
  const [counted, setCounted] = React.useState(null);
  const [refreshed, setRefreshed] = React.useState("");
  const [exporting, setExporting] = React.useState(false);
  const [exportStatus, setExportStatus] = React.useState(null);
  const [popover, setPopover] = React.useState(null);
  const [showJqlPreview, setShowJqlPreview] = React.useState(false);
  const [saveViewName, setSaveViewName] = React.useState("");
  const [toast, setToast] = React.useState("");
  const [jqlEdited, setJqlEdited] = React.useState(false);

  const trigger = React.useRef(null);
  const root = React.useRef(null);
  const follow = React.useRef(false);
  const searchInput = React.useRef(null);
  const toastTimer = React.useRef(null);
  const layoutRef = React.useRef(layout);
  layoutRef.current = layout;

  function showToast(message) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2200);
  }
  React.useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  // Close popovers on outside click without intercepting 1-click tab/button transitions
  React.useEffect(() => {
    if (!popover) return;
    function onDocClick(event) {
      const path = typeof event.composedPath === "function" ? event.composedPath() : [];
      const inside = path.some(node => node instanceof Element && (node.hasAttribute("data-jd-popover") || node.hasAttribute("data-jd-pop-trigger")));
      if (!inside) setPopover(null);
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [popover]);

  const detailIndex = selected ? detailList.findIndex(item => item.id === selected.id) : -1;
  function moveDetail(step) {
    const target = detailIndex < 0 ? null : detailList[detailIndex + step];
    if (!target) return;
    follow.current = true;
    setSelected(target);
  }
  // Moving through issues from the detail panel keeps the chosen row in view.
  React.useEffect(() => {
    if (!follow.current || !selected) return;
    follow.current = false;
    root.current?.querySelector('[data-jd-row="' + CSS.escape(selected.id) + '"]')?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // Global keyboard shortcuts: "/" focuses search, J and K move through issues in the detail panel,
  // "Escape" closes a popover first, then the detail panel
  React.useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape") {
        if (popover) {
          setPopover(null);
          return;
        }
        if (selected) {
          setSelected(null);
          requestAnimationFrame(() => trigger.current?.focus());
        }
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest("input,textarea,select,[contenteditable=true]")) return;
      if (event.key === "/" && searchInput.current) {
        event.preventDefault();
        searchInput.current.focus();
      }
      // event.code covers a Korean keyboard layout, where the same key types a Hangul letter.
      const step = event.key === "j" || event.code === "KeyJ" ? 1 : event.key === "k" || event.code === "KeyK" ? -1 : 0;
      if (step && selected && !popover) {
        event.preventDefault();
        moveDetail(step);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [popover, selected, detailList]);

  const activeScope = screen === "Overview";
  const hasProject = Boolean(filters.project?.length);
  const ready = live && Boolean(identity.value);

  // Overview counts its own bar only. Conditions set in Issues stay there and do not skew these numbers.
  const scope = React.useMemo(() => overviewScope(filters), [filters]);
  const overview = useJira(
    React, invoke, "overview",
    { language, filters: scope, refresh: Boolean(refresh), refreshRevision: refresh, extended: sampleLimit > 50 },
    ready && activeScope && hasProject, true,
  );
  const queried = useJira(
    React, invoke, "search",
    { language, filters, sort, startAt: offset, jql: activeJql, refresh: Boolean(refresh), refreshRevision: refresh },
    ready && !activeScope, true,
  );

  const results = React.useMemo(() => live ? [] : searchDemo(filters, sort), [live, filters, sort]);
  const overviewResults = React.useMemo(() => live ? [] : searchDemo(scope, defaultSort), [live, scope]);
  const page = live ? queried.value?.rows ?? [] : results.slice(offset, offset + 50);
  const total = live ? queried.value?.total ?? 0 : results.length;
  const received = live ? queried.value?.received ?? 0 : page.length;
  const network = activeScope ? overview : queried;
  const busy = live && network.loading && network.value != null;
  // Results that answer an earlier query stay dimmed: while the next ones load, or after Jira rejected the new query.
  const faded = busy || Boolean(live && network.stale && network.error);
  const jqlRejected = !activeScope && Boolean(activeJql) && network.code === "jira_http_400";
  const refreshError = network.value && network.error && !jqlRejected;
  const generated = createJql(filters, sort, live);
  // Checks and scroll position belong to one answer: they reset when another one is shown.
  const resultKey = live ? queried.valueQuery ?? "" : JSON.stringify([filters, sort, offset]);

  // The Issues count is the number of issues that tab will list. Overview knows it only for a search already run.
  const issuesKey = JSON.stringify([filters, activeJql]);
  React.useEffect(() => {
    if (queried.value && !queried.stale) setCounted({ key: issuesKey, total: queried.value.total });
  }, [queried.value, queried.stale, issuesKey]);
  const tabCount = !live ? results.length
    : !activeScope ? queried.value?.total ?? null
      : counted?.key === issuesKey ? counted.total
        : !activeJql && queryKey({ filters }) === queryKey({ filters: scope }) ? overview.value?.total ?? null : null;

  // The row a detail panel shows follows the newest list, so a refresh updates its status and dates too.
  const listed = !live ? [] : activeScope ? [...(overview.value?.due ?? []), ...(overview.value?.sample ?? [])] : page;
  const shown = selected && (listed.find(row => row.id === selected.id) ?? selected);

  // Issues and Board fill the window down to its bottom edge. What is above them (chips, JQL editor,
  // status line) changes height, so the room left is measured instead of assumed.
  React.useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    function fit() {
      const split = node.querySelector(".jd-work-split");
      if (!split || !node.offsetParent) return;
      let view = node.parentElement, below = 0;
      for (; view; view = view.parentElement) {
        const style = getComputedStyle(view);
        below += parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
        if (/auto|scroll/.test(style.overflowY)) break;
        below += parseFloat(style.marginBottom);
      }
      const bottom = view ? view.getBoundingClientRect().bottom : window.innerHeight;
      const top = split.getBoundingClientRect().top + (view ? view.scrollTop : window.scrollY);
      const height = Math.floor(bottom - below - top) + "px";
      if (node.style.getPropertyValue("--jd-work-h") !== height) node.style.setProperty("--jd-work-h", height);
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  // A relative period follows the calendar while the screen stays open past midnight.
  React.useEffect(() => {
    const range = periodRange(periodPreset, cutoff);
    if (range && (filters.created?.[0] !== range[0] || filters.created?.[1] !== range[1])) {
      setFilters(current => ({ ...current, created: range }));
    }
  }, [cutoff, periodPreset]);

  const snapshot = changes => ({ filters, sort, rawJql: activeJql, screen, ...(periodPreset && { periodPreset }), ...changes });
  const display = (field, value) => known[field]?.[value] ?? nameFor(t, field, value, live);

  React.useEffect(() => {
    if (!pendingJql || pendingJql.rawJql !== activeJql) return;
    if (queried.value) savePreference("last", persistLast, pendingJql);
    if (queried.value || queried.error) setPendingJql(null);
  }, [pendingJql, activeJql, queried.value, queried.error, storageKey]);

  function updateLayout(updater, shouldPersist = true) {
    setLayout(current => {
      const next = typeof updater === "function" ? updater(current) : updater;
      layoutRef.current = next;
      if (shouldPersist) savePreference("layout", persistLayout, next);
      return next;
    });
  }

  function inspect(issue, element, list = page) {
    if (!selected) {
      if (element) trigger.current = element;
      setDetailTab("Overview");
    }
    setSelected(issue);
    setDetailList(Array.isArray(list) ? list : page);
  }

  function closeDetail() {
    setSelected(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function copyKey(id) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(id).catch(() => {});
    }
    showToast(t("Copied {0}", id));
  }

  const query = { filters, sort, periodPreset, searchDraft, mode, activeJql };

  // Shows a search and remembers it. Every change to the conditions goes through here.
  function commit(next, rememberRecent, target = screen) {
    setFilters(next.filters);
    setPeriodPreset(next.periodPreset);
    setSearchDraft(next.searchDraft);
    setSort(next.sort);
    setMode(next.mode);
    setOffset(0);
    setPageHistory([]);
    setActiveJql(next.activeJql);
    setRefresh(current => next.activeJql && next.activeJql === activeJql ? current + 1 : 0);
    setSelected(null);
    setError(null);
    setSortFailure(null);
    setJqlEdited(false);
    const applied = {
      filters: next.filters, sort: next.sort, rawJql: next.activeJql, screen: target,
      ...(next.periodPreset && { periodPreset: next.periodPreset }),
    };
    setPendingJql(live && applied.rawJql ? applied : null);
    if (!live || !applied.rawJql) savePreference("last", persistLast, applied);
    if (rememberRecent) {
      const entry = { ...applied, title: buildDefaultViewName(t, applied, display, shortDate) };
      setRecent(list => [entry, ...list.filter(item => queryKey(item) !== queryKey(entry))].slice(0, 8));
    }
  }

  // draft is the keyword box as it is now, for a change made while typing in it.
  function patchFilter(field, values, rememberRecent = true, period, draft = searchDraft) {
    commit(patchQuery({ ...query, searchDraft: draft }, field, values, { period, keepDraft: !activeScope }), rememberRecent);
  }

  function showBasic() {
    setPopover(null);
    if (activeJql) commit(leaveJql(query), false);
    else {
      setMode("Basic");
      setError(null);
    }
  }

  function togglePreset(metricKey) {
    const current = Array.isArray(filters.metric) ? filters.metric : [];
    let nextMetrics;
    if (current.includes(metricKey)) {
      nextMetrics = current.filter(m => m !== metricKey);
    } else {
      nextMetrics = [...current, metricKey];
      if (metricKey === "unresolved" || metricKey === "overdue") {
        nextMetrics = nextMetrics.filter(m => m !== "resolved");
      }
    }
    patchFilter("metric", nextMetrics, true);
  }

  function runJql() {
    setError(null);
    try {
      if (live) {
        if (!jql.trim()) throw new Error("Enter a JQL expression.");
        commit(applyQuery(query, { filters, rawJql: jql.trim(), mode: "JQL" }), true);
        return;
      }
      const parsed = parseDemoJql(jql);
      commit(applyQuery(query, { filters: parsed.filters, sort: parsed.sort, mode: "JQL" }), true);
    } catch (e) {
      setError(e);
    }
  }

  function drill(field, values, metric, nextSort) {
    setScreen("Issues");
    setPopover(null);
    commit(drillQuery(query, field, values, metric, nextSort), true, "Issues");
  }

  function changeScreen(name) {
    setScreen(name);
    setSelected(null);
    setError(null);
    setRefresh(0);
    setPopover(null);
    savePreference("last", persistLast, snapshot({ screen: name }));
  }

  function recall(item, targetScreen) {
    const nextScreen = targetScreen ?? (item.screen === "Board" ? "Board" : "Issues");
    setScreen(nextScreen);
    if (item.rawJql) setJql(item.rawJql);
    setPopover(null);
    const stored = resolvePeriod(item, cutoff);
    commit(applyQuery(query, {
      filters: stored.filters, sort: stored.sort, rawJql: stored.rawJql ?? "",
      period: stored.periodPreset ?? null, mode: stored.rawJql ? "JQL" : "Basic",
    }), false, nextScreen);
  }

  function confirmSaveView() {
    const targetScreen = screen === "Board" ? "Board" : "Issues";
    const view = snapshot({ screen: targetScreen });
    const nameOf = item => item.name || item.title;
    // A typed name replaces the view of that name. A generated one only replaces the same search.
    const same = item => queryKey(item) === queryKey(view) && (item.screen ?? "Issues") === targetScreen;
    const viewName = saveViewName.trim() ||
      uniqueName(buildDefaultViewName(t, view, display, shortDate), saved.filter(item => !same(item)).map(nameOf));
    const entry = { ...view, title: viewName, name: viewName };
    const nextViews = [entry, ...saved.filter(item => nameOf(item) !== viewName)];
    setSaved(nextViews);
    savePreference("views", persistViews, nextViews);
    setPopover(null);
    setSaveViewName("");
    showToast(t("View saved: {0}", viewName));
  }

  function removeView(target) {
    const nextViews = saved.filter(item => item !== target);
    setSaved(nextViews);
    savePreference("views", persistViews, nextViews);
  }

  async function exportRows(rows) {
    const id = crypto.randomUUID();
    setExporting(true);
    setExportStatus(null);
    try {
      const destination = await pickPath({ kind: "folder" });
      if (!destination) return;
      const title = t(live ? "Jira issue review" : "Jira issue review · demo");
      const table = [
        ["Key", "Summary", "Status", "Assignee", "Due"].map(label => t(label)),
        ...rows.map(issue => [issue.id, issue.summary, issue.status, (issue.assigneeUser ?? person(issue.assignee, live))?.name ?? issue.assignee ?? "", issue.due]),
      ];
      const count = t(rows.length === 1 ? "{0} selected issue" : "{0} selected issues", rows.length);
      const result = await saveDocument({
        name: (live ? "jira-review-" : "jira-demo-review-") + Date.now() + ".md",
        folder: destination.path,
        open: true,
        authoring: {
          title,
          inputs: [{
            key: "review",
            blocks: [
              { kind: "paragraph", text: live ? count : t("Demo data · {0}", count) },
              { kind: "table", rows: table },
            ],
          }],
        },
      });
      setExportStatus({ id, severity: "info", message: result.opening?.status === "refused" ? "Report saved. Open it from the selected folder." : "Report saved." });
    } catch (e) {
      if (e?.name !== "AbortError") setExportStatus({ id, severity: "error", message: "Could not save the report. Check the open folder and try again." });
    } finally {
      setExporting(false);
    }
  }

  function remember(field, option) {
    setKnown(current => ({ ...current, [field]: { ...current[field], [option.id]: option.name } }));
  }

  const activeMetrics = Array.isArray(filters.metric) ? filters.metric : [];
  const hasMine = activeMetrics.includes("assigned");
  const hasUnresolved = activeMetrics.includes("unresolved");
  const hasOverdue = activeMetrics.includes("overdue");
  const extraMetrics = activeMetrics.filter(m => !presetMetricSet.has(m));

  const projectLabel = filters.project?.length
    ? filters.project.map(value => display("project", value)).join(", ")
    : t(live ? "Select project" : "All projects");

  const filterChips = [];
  for (const [key, values] of Object.entries(filters)) {
    if (!values?.length || key === "summary") continue;
    if (key === "metric") {
      if (extraMetrics.length) {
        filterChips.push({
          key: "metric",
          label: t("Scope"),
          val: extraMetrics.map(m => t(metricNames[m] ?? m)).join(", "),
          editable: false,
        });
      }
      continue;
    }
    const label = key === "created" ? t("Created period") : t(schema[key]?.[0] ?? key);
    const val = key === "created"
      ? formatPeriodLabel(t, shortDate, values, periodPreset)
      : dateFields.includes(key)
        ? values.filter(Boolean).map(shortDate).join(" – ")
        : values.map(v => display(key, v)).join(", ");
    filterChips.push({ key, label, val, editable: true });
  }

  // Reset also puts the order back, so it is offered while the order differs from the default.
  const sorted = sort.field !== defaultSort.field || sort.direction !== defaultSort.direction;
  const hasAnyActiveFilter = filterChips.length > 0 || hasMine || hasUnresolved || hasOverdue || Boolean(searchDraft.trim()) || sorted;
  const jqlErrorText = (error ? t(error.messageKey ?? error.message, ...(error.messageArgs ?? [])) : "")
    || (mode === "JQL" && jqlRejected && !jqlEdited ? network.error : "");

  const resultsProps = {
    t, shortDate, number, React, ui, page, total, offset, inspect, received, selected, live, resultKey,
    loading: network.loading, busy, faded,
    previous: () => { setOffset(pageHistory.at(-1) ?? 0); setPageHistory(current => current.slice(0, -1)); setRefresh(0); setSelected(null); },
    next: () => { if (!received) return; setPageHistory(current => [...current, offset]); setOffset(offset + received); setRefresh(0); setSelected(null); },
  };

  const connected = live && identity.value;
  const statusLabel = live
    ? connected ? t("Connected as {0}", identity.value.name) : t(identity.loading ? "Connecting" : "Jira unavailable")
    : t("Demo data");

  return (
    <ui.ScreenLayout
      details={filters.project?.map(value => display("project", value)).join(", ")}
      description={t("Jira issue trends and filters")}
      status={<ui.Status tone={connected ? "ok" : identity.error ? "error" : "neutral"} label={statusLabel} />}
      actions={
        <>
          <ui.Button variant="ghost" onClick={changeSource}>{t(live ? "Use demo" : "Use Jira")}</ui.Button>
          <ui.Button onClick={() => {
            setRefreshed(new Date());
            if (live && !connected) retryConnection();
            setRefresh(current => current + 1);
          }}>{t("Refresh")}</ui.Button>
        </>
      }
    >
      <style>{styles}</style>
      <div className="jd" ref={root}>
        <ui.Notifications items={[
          storageFailures.last && { id: storageFailures.last === true ? "last-search" : storageFailures.last, severity: "warning", message: "Could not restore or remember the last search." },
          storageFailures.views && { id: storageFailures.views === true ? "saved-views" : storageFailures.views, severity: "warning", message: "Could not restore or remember saved views." },
          storageFailures.layout && { id: storageFailures.layout === true ? "layout-prefs" : storageFailures.layout, severity: "warning", message: "Could not restore or remember table settings." },
          exportStatus,
          sortFailure,
        ].filter(Boolean).map(item => ({ ...item, message: t(item.message) }))} />

        {/* Core 3 Tabs + Unified Views Picker */}
        <div className="jd-nav-row">
          <div className="jd-nav-tabs" role="tablist" aria-label={t("Dashboard views")}>
            {navigation.map(name => (
              <button
                key={name}
                type="button"
                role="tab"
                className="jd-nav-tab"
                aria-selected={screen === name}
                onClick={() => changeScreen(name)}
              >
                {t(name)}
                {name === "Issues" ? <span className="jd-tab-count">{tabCount != null ? number(tabCount) : "–"}</span> : null}
              </button>
            ))}
          </div>
          <div className="jd-nav-right">
            <div className="jd-anchor">
              <button
                type="button"
                data-jd-pop-trigger="1"
                className={`jd-btn ${popover?.type === "views" ? "jd-btn-active" : ""}`}
                aria-expanded={popover?.type === "views"}
                onClick={() => setPopover(current => current?.type === "views" ? null : { type: "views" })}
              >
                {t("Views ({0})", saved.length)} ▾
              </button>
              {popover?.type === "views" ? (
                <div className="jd-popover jd-popover-right" data-jd-popover="1" role="dialog" aria-label={t("Saved views & recent searches")} style={{ minWidth: 300 }}>
                  <div className="jd-popover-head">
                    <span>{t("Saved views & recent searches")}</span>
                    <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={() => setPopover(null)}>{t("Close")}</button>
                  </div>
                  <div className="jd-between" style={{ padding: "0 6px" }}>
                    <span className="jd-pop-section" style={{ padding: 0 }}>{t("Saved views")}</span>
                    <small className="jd-pop-hint">{t(storageKey && !storageFailures.views ? "Stored on this Litzio Host" : "Available for this session")}</small>
                  </div>
                  <div className="jd-popover-list">
                    {saved.length ? saved.map((item, idx) => (
                      <div key={(item.name || item.title) + "-" + idx} className="jd-pop-view-row">
                        <button type="button" className="jd-pop-opt" style={{ flex: 1 }} onClick={() => recall(item)}>
                          <span className="jd-pop-view-name">{item.name || item.title}</span>
                          <small className="jd-pop-hint">{t(item.screen === "Board" ? "Board" : "Issues")}</small>
                        </button>
                        <button
                          type="button"
                          className="jd-btn jd-btn-ghost jd-btn-icon"
                          aria-label={t("Remove")}
                          title={t("Remove")}
                          onClick={() => removeView(item)}
                        >×</button>
                      </div>
                    )) : <small className="jd-pop-hint" style={{ padding: "4px 6px" }}>{t("No saved views.")}</small>}
                  </div>
                  <div className="jd-pop-sep">
                    <div className="jd-pop-section">{t("Recent searches")}</div>
                    <div className="jd-popover-list">
                      {recent.length ? recent.map((item, idx) => (
                        <button key={idx} type="button" className="jd-pop-opt" onClick={() => recall(item, "Issues")}>
                          <span className="jd-pop-view-name">{item.title}</span>
                        </button>
                      )) : <small className="jd-pop-hint" style={{ padding: "4px 6px" }}>{t("No recent searches.")}</small>}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Overview 1-line Scope Bar vs Issues/Board Search & Filter Toolbar */}
        {activeScope ? (
          <div className="jd-toolbar-row">
            <div className="jd-line">
              <div className="jd-anchor">
                <button
                  type="button"
                  data-jd-pop-trigger="1"
                  className={`jd-btn ${popover?.type === "overview-project" ? "jd-btn-active" : ""}`}
                  aria-expanded={popover?.type === "overview-project"}
                  onClick={() => setPopover(current => current?.type === "overview-project" ? null : { type: "overview-project" })}
                >
                  <span className="jd-chip-label">{t("Project")}</span> <strong>{projectLabel}</strong> ▾
                </button>
                {popover?.type === "overview-project" ? (
                  <FilterPicker
                    t={t} language={language} React={React} invoke={invoke} live={live}
                    field="project" values={filters.project ?? []}
                    update={values => patchFilter("project", values, false)}
                    close={() => setPopover(null)} remember={remember} cutoff={cutoff}
                  />
                ) : null}
              </div>

              <div className="jd-anchor">
                <button
                  type="button"
                  data-jd-pop-trigger="1"
                  className={`jd-btn ${popover?.type === "overview-period" ? "jd-btn-active" : ""}`}
                  aria-expanded={popover?.type === "overview-period"}
                  onClick={() => setPopover(current => current?.type === "overview-period" ? null : { type: "overview-period" })}
                >
                  <span className="jd-chip-label">{t("Created period")}</span> <strong>{formatPeriodLabel(t, shortDate, filters.created, periodPreset)}</strong> ▾
                </button>
                {popover?.type === "overview-period" ? (
                  <PeriodPopover
                    t={t} React={React} values={filters.created ?? []} preset={periodPreset} cutoff={cutoff}
                    onSelectRange={(range, preset) => patchFilter("created", range, false, preset ?? null)}
                    onClose={() => setPopover(null)}
                  />
                ) : null}
              </div>

              <button
                type="button"
                className="jd-preset"
                aria-pressed={hasMine}
                onClick={() => togglePreset("assigned")}
              >
                {t("Only my issues")}
              </button>
            </div>

            <div className="jd-line">
              {live && activeJql ? <small>{t("Advanced JQL is applied in Issues and Board. This view uses the project scope.")}</small> : null}
              {(!live || hasProject) ? (
                <>
                  <small>
                    {live && network.loading ? t("Loading Jira results…")
                      : live && refreshError ? <span className="jd-danger">{network.error}</span>
                        : t("{0} matching · Sample", live ? (overview.value?.total ?? 0) : overviewResults.length)}
                  </small>
                  <div className="jd-seg" role="group" aria-label={t("Sample size")}>
                    {[50, 200].map(limit => (
                      <button
                        key={limit}
                        type="button"
                        aria-pressed={sampleLimit === limit}
                        onClick={() => { setSampleLimit(limit); setRefresh(0); }}
                      >
                        {t("{0} items", limit)}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="jd-toolbar-stack">
            {/* Row 1: Basic/JQL segmented + search box (Basic only) + quick presets + Save view / Run JQL */}
            <div className="jd-toolbar-row">
              <div className="jd-toolbar-main">
                <div className="jd-seg" role="group" aria-label={t("Search mode")}>
                  <button type="button" aria-pressed={mode === "Basic"} onClick={showBasic}>{t("Basic")}</button>
                  <button type="button" aria-pressed={mode === "JQL"} onClick={() => {
                    if (mode !== "JQL") setJql(activeJql || generated);
                    setMode("JQL");
                    setError(null);
                    setPopover(null);
                  }}>JQL</button>
                </div>

                {mode === "Basic" ? (
                  <>
                    <div className="jd-search-box">
                      <button
                        type="button"
                        className="jd-search-icon"
                        tabIndex={-1}
                        aria-label={t("Search")}
                        onClick={() => patchFilter("summary", searchDraft.trim() ? [searchDraft.trim()] : [], true)}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
                        </svg>
                      </button>
                      <input
                        ref={searchInput}
                        type="text"
                        className="jd-search-input"
                        aria-label={t("Issue key or summary")}
                        placeholder={t("Issue key or summary")}
                        value={searchDraft}
                        onChange={e => {
                          const val = e.target.value;
                          setSearchDraft(val);
                          if (!live) {
                            patchFilter("summary", val.trim() ? [val.trim()] : [], false, undefined, val);
                          } else if (!val.trim() && filters.summary?.length) {
                            patchFilter("summary", [], false, undefined, val);
                          }
                        }}
                        onKeyDown={e => {
                          if (e.key === "Enter") {
                            patchFilter("summary", searchDraft.trim() ? [searchDraft.trim()] : [], true);
                          }
                        }}
                      />
                      <kbd className="jd-kbd" aria-hidden="true">/</kbd>
                    </div>
                    <button type="button" className="jd-preset" aria-pressed={hasMine} onClick={() => togglePreset("assigned")}>{t("Only my issues")}</button>
                    <button type="button" className="jd-preset" aria-pressed={hasUnresolved} onClick={() => togglePreset("unresolved")}>{t("Unresolved")}</button>
                    <button type="button" className="jd-preset jd-preset-danger" aria-pressed={hasOverdue} onClick={() => togglePreset("overdue")}>{t("Overdue")}</button>
                  </>
                ) : (
                  <small>{t("Edit a JQL expression directly to search.")}</small>
                )}
              </div>

              <div className="jd-line jd-nowrap">
                <div className="jd-anchor">
                  <button
                    type="button"
                    data-jd-pop-trigger="1"
                    className={`jd-btn ${popover?.type === "save-view" ? "jd-btn-active" : ""}`}
                    aria-expanded={popover?.type === "save-view"}
                    onClick={() => {
                      setSaveViewName("");
                      setPopover(current => current?.type === "save-view" ? null : { type: "save-view" });
                    }}
                  >
                    {t("Save view")}
                  </button>
                  {popover?.type === "save-view" ? (
                    <div className="jd-popover jd-popover-right" data-jd-popover="1" role="dialog" aria-label={t("Save current view")} style={{ minWidth: 270 }}>
                      <div className="jd-popover-head">
                        <span>{t("Save current view")}</span>
                        <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={() => setPopover(null)}>{t("Cancel")}</button>
                      </div>
                      <input
                        autoFocus
                        type="text"
                        className="jd-popover-input"
                        maxLength={200}
                        placeholder={t("View name (e.g. Release bugs this week)")}
                        aria-label={t("Save current view")}
                        value={saveViewName}
                        onChange={e => setSaveViewName(e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); confirmSaveView(); } }}
                      />
                      <div className="jd-between">
                        <small className="jd-pop-hint">{t(screen === "Board" ? "Board" : "Issues")}</small>
                        <button type="button" className="jd-btn jd-btn-primary jd-btn-xs" onClick={confirmSaveView}>{t("Save")}</button>
                      </div>
                    </div>
                  ) : null}
                </div>
                {mode === "JQL" ? (
                  <button type="button" className="jd-btn jd-btn-primary" onClick={runJql}>{t("Run JQL")}</button>
                ) : null}
              </div>
            </div>

            {/* Row 2: Unified filter chips + floating + Filter (Basic) OR JQL editor box (JQL) */}
            {mode === "Basic" ? (
              <>
                <div className="jd-toolbar-row">
                  <div className="jd-line">
                    {/* + Filter comes first: a chip added while its popover is open must not push it sideways. */}
                    <div className="jd-anchor">
                      <button
                        type="button"
                        data-jd-pop-trigger="1"
                        className={`jd-btn ${popover?.type === "add-filter" || popover?.type === "new-field" ? "jd-btn-active" : ""}`}
                        aria-expanded={popover?.type === "add-filter" || popover?.type === "new-field"}
                        onClick={() => setPopover(current =>
                          current?.type === "add-filter" || current?.type === "new-field" ? null : { type: "add-filter" })}
                      >
                        {t("+ Filter")}
                      </button>
                      {popover?.type === "add-filter" ? (
                        <div className="jd-popover" data-jd-popover="1" role="dialog" aria-label={t("Add filter")} style={{ minWidth: 190 }}>
                          <div className="jd-popover-head"><span>{t("Add filter")}</span></div>
                          <div className="jd-popover-list">
                            {filterMenuFields.map(fieldKey => (
                              <button
                                key={fieldKey}
                                type="button"
                                className="jd-pop-opt"
                                onClick={() => setPopover({ type: "new-field", field: fieldKey })}
                              >
                                <span>{fieldKey === "created" ? t("Created period") : t(schema[fieldKey][0])}</span>
                                <span aria-hidden="true" className="jd-pop-hint">›</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {popover?.type === "new-field" ? (
                        <FilterPicker
                          t={t} language={language} React={React} invoke={invoke} live={live}
                          field={popover.field} values={filters[popover.field] ?? []} preset={periodPreset}
                          update={(values, preset) => patchFilter(popover.field, values, true, popover.field === "created" ? preset ?? null : undefined)}
                          close={() => setPopover(null)} remember={remember} cutoff={cutoff}
                        />
                      ) : null}
                    </div>

                    {filterChips.map(chip => (
                      <div key={chip.key} className="jd-anchor">
                        <span className="jd-chip">
                          <button
                            type="button"
                            data-jd-pop-trigger={chip.editable ? "1" : undefined}
                            className="jd-chip-main"
                            disabled={!chip.editable}
                            onClick={() => chip.editable && setPopover(current =>
                              current?.type === "chip" && current.field === chip.key ? null : { type: "chip", field: chip.key })}
                          >
                            <span className="jd-chip-label">{chip.label}</span>
                            <span className="jd-chip-val">{chip.val}</span>
                          </button>
                          <button
                            type="button"
                            className="jd-chip-x"
                            aria-label={t("Clear {0}", chip.label)}
                            onClick={() => {
                              if (chip.key === "metric") {
                                patchFilter("metric", activeMetrics.filter(m => presetMetricSet.has(m)), true);
                              } else {
                                patchFilter(chip.key, [], true);
                              }
                            }}
                          >×</button>
                        </span>
                        {popover?.type === "chip" && popover.field === chip.key ? (
                          <FilterPicker
                            t={t} language={language} React={React} invoke={invoke} live={live}
                            field={chip.key} values={filters[chip.key] ?? []} preset={periodPreset}
                            update={(values, preset) => patchFilter(chip.key, values, true, chip.key === "created" ? preset ?? null : undefined)}
                            close={() => setPopover(null)} remember={remember} cutoff={cutoff}
                          />
                        ) : null}
                      </div>
                    ))}

                    {hasAnyActiveFilter ? (
                      <button type="button" className="jd-btn jd-btn-ghost" onClick={() => commit(resetQuery(query), true)}>
                        {t("Reset")}
                      </button>
                    ) : null}
                  </div>

                  <button type="button" className="jd-btn jd-btn-ghost" onClick={() => setShowJqlPreview(v => !v)}>
                    {t(showJqlPreview ? "Hide JQL" : "Show JQL")}
                  </button>
                </div>
                {showJqlPreview ? <div className="jd-jql-preview">{generated}</div> : null}
              </>
            ) : (
              <div className="jd-jql-box">
                <textarea
                  maxLength={8192}
                  spellCheck="false"
                  aria-label="JQL"
                  aria-invalid={jqlErrorText ? true : undefined}
                  value={jql}
                  onChange={e => { setError(null); setJqlEdited(true); setJql(e.target.value); }}
                  onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); runJql(); } }}
                />
                <div className="jd-jql-footer">
                  {jqlErrorText ? (
                    <span className="jd-jql-err" role="alert" title={jqlErrorText}>{jqlErrorText}</span>
                  ) : (
                    <span className="jd-jql-msg">
                      {live ? t('Example: project = "AT" AND priority = "High" ORDER BY duedate ASC') : t("JQL · demo supports basic clauses and ORDER BY")}
                    </span>
                  )}
                  <button type="button" className="jd-btn jd-btn-ghost jd-btn-xs" onClick={showBasic}>
                    {t("Back to basic filters")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Fixed-height status bar in live search mode so async updates never shift layout */}
        {live && !activeScope ? (
          <div className="jd-status-strip" role="status">
            <span>
              {refreshError ? <span className="jd-danger">{network.error}</span>
                : network.loading ? t("Loading Jira results…")
                  : network.value?.at && !network.error ? t("Retrieved · {0}", new Date(network.value.at).toLocaleString(language)) : ""}
            </span>
          </div>
        ) : null}

        {/* Empty project guidance in Live Overview */}
        {live && !identity.error && !identity.loading && activeScope && !hasProject ? (
          <div className="jd-panel jd-pad" style={{ textAlign: "center", padding: "36px 20px", display: "grid", gap: 8 }}>
            <h3>{t("Choose a Jira project")}</h3>
            <p>{t("Select a project from the Project menu above.")}</p>
          </div>
        ) : null}

        {/* Main Workspace + Optional Resizable Detail Panel */}
        {(!live || identity.loading || identity.error || (ready && (hasProject || !activeScope))) ? (
          <div className={`jd-work-split ${activeScope ? "" : "jd-fit"}`}>
            <div className={`jd-work-main ${faded && activeScope ? "jd-busy" : ""}`} aria-busy={(busy && activeScope) || undefined}>
              {identity.error || (!network.value && network.error && (!jqlRejected || mode !== "JQL")) ? (
                <ui.InPlaceStatus tone="error">{identity.error || network.error}</ui.InPlaceStatus>
              ) : identity.loading ? (
                <ui.InPlaceStatus>{t("Loading Jira results…")}</ui.InPlaceStatus>
              ) : !network.value && live ? null
                : activeScope ? (
                  <Overview
                    t={t} shortDate={shortDate} number={number} rate={rate} React={React}
                    results={overviewResults} filters={scope} sampleLimit={sampleLimit} setSampleLimit={setSampleLimit}
                    open={drill} inspect={inspect} live={live} snapshot={overview.value}
                    gotoIssues={() => changeScreen("Issues")} cutoff={cutoff}
                  />
                ) : screen === "Board" ? (
                  <Board key={resultKey} language={language} {...resultsProps} />
                ) : (
                  <IssueTable
                    {...resultsProps}
                    exportRows={exportRows}
                    exporting={exporting}
                    sort={sort}
                    layout={layout}
                    onUpdateLayout={updateLayout}
                    popover={popover}
                    setPopover={setPopover}
                    onCopyKey={copyKey}
                    onSort={field => {
                      if (activeJql) {
                        setSortFailure({ id: crypto.randomUUID(), severity: "error", message: "Edit ORDER BY in the advanced search to sort these results." });
                        return;
                      }
                      const sorting = { field, direction: sort.field === field && sort.direction === "ASC" ? "DESC" : "ASC" };
                      setSort(sorting);
                      savePreference("last", persistLast, snapshot({ sort: sorting }));
                      setOffset(0);
                      setPageHistory([]);
                      setRefresh(0);
                    }}
                  />
                )}
            </div>

            {selected ? (
              <Details
                key={selected.id}
                t={t} shortDate={shortDate} language={language} React={React} ui={ui}
                invoke={invoke} live={live} issue={shown} list={detailList}
                inspect={inspect} close={closeDetail} onCopyKey={copyKey}
                tab={detailTab} setTab={setDetailTab} refresh={refresh}
                onPrevious={detailIndex > 0 ? () => moveDetail(-1) : null}
                onNext={detailIndex >= 0 && detailIndex < detailList.length - 1 ? () => moveDetail(1) : null}
                width={layout.detailWidth}
                onResizeWidth={(nextWidth, shouldPersist) => updateLayout(current => ({ ...current, detailWidth: nextWidth }), shouldPersist)}
              />
            ) : null}
          </div>
        ) : null}

        {toast ? <div className="jd-toast" role="status" aria-live="polite">{toast}</div> : null}
      </div>
    </ui.ScreenLayout>
  );
}
