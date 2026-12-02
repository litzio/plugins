import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { invalidateReview, pagesForPaths, reviewProgress } from "../review-progress.mjs";
import { checkKey, remainingChecks, reviewReleaseNotice, reviewStep, reviewTargets, reviewThrough } from "../review-navigation.mjs";
import { mountHook } from "./hook-harness.mjs";

test("M9 / V-11 an undo from before a conflict cannot remove another reviewer's marks", async () => {
  // This screen module uses plain JS with the screen's .jsx extension.
  const moduleUrl = new URL("../review-state.jsx", import.meta.url).href;
  const loader = registerHooks({
    load(url, context, nextLoad) {
      return nextLoad(url, url === moduleUrl ? { ...context, format: "module" } : context);
    },
  });
  const { useReview } = await import(moduleUrl).finally(() => loader.deregister());
  const dir = await mkdtemp(path.join(tmpdir(), "import-review-undo-"));
  const id = path.join(dir, "fixture.pdf-source.json");
  try {
    await writeFile(id, JSON.stringify({ pages: [{}, {}, {}], pdf: { sha256: "fixture" }, revision: "rev" }));
    const invoke = (_operation, { id, update }) => reviewProgress(id, update);
    const ready = Promise.withResolvers();
    const render = mountHook(React => useReview(React, async (...args) => {
      const data = await invoke(...args);
      ready.resolve();
      return data;
    }, id, "first", "rev", true));
    render();
    await ready.promise;
    await Promise.resolve();
    await render().save([0], [], { recordUndo: true });
    const undo = render().pageUndo;
    assert.equal(undo.token, render().data.token);
    assert.equal(await render().save(undo.pages, [], { token: undo.token }), true);
    assert.deepEqual((await reviewProgress(id)).pages, []);
    assert.equal(render().pageUndo, null);
    await render().save([0], [], { recordUndo: true });
    const staleUndo = render().pageUndo;
    const staleUndoToken = staleUndo.token;
    await reviewProgress(id, { token: staleUndoToken, revision: "rev", pages: [0, 1], checks: [] });
    assert.equal(await render().save([0, 2], []), false);
    assert.equal(render().pageUndo, null);
    assert.match(render().error, /최신 표시/);
    assert.equal(await render().save(staleUndo.pages, [], { token: staleUndoToken }), false);
    assert.deepEqual((await reviewProgress(id)).pages, [0, 1]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("V-07 old results, concurrent review saves, correction and reconversion", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "import-review-test-"));
  const side = path.join(dir, "fixture.pdf-source.json");
  const file = path.join(dir, "fixture.pdf-review.json");
  const source = { pages: [{}, {}, {}], pdf: { sha256: "fixture" }, convertedAt: "first", revision: "before" };
  try {
    await writeFile(side, JSON.stringify(source));
    const empty = await reviewProgress(side);
    assert.deepEqual(empty.pages, []);
    assert.equal(empty.total, 3);
    const edit = { token: empty.token, revision: "before", pages: [1, 0, 1, -1, 3], checks: ["a"] };
    const [saved, raced] = await Promise.all([reviewProgress(side, edit), reviewProgress(side, { ...edit, pages: [2] })]);
    assert.deepEqual(saved.pages, [0, 1]);
    assert.deepEqual(raced.pages, [0, 1]);
    assert.equal(raced.conflict, true);
    assert.deepEqual(await reviewProgress(side), saved);
    assert.deepEqual(JSON.parse(await readFile(side, "utf8")), source);
    const after = { ...source, revision: "after" };
    await writeFile(side, JSON.stringify(after));
    assert.equal((await reviewProgress(side, { ...edit, token: saved.token })).conflict, true);
    const invalidated = await invalidateReview(side, after, [1, 1]);
    assert.deepEqual(invalidated.removedPages, [1]);
    assert.deepEqual(invalidated.data.pages, [0]);
    assert.deepEqual(invalidated.data.checks, ["a"]);
    await writeFile(side, JSON.stringify({ ...after, convertedAt: "second" }));
    assert.deepEqual((await reviewProgress(side)).pages, []);
    assert.deepEqual((await reviewProgress(side)).checks, []);
  } finally {
    await unlink(side).catch(() => {});
    await unlink(file).catch(() => {});
  }
});

test("V-07 release notice uses the actual one-based pages and stays empty for unmarked pages", () => {
  assert.equal(reviewReleaseNotice([]), "");
  assert.equal(reviewReleaseNotice([2]), "3쪽을 고쳐 검수 표시를 풀었습니다.");
  assert.equal(reviewReleaseNotice([2, 3, 6]), "3–4, 7쪽을 고쳐 검수 표시를 풀었습니다.");
  assert.equal(reviewReleaseNotice([2, 4, 6, 8, 9]), "3, 5, 7쪽 외 2쪽을 고쳐 검수 표시를 풀었습니다.");
});

test("V-07 review navigation and range use only the block's starting page", () => {
  const blocks = [
    { id: "table", path: [1], kind: "table", boxes: [{ page: 1 }, { page: 2 }] },
    { id: "formula", path: [2], documentKind: "equation", boxes: [{ page: 2 }] },
    { id: "figure", path: [3], kind: "figure", boxes: [{ page: 3 }] },
  ];
  const byId = new Map(blocks.map(block => [block.id, block]));
  const checks = [{ flowId: 1, blockId: "table", reason: "table" }, { flowId: 2, blockId: "figure", reason: "figure" }];
  assert.deepEqual(pagesForPaths(blocks, [1, 3]), [1, 3]);
  const individuallyCleared = new Set([checkKey(checks[1], byId)]);
  assert.deepEqual(remainingChecks(checks, byId, new Set([2]), individuallyCleared), [checks[0]]);
  const original = new Set([3]);
  const marked = new Set(reviewThrough(original, 1));
  assert.deepEqual(remainingChecks(checks, byId, marked, individuallyCleared), []);
  assert.deepEqual(remainingChecks(checks, byId, original, new Set()), [checks[0]]);
  assert.deepEqual(reviewTargets("checks", blocks, checks, 4, marked), checks);
  assert.deepEqual(reviewTargets("pages", blocks, checks, 4, marked), [2]);
  assert.deepEqual(reviewTargets("tables", blocks, checks, 4, marked), [blocks[0]]);
  assert.deepEqual(reviewTargets("figures", blocks, checks, 4, marked), blocks.slice(1));
  assert.equal(reviewStep([0, 2], -1, 1, 1, page => page), 1);
  assert.equal(reviewStep([0, 2], 1, 1, 2, page => page), 0);
  assert.equal(reviewStep([0, 2], 0, -1, 0, page => page), 1);
  assert.equal(reviewStep([], -1, 1, 3, page => page), -1);
});
