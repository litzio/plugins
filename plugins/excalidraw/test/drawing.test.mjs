import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { drawingSessions, openDrawing, saveDrawing } from "../drawing.mjs";
import { extractScene } from "../scene.mjs";

const label = { id: "label", type: "text", text: "제어 블록", x: 0, y: 0, width: 50, height: 20 };
const sample = { type: "excalidraw", version: 2, elements: [label] };

function svg(scene, { encoding = "compressed", version = 2 } = {}) {
  const json = JSON.stringify(scene);
  const bytes = encoding === "compressed" ? deflateSync(json) : Buffer.from(json);
  const payload = encoding === "legacy" ? bytes :
    Buffer.from(JSON.stringify({
      version: "1", encoding: "bstring", compressed: encoding === "compressed", encoded: bytes.toString("latin1"),
    }), "latin1");
  return `<svg xmlns="http://www.w3.org/2000/svg"><metadata>
    <!-- payload-type:application/vnd.excalidraw+json -->
    <!-- payload-version:${version} -->
    <!-- payload-start -->${payload.toString("base64")}<!-- payload-end -->
    </metadata><rect width="2" height="2"/></svg>`;
}

function drawing(t) {
  const dir = mkdtempSync(join(tmpdir(), "excalidraw-unit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "제어.excalidraw.svg");
  const original = svg(sample);
  writeFileSync(path, original);
  return { dir, path, original };
}

test("reads compressed, uncompressed and legacy scenes without losing Korean text", () => {
  for (const options of [{}, { encoding: "plain" }, { encoding: "legacy", version: 1 }]) {
    assert.deepEqual(extractScene(svg(sample, options)), { elements: sample.elements, appState: {}, files: {} });
  }
});

test("returns embedded image data with the scene", () => {
  const image = { id: "image", type: "image", fileId: "pixel", x: 10, y: 15, width: 1, height: 1 };
  const files = {
    pixel: {
      id: "pixel",
      mimeType: "image/png",
      dataURL: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=",
    },
  };
  assert.deepEqual(extractScene(svg({ ...sample, elements: [label, image], files })).files, files);
});

test("distinguishes SVG without a scene, corrupt scene, and malformed SVG", () => {
  assert.throws(() => extractScene('<svg xmlns="http://www.w3.org/2000/svg"/>'), /그림 데이터가 없습니다/);
  assert.throws(() => extractScene(svg({ type: "excalidraw", elements: [null] })), /데이터가 손상/);
  assert.throws(() => extractScene(svg({ ...sample, elements: [label, label] })), /데이터가 손상/);
  assert.throws(() => extractScene(svg({ ...sample, elements: [{ ...label, x: "0" }] })), /데이터가 손상/);
  assert.throws(() => extractScene(svg({ ...sample, elements: [{ ...label, type: "image", fileId: "missing" }] })), /데이터가 손상/);
  assert.throws(() => extractScene(svg(sample).replace("payload-end", "missing")), /데이터가 손상/);
  assert.throws(() => extractScene(svg(sample).replace("</svg>", "")), /SVG 파일의 형식/);
});

test("only opens absolute paths with the compound extension", (t) => {
  const { dir, path, original } = drawing(t);
  assert.throws(() => openDrawing("relative.excalidraw.svg"), /탐색기에서/);
  const plain = join(dir, "ordinary.svg");
  writeFileSync(plain, original);
  assert.throws(() => openDrawing(plain), /탐색기에서/);
  assert.throws(() => openDrawing(join(dir, ".excalidraw.svg")), /탐색기에서/);
  assert.equal(openDrawing(path).scene.elements[0].text, "제어 블록");
});

test("publishes a valid SVG twice to the opened file using its session id", (t) => {
  const { dir, path } = drawing(t);
  const sessions = drawingSessions();
  const { id } = sessions.open(path);
  const empty = svg({ ...sample, elements: [] });
  sessions.save(id, empty);
  assert.equal(readFileSync(path, "utf8"), empty);
  sessions.save(id, svg(sample));
  assert.equal(extractScene(readFileSync(path, "utf8")).elements[0].id, "label");
  assert.deepEqual(readdirSync(dir), ["제어.excalidraw.svg"]);
  const next = join(dir, "next.excalidraw.svg");
  writeFileSync(next, empty);
  sessions.open(next);
  sessions.close(id);
  assert.throws(() => sessions.save(id, empty), /다시 열어 주세요/);
  assert.equal(readFileSync(next, "utf8"), empty);
});

test("rejects a changed file, including an external replacement with identical bytes", (t) => {
  const { dir, path, original } = drawing(t);
  const opened = openDrawing(path);
  const external = original.replace('width="2"', 'width="3"');
  writeFileSync(path, external);
  assert.throws(() => saveDrawing(opened, original), /리치오 밖에서 바뀌었습니다/);
  assert.equal(readFileSync(path, "utf8"), external);
  const other = join(dir, "replacement");
  writeFileSync(other, original);
  renameSync(other, path);
  assert.throws(() => saveDrawing(opened, external), /리치오 밖에서 바뀌었습니다/);
  assert.equal(readFileSync(path, "utf8"), original);
  assert.deepEqual(readdirSync(dir), ["제어.excalidraw.svg"]);
});

test("rejects a damaged save and an unknown id without modifying the source", (t) => {
  const { dir, path, original } = drawing(t);
  const sessions = drawingSessions();
  const { id } = sessions.open(path);
  assert.throws(() => sessions.save("unknown", original), /다시 열어 주세요/);
  assert.throws(() => sessions.save(id, "<svg/>"), /SVG 파일의 형식/);
  assert.equal(readFileSync(path, "utf8"), original);
  assert.deepEqual(readdirSync(dir), ["제어.excalidraw.svg"]);
});
