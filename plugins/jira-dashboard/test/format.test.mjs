import assert from "node:assert/strict";
import test from "node:test";
import { createDateFormatter, formatBytes } from "../format.mjs";

test("formatBytes converts raw bytes into B, KB, MB, and GB", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(42), "42 B");
  assert.equal(formatBytes(1024), "1.0 KB");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(24_810), "24 KB");
  assert.equal(formatBytes(1_482_912), "1.4 MB");
  assert.equal(formatBytes(2_684_354_560), "2.5 GB");
  assert.equal(formatBytes(-1), "");
  assert.equal(formatBytes(null), "");
});

test("createDateFormatter includes year only when year differs from referenceYear", () => {
  const ko = createDateFormatter("ko", 2026);
  assert.equal(ko("2026-11-26"), "11월 26일");
  assert.equal(ko("2027-01-12"), "2027. 1. 12.");
  assert.equal(ko("2025-12-18"), "2025. 12. 18.");
  assert.equal(ko(""), "—");
  assert.equal(ko("invalid"), "—");

  const en = createDateFormatter("en", 2026);
  assert.equal(en("2026-11-26"), "Nov 26");
  assert.equal(en("2027-01-12"), "Jan 12, 2027");
  assert.equal(en("2025-12-18"), "Dec 18, 2025");
});
