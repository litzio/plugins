import assert from "node:assert/strict";
import test from "node:test";
import { languageFor, messages, translator } from "../messages.mjs";

test("English and Korean have the same messages and placeholders", () => {
  assert.deepEqual(Object.keys(messages.ko).sort(), Object.keys(messages.en).sort());
  for (const [key, english] of Object.entries(messages.en)) {
    const placeholders = value => [...value.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
    assert.deepEqual(placeholders(messages.ko[key]), placeholders(english), key);
  }
  assert.equal(translator("ko")("Connected as {0}", "Demo User"), "연결됨 · Demo User");
});

test("Missing or unknown screen language falls back to English", () => {
  for (const language of [undefined, null, "", "fr", "ko-KR", "toString"]) {
    assert.equal(languageFor(language), "en");
    assert.equal(translator(language)("Saved views"), "Saved views");
  }
});
