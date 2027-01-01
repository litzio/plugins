import assert from "node:assert/strict";
import test from "node:test";
import { boardLanes, priorityLevel, queryKey, statusTone, uniqueName } from "../view.mjs";

test("#231 Korean statuses are coloured and ordered by Jira's status category", () => {
  assert.equal(statusTone("new"), "");
  assert.equal(statusTone("indeterminate"), "progress");
  assert.equal(statusTone("done"), "done");
  // No category from Jira: only a resolved issue is known to be done.
  assert.equal(statusTone("", true), "done");
  assert.equal(statusTone(undefined, false), "");
  assert.equal(statusTone("unexpected", false), "");
  const rows = [
    { status: "완료", statusCategory: "done" }, { status: "검토 중", statusCategory: "indeterminate" },
    { status: "할 일", statusCategory: "new" }, { status: "진행 중", statusCategory: "indeterminate" },
    { status: "보류", statusCategory: "indeterminate" }, { status: "종료", statusCategory: "done" },
    { status: "백로그", statusCategory: "new" }, { status: "진행 중", statusCategory: "indeterminate" },
    { status: "분류 전", statusCategory: "" }, { status: "", statusCategory: "new" },
  ];
  assert.deepEqual(boardLanes(rows, "ko").map(lane => lane.status),
    ["백로그", "할 일", "검토 중", "보류", "진행 중", "분류 전", "완료", "종료"]);
  assert.deepEqual(boardLanes(rows.toReversed(), "ko"), boardLanes(rows, "ko"));
  assert.deepEqual(boardLanes([{ status: "Closed", isResolved: true }, { status: "Open", isResolved: false }], "en"),
    [{ status: "Open", category: "" }, { status: "Closed", category: "done" }]);
});

test("#231 a priority gets a grade only when its name is known", () => {
  for (const [name, level] of [
    ["Highest", "critical"], ["Blocker", "critical"], ["긴급", "critical"], ["최상", "critical"],
    ["High", "high"], ["높음", "high"], ["Medium", "medium"], ["보통", "medium"],
    ["Low", "low"], ["낮음", "low"], ["Lowest", "lowest"], ["최하", "lowest"], [" high ", "high"],
  ]) assert.equal(priorityLevel(name), level, name);
  // "Highlight" holds "high" and "Yellow" holds "low": only whole names count.
  for (const name of ["고객 요청", "P2", "Highlight", "Yellow", "", undefined]) assert.equal(priorityLevel(name), null, String(name));
});

test("#231 searches are the same by condition, and a generated view name never replaces another view", () => {
  const sort = { field: "updated", direction: "DESC" };
  const a = { filters: { project: ["AT"], status: ["Done", "To do"] }, sort, rawJql: "" };
  assert.equal(queryKey(a), queryKey({ filters: { status: ["To do", "Done"], project: ["AT"], label: [] }, sort, rawJql: "", title: "other" }));
  assert.notEqual(queryKey(a), queryKey({ ...a, filters: { ...a.filters, type: ["Bug"] } }));
  assert.notEqual(queryKey(a), queryKey({ ...a, sort: { field: "due", direction: "ASC" } }));
  // Last 7 days saved yesterday and today is one search. A typed range over the same days is another.
  const relative = day => ({ filters: { created: [day, day] }, sort, periodPreset: "7d" });
  assert.equal(queryKey(relative("2026-11-26")), queryKey(relative("2026-11-27")));
  assert.notEqual(queryKey(relative("2026-11-27")), queryKey({ filters: { created: ["2026-11-27", "2026-11-27"] }, sort }));
  // A JQL search is its expression, whatever basic filters were left behind it.
  assert.equal(queryKey({ ...a, rawJql: " project = AT " }), queryKey({ filters: {}, sort, rawJql: "project = AT" }));

  assert.equal(uniqueName("Atlas · Done", []), "Atlas · Done");
  assert.equal(uniqueName("Atlas · Done", ["Atlas · Done"]), "Atlas · Done (2)");
  assert.equal(uniqueName("Atlas · Done", ["Atlas · Done", "Atlas · Done (2)"]), "Atlas · Done (3)");
});
