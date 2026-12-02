import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { blockSignatures } from "./follow.mjs";
import { startingPage } from "./review-navigation.mjs";

const writes = new Map();

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const pagesForPaths = (blocks, paths) => {
  const changed = new Set(paths);
  return blocks.filter(block => changed.has(block.path?.[0])).map(startingPage).filter(Number.isInteger);
};
export const reviewSignatures = nodes => blockSignatures(nodes).map(digest);
export const updatedReviewSignatures = (before, blocks) => {
  if (!before) return undefined;
  const next = before.slice();
  for (const block of blocks || []) next[block.path[0]] = reviewSignatures(
    block.nodes.map(node => ({ ...node, path: [0, ...node.path.slice(1)] })),
  )[0];
  return next;
};

function serialize(file, operation) {
  const result = (writes.get(file) ?? Promise.resolve()).then(operation, operation);
  writes.set(file, result);
  return result.finally(() => { if (writes.get(file) === result) writes.delete(file); });
}

export function reviewSource(source) {
  return {
    total: source.pages?.length ?? source.source?.pages?.length ?? 0,
    generation: JSON.stringify([source.convertedAt ?? null, (source.pdf ?? source.word)?.sha256]),
  };
}

async function readProgress(file, {total, generation}) {
  let pages = [], checks = [];
  try {
    const saved = JSON.parse(await readFile(file, "utf8"));
    if (saved?.version === 1 && saved.generation === generation) {
      if (!Array.isArray(saved.pages) || !Array.isArray(saved.checks)) throw Error("검수 진행 자료의 형식이 올바르지 않습니다.");
      pages = [...new Set(saved.pages)].filter(page => Number.isInteger(page) && page >= 0 && page < total).sort((a, b) => a - b);
      checks = [...new Set(saved.checks)].filter(id => typeof id === "string");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return { generation, total, pages, checks, token: digest([generation, pages, checks]) };
}

async function writeProgress(file, progress, pages, checks) {
  const { generation } = progress;
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify({ version: 1, generation, pages, checks }), { flag: "wx" });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => {});
  }
  return { ...progress, pages, checks, token: digest([generation, pages, checks]) };
}

export async function reviewProgress(side, update, knownSource) {
  const file = side.replace(/-source\.json$/, "-review.json");
  const source = async () => JSON.parse(await readFile(side, "utf8"));
  if (!update) return readProgress(file, knownSource ?? reviewSource(await source()));
  return serialize(file, async () => {
    const current = await source();
    const progress = await readProgress(file, reviewSource(current));
    if (update.token !== progress.token || update.revision !== current.revision) return { ...progress, conflict: true };
    const pages = [...new Set(update.pages)].filter(page => Number.isInteger(page) && page >= 0 && page < progress.total).sort((a, b) => a - b);
    const checks = [...new Set(update.checks)].filter(id => typeof id === "string");
    return writeProgress(file, progress, pages, checks);
  });
}

// The caller has already saved the document. A review write failure stays distinct from a failed document save.
export async function invalidateReview(side, source, affected) {
  const changed = new Set(affected.filter(Number.isInteger));
  if (!changed.size) return undefined;
  const file = side.replace(/-source\.json$/, "-review.json");
  try {
    return await serialize(file, async () => {
      const current = JSON.parse(await readFile(side, "utf8"));
      if (current.revision !== source.revision) return undefined;
      const progress = await readProgress(file, reviewSource(current));
      const pages = progress.pages.filter(page => !changed.has(page));
      const removedPages = progress.pages.filter(page => changed.has(page));
      if (!removedPages.length) return { data: progress };
      return { data: await writeProgress(file, progress, pages, progress.checks), removedPages };
    });
  } catch {
    return { error: "문서는 저장했지만 검수 표시를 해제하지 못했습니다." };
  }
}
