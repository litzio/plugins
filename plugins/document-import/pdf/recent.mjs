import { statusLabel } from './document-status.mjs';
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { koreanTime } from "../shared/time.mjs";
import { reviewSource } from "../shared/review-progress.mjs";
import { createHash } from "node:crypto";
export async function listConverted(input, inspect = async file => (await import('./document-io.mjs')).inspectDocument(file), reviewSources) {
  const rows = [],
    folders = [];
  let incomplete = false;
  for (const folder of [...new Set(input)].slice(0, 10)) {
    if (typeof folder !== "string" || !path.isAbsolute(folder)) continue;
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch (e) {
      if (e.code === "ENOENT" || e.code === "ENOTDIR") continue;
      throw e;
    }
    folders.push(folder);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const side = path.join(folder, entry.name, entry.name + ".pdf-source.json");
      try {
        const data = JSON.parse(await readFile(side, "utf8")),
          info = await stat(side);
        if (
          typeof data?.pdf?.name !== "string" ||
          !data.pdf.name ||
          path.basename(data.pdf.name) !== data.pdf.name ||
          !Array.isArray(data.pages) ||
          !Array.isArray(data.blocks)
        ) {
          incomplete = true;
          continue;
        }
        await stat(side.replace(/\.pdf-source\.json$/, ".md"));
        const pdf = path.join(folder, data.pdf.name);
        let state = "";
        try {
          if (
            createHash("sha256")
              .update(await readFile(pdf))
              .digest("hex") !== data.pdf.sha256
          )
            state = "원본이 바뀜";
        } catch (e) {
          if (e.code === "ENOENT") state = "원본 없음";
          else throw e;
        }
        const convertedAt = typeof data.convertedAt === "string" ? Date.parse(data.convertedAt) : NaN;
        const row = {
          id: side,
          path: pdf,
          name: data.pdf.name.replace(/\.pdf$/i, ""),
          folder: path.basename(folder),
          pages: data.pages.length,
          warnings: data.blocks.filter((b) => b.warning).length,
          convertedAt: koreanTime(Number.isFinite(convertedAt) ? convertedAt : info.mtime),
          state,
          reviewStatus:statusLabel((await inspect(side.replace(/\.pdf-source\.json$/, ".md"))).status),
        };
        reviewSources?.set(row, reviewSource(data));
        rows.push(row);
      } catch (e) {
        if (e.code !== "ENOENT") incomplete = true;
      }
    }
  }
  return {
    folders,
    rows: rows.sort((a, b) => b.convertedAt.localeCompare(a.convertedAt)),
    incomplete,
  };
}
