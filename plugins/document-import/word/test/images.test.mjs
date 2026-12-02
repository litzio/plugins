import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDocx } from "../docx.mjs";
import { convert, textOf, withImages } from "../rules.mjs";
import { startImages, imageResult, disposeImages } from "../images.mjs";
import { editPart } from "./fixtures/zip.mjs";

const bytes = readFileSync(new URL("./fixtures/sample.docx", import.meta.url));
const word = readDocx(bytes);
const options = { limits: { tableRows: 500, tableColumns: 32, tableCells: 8000 } };
const { images } = convert(word, options);

test("H3 cropped pictures become a warning and placeholder without reading the original pixels", async () => {
  const parsed = readDocx(editPart(bytes, "word/document.xml", xml =>
    xml.replace('<a:blip r:embed="rIdPng"/>', '$&<a:srcRect l="50000"/>')
      .replace('<a:blip r:embed="rIdEmf"/>', '$&<a:srcRect l="0" t="0%"/>')));
  const converted = convert(parsed, options);
  const requested = [];
  const job = startImages(converted.images, part => {
    requested.push(part);
    return parsed.media(part);
  }, { platform: "linux" });
  await job.promise;
  const [cropped, uncropped] = converted.images;
  assert.deepEqual(requested, [uncropped.part]);
  const outcome = imageResult(job, cropped.key);
  assert.match(outcome.error, /자른 그림/);
  assert.equal(outcome.png, undefined);
  assert.match(imageResult(job, uncropped.key).error, /Windows/);
  const saved = withImages(converted, new Map([[cropped.key, outcome.error]]));
  assert.equal(textOf(saved.blocks[cropped.block].content), "[그림을 옮기지 못함] Figure 1 PNG 그림");
  assert.ok(saved.warnings.some(w => w.kind === "image-failed" && w.block === cropped.block && w.detail === outcome.error));
});

test("H3 a hidden picture run is excluded and an explicit visible run stays", () => {
  const parsed = readDocx(editPart(bytes, "word/document.xml", xml => {
    let picture = 0;
    return xml.replaceAll("<w:r><w:drawing>", prefix => {
      const vanish = picture++ === 0 ? "<w:vanish/>" : '<w:vanish w:val="0"/>';
      return prefix.replace("<w:drawing>", "<w:rPr>" + vanish + "</w:rPr><w:drawing>");
    });
  }));
  const converted = convert(parsed, options);
  assert.deepEqual(converted.images.map(image => image.part), [images[1].part]);
  assert.ok(converted.warnings.some(w => /숨긴 내용/.test(w.detail)));
});

test("H3 a hidden drawing object never requests its PNG and the next picture stays", async () => {
  for (const container of ["inline", "anchor"]) {
    const parsed = readDocx(editPart(bytes, "word/document.xml", xml =>
      xml.replace(/<wp:inline>.*?<\/wp:inline>/s, drawing => drawing
        .replaceAll("wp:inline", "wp:" + container)
        .replace('<wp:docPr id="1"', '<wp:docPr hidden="1" id="1"'))));
    const converted = convert(parsed, options);
    const requested = [];
    const job = startImages(converted.images, part => {
      requested.push(part);
      return parsed.media(part);
    }, { platform: "linux" });
    await job.promise;
    assert.deepEqual(requested, [images[1].part], container);
    assert.deepEqual(converted.images.map(image => image.part), [images[1].part]);
  }
});

test("H3 cropped VML pictures use the existing warning and placeholder without requesting the PNG", async () => {
  for (const side of ["left", "top", "right", "bottom"]) {
    const parsed = readDocx(editPart(bytes, "word/document.xml", xml =>
      xml.replace(/<w:drawing>.*?<\/w:drawing>/s,
        `<w:pict><v:shape style="width:40pt;height:20pt"><v:imagedata r:id="rIdPng" crop${side}="32768f"/></v:shape></w:pict>`)));
    const converted = convert(parsed, options);
    const requested = [];
    const job = startImages(converted.images, part => {
      requested.push(part);
      return parsed.media(part);
    }, { platform: "linux" });
    await job.promise;
    assert.deepEqual(requested, [images[1].part], side);
    const [cropped] = converted.images;
    const outcome = imageResult(job, cropped.key);
    assert.match(outcome.error, /자른 그림/);
    assert.equal(outcome.png, undefined);
    const saved = withImages(converted, new Map([[cropped.key, outcome.error]]));
    assert.equal(textOf(saved.blocks[cropped.block].content), "[그림을 옮기지 못함] Figure 1 PNG 그림");
    assert.ok(saved.warnings.some(w => w.kind === "image-failed" && w.block === cropped.block && w.detail === outcome.error));
  }
});

test("PNG pictures are used as they are; EMF waits for Windows", async () => {
  const job = startImages(images, word.media, { platform: "linux" });
  await job.promise;
  assert.equal(imageResult(job, "figure-001").png.subarray(1, 4).toString(), "PNG");
  assert.match(imageResult(job, "figure-002").error, /Windows/);
});

// Needs Windows PowerShell and GDI+; not run elsewhere.
test("EMF becomes a PNG twice its size (Windows only)", { skip: process.platform !== "win32" }, async () => {
  const job = startImages(images, word.media);
  await job.promise;
  const png = imageResult(job, "figure-002").png;
  assert.ok(png, imageResult(job, "figure-002").error);
  // The 200×100 picture's frame is inclusive, so GDI+ may count one more pixel.
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.ok(Math.abs(w - 400) <= 4 && Math.abs(h - 200) <= 4, w + "×" + h);
  assert.equal(job.done, 2);
  await disposeImages(job);
});
