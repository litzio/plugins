// How a search changes when the person acts. The screen shows and remembers what these return.
// A search is { filters, sort, periodPreset, searchDraft, mode, activeJql }.
import { defaultSort, drillFilters } from "./jql.mjs";

const clean = filters => Object.fromEntries(Object.entries(filters ?? {})
  .filter(([, values]) => Array.isArray(values) && values.length > 0));

// period names a relative created period ("7d"). Left out, the current one stays while the created range does.
export function applyQuery(state, { filters, sort = state.sort, rawJql = "", period, mode = state.mode }) {
  const cleaned = clean(filters);
  const sameCreated = (cleaned.created ?? []).join() === (state.filters.created ?? []).join();
  const periodPreset = cleaned.created?.length === 2
    ? (period !== undefined ? period : sameCreated ? state.periodPreset : null) ?? null : null;
  const keyword = cleaned.summary?.[0] ?? "";
  return {
    filters: cleaned, sort, periodPreset, mode, activeJql: rawJql,
    // What is being typed stays as typed (a space between two words) while it is the applied keyword.
    searchDraft: state.searchDraft.trim() === keyword ? state.searchDraft : keyword,
  };
}

// A change made with the basic controls: a chip, a preset or the Overview bar.
// A keyword typed but not yet entered is applied with it. A JQL search it replaces ends, in the editor too.
export function patchQuery(state, field, values, { period, keepDraft = true } = {}) {
  const filters = { ...state.filters };
  if (values?.length) filters[field] = values;
  else delete filters[field];
  if (field !== "summary" && keepDraft) {
    if (state.searchDraft.trim()) filters.summary = [state.searchDraft.trim()];
    else delete filters.summary;
  }
  return applyQuery(state, { filters, period, mode: "Basic" });
}

// Reset clears every condition and puts the order back as well.
export const resetQuery = state => applyQuery(state, { filters: {}, sort: defaultSort, mode: "Basic" });

// Back to the basic filters: the chips already show them, so the JQL search must stop applying.
export const leaveJql = state => applyQuery(state, { filters: state.filters, mode: "Basic" });

export const drillQuery = (state, field, values, metric, sort = state.sort) =>
  applyQuery(state, { filters: drillFilters(state.filters, field, values, metric), sort, mode: "Basic" });

// The value a typed filter applies when it is confirmed. Issue keys are upper case in Jira.
export function typedFilter(field, draft) {
  const text = field === "id" ? draft.trim().toUpperCase() : draft.trim();
  return text ? [text] : [];
}
