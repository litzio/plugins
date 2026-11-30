import assert from "node:assert/strict";
import { mkdtemp, readFile, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { invalidateReview, pagesForPaths, reviewProgress } from "../review-progress.mjs";
import { checkKey, remainingChecks, reviewReleaseNotice, reviewStep, reviewTargets, reviewThrough } from "../review-navigation.mjs";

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
