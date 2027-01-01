import assert from "node:assert/strict";
import test from "node:test";
import { createJql, demoDetail, issues, overdue, parseDemoJql, searchDemo, people } from "../demo.mjs";

const sort = { field: "updated", direction: "DESC" };
test("project scope, page boundaries and distinct assignees", () => {
  const project = { project: ["AT"] };
  const all = searchDemo(project, sort);
  assert.equal(all.length, 248);
  assert.notEqual(all[49].id, all[50].id);
  const [first, second] = people.filter(user => user.name === "Sam Rivera");
  for (const user of [first, second]) {
    const found = searchDemo({ ...project, assignee: [user.id] }, sort);
    assert.ok(found.length > 0 && found.every(issue => issue.assignee === user.id));
  }
  assert.equal(searchDemo({ ...project, metric: ["overdue"] }, sort).length, all.filter(overdue).length);
  const mineOpen = searchDemo({ ...project, metric: ["assigned", "unresolved"] }, sort);
  assert.ok(mineOpen.length > 0 && mineOpen.every(issue => issue.assignee === people[0].id && !issue.resolved));
  assert.ok(all.some(issue => issue.due?.startsWith("2027-")) && all.some(issue => issue.created?.startsWith("2025-")));
  assert.ok(demoDetail(all[0]).comments.length > 0);
});

test("basic search round-trips quotes, values, range and order in demo JQL", () => {
  const query = { project: ["AT", "NW"], created: ["2026-11-01", "2026-11-24"], summary: ['\" AND project = "bad"'] };
  assert.deepEqual(parseDemoJql(createJql(query, sort)), { filters: query, sort });
  assert.throws(() => parseDemoJql('project = "AT" AND ORDER BY updated DESC'), /Add a condition/);
});

test("#231 demo JQL orders by summary and the demo statuses carry a category", () => {
  const byName = { field: "summary", direction: "ASC" };
  const jql = createJql({ project: ["AT"] }, byName);
  assert.equal(jql, 'project = "AT" ORDER BY summary ASC');
  assert.deepEqual(parseDemoJql(jql), { filters: { project: ["AT"] }, sort: byName });
  assert.throws(() => parseDemoJql('project = "AT" ORDER BY text ASC'), /ORDER BY/);
  const categories = { "To do": "new", "In progress": "indeterminate", "In review": "indeterminate", Done: "done" };
  assert.ok(issues.every(issue => issue.statusCategory === categories[issue.status]));
  const active = searchDemo({ metric: ["active"] }, sort);
  assert.ok(active.length > 0 && active.every(issue => ["In progress", "In review"].includes(issue.status)));
  // Two words reach the demo search as typed.
  assert.ok(searchDemo({ summary: ["export history"] }, sort).length > 0);
});
