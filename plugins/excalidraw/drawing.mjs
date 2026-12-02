import { createHash, randomUUID } from "node:crypto";
import { closeSync, fstatSync, fsyncSync, lstatSync, openSync, readSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { DrawingError, extractScene, maxSvgBytes } from "./scene.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const suffix = /^.+\.excalidraw\.svg$/i;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const changed = "파일이 리치오 밖에서 바뀌었습니다. 현재 편집 내용은 화면에 남아 있습니다.";

function readBytes(path) {
  const fd = openSync(path, "r");
  try {
    const info = fstatSync(fd, { bigint: true });
    if (!info.isFile()) throw new DrawingError("일반 그림 파일만 열 수 있습니다.");
    if (info.size > maxSvgBytes) throw new DrawingError("그림 파일이 10 MiB를 넘습니다.");
    const bytes = Buffer.alloc(Number(info.size) + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    const after = fstatSync(fd, { bigint: true });
    if (offset !== Number(info.size) || info.mtimeNs !== after.mtimeNs || info.ctimeNs !== after.ctimeNs) {
      throw new DrawingError("파일을 읽는 동안 내용이 바뀌었습니다.");
    }
    return { bytes: bytes.subarray(0, offset), info };
  } finally {
    closeSync(fd);
  }
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

export function openDrawing(path) {
  if (typeof path !== "string" || !isAbsolute(path) || !suffix.test(basename(path)) ||
      (process.platform === "win32" && (!/^[a-z]:[\\/]/i.test(path) || path.slice(2).includes(":")))) {
    throw new DrawingError("탐색기에서 .excalidraw.svg 파일을 여세요.");
  }
  if (!lstatSync(path).isFile()) throw new DrawingError("일반 그림 파일만 열 수 있습니다.");
  const realPath = realpathSync.native(path);
  const { bytes, info } = readBytes(path);
  const scene = extractScene(utf8.decode(bytes), { recoverBackground: true });
  return { path, realPath, info, revision: hash(bytes), scene, name: basename(path) };
}

function assertUnchanged(drawing) {
  try {
    if (realpathSync.native(drawing.path) === drawing.realPath && lstatSync(drawing.path).isFile()) {
      const { bytes, info } = readBytes(drawing.path);
      if (sameFile(info, drawing.info) && hash(bytes) === drawing.revision) return;
    }
  } catch {
    // Removal, replacement and unreadable files all prevent publication.
  }
  throw new DrawingError(changed);
}

export function saveDrawing(drawing, svg) {
  if (typeof svg !== "string" || Buffer.byteLength(svg) > maxSvgBytes) {
    throw new DrawingError("저장할 SVG가 없거나 10 MiB를 넘습니다.");
  }
  extractScene(svg);
  assertUnchanged(drawing);
  const temporary = join(dirname(drawing.realPath), `.excalidraw-${randomUUID()}.tmp`);
  const fd = openSync(temporary, "wx", Number(drawing.info.mode & 0o777n));
  let published = false;
  try {
    let info;
    try {
      writeFileSync(fd, svg, "utf8");
      fsyncSync(fd);
      info = fstatSync(fd, { bigint: true });
    } finally {
      closeSync(fd);
    }
    assertUnchanged(drawing);
    renameSync(temporary, drawing.realPath);
    published = true;
    return { info, revision: hash(svg) };
  } finally {
    if (!published) unlinkSync(temporary);
  }
}

export function drawingSessions() {
  const sessions = new Map();
  return {
    open(path) {
      const { name, scene, ...drawing } = openDrawing(path);
      const id = randomUUID();
      if (sessions.size >= 64) sessions.delete(sessions.keys().next().value);
      sessions.set(id, drawing);
      return { id, name, scene };
    },
    close(id) {
      sessions.delete(id);
    },
    save(id, svg) {
      const drawing = sessions.get(id);
      if (!drawing) throw new DrawingError("탐색기에서 그림 파일을 다시 열어 주세요.");
      Object.assign(drawing, saveDrawing(drawing, svg));
    },
    clear() {
      sessions.clear();
    },
  };
}
