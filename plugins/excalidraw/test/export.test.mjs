import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { openDrawing, saveDrawing } from "../drawing.mjs";
import { drawingExportOptions, sceneKey } from "../export-drawing.mjs";
import { extractScene } from "../scene.mjs";

const { window } = new JSDOM("", { url: "https://example.test/" });
globalThis.require = createRequire(import.meta.url);
window.HTMLCanvasElement.prototype.getContext = () => ({ filter: "none" });
for (const key of ["window", "document", "navigator", "getComputedStyle", "devicePixelRatio", "Element"]) {
  Object.defineProperty(globalThis, key, { value: window[key], configurable: true });
}
const { exportToSvg, restore } = await import("../editor.bundle.js");

const rectangle = {
  id: "shape", index: "a0", type: "rectangle", x: 20, y: 20, width: 120, height: 80,
  angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid",
  strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null,
  roundness: null, seed: 42, version: 1, versionNonce: 1, isDeleted: false, boundElements: null,
  updated: 1, link: null, locked: false,
};

function sample(appState, fill) {
  const payload = Buffer.from(JSON.stringify({ type: "excalidraw", version: 2, elements: [rectangle], appState })).toString("base64");
  const background = fill ? `<rect x="0" y="0" width="140" height="100" fill="${fill}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 100" width="280" height="200">
    <metadata><!-- payload-type:application/vnd.excalidraw+json --><!-- payload-start -->${payload}<!-- payload-end --></metadata>
    <defs/>${background}<g><path d="M10 10h120v80h-120z"/></g></svg>`;
}

for (const { name, appState, fill, grid } of [
  { name: "transparent SVG", appState: { viewBackgroundColor: "#ffffff" }, fill: null, grid: [false, 20, 5] },
  { name: "colored SVG", appState: {}, fill: "#efb15f", grid: [false, 20, 5] },
  { name: "SVG with a 32/4 grid", appState: { exportBackground: true, viewBackgroundColor: "#d9eafd", gridModeEnabled: true, gridSize: 32, gridStep: 4 }, fill: "#d9eafd", grid: [true, 32, 4] },
]) {
  test(`${name} retains its background and grid through the screen's export options`, async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "excalidraw-export-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, "sample.excalidraw.svg");
    writeFileSync(path, sample(appState, fill));
    const opened = openDrawing(path);
    const input = restore(opened.scene, null, null);
    const editor = {
      getAppState: () => input.appState,
      getSceneElements: () => input.elements,
      getFiles: () => input.files,
    };
    const output = await exportToSvg(drawingExportOptions(editor));
    // JSDOM's XMLSerializer can duplicate the explicit xmlns attribute on the SVG.
    saveDrawing(opened, output.outerHTML);
    const svg = new window.DOMParser().parseFromString(readFileSync(path, "utf8"), "image/svg+xml").documentElement;
    assert.deepEqual([...svg.children].filter(el => el.localName === "rect").map(el => el.getAttribute("fill")), fill ? [fill] : []);
    const saved = openDrawing(path).scene.appState;
    assert.equal(saved.exportBackground, Boolean(fill));
    assert.deepEqual([saved.gridModeEnabled, saved.gridSize, saved.gridStep], grid);
  });
}

test("changing only the grid changes the save key", () => {
  const state = { viewBackgroundColor: "#ffffff", gridModeEnabled: false, gridSize: 20, gridStep: 5 };
  const editor = { getAppState: () => state, getSceneElements: () => [rectangle] };
  const original = sceneKey(editor);
  for (const [key, value] of [["gridModeEnabled", true], ["gridSize", 32], ["gridStep", 4]]) {
    const previous = state[key];
    state[key] = value;
    assert.notEqual(sceneKey(editor), original, key);
    state[key] = previous;
  }
});

test("explicit scene background settings take precedence over the SVG fallback", () => {
  const appState = { exportBackground: false, viewBackgroundColor: "#123456" };
  assert.deepEqual(
    extractScene(sample(appState, "#efb15f"), { recoverBackground: true }).appState,
    appState,
  );
});
