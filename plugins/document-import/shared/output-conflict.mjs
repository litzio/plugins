import { lstat } from "node:fs/promises";
import path from "node:path";

// PDF and Word share the same result document and assets folder.
export async function outputConflict(doc, sourceExtension) {
  const opposite = sourceExtension === ".pdf" ? { format: "word", extension: ".docx" } : { format: "pdf", extension: ".pdf" };
  try { await lstat(doc.slice(0, -3) + "." + opposite.format + "-source.json"); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
  const original = path.basename(doc, ".md") + opposite.extension;
  return `같은 이름의 원본 ‘${original}’에서 만든 결과가 있습니다. 기존 문서를 보존하기 위해 변환을 멈췄습니다.`;
}
