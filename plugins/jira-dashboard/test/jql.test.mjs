import assert from "node:assert/strict";
import test from "node:test";
import { createJql, drillFilters, issueKeyFor, overviewScope, sortFields, whereJql } from "../jql.mjs";

const updated = { field: "updated", direction: "DESC" };

test("#231 sorting by Summary orders by the summary field and no order ever uses text", () => {
  assert.equal(createJql({ project: ["AT"] }, { field: "summary", direction: "ASC" }, true),
    'project = "AT" ORDER BY summary ASC');
  for (const field of [...Object.keys(sortFields), "label", "metric", "text", undefined]) {
    for (const direction of ["ASC", "DESC", "sideways"]) {
      const jql = createJql({ summary: ["export history"] }, { field, direction }, true);
      assert.doesNotMatch(jql, /ORDER BY text\b/);
      assert.match(jql, /ORDER BY (key|summary|project|issuetype|status|priority|assignee|reporter|created|updated|resolutiondate|duedate) (ASC|DESC)$/);
    }
  }
  assert.equal(createJql({}, { field: "label", direction: "ASC" }), "ORDER BY updated DESC");
});

test("#231 the keyword box searches the summary, as its label says", () => {
  assert.equal(whereJql({ summary: ["export history"] }, true), 'summary ~ "export history"');
  assert.equal(whereJql({ summary: ["export history"] }), 'summary ~ "export history"');
});

test("#231 UTF-8 and SHA-256 stay keywords and a key needs the selected project", () => {
  for (const term of ["UTF-8", "utf-8", "SHA-256", "ISO-8601", "RFC-7231", "A-1", "ISO-8859-1", "AT-", "12-3"]) {
    assert.equal(issueKeyFor(term), null, term);
    assert.equal(whereJql({ summary: [term] }, true), "summary ~ " + JSON.stringify(term));
  }
  assert.equal(issueKeyFor("at-12"), "AT-12");
  assert.equal(whereJql({ summary: [" at-12 "] }, true), 'key = "AT-12"');
  // With a project selected, only that project's prefix is a key. UTF would need a project called UTF.
  assert.equal(whereJql({ project: ["AT"], summary: ["AT-12"] }, true), 'project = "AT" AND key = "AT-12"');
  assert.equal(whereJql({ project: ["AT"], summary: ["NW-5"] }, true), 'project = "AT" AND summary ~ "NW-5"');
  assert.equal(whereJql({ project: ["AT", "nw"], summary: ["NW-5"] }, true), 'project IN ("AT", "nw") AND key = "NW-5"');
  assert.equal(whereJql({ project: ["UTF"], summary: ["UTF-8"] }, true), 'project = "UTF" AND key = "UTF-8"');
  // The demo has no keys to resolve, so it always matches text.
  assert.equal(whereJql({ summary: ["AT-12"] }), 'summary ~ "AT-12"');
});

test("#231 Overview counts only the scope its bar shows", () => {
  const issues = {
    project: ["AT"], created: ["2026-11-01", "2026-11-27"], status: ["Done"], priority: ["High"], summary: ["export"],
    due: ["2026-11-27", "2026-12-04"], metric: ["overdue", "assigned", "unresolved"],
  };
  assert.deepEqual(overviewScope(issues), { project: ["AT"], created: ["2026-11-01", "2026-11-27"], metric: ["assigned"] });
  assert.deepEqual(overviewScope({ project: ["AT"], metric: ["overdue"] }), { project: ["AT"] });
  assert.deepEqual(overviewScope({}), {});
  assert.equal(createJql(overviewScope(issues), updated, true),
    'project = "AT" AND created >= "2026-11-01" AND created < "2026-11-28" AND assignee = currentUser() ORDER BY updated DESC');
});

test("#231 an Overview click keeps Only my issues and adds the clicked condition", () => {
  const mine = { project: ["AT"], created: ["2026-11-01", "2026-11-27"], metric: ["assigned"], status: ["Done"], summary: ["old"] };
  const scope = { project: ["AT"], created: ["2026-11-01", "2026-11-27"] };
  assert.deepEqual(drillFilters(mine, "metric", ["overdue"]), { ...scope, metric: ["assigned", "overdue"] });
  // Total issues: nothing clicked to add, the scope itself opens.
  assert.deepEqual(drillFilters(mine, "metric", []), { ...scope, metric: ["assigned"] });
  assert.deepEqual(drillFilters(mine, "metric", ["assigned"]), { ...scope, metric: ["assigned"] });
  assert.deepEqual(drillFilters(mine, "status", ["In progress"]), { ...scope, metric: ["assigned"], status: ["In progress"] });
  // "View all" of Due in the next 7 days.
  assert.deepEqual(drillFilters(mine, "due", ["2026-11-27", "2026-12-04"], "unresolved"),
    { ...scope, due: ["2026-11-27", "2026-12-04"], metric: ["assigned", "unresolved"] });
  // Without Only my issues nothing is added, and a condition left in Issues does not come along.
  assert.deepEqual(drillFilters({ ...scope, metric: ["overdue"], priority: ["High"] }, "metric", ["resolved"]),
    { ...scope, metric: ["resolved"] });
  assert.deepEqual(drillFilters(scope, "created", ["2026-11-10", "2026-11-14"]), { project: ["AT"], created: ["2026-11-10", "2026-11-14"] });
});
