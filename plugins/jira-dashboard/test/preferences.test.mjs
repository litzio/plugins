import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  defaultColumns, defaultDetailWidth, normalizeScreen, persistLast, persistLayout,
  persistViews, preferenceKey, readPreferences, resolvePeriod,
} from "../preferences.mjs";

const query = { filters: { project: ["AT"], assignee: ["sam.rivera"] }, sort: { field: "updated", direction: "DESC" }, rawJql: "" };
const demo = preferenceKey(false);
const liveKey = (server, account) => preferenceKey(true, createHash("sha256").update(JSON.stringify([server, account])).digest("hex"));
const alice = liveKey("server-a", "alice");
const bob = liveKey("server-a", "bob");
const other = liveKey("server-b", "alice");

function fakeStorage() {
  const values = new Map();
  return {
    async get(key) { return structuredClone(values.get(key)); },
    async set(key, value) { values.set(key, structuredClone(value)); },
  };
}

test("last applied filters and saved views restore independently per server, account and demo", async () => {
  const storage = fakeStorage();
  await persistLast(storage, alice, { ...query, screen: "Board", ignoredData: "not stored" });
  await persistViews(storage, alice, [{ ...query, title: "My view" }]);
  await persistLast(storage, demo, { ...query, screen: "Overview" });
  const { last, views } = await readPreferences(storage, alice);
  assert.deepEqual(last, { ...query, screen: "Board" });
  assert.deepEqual(views, [{ ...query, title: "My view" }]);
  assert.equal((await readPreferences(storage, demo)).last.screen, "Overview");
  for (const key of [bob, other, preferenceKey(true, "server-a")]) {
    const value = await readPreferences(storage, key);
    assert.equal(value.last, null);
    assert.deepEqual(value.views, []);
  }
  await persistViews(storage, alice, []);
  assert.deepEqual((await readPreferences(storage, alice)).views, []);
  assert.equal((await readPreferences(storage, alice)).last.screen, "Board");
});

test("migrates missing keys and preserves both the legacy copy and existing Host preferences", async t => {
  const storage = fakeStorage();
  const lastKey = demo + ".last";
  const oldSearch = { ...query, screen: "Issues" };
  const old = new Map([[lastKey, JSON.stringify(oldSearch)], [demo + ".views", JSON.stringify([{ ...query, title: "Old" }])]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: key => old.get(key) } });
  t.after(() => delete globalThis.localStorage);
  await persistViews(storage, demo, []);
  const first = await readPreferences(storage, demo);
  assert.deepEqual(first.last, oldSearch);
  assert.deepEqual(first.views, []);
  assert.equal(old.get(lastKey), JSON.stringify(oldSearch));
  old.set(lastKey, "invalid");
  assert.deepEqual((await readPreferences(storage, demo)).last, oldSearch);
});

test("reports malformed reads and rejected writes without losing the other preference", async () => {
  const storage = fakeStorage();
  await storage.set(demo + ".last", { filters: { unknown: ["x"] } });
  await persistViews(storage, demo, [{ ...query, title: "Still available" }]);
  const value = await readPreferences(storage, demo);
  assert.equal(value.last, null);
  assert.equal(value.failures.last, true);
  assert.equal(value.views[0].title, "Still available");
  const offline = { async get() { throw Error("offline"); }, async set() { throw Error("limit"); } };
  assert.equal((await readPreferences(offline, demo)).failures.views, true);
  await assert.rejects(persistLast(offline, demo, { ...query, screen: "Issues" }), /limit/);
});

test("normalizes legacy screen names and supports named saved views with screen", async () => {
  const storage = fakeStorage();
  await storage.set(alice + ".last", { ...query, screen: "Analytics" });
  assert.equal((await readPreferences(storage, alice)).last.screen, "Overview");
  await storage.set(alice + ".last", { ...query, screen: "Saved views" });
  assert.equal((await readPreferences(storage, alice)).last.screen, "Issues");
  assert.equal(normalizeScreen("Analytics"), "Overview");
  assert.equal(normalizeScreen("Saved views"), "Issues");
  assert.equal(normalizeScreen("Unknown", 'project = "AT"'), "Issues");

  const combinedQuery = {
    filters: { project: ["AT"], metric: ["assigned", "unresolved"] },
    sort: { field: "updated", direction: "DESC" },
    rawJql: "",
  };
  await persistViews(storage, alice, [
    { ...combinedQuery, title: "이번 주 릴리스 버그", name: "이번 주 릴리스 버그", screen: "Board" },
    { ...query, title: 'project = "AT" ORDER BY updated DESC' },
  ]);
  const { views, failures } = await readPreferences(storage, alice);
  assert.equal(failures.views, undefined);
  assert.equal(views.length, 2);
  assert.deepEqual(views[0], { ...combinedQuery, title: "이번 주 릴리스 버그", name: "이번 주 릴리스 버그", screen: "Board" });
  assert.deepEqual(views[1], { ...query, title: 'project = "AT" ORDER BY updated DESC' });
});

test("persists and clamps table columns, column widths, compact mode, and detail panel width", async () => {
  const storage = fakeStorage();
  const initial = await readPreferences(storage, alice);
  assert.deepEqual(initial.layout, { columns: defaultColumns, widths: {}, compact: false, detailWidth: defaultDetailWidth });

  await persistLayout(storage, alice, {
    columns: ["summary", "status", "assignee"],
    widths: { summary: 900, status: 20, assignee: 180.6 },
    compact: true,
    detailWidth: 520,
  });
  const loaded = await readPreferences(storage, alice);
  assert.equal(loaded.failures.layout, undefined);
  assert.deepEqual(loaded.layout, {
    columns: ["id", "summary", "status", "assignee"],
    widths: { summary: 520, status: 70, assignee: 181 },
    compact: true,
    detailWidth: 520,
  });

  await storage.set(alice + ".layout", { columns: ["invalid_col"] });
  const broken = await readPreferences(storage, alice);
  assert.equal(broken.failures.layout, true);
  assert.deepEqual(broken.layout.columns, defaultColumns);
});

test("#231 a relative created period is stored by name and counted again from the day it is restored", async () => {
  const storage = fakeStorage();
  const week = { ...query, filters: { project: ["AT"], created: ["2026-11-21", "2026-11-27"] } };
  await persistLast(storage, alice, { ...week, periodPreset: "7d", screen: "Issues" });
  await persistViews(storage, alice, [
    { ...week, periodPreset: "7d", title: "This week", name: "This week", screen: "Board" },
    { ...week, title: "Typed dates" },
  ]);
  const { last, views, failures } = await readPreferences(storage, alice);
  assert.deepEqual(failures, {});
  assert.deepEqual(last, { ...week, periodPreset: "7d", screen: "Issues" });
  // The next day the stored dates are a day old. The name says which days are meant.
  assert.deepEqual(resolvePeriod(last, "2026-11-28").filters, { project: ["AT"], created: ["2026-11-22", "2026-11-28"] });
  assert.deepEqual(resolvePeriod(views[0], "2026-12-05").filters.created, ["2026-11-29", "2026-12-05"]);
  assert.equal(resolvePeriod(views[0], "2026-12-05").screen, "Board");
  // Dates the person typed stay exactly as typed.
  assert.deepEqual(views[1], { ...week, title: "Typed dates" });
  assert.equal(resolvePeriod(views[1], "2026-12-05"), views[1]);
  assert.equal(resolvePeriod(null, "2026-12-05"), null);
});

test("#231 searches saved before relative periods, and unknown period names, restore as plain dates", async () => {
  const storage = fakeStorage();
  const old = { ...query, filters: { project: ["AT"], created: ["2026-10-28", "2026-11-26"] }, screen: "Overview" };
  await storage.set(alice + ".last", old);
  const before = await readPreferences(storage, alice);
  assert.deepEqual(before.failures, {});
  assert.deepEqual(before.last, old);
  assert.deepEqual(resolvePeriod(before.last, "2026-12-05"), old);
  for (const periodPreset of ["all", "365d", 7, null, "toString"]) {
    await storage.set(alice + ".last", { ...old, periodPreset });
    const { last, failures } = await readPreferences(storage, alice);
    assert.deepEqual([last, failures], [old, {}], String(periodPreset));
  }
  // A period name without a created range has nothing to count.
  await persistLast(storage, alice, { ...query, periodPreset: "30d", screen: "Issues" });
  assert.deepEqual((await readPreferences(storage, alice)).last, { ...query, screen: "Issues" });
  // Order is validated as before: an unknown field is refused, every table column is accepted.
  await assert.rejects(persistLast(storage, alice, { ...query, sort: { field: "text", direction: "ASC" }, screen: "Issues" }), /Invalid/);
  await persistLast(storage, alice, { ...query, sort: { field: "summary", direction: "ASC" }, screen: "Issues" });
  assert.equal((await readPreferences(storage, alice)).last.sort.field, "summary");
});
