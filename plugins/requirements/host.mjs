import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { PluginOperationError, PluginPublicError, bodyEndIndex, getEditableDocument, insertHeading, insertParagraph,
  insertTable, machineNodes, removeBlock, serialize } from "@litzio/plugin-sdk";
import { FileChangedError, readDocument, writeDocument } from "@litzio/plugin-sdk/node";
import { findCandidates } from "./candidates.mjs";
import { checkCoverage } from "./coverage.mjs";
import { authoringFor, clauseHeadings, editsFor, idRecordBlock, keepsLines, planProposals } from "./proposals.mjs";

function checkPath(path, role) {
  if (typeof path !== "string" || !isAbsolute(path) || !/\.md$/i.test(path)) {
    throw new PluginPublicError("invalid_path", `${role} 리치오 문서(.md)의 절대 경로를 넣으세요.`);
  }
}

function load(path, role) {
  checkPath(path, role);
  try {
    return readDocument(path);
  } catch {
    throw new PluginPublicError("document_unreadable",
      `${role} 파일을 리치오 문서로 읽지 못했습니다: ${basename(path)}. 파일이 있는지, litzio check를 통과하는지 확인하세요.`);
  }
}

function read(path, role) {
  const editable = getEditableDocument(load(path, role).document);
  return { title: editable.title ?? null, nodes: machineNodes(editable) };
}

const insert = {
  heading: (document, index, block) => insertHeading(document, index, block.level, block.text),
  table: (document, index, block) => insertTable(document, index, block.rows),
};

// 새 요구사항 문서는 공식 CLI의 create로 한 번에 만든다.
async function create(cli, path, authoring) {
  if (!cli) throw new PluginOperationError("unavailable");
  const folder = await mkdtemp(join(tmpdir(), "litzio-requirements-"));
  try {
    const input = join(folder, "authoring.json");
    await writeFile(input, JSON.stringify({ authoring }));
    await promisify(execFile)(cli.bin, [...cli.args, "create", path, "--input", input, "--format", "json"], { windowsHide: true });
  } catch {
    throw new PluginPublicError("write_failed",
      `요구사항 문서를 만들지 못했습니다: ${basename(path)}. 폴더가 있는지, 같은 이름의 파일이 그 사이 생기지 않았는지 확인한 뒤 check-coverage로 결과를 보고 다시 저장하세요.`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

// 있는 요구사항 문서에 행을 더한다. 원래 줄이 하나라도 바뀌면 쓰지 않는다.
function append(path, snapshot, nodes, plan) {
  let document = snapshot.document;
  for (const { index, remove, blocks } of editsFor(nodes, plan, bodyEndIndex(document))) {
    for (let count = 0; count < remove; count++) document = removeBlock(document, index);
    blocks.forEach((block, offset) => { document = insert[block.kind](document, index + offset, block); });
  }
  if (!keepsLines(serialize(snapshot.document), serialize(document))) {
    throw new PluginPublicError("unsafe_write",
      `요구사항 문서의 기존 줄을 그대로 두고 행을 더할 수 없어 저장하지 않았습니다: ${basename(path)}. 행을 더할 조항의 마지막 표에 캡션·정렬·주석이 있으면 지우거나, 그 조항 제목 아래 열 머리만 있는 표를 새로 두세요.`);
  }
  // 행이나 제목은 ID 기록 뒤에만 들어가므로 검증한 문단의 위치는 그대로다.
  const index = plan.recordIndex;
  document = insertParagraph(removeBlock(document, index), index, idRecordBlock(plan).text);
  try {
    writeDocument(path, document, snapshot.revision);
  } catch (error) {
    if (error instanceof FileChangedError) {
      throw new PluginPublicError("document_changed", `읽은 뒤 요구사항 문서가 바뀌어 저장하지 않았습니다: ${basename(path)}. 다시 저장하세요.`);
    }
    throw error;
  }
}

export function activate(context = {}) {
  return {
    status: () => ({ available: true, message: "준비됨" }),
    operations: {
      "find-candidates": ({ source }) => {
        const { title, nodes } = read(source, "원문");
        const candidates = findCandidates(nodes);
        return { title, count: candidates.length, candidates };
      },
      "check-coverage": ({ source, requirements }) => {
        const original = read(source, "원문");
        const document = read(requirements, "요구사항 문서");
        return { title: original.title, ...checkCoverage(findCandidates(original.nodes), document.nodes) };
      },
      "save-proposals": async ({ source, requirements, proposals }) => {
        const original = read(source, "원문");
        checkPath(requirements, "요구사항 문서");
        if (resolve(requirements).toLowerCase() === resolve(source).toLowerCase()) {
          throw new PluginPublicError("invalid_path", "요구사항 문서는 원문과 다른 파일이어야 합니다.");
        }
        const snapshot = existsSync(requirements) ? load(requirements, "요구사항 문서") : null;
        const nodes = snapshot && machineNodes(getEditableDocument(snapshot.document));
        const plan = planProposals({
          sourceName: basename(source),
          candidates: findCandidates(original.nodes),
          headings: clauseHeadings(original.nodes),
          proposals,
          nodes,
        });
        if (plan.error) throw new PluginPublicError(plan.error.code, plan.error.message);
        if (plan.added > 0) {
          if (snapshot) append(requirements, snapshot, nodes, plan);
          else await create(context.cli, requirements, authoringFor(`${original.title ?? basename(source, ".md")} 요구사항`, plan));
        }
        const { added, skipped, rejected, lastId, blocked } = plan;
        return { created: !snapshot && added > 0, added, skipped, rejected, lastId, ...(blocked ? { blocked } : {}) };
      },
    },
    dispose() {},
  };
}
