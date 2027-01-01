import { languageFor } from "./messages.mjs";

export function formatBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb.toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// The calendar day where the person is. toISOString() is UTC and is a day behind until 09:00 in Korea.
export function localDate(now = new Date()) {
  const pad = value => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const shiftDate = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

// Relative created periods. Each one ends today and includes it.
export const periodDays = { "7d": 7, "30d": 30, "90d": 90 };
export function periodRange(preset, today) {
  return Object.hasOwn(periodDays, preset) ? [shiftDate(today, 1 - periodDays[preset]), today] : null;
}

export function createDateFormatter(language, referenceYear = new Date().getFullYear()) {
  const locale = languageFor(language);
  const sameYear = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const otherYear = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: locale === "ko" ? "numeric" : "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return iso => {
    if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—";
    const day = iso.slice(0, 10);
    const parsed = Date.parse(day + "T00:00:00Z");
    if (!Number.isFinite(parsed)) return "—";
    const year = Number(day.slice(0, 4));
    return (year === referenceYear ? sameYear : otherYear).format(new Date(parsed));
  };
}
