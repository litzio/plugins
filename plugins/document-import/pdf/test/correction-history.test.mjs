import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Use the real correction handler and mapping files, with just the SDK I/O boundary doubled.
const handlerUrl = new URL("../correct-host.mjs", import.meta.url).href;
const modules = {
  "@litzio/plugin-sdk": `
    export const DOCUMENT_AUTHORING_LIMITS = {}, documentViewChange = () => ({});
    export const updateDocumentStatus = () => { throw Error("unexpected status edit"); };
  `,
  "@litzio/plugin-sdk/node": `
    export class FileChangedError extends Error {}
    export const readDocument = () => { throw Error("unexpected read"); };
    export const writeDocument = () => { throw Error("unexpected write"); };
  `,
  "./document-io.mjs": `
    import { readFileSync } from "node:fs";
    export const fileRevision = file => readFileSync(file, "utf8");
    export const documentRevision = document => JSON.stringify(document);
    export const documentNodes = document => [document];
    export const snapshotOf = (revision, document) => ({ revision, document, nodes: documentNodes(document) });
    export const inspectDocument = file => snapshotOf(fileRevision(file), JSON.parse(fileRevision(file)));
    export function applyCorrections(document, operations) {
      const [operation] = operations;
      if (operations.length !== 1 || operation.command !== "convert-block") throw Error("unexpected operation");
      const { level, ...block } = document;
      return { ...block, type: operation.to, ...(operation.to === "heading" ? { level: operation.level } : {}) };
    }
  `,
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl && Object.hasOwn(modules, specifier)) {
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(modules[specifier]) };
    }
    return nextResolve(specifier, context);
  },
});
const { correctionHandler } = await import(handlerUrl).finally(() => hooks.deregister());

async function fixture(run) {
  const dir = await mkdtemp(path.join(tmpdir(), "pdf-correction-history-"));
  const document = path.join(dir, "sample.md"), side = path.join(dir, "sample.pdf-source.json");
  const node = { path: [1], type: "paragraph", content: [{ kind: "text", text: "Sample paragraph" }] };
  const revision = JSON.stringify(node);
  try {
    await writeFile(document, revision);
    await writeFile(side, JSON.stringify({ revision, snapshotNodes: [node], pages: [{}], excluded: [],
      blocks: [{ id: "p", path: [1], kind: "paragraph", documentKind: "paragraph", lines: [], boxes: [] }] }));
    const correct = correctionHandler({ write(file, next) {
      const revision = JSON.stringify(next);
      writeFileSync(file, revision);
      return { revision, document: next };
    } });
    const act = async (historyId, action, kind, options) => correct({
      document, revision: JSON.parse(await readFile(side, "utf8")).revision,
      historyId, action, kind, level: 1, ids: ["p"],
    }, options);
    await run({ correct, document, act });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("M10 / V-12 closing and reopening a corrected PDF drops only the closed screen's undo", () => fixture(async ({ correct, document, act }) => {
  assert.equal((await act("closed", "kind", "heading")).undoCount, 1);
  assert.equal((await act("open", "kind", "paragraph")).undoCount, 1);
  correct.forget({ document, historyId: "closed" });
  assert.equal((await act("open", "undo")).undoCount, 0);
  assert.match(await readFile(document, "utf8"), /"type":"heading"/);
  await assert.rejects(act("reopened", "undo"), /되돌릴 동작이 없습니다/);
  await assert.rejects(act("closed", "undo"), /되돌릴 동작이 없습니다/);
}));

test("M10 / V-12 closing during a correction lets the write finish without recreating undo", () => fixture(async ({ correct, document, act }) => {
  const shown = Promise.withResolvers(), write = Promise.withResolvers();
  const editing = act("closed", "kind", "heading", { shown() { shown.resolve(); return write.promise; } });
  await shown.promise;
  correct.forget({ document, historyId: "closed" });
  write.resolve();
  await editing;
  assert.match(await readFile(document, "utf8"), /"type":"heading"/);
  await assert.rejects(act("closed", "undo"), /되돌릴 동작이 없습니다/);
}));
