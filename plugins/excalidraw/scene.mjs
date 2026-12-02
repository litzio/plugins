import { inflateSync } from "node:zlib";
import { SaxesParser } from "saxes";

export const maxSvgBytes = 10 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const svgNamespace = "http://www.w3.org/2000/svg";
const base64Pattern = /^[A-Za-z0-9+/]+={0,2}$/;
const nonDrawingTags = new Set(["metadata", "defs", "title", "desc", "style"]);
const elementTypes = new Set([
  "arrow", "diamond", "draw", "ellipse", "embeddable", "frame", "freedraw", "iframe",
  "image", "line", "magicframe", "rectangle", "selection", "text",
]);

export class DrawingError extends Error {}

export function extractScene(svg, { recoverBackground = false } = {}) {
  let inMetadata = false;
  let depth = 0;
  let sceneMarker = false;
  let version = "1";
  let payloadState = "before";
  let payloadText = "";
  let viewport;
  let firstDrawingTag = true;
  let background;
  try {
    const xml = new SaxesParser({ xmlns: true });
    xml.on("doctype", () => { throw new Error("Unsupported doctype"); });
    xml.on("opentag", ({ local, uri, attributes }) => {
      depth += 1;
      if (depth === 1 && (local !== "svg" || uri !== svgNamespace)) throw new Error("Invalid SVG root");
      if (depth === 2) inMetadata = local === "metadata" && uri === svgNamespace;
      if (!recoverBackground) return;
      const attr = (name) => attributes[name]?.value;
      if (depth === 1) {
        viewport = attr("viewBox")?.trim().split(/[\s,]+/).map(Number) ??
          [0, 0, Number(attr("width")), Number(attr("height"))];
      }
      if (depth !== 2 || uri !== svgNamespace || nonDrawingTags.has(local) || !firstDrawingTag) return;
      firstDrawingTag = false;
      // Excalidraw puts its optional viewport-sized background before the rendered elements.
      const [x, y, width, height] = viewport;
      if (local === "rect" && x === 0 && y === 0 && width > 0 && height > 0 &&
          Number(attr("x") ?? 0) === 0 && Number(attr("y") ?? 0) === 0 &&
          Number(attr("width")) === width && Number(attr("height")) === height) {
        background = attr("fill");
      }
    });
    xml.on("closetag", () => {
      if (depth === 2) inMetadata = false;
      depth -= 1;
    });
    xml.on("comment", (value) => {
      if (depth !== 2 || !inMetadata) return;
      const comment = value.trim();
      if (comment === "payload-type:application/vnd.excalidraw+json") sceneMarker = true;
      if (comment.startsWith("payload-version:")) version = comment.slice("payload-version:".length);
      if (comment === "payload-start") payloadState = payloadState === "before" ? "reading" : "invalid";
      if (comment === "payload-end") payloadState = payloadState === "reading" ? "done" : "invalid";
    });
    xml.on("text", (value) => {
      if (depth === 2 && inMetadata && payloadState === "reading") payloadText += value;
    });
    xml.write(svg).close();
  } catch {
    throw new DrawingError("SVG 파일의 형식이 손상되었습니다.");
  }
  if (!sceneMarker) {
    throw new DrawingError("이 SVG에 편집할 수 있는 Excalidraw 그림 데이터가 없습니다.");
  }
  try {
    const base64 = payloadText.trim();
    if (payloadState !== "done" || !base64Pattern.test(base64)) throw new Error("Missing payload");
    const bytes = Buffer.from(base64, "base64");
    if (bytes.toString("base64") !== base64) throw new Error("Invalid encoding");
    if (version !== "1" && version !== "2") throw new Error("Unknown version");
    let scene = JSON.parse(version === "1" ? utf8.decode(bytes) : bytes.toString("latin1"));
    if (typeof scene?.encoded === "string") {
      if (scene.encoding !== "bstring" || typeof scene.compressed !== "boolean" || /[^\x00-\xff]/.test(scene.encoded)) {
        throw new Error("Invalid byte string");
      }
      const payload = Buffer.from(scene.encoded, "latin1");
      scene = JSON.parse(utf8.decode(scene.compressed ? inflateSync(payload, { maxOutputLength: maxSvgBytes }) : payload));
    }
    if (scene?.type !== "excalidraw" || !Array.isArray(scene.elements) ||
        (scene.appState != null && !record(scene.appState)) || (scene.files != null && !record(scene.files))) {
      throw new Error("Invalid scene");
    }
    const files = scene.files ?? {};
    const ids = new Set();
    for (const element of scene.elements) {
      if (typeof element?.id !== "string" || !element.id || ids.has(element.id) ||
          !elementTypes.has(element.type) || ![element.x, element.y, element.width, element.height].every(Number.isFinite) ||
          (element.type === "text" && typeof element.text !== "string") ||
          (element.type === "image" && !element.isDeleted && !validImage(files[element.fileId]))) {
        throw new Error("Invalid element");
      }
      ids.add(element.id);
    }
    const appState = scene.appState ?? {};
    if (recoverBackground) {
      appState.exportBackground ??= background !== undefined;
      if (background !== undefined) appState.viewBackgroundColor ??= background;
    }
    return { elements: scene.elements, appState, files };
  } catch {
    throw new DrawingError("SVG에 들어 있는 Excalidraw 그림 데이터가 손상되었거나 지원하지 않는 형식입니다.");
  }
}

function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validImage(file) {
  return typeof file?.dataURL === "string" && /^data:image\/[a-z0-9.+-]+;base64,/i.test(file.dataURL);
}
