import { basename, isAbsolute } from "node:path";
import { PluginPublicError, getEditableDocument, machineNodes } from "@litzio/plugin-sdk";
import { readDocument } from "@litzio/plugin-sdk/node";
import { findCandidates } from "./candidates.mjs";
import { checkCoverage } from "./coverage.mjs";

function read(path, role) {
  if (typeof path !== "string" || !isAbsolute(path) || !/\.md$/i.test(path)) {
    throw new PluginPublicError("invalid_path", `${role} 리치오 문서(.md)의 절대 경로를 넣으세요.`);
  }
  let document;
  try {
    ({ document } = readDocument(path));
  } catch {
    throw new PluginPublicError("document_unreadable",
      `${role} 파일을 리치오 문서로 읽지 못했습니다: ${basename(path)}. 파일이 있는지, litzio check를 통과하는지 확인하세요.`);
  }
  const editable = getEditableDocument(document);
  return { title: editable.title ?? null, nodes: machineNodes(editable) };
}

export function activate() {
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
    },
    dispose() {},
  };
}
