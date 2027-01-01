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

export function createDateFormatter(language, referenceYear = new Date().getUTCFullYear()) {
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
