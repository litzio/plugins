import { PluginPublicError, DOCUMENT_AUTHORING_LIMITS, documentAuthoringSchema } from "@litzio/plugin-sdk";
import { supportsSourceEndnotes } from "../shared/endnote-numbering.mjs";
import { readFile, writeFile, rename, stat, readdir, unlink, utimes } from "node:fs/promises";
import path from "node:path";
import { backupOutput, existingOutput, recordImages, finishReplacement } from "./output-files.mjs";
import { outputPaths } from "./output-paths.mjs";
import { createHash, randomUUID } from "node:crypto";
import { inspectDocument } from "./document-io.mjs";
import { extractBytes } from "./extract.mjs";
import { createExtractionCache } from "./extraction-cache.mjs";
import { convert, RotatedPageError, suggestExcludedPages } from "./rules.mjs";
import { listConverted } from "./recent.mjs";
import { correctionHandler } from "./correct-host.mjs";
import { snapshotNodes, assertMapping } from "./corrections.mjs";
import { tableShapes } from "./structure.mjs";
import { invalidateReview, pagesForPaths, reviewProgress } from "../shared/review-progress.mjs";
import { editedBlocks } from "../shared/follow.mjs";
import { outputConflict } from "../shared/output-conflict.mjs";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const WRITE_WAIT_MS = 5000;

async function verifiedPdf({p, digest}) {
  const bytes = await readFile(p).catch(e => { if (e.code === "ENOENT") return null; throw e; });
  if (!bytes || sha(bytes) !== digest)
    throw new PluginPublicError("pdf_import_failed", "원본이 바뀌었거나 없어졌습니다. PDF를 다시 골라 주세요.");
  return bytes;
}

async function assertOutputOwner(doc) {
  const conflict = await outputConflict(doc, ".pdf");
  if (conflict) throw new PluginPublicError("pdf_import_failed", conflict);
}

async function refreshMapping(side, data) {
  const info = await stat(side);
  const pending = side + ".pending-" + randomUUID();
  try {
    await writeFile(pending, JSON.stringify(data), {flag:"wx", mode:info.mode & 0o777});
    await utimes(pending, info.atime, info.mtime);
    await rename(pending, side);
  } finally {
    await unlink(pending).catch(() => {});
  }
}

export function activate(context = {}) {
  const sourceEndnotes = supportsSourceEndnotes(documentAuthoringSchema);
  const correct = correctionHandler({cli:context.cli});
  const corrections = new Map();
  const publicCorrection = async (input, options) => {
    try { return await correct(input, options); }
    catch (e) { throw new PluginPublicError("pdf_import_failed", e.code ? "저장된 문서와 대응 자료를 읽거나 기록하지 못했습니다." : e.message); }
  };
  const inspect = inspectDocument;
  const sessions = /* @__PURE__ */ new Map();
  const extractedFile = createExtractionCache(extractBytes);
  return {
    status: () => ({
      available: true,
      message: "준비됨",
    }),
    operations: {
      "review-progress": ({ id, update }) => {
        const session = sessions.get(id);
        if (!session) throw new PluginPublicError("pdf_import_failed", "PDF를 다시 골라 주세요.");
        return reviewProgress(session.side, update);
      },
      // A background correction hands the change it makes to the screen before writing it: the
      // write waits until the screen has collected the change (correctionResult with write), so the
      // screen shows it while the write runs. A screen that does not collect it within WRITE_WAIT_MS
      // gets the result only.
      correct: async (input) => {
        if (!input.background) return publicCorrection(input);
        const jobId = randomUUID(), job = {pending:true};
        corrections.set(jobId, job);
        const shown = change => new Promise(resolve => {
          job.change = change; job.write = resolve;
          setTimeout(resolve, WRITE_WAIT_MS).unref();
        });
        publicCorrection(input, {shown}).then(
          result => { job.result = result; },
          error => { job.error = error; },
        ).finally(() => {
          job.pending = false;
          // A closed screen can reopen the saved document. Drop its uncollected result.
          setTimeout(() => corrections.delete(jobId), 60000).unref();
        });
        return {jobId};
      },
      // write: the screen shows the change it got and the write may start.
      correctionResult: ({jobId, write = false}) => {
        const job = corrections.get(jobId);
        if (!job) throw new PluginPublicError("pdf_import_failed", "고치기 결과를 찾지 못했습니다. 문서를 다시 열어 주세요.");
        if (write) job.write?.();
        if (job.pending) {
          if (!job.change || job.changeSent) return {pending:true};
          job.changeSent = true;
          return {pending:true, change:job.change};
        }
        corrections.delete(jobId);
        if (job.error) throw job.error;
        return {result:job.result};
      },
      recent: async ({ folders = [], reviewSources }) => {
        try {
          return await listConverted(folders, undefined, reviewSources);
        } catch {
          throw new PluginPublicError(
            "pdf_import_failed",
            "저장된 문서 목록을 읽지 못했습니다.",
          );
        }
      },
      load: async ({ path: p, cachedOnly = false }) => {
        correct.forget();
        if (path.extname(p).toLowerCase() !== ".pdf")
          throw new PluginPublicError(
            "pdf_import_failed",
            "PDF 파일을 골라 주세요.",
          );
        const bytes = await readFile(p),
          digest = sha(bytes),
          {doc, side, folder: outputFolder} = outputPaths(p);
        const id = sha(Buffer.from(JSON.stringify([p, digest])));
        for (const [key, session] of sessions) if (session.p === p && key !== id) sessions.delete(key);
        sessions.set(id, { p, digest, doc, side });
        let cached = null, documentStatus;
        try {
          const s = JSON.parse(await readFile(side, "utf8"));
          if (s.pdf.sha256 === digest) {
            const current = await inspect(doc);
            documentStatus = current.status;
            // A document whose content changed elsewhere while closed keeps its correspondence
            // when its blocks keep their number and kinds.
            cached = { ...s, stale: false };
            try { assertMapping(s,current); } catch { cached.stale=true; }
            if (!cached.stale) {
              correct.remember(doc, current);
              cached.revision = current.revision;
              cached.snapshotNodes=snapshotNodes(current);
              cached.verificationPending=false;
              if (s.revision !== cached.revision || !s.snapshotNodes || s.verificationPending)
                await refreshMapping(side, cached);
              if (s.revision !== cached.revision && s.snapshotNodes) {
                cached.reviewChange = await invalidateReview(side, cached, pagesForPaths(s.blocks, editedBlocks(s.snapshotNodes, cached.snapshotNodes)));
              }
              cached.tables=tableShapes(current.nodes);
            }
          }
        } catch (e) {
          if (e.code !== "ENOENT")
            throw new PluginPublicError(
              "pdf_import_failed",
              "저장된 대응 자료나 문서를 읽을 수 없습니다.",
            );
        }
        if (cachedOnly && !cached)
          throw new PluginPublicError(
            "pdf_import_failed",
            "원본이 바뀌었거나 저장된 대응 자료가 없습니다. PDF를 다시 골라 주세요.",
          );
        return {
          id,
          base64: bytes.toString("base64"),
          name: path.basename(p),
          folder: path.dirname(p),
          outputFolder,
          document: doc,
          cached,
          ...await existingOutput({doc, side}),
          documentStatus,
          limits: DOCUMENT_AUTHORING_LIMITS,
          sourceEndnotes,
        };
      },
      // The screen closed or switched documents.
      forget: input => { correct.forget(input); return {ok:true}; },
      // The comparison view saved content edits, or the file may have changed elsewhere.
      follow: async (input) => {
        try { return await correct.follow(input); }
        catch (e) { throw new PluginPublicError("pdf_import_failed", e.code ? "저장된 문서와 대응 자료를 읽거나 기록하지 못했습니다." : e.message); }
      },
      suggest: async ({ id }) => {
        const s = sessions.get(id);
        if (!s)
          throw new PluginPublicError(
            "pdf_import_failed",
            "PDF를 다시 골라 주세요.",
          );
        const raw = await extractedFile(await verifiedPdf(s), s.digest).promise;
        return { excludedPages: suggestExcludedPages(raw) };
      },
      convert: async ({ id, excludedPages = [] }) => {
        correct.forget();
        const s = sessions.get(id);
        if (!s)
          throw new PluginPublicError(
            "pdf_import_failed",
            "PDF를 다시 골라 주세요.",
          );
        await assertOutputOwner(s.doc);
        const t = performance.now(),
          extraction = extractedFile(await verifiedPdf(s), s.digest),
          raw = await extraction.promise,
          extracted = performance.now();
        let result;
        try { result = convert(raw, excludedPages); }
        catch (e) {
          if (e instanceof RotatedPageError) throw new PluginPublicError("pdf_import_failed", e.message);
          throw e;
        }
        s.result = result;
        s.assetsBefore = new Set(await readdir(path.join(path.dirname(s.doc), "assets")).catch(e => { if(e.code === "ENOENT") return []; throw e; }));
        return {
          ...result,
          timings: {
            extractMs: extracted - t,
            extractionReused: extraction.reused,
            rulesMs: performance.now() - extracted,
          },
        };
      },
      backup: async ({ id }) => {
        const s = sessions.get(id);
        if (!s)
          throw new PluginPublicError(
            "pdf_import_failed",
            "PDF를 다시 골라 주세요.",
          );
        await verifiedPdf(s);
        await assertOutputOwner(s.doc);
        s.previous = await backupOutput(s);
        return { ok: true };
      },
      mapping: async ({ id, units, revision, images = [] }) => {
        const s = sessions.get(id);
        if (!s?.result)
          throw new PluginPublicError(
            "pdf_import_failed",
            "변환 결과가 없습니다.",
          );
        const current = await inspect(s.doc);
        if (revision && current.revision !== revision)
          throw new PluginPublicError(
            "document_changed",
            "저장 뒤 문서가 바뀌어 대응을 만들 수 없습니다.",
          );
        const nodes = current.nodes.filter(
          (n) => n.path.length === 1 && n.type !== "caption",
        );
        if (nodes.length !== units.length)
          throw new PluginPublicError(
            "pdf_import_failed",
            "저장된 블록 수가 변환 결과와 달라 대응을 만들 수 없습니다.",
          );
        const blocksById = new Map();
        for (const block of s.result.blocks) {
          if (!blocksById.has(block.id)) blocksById.set(block.id, block);
        }
        const mapped = [];
        nodes.forEach((n, i) => {
          if (n.type !== units[i].kind)
            throw new PluginPublicError(
              "block_mismatch",
              "저장된 블록 종류가 변환 결과와 다릅니다.",
            );
          for (const source of units[i].sources) {
            const b = blocksById.get(source);
            if (!b)
              throw new PluginPublicError(
                "pdf_import_failed",
                "변환 블록을 찾을 수 없습니다.",
              );
            const noteIndex = units[i].tableNotes?.indexOf(source) ?? -1;
            const warning = units[i].keptTableNote ? {
              code: "table-note-endnote",
              reason: ["미주 호출이 있어 표 주석을 본문에 둠", b.warning?.reason].filter(Boolean).join(" · "),
            } : Object.hasOwn(units[i].tableWarnings ?? {}, source) ? units[i].tableWarnings[source] : b.warning;
            mapped.push({
              id: b.id,
              path: n.path,
              kind: noteIndex >= 0 ? "footnote" : b.kind,
              ...(noteIndex >= 0 ? {noteIndex} : {}),
              ...(b.formula ? {formula:true,formulaNumber:b.formulaNumber} : {}),
              documentKind: n.type,
              lines: (b.lines || []).map(({page,box,text})=>({page,box,text})),
              ...(b.level ? { level: b.level } : {}),
              boxes: b.boxes,
              ...(b.grid ? {grid:b.grid, tableRecord:b.table.record} : {}),
              ...(warning ? { warning } : {}),
            });
          }
        });
        const data = {
          ownedImages: await recordImages(s, images),
          snapshotNodes: snapshotNodes(current),
          pdf: { name: path.basename(s.p), sha256: s.digest },
          revision: current.revision,
          pages: s.result.pages,
          blocks: mapped,
          excluded: s.result.excluded,
          excludedPages: s.result.excludedPages,
          stats: s.result.stats,
          profile: s.result.profile,
        };
        const info = await stat(s.doc);
        const pending = s.side + ".pending-" + randomUUID();
        try {
          data.convertedAt = new Date().toISOString();
          await writeFile(pending, JSON.stringify(data), {flag:"wx"});
          await rename(pending, s.side);
        } catch (e) {
          await unlink(pending).catch(() => {});
          throw e;
        }
        correct.remember(s.doc, current);
        let cleanupError;
        try { await finishReplacement(s, data); }
        catch { cleanupError = "이전 변환 결과를 정리하지 못했습니다."; }
        return { ...data, tables: tableShapes(current.nodes), documentStatus:current.status, documentBytes: info.size, cleanupError };
      },
    },
    dispose() {
      sessions.clear();
      corrections.clear();
    },
  };
}
