import assert from "node:assert/strict";
import test from "node:test";
import { createJql, defaultSort } from "../jql.mjs";
import { applyQuery, drillQuery, leaveJql, patchQuery, resetQuery, typedFilter } from "../query.mjs";

const start = {
  filters: { project: ["AT"], created: ["2026-11-21", "2026-11-27"] }, sort: defaultSort,
  periodPreset: "7d", searchDraft: "", mode: "Basic", activeJql: "",
};

test("#231 Reset clears the conditions and puts the order back", () => {
  const sorted = { ...start, sort: { field: "summary", direction: "ASC" }, filters: { ...start.filters, status: ["Done"] }, searchDraft: "export" };
  const reset = resetQuery(sorted);
  assert.deepEqual(reset, { filters: {}, sort: defaultSort, periodPreset: null, searchDraft: "", mode: "Basic", activeJql: "" });
  assert.equal(createJql(reset.filters, reset.sort, true), "ORDER BY updated DESC");
});

test("#231 going back to the basic filters ends the JQL search that was running", () => {
  const jql = applyQuery(start, { filters: start.filters, rawJql: 'project = "NW" ORDER BY key ASC', mode: "JQL" });
  assert.equal(jql.activeJql, 'project = "NW" ORDER BY key ASC');
  assert.equal(jql.mode, "JQL");
  assert.deepEqual(jql.filters, start.filters);
  const basic = leaveJql(jql);
  assert.deepEqual(basic, { ...start });
});

test("#231 a basic change made while a JQL search runs switches the mode with it", () => {
  const jql = { ...start, mode: "JQL", activeJql: 'project = "NW"' };
  // Overview bar: project, period and Only my issues.
  for (const next of [
    patchQuery(jql, "project", ["NW"], { keepDraft: false }),
    patchQuery(jql, "created", ["2026-10-29", "2026-11-27"], { period: "30d", keepDraft: false }),
    patchQuery(jql, "metric", ["assigned"], { keepDraft: false }),
    drillQuery(jql, "metric", ["overdue"]),
  ]) {
    assert.equal(next.mode, "Basic");
    assert.equal(next.activeJql, "");
  }
});

test("#231 the relative period stays while the created range does and ends with it", () => {
  assert.equal(patchQuery(start, "status", ["Done"]).periodPreset, "7d");
  assert.equal(patchQuery(start, "created", ["2026-10-29", "2026-11-27"], { period: "30d" }).periodPreset, "30d");
  // A typed range, a chart period and a cleared period are not relative.
  assert.equal(patchQuery(start, "created", ["2026-11-01", "2026-11-15"], { period: null }).periodPreset, null);
  assert.equal(drillQuery(start, "created", ["2026-11-10", "2026-11-14"]).periodPreset, null);
  assert.equal(patchQuery(start, "created", []).periodPreset, null);
  assert.equal(drillQuery(start, "metric", ["overdue"]).periodPreset, "7d");
});

test("#231 a keyword being typed survives: spaces in the demo, a preset before Enter in Jira", () => {
  // Demo applies on every key. "export " must keep its space so "export history" can be typed.
  const typing = patchQuery({ ...start, searchDraft: "export " }, "summary", ["export"]);
  assert.equal(typing.searchDraft, "export ");
  assert.deepEqual(typing.filters.summary, ["export"]);
  const two = patchQuery({ ...typing, searchDraft: "export history" }, "summary", ["export history"]);
  assert.equal(two.searchDraft, "export history");
  // Jira applies on Enter. Pressing Unresolved first applies the typed keyword with it.
  const preset = patchQuery({ ...start, searchDraft: " renewal dates " }, "metric", ["unresolved"]);
  assert.deepEqual(preset.filters.summary, ["renewal dates"]);
  assert.deepEqual(preset.filters.metric, ["unresolved"]);
  assert.equal(preset.searchDraft, " renewal dates ");
  // Clearing the box and pressing a preset removes the old keyword.
  assert.equal(patchQuery({ ...preset, searchDraft: "" }, "metric", []).filters.summary, undefined);
  // The Overview bar has no keyword box, so a draft left in Issues is not applied from there.
  assert.equal(patchQuery({ ...start, searchDraft: "draft" }, "project", ["NW"], { keepDraft: false }).filters.summary, undefined);
});

test("#231 a drill-down opens Issues from the Overview scope", () => {
  const issues = { ...start, filters: { ...start.filters, metric: ["assigned", "overdue"], status: ["Done"] }, searchDraft: "old" };
  const due = drillQuery(issues, "due", ["2026-11-27", "2026-12-04"], "unresolved", { field: "due", direction: "ASC" });
  assert.deepEqual(due.filters, { ...start.filters, due: ["2026-11-27", "2026-12-04"], metric: ["assigned", "unresolved"] });
  assert.deepEqual(due.sort, { field: "due", direction: "ASC" });
  assert.equal(due.searchDraft, "");
  assert.deepEqual(drillQuery(issues, "metric", []).sort, defaultSort);
});

test("#231 a typed issue key filter is applied once, trimmed and in upper case", () => {
  assert.deepEqual(typedFilter("id", " at-350 "), ["AT-350"]);
  assert.deepEqual(typedFilter("id", "  "), []);
  assert.deepEqual(typedFilter("summary", " Export history "), ["Export history"]);
});
