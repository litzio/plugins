import { test } from "node:test";
import assert from "node:assert/strict";
import { supportsSourceEndnotes, supportsFootnoteEdits } from "../endnote-numbering.mjs";

test("the Host must expose both endnote edits before using the SDK path", () => {
  const op = () => {};
  assert.equal(supportsFootnoteEdits({}), false);
  assert.equal(supportsFootnoteEdits({ insertFootnote: op }), false);
  assert.equal(supportsFootnoteEdits({ insertFootnote: op, removeFootnote: op }), true);
});

test("the Host must accept and retain the source numbering field", () => {
  assert.equal(supportsSourceEndnotes({ safeParse: data => ({ success: true, data }) }), true);
  assert.equal(supportsSourceEndnotes({ safeParse: () => ({ success: false }) }), false);
  assert.equal(supportsSourceEndnotes({ safeParse: ({ inputs }) => ({ success: true, data: { inputs } }) }), false);
});
