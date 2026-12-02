import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, mkdir, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { listConverted } from "../recent.mjs";
import { reviewProgress } from "../../shared/review-progress.mjs";
import { recentDate } from "../../shared/time.mjs";

test("recent dates use Korean midnight and keep the year on older dates", () => {
  const now = Date.parse("2026-12-31T15:05:00Z");
  assert.equal(recentDate("2027-01-01 00:04:52", now), "오늘 00:04");
  assert.equal(recentDate("2026-12-31 14:20:00", now), "어제");
  assert.equal(recentDate("2026-11-17 14:20:00", now), "2026년 11월 17일");
  assert.equal(recentDate("2026-11-17 14:20:00", Date.parse("2026-11-23T00:00:00Z")), "11월 17일");
});
test("recent folders scan PDF output folders, keep readable rows (M2 / V-10), and report original state", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pdf-recent-"));
  try {
    const pdf = Buffer.from("public fixture");
    const side = {
      pdf: {
        name: "sample.pdf",
        sha256: createHash("sha256").update(pdf).digest("hex"),
      },
      pages: [{}],
      blocks: [{ warning: { code: "sample" } }],
    };
    await writeFile(path.join(root, "sample.pdf"), pdf);
    const output = path.join(root,"sample");
    await mkdir(output);
    await writeFile(path.join(output, "sample.md"), "saved");
    const sidePath = path.join(output, "sample.pdf-source.json");
    await writeFile(sidePath, JSON.stringify(side));
    const legacyTime = new Date("2026-11-23T01:23:45Z");
    await utimes(sidePath, legacyTime, legacyTime);
    await writeFile(
      path.join(root, "sample.previous-1.pdf-source.json"),
      JSON.stringify(side),
    );
    await writeFile(path.join(root,"old.pdf-source.json"),JSON.stringify(side));
    await writeFile(path.join(root,"old.md"),"old");
    const missing = path.join(root, "gone");
    const found = await listConverted([root, missing],async()=>({status:"draft"}));
    assert.deepEqual(found.folders, [root]);
    assert.equal(found.rows.length, 1);
    assert.equal(found.rows[0].state, "");
    assert.equal(found.rows[0].reviewStatus, "초안");
    assert.equal(found.rows[0].warnings, 1);
    assert.equal(found.rows[0].convertedAt, "2026-11-23 10:23:45");
    assert.equal(found.incomplete, false);
    const broken = path.join(root, "broken");
    await mkdir(broken);
    await writeFile(path.join(broken, "broken.md"), "saved");
    await writeFile(path.join(broken, "broken.pdf-source.json"), '{"pdf":');
    const partial = await listConverted([root], async () => ({status:"draft"}));
    assert.deepEqual(partial.rows, found.rows);
    assert.equal(partial.incomplete, true);
    const convertedAt = "2026-11-23T00:00:00.123Z";
    await writeFile(sidePath, JSON.stringify({ ...side, convertedAt }));
    const list = async () => (await listConverted([root], async () => ({status:"draft"}))).rows[0];
    assert.equal((await list()).convertedAt, "2026-11-23 09:00:00");
    await writeFile(sidePath, JSON.stringify({ ...side, convertedAt, verificationPending: false }));
    await utimes(sidePath, legacyTime, legacyTime);
    assert.equal((await list()).convertedAt, "2026-11-23 09:00:00");
    await writeFile(sidePath, JSON.stringify({ ...side, convertedAt: "2026-11-24T02:00:00.456Z" }));
    assert.equal((await list()).convertedAt, "2026-11-24 11:00:00");
    await writeFile(path.join(root, "sample.pdf"), "changed");
    assert.equal((await listConverted([root],async()=>({status:"approved"}))).rows[0].state, "원본이 바뀜");
    await rm(path.join(root, "sample.pdf"));
    assert.equal((await listConverted([root],async()=>({status:"approved"}))).rows[0].state, "원본 없음");
    await rm(path.join(output, "sample.md"));
    assert.equal((await listConverted([root],async()=>({status:"approved"}))).rows.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a recent PDF row keeps its own review generation when the source is reconverted during inspection", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pdf-recent-generation-"));
  try {
    const output = path.join(root, "sample");
    await mkdir(output);
    const side = path.join(output, "sample.pdf-source.json");
    const bytes = Buffer.from("public fixture");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const first = { pdf: { name: "sample.pdf", sha256 }, pages: [{}], blocks: [],
      convertedAt: "2026-11-23T00:00:00.123Z", revision: "first" };
    await writeFile(path.join(root, "sample.pdf"), bytes);
    await writeFile(path.join(output, "sample.md"), "saved");
    await writeFile(side, JSON.stringify(first));
    const sources = new WeakMap();
    const inspect = async () => {
      const next = { ...first, convertedAt: "2026-11-24T00:00:00.123Z", pages: [{}, {}], revision: "next" };
      await writeFile(side, JSON.stringify(next));
      const { token } = await reviewProgress(side);
      await reviewProgress(side, { token, revision: next.revision, pages: [0, 1], checks: [] });
      return { status: "draft" };
    };
    const { rows: [row], incomplete } = await listConverted([root], inspect, sources);
    assert.equal(incomplete, false);
    assert.equal(row.pages, 1);
    const progress = await reviewProgress(row.id, undefined, sources.get(row));
    assert.deepEqual([progress.total, progress.pages], [1, []]);
    const { rows: [updated] } = await listConverted([root], async () => ({ status: "draft" }), sources);
    const current = await reviewProgress(updated.id, undefined, sources.get(updated));
    assert.deepEqual([updated.pages, current.total, current.pages], [2, 2, [0, 1]]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
