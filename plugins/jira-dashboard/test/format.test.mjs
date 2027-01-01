import assert from "node:assert/strict";
import test from "node:test";
import { createDateFormatter, formatBytes, localDate, periodRange } from "../format.mjs";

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

test("#231 today is the local calendar day, not the UTC one", () => {
  // 08:30 local time. East of UTC (Korea is +9) this moment is still the previous day in UTC.
  const morning = new Date(2026, 10, 27, 8, 30);
  assert.equal(localDate(morning), "2026-11-27");
  assert.equal(localDate(new Date(2026, 0, 5, 0, 0)), "2026-01-05");
  assert.equal(localDate(new Date(2026, 11, 31, 23, 59)), "2026-12-31");
  if (morning.getTimezoneOffset() <= -510) assert.equal(morning.toISOString().slice(0, 10), "2026-11-26");
  assert.match(localDate(), /^\d{4}-\d{2}-\d{2}$/);
});

test("#231 Last 7, 30 and 90 days end today and include it", () => {
  assert.deepEqual(periodRange("7d", "2026-11-27"), ["2026-11-21", "2026-11-27"]);
  assert.deepEqual(periodRange("30d", "2026-11-27"), ["2026-10-29", "2026-11-27"]);
  assert.deepEqual(periodRange("90d", "2026-11-27"), ["2026-08-30", "2026-11-27"]);
  assert.deepEqual(periodRange("7d", "2027-01-03"), ["2026-12-28", "2027-01-03"]);
  for (const preset of ["all", "1d", "", undefined, null, "toString"]) assert.equal(periodRange(preset, "2026-11-27"), null);
});
