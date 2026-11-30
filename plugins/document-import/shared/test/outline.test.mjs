import test from "node:test";
import assert from "node:assert/strict";
import { extract } from "../../pdf/extract.mjs";
import { convert } from "../../pdf/rules.mjs";
import { headingAt, matchingHeadings, outlineHeadings } from "../outline.mjs";

test("V-08 builds and searches the public LSR headings in reading order", async () => {
  const pdf = new URL("../../pdf/test/fixtures/LSR-1.1-standards.pdf", import.meta.url);
  const { blocks } = convert(await extract(pdf));
  const headings = outlineHeadings(blocks.map((block, index) => ({
    type: block.kind === "heading_unnumbered" ? "heading" : block.kind,
    path: [index + 1], level: block.level, text: block.text,
  })));
  const scope = headings.find(heading => /Exchange and record scope/.test(heading.text));
  assert.ok(scope);
  assert.ok(headings.some(heading => heading.path[0] > scope.path[0] && heading.level > scope.level));
  assert.deepEqual(matchingHeadings(headings, "  EXCHANGE AND RECORD SCOPE  "), [scope]);
  assert.deepEqual(matchingHeadings(headings, "no matching heading"), []);
  assert.equal(headingAt(headings, scope.path), scope);
});

test("V-08 tracks the preceding heading across intervening and nested blocks", () => {
  const heading = (path, level, text) => ({ type: "heading", path, level, text });
  const headings = outlineHeadings([
    heading([20], 4, "End"), heading([2, 1], 2, "Nested"), heading([7], 2, "Part"),
    { type: "paragraph", path: [8], text: "Body" }, heading([3], 1, "Start"), heading([15], 3, " "),
  ]);
  assert.deepEqual(headings.map(h => [h.path[0], h.level]), [[3, 1], [7, 2], [20, 4]]);
  assert.equal(headingAt(headings, null), undefined);
  assert.equal(headingAt(headings, [2]), undefined);
  assert.equal(headingAt(headings, [6]), headings[0]);
  assert.equal(headingAt(headings, [7]), headings[1]);
  assert.equal(headingAt(headings, [19, 1]), headings[1]);
  assert.equal(headingAt(headings, [500]), headings[2]);
});
