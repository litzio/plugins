import { PluginPublicError, machineNodes, getEditableDocument, DOCUMENT_AUTHORING_LIMITS, documentAuthoringSchema } from "@litzio/plugin-sdk";
import { supportsSourceEndnotes, withSourceEndnotes } from "../shared/endnote-numbering.mjs";
import { readDocument } from "@litzio/plugin-sdk/node";
import { readFile, writeFile, rename, readdir, unlink } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { readDocx } from "./docx.mjs";
import { convert, withImages } from "./rules.mjs";
import { startImages, imageResult, disposeImages } from "./images.mjs";
import { outputPaths, backupOutput, recordImages, finishReplacement, blockPaths, documentExists, sha } from "./output.mjs";
import { listConverted } from "./recent.mjs";
import { prepareSource } from "./source.mjs";
import { structureOf, sameStructure, savedStructure, topsOf, compareBlocks, relinkSource, RELINKED_REASON } from "../shared/follow.mjs";
import { outlineHeadings } from "../shared/outline.mjs";
import { invalidateReview, pagesForPaths, reviewProgress, reviewSignatures, updatedReviewSignatures } from "../shared/review-progress.mjs";
import { correctionHandler } from "../pdf/correct-host.mjs";
import { references, snapshotNodes } from "../pdf/corrections.mjs";
import { outputConflict } from "../shared/output-conflict.mjs";

const fail = message => new PluginPublicError("word_import_failed", message);
async function assertOutputOwner(doc) {
  const conflict = await outputConflict(doc, ".docx");
  if (conflict) throw fail(conflict);
}
const STALE = "변환한 뒤 문서가 바뀌어 확인할 곳으로 이동할 수 없습니다. 다시 변환하면 새로 연결합니다.";
const nodesOf = snapshot => machineNodes(getEditableDocument(snapshot.document));
const writeSide = async (side, data) => {
  const pending = side + ".pending-" + randomUUID();
  try {
    await writeFile(pending, JSON.stringify(data), { flag: "wx" });
    await rename(pending, side);
  } catch (e) {
    await unlink(pending).catch(() => {});
    throw e;
  }
};
const optional = async promise => { try { return await promise; } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

function correctionMapping(side, snapshot) {
  if (!side.source?.blocks || side.source.revision !== side.revision) throw fail(STALE);
  const nodes = snapshotNodes(snapshot);
  const places = new Map(side.source.blocks.map(block => [block.path.join("."), block]));
  const warnings = new Map();
  side.warnings.forEach((warning, index) => {
    const at = warning.path?.[0];
    if (!warnings.has(at)) warnings.set(at, []);
    warnings.get(at).push({ ...warning, index });
  });
  const blocks = nodes.filter(n => n.type !== "target").map(n => {
    const place = places.get(n.path.join("."));
    return { ...place, id: place ? (place.id ?? n.path.join(".")) : "unplaced:" + n.path.join("."), path: n.path,
      kind: place?.kind ?? n.type, documentKind: n.type, boxes: place?.boxes ?? [], lines: [],
      wordWarnings: warnings.get(n.path[0]) ?? [] };
  });
  const paths = new Set(blocks.map(block => block.path[0]));
  return {
    revision: side.revision, pages: side.source.pages, blocks, excluded: side.source.excluded ?? [],
    snapshotNodes: nodes, word: side.word, convertedAt: side.convertedAt,
    otherWarnings: [...warnings].flatMap(([at, entries]) => paths.has(at) ? [] : entries),
  };
}

function correctedWordSide(side, mapping, snapshot) {
  const warnings = mapping.blocks.flatMap(block => block.wordWarnings
    .map(warning => ({ ...warning, path: [...block.path, ...warning.path.slice(1)] })));
  warnings.push(...mapping.otherWarnings);
  warnings.sort((a,b) => a.index - b.index);
  return {
    ...side, revision: mapping.revision, structure: structureOf(snapshot.nodes),
    tops: topsOf(snapshot.nodes), reviewSignatures: reviewSignatures(snapshot.nodes),
    warnings: warnings.map(({ index, ...warning }) => warning),
    source: { ...side.source, revision: mapping.revision, excluded: mapping.excluded,
      blocks: mapping.blocks.filter(block => block.boxes.length)
        .map(({ wordWarnings, lines, documentKind, edited, ...block }) => block) },
  };
}

export function activate(context = {}) {
  const sessions = new Map();
  const session = id => {
    const s = sessions.get(id);
    if (!s) throw fail("워드 문서를 다시 골라 주세요.");
    return s;
  };
  const drop = async s => { await disposeImages(s.job); s.job = null; };
  // Source pages are prepared per result folder and keep going when the screen goes back to the
  // list. A new conversion of the same document stops the one before.
  const sources = new Map();
  const stopSource = async side => {
    const job = sources.get(side);
    sources.delete(side);
    if (job) { job.controller.abort(); await job.promise; }
  };
  const pathsFor = doc => (blocks, revision) => {
    const snapshot = readDocument(doc);
    if (snapshot.revision !== revision) throw new Error("revision");
    return blockPaths(machineNodes(getEditableDocument(snapshot.document)), blocks, { failedFigures: true });
  };
  return {
    status: () => ({ available: true, message: "준비됨" }),
    operations: {
      recent: async ({ folders = [] }) => {
        try { return await listConverted(folders); }
        catch { throw fail("변환한 문서 목록을 읽지 못했습니다."); }
      },
      "review-progress": async ({ id, update }) => {
        return reviewProgress(session(id).side, update);
      },
      // Chosen file → its output place and, if it was converted before, the saved list.
      load: async ({ path: file }) => {
        if (path.extname(file).toLowerCase() !== ".docx") throw fail("워드 문서(.docx)를 골라 주세요.");
        const { folder, doc, side, pdf } = outputPaths(file);
        const bytes = await optional(readFile(file));
        const saved = JSON.parse(await optional(readFile(side, "utf8")) ?? "null");
        const hasDocument = await documentExists(doc);
        if (!bytes && !(saved && hasDocument)) throw fail("워드 문서를 읽을 수 없습니다.");
        const id = createHash("sha256").update(file).digest("hex");
        for (const old of sessions.values()) await drop(old);
        sessions.clear();
        sessions.set(id, { file, doc, side, pdf, digest: bytes && sha(bytes) });
        // Opening again tries a source that could not be prepared before.
        if (sources.get(side)?.state !== "preparing") sources.delete(side);
        return {
          id, name: path.basename(file), folder: path.dirname(file), outputFolder: folder, document: doc,
          saved: saved && hasDocument ? { ...saved, sourceMissing: !bytes, sourceChanged: !!bytes && saved.word?.sha256 !== sha(bytes) } : null,
          documentOnly: hasDocument && !saved,
        };
      },
      // Reads the Word structure and starts preparing pictures; progress tells how far they are.
      convert: async ({ id }) => {
        const s = session(id);
        await assertOutputOwner(s.doc);
        await drop(s);
        await stopSource(s.side);
        s.converted = null;
        s.correct = null;
        const started = performance.now();
        let word;
        try {
          const bytes = await readFile(s.file);
          s.digest = sha(bytes);
          word = readDocx(bytes);
        } catch (e) {
          throw fail(e.code ? "워드 문서를 읽을 수 없습니다." : "워드 문서의 구조를 읽지 못했습니다. 파일이 .docx 형식인지 확인해 주세요.");
        }
        s.result = convert(word, { limits: DOCUMENT_AUTHORING_LIMITS });
        s.readMs = performance.now() - started;
        s.job = startImages(s.result.images, word.media);
        s.assetsBefore = new Set(await readdir(path.join(path.dirname(s.doc), "assets")).catch(e => { if (e.code === "ENOENT") return []; throw e; }));
        return { images: s.result.images.length, ready: s.job.done, blocks: s.result.blocks.length, readMs: s.readMs };
      },
      progress: async ({ id }) => {
        const job = session(id).job;
        if (!job) throw fail("변환을 다시 시작해 주세요.");
        return { done: job.done, total: job.total, finished: job.finished };
      },
      // The authoring input after the pictures are ready; failed pictures are written as text.
      plan: async ({ id }) => {
        const s = session(id);
        if (!s.job?.finished) throw fail("그림을 아직 만드는 중입니다.");
        const failed = new Map(), pngs = new Map();
        for (const image of s.result.images) {
          const r = imageResult(s.job, image.key);
          if (r?.png) pngs.set(image.key, r.png); else failed.set(image.key, r?.error || "그림을 PNG로 바꾸지 못했습니다.");
        }
        s.final = withImages(s.result, failed);
        s.pngs = pngs;
        return {
          authoring: withSourceEndnotes(
            { ...(s.final.title ? { title: s.final.title } : {}), status: "draft", inputs: [{ key: "word", blocks: s.final.blocks }] },
            supportsSourceEndnotes(documentAuthoringSchema),
          ),
          images: [...pngs.keys()],
          imageBytes: [...pngs.values()].reduce((n, b) => n + b.length, 0),
        };
      },
      image: async ({ id, key }) => {
        const png = session(id).pngs?.get(key);
        if (!png) throw fail("그림을 찾을 수 없습니다.");
        return { key, mime: "image/png", base64: png.toString("base64") };
      },
      backup: async ({ id }) => {
        const s = session(id);
        await assertOutputOwner(s.doc);
        try { s.previous = await backupOutput(s); }
        catch { throw fail("이전 문서를 옮기지 못했습니다. 문서가 다른 곳에서 열려 있는지 확인해 주세요."); }
        return { ok: true };
      },
      // After saving: block paths for the list of places to check, written next to the document.
      mapping: async ({ id, revision }) => {
        const s = session(id);
        if (!s.final) throw fail("변환 결과가 없습니다.");
        const snapshot = readDocument(s.doc);
        if (revision && snapshot.revision !== revision) throw fail("저장 뒤 문서가 바뀌어 확인할 곳을 연결하지 못했습니다.");
        let paths;
        const nodes = nodesOf(snapshot);
        try { paths = blockPaths(nodes, s.final.blocks); }
        catch (e) { throw fail(e.message + " 확인할 곳을 연결하지 못했습니다."); }
        const data = {
          word: { name: path.basename(s.file), sha256: s.digest },
          revision: snapshot.revision,
          structure: structureOf(nodes),
          tops: topsOf(nodes),
          reviewSignatures: reviewSignatures(nodes),
          convertedAt: new Date().toISOString(),
          warnings: s.final.warnings.map(w => ({ kind: w.kind, label: w.label, detail: w.detail, path: paths[w.block] })),
          ...(s.result.noteTables.size ? { noteAdmonitions: true } : {}),
          complexTables: true,
          wordNotes: true,
          stats: s.final.stats,
          ownedImages: await recordImages(s, s.pngs),
        };
        // Keep the PDF receipt for ownership even when a revised Word document needs a fresh PDF.
        const before = s.previous?.data?.source?.pdf;
        if (before) data.source = { pdf: before };
        try { await writeSide(s.side, data); }
        catch { throw fail("확인할 곳 목록을 저장하지 못했습니다."); }
        let cleanupError;
        try { await finishReplacement(s, data); } catch { cleanupError = "이전 변환 결과를 정리하지 못했습니다."; }
        const { blocks, images, noteTables } = s.result;
        s.converted = { revision: snapshot.revision, blocks, images, noteTables, paths };
        await drop(s);
        s.pngs = null;
        return { ...data, cleanupError, readMs: s.readMs };
      },
      // Starts preparing the source pages if needed; called again, tells how far it is.
      source: async ({ id }) => {
        const s = session(id);
        let job = sources.get(s.side);
        if (!job) {
          const controller = new AbortController();
          job = { state: "preparing", controller };
          job.promise = prepareSource(s, { converted: s.converted, pathsFor: pathsFor(s.doc), signal: controller.signal, limits: DOCUMENT_AUTHORING_LIMITS })
            .catch(() => ({ state: "failed", reason: "원본 쪽을 준비하지 못했습니다." }))
            .then(r => { Object.assign(job, r); });
          sources.set(s.side, job);
        }
        if (job.state !== "ready") return { state: job.state, reason: job.reason };
        if (job.headings === undefined || job.paragraphs === undefined) {
          // DocumentView already reports read failures. Keep the source available in that case.
          try {
            const snapshot = readDocument(s.doc);
            if (snapshot.revision === job.source.revision) {
              const nodes = nodesOf(snapshot);
              job.headings = outlineHeadings(nodes);
              job.paragraphs = nodes.filter(n => n.type === "paragraph" && n.path.length === 1);
            }
          } catch {}
        }
        return { state: "ready", source: job.source, headings: job.headings, paragraphs: job.paragraphs };
      },
      correct: async ({ id, revision, blockId, action, confirmed }) => {
        const s = session(id), job = sources.get(s.side);
        if (job?.state !== "ready" || !["footnote", "remove", "undo"].includes(action)) throw fail(STALE);
        if (s.following) throw fail("문서의 저장 상태를 확인하는 중입니다.");
        if (action !== "undo" && !job.source.blocks.some(b => (b.id ?? b.path.join(".")) === blockId))
          throw fail("고칠 본문을 다시 골라 주세요.");
        if (action === "remove" && !job.paragraphs?.some(n => references(n).length && job.source.blocks.some(
          b => (b.id ?? b.path.join(".")) === blockId && b.path[0] === n.path[0],
        ))) throw fail("미주 호출이 있는 본문을 골라 주세요.");
        s.following = true;
        try {
          s.correct ??= correctionHandler({
            cli: context.cli,
            sideSuffix: ".word-source.json",
            readMapping: async (side, snapshot) => correctionMapping(JSON.parse(await readFile(side, "utf8")), snapshot),
            async persistMapping(side, mapping, snapshot, before) {
              const original = JSON.parse(await readFile(side, "utf8"));
              if (mapping.stale || original.revision !== before.revision) throw fail(STALE);
              const next = correctedWordSide(original, mapping, snapshot);
              await writeSide(side, next);
              job.source = next.source;
              job.warnings = next.warnings;
              job.headings = outlineHeadings(snapshot.nodes);
              job.paragraphs = snapshot.nodes.filter(n => n.type === "paragraph" && n.path.length === 1);
              if (s.converted) s.converted.revision = next.revision;
            },
          });
          const result = await s.correct({ document: s.doc, revision, ids: blockId ? [blockId] : [],
            action, confirmed, historyId: "word" });
          const { mapping, ...receipt } = result;
          return mapping ? { ...receipt, source: job.source, headings: job.headings,
            paragraphs: job.paragraphs, warnings: job.warnings } : receipt;
        } catch (e) { throw fail(e.code ? STALE : e.message); }
        finally { s.following = false; }
      },
      // The comparison view saved content edits, or the file may have changed elsewhere. The places
      // to check and the source places follow external changes when enough blocks still match.
      // revision: the one the places are at, for a save of the view the one it started from.
      // saved (optional): {revision, blocks} of the view's save (onSave of SDK 0.17.0); its blocks
      // stand in for reading the file while it still holds that save.
      follow: async ({ id, revision, saved }) => {
        const s = session(id);
        const t = performance.now(), timings = {};
        const disk = sha(await readFile(s.doc));
        timings.hashMs = performance.now() - t;
        if (disk === revision && s.structureKnown) return { unchanged: true, timings };
        if (s.refused?.revision === disk && s.refused.from === revision) return { stale: true, message: STALE, timings };
        if (s.following || sources.get(s.side)?.state === "preparing") return { busy: true };
        s.following = true;
        try {
          const side = JSON.parse(await optional(readFile(s.side, "utf8")) ?? "null");
          // Places written before the kinds were kept: they are kept now, while the file is theirs.
          if (disk === revision) {
            if (side?.revision === disk && (!side.structure || !side.reviewSignatures)) {
              const nodes = nodesOf(readDocument(s.doc));
              await writeSide(s.side, { ...side, structure: structureOf(nodes), tops: topsOf(nodes), reviewSignatures: reviewSignatures(nodes) });
            }
            s.structureKnown = true;
            return { unchanged: true, timings };
          }
          if (side?.revision !== revision || !side.structure) return { stale: true, message: STALE, timings };
          let started = performance.now();
          // side.tops: the top-level index of each kind, kept with the kinds.
          let structure = saved?.revision === disk ? savedStructure(side.structure, side.tops, saved.blocks) : null, current = disk, tops = side.tops;
          let signatures, edited;
          const job = sources.get(s.side);
          let headings, paragraphs;
          if (structure && (job?.state !== "ready" || job.headings)) {
            signatures = updatedReviewSignatures(side.reviewSignatures, saved.blocks);
            edited = (saved.blocks ?? []).map(block => block.path[0]);
            if (job?.headings) {
              const changed = new Set(edited);
              const updatedNodes = (saved.blocks ?? []).flatMap(block => block.nodes);
              headings = outlineHeadings([
                ...job.headings.filter(heading => !changed.has(heading.path[0])),
                ...updatedNodes,
              ]);
              if (job.paragraphs) paragraphs = [...job.paragraphs.filter(n => !changed.has(n.path[0])),
                ...updatedNodes.filter(n => n.type === "paragraph" && n.path.length === 1)];
            }
            timings.blocksMs = performance.now() - started;
          }
          else {
            // Otherwise the saved file is read and parsed once (readMs), then projected to its nodes (nodesMs).
            const snapshot = readDocument(s.doc);
            timings.readMs = performance.now() - started;
            started = performance.now();
            const nodes = nodesOf(snapshot);
            structure = structureOf(nodes);
            headings = outlineHeadings(nodes);
            paragraphs = nodes.filter(n => n.type === "paragraph" && n.path.length === 1);
            current = snapshot.revision;
            tops = topsOf(nodes);
            signatures = reviewSignatures(nodes);
            edited = side.reviewSignatures ? tops.filter(index => signatures[index] !== side.reviewSignatures[index]) : [];
            timings.nodesMs = performance.now() - started;
          }
          const same = sameStructure(side.structure, structure);
          const sequence = (kinds, indexes, signatures) => indexes.map((at, i) => ({ at, kind: kinds[i], signature: signatures[at] }));
          const canCompare = saved?.revision !== current && side.tops?.length === side.structure.length &&
            side.tops.every(at => typeof side.reviewSignatures?.[at] === "string");
          const plan = canCompare ? compareBlocks(sequence(side.structure, side.tops, side.reviewSignatures),
            sequence(structure, tops, signatures)) : null;
          if (canCompare ? !plan : !same) {
            s.refused = { revision: current, from: revision };
            return { stale: true, message: STALE, timings };
          }
          started = performance.now();
          const next = { ...side, revision: current, structure, tops, reviewSignatures: signatures,
            ...(side.source ? { source: { ...side.source, revision: current } } : {}) };
          let affected = pagesForPaths(side.source?.blocks ?? [], edited);
          if (plan?.structural) {
            const moved = relinkSource(plan, side.source?.blocks ?? [], current);
            const inherited = moved.changed.filter(block => block.boxes.length);
            if (side.source?.blocks) next.source.blocks = [...moved.mapped, ...inherited.map(({ id, kind, path, boxes }) => ({ id, kind, path, page: boxes[0].page, boxes }))]
              .sort((a, b) => a.path[0] - b.path[0]);
            next.warnings = side.warnings.flatMap(w => {
              if (!w.path) return [w];
              const at = plan.paths.get(w.path[0]);
              return at === undefined ? [] : [{ ...w, path: [at, ...w.path.slice(1)] }];
            });
            next.warnings.push(...inherited.map(({ path }) => ({ path, kind: "outside-relinked",
              label: "밖에서 바뀐 블록", detail: RELINKED_REASON })));
            affected = moved.affected;
          }
          await writeSide(s.side, next);
          const reviewChange = await invalidateReview(s.side, next, affected);
          timings.writeMs = performance.now() - started;
          if (job?.source) {
            job.source = next.source;
            job.headings = headings;
            job.paragraphs = paragraphs;
          }
          if (plan?.structural) s.converted = null;
          else if (s.converted) s.converted.revision = current;
          s.structureKnown = true;
          timings.totalMs = performance.now() - t;
          const undoCount = s.correct?.followHistory(s.doc, revision, current, plan?.structural ? null : edited, "word") ?? 0;
          return { revision: current, timings, reviewChange, headings, paragraphs, undoCount,
            ...(plan?.structural ? { source: next.source, warnings: next.warnings } : {}) };
        } finally { s.following = false; }
      },
      sourcePdf: async ({ id }) => {
        const s = session(id);
        if (sources.get(s.side)?.state !== "ready") throw fail("원본 쪽이 아직 준비되지 않았습니다.");
        const bytes = await optional(readFile(s.pdf));
        if (!bytes) throw fail("원본 PDF를 찾을 수 없습니다.");
        return { base64: bytes.toString("base64") };
      },
    },
    async dispose() {
      for (const side of [...sources.keys()]) await stopSource(side);
      for (const s of sessions.values()) await drop(s);
      sessions.clear();
    },
  };
}
