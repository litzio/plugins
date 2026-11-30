export const startingPage = block => block?.boxes?.[0]?.page;
export const checkPage = (check, blocks) => startingPage(blocks.get(check.blockId));
export const checkKey = (check, blocks) => JSON.stringify([check.flowId, checkPage(check, blocks), check.reason]);

export const remainingChecks = (checks, blocks, pages, cleared) =>
  checks.filter(check => !pages.has(checkPage(check, blocks)) && !cleared.has(checkKey(check, blocks)));

export function reviewTargets(mode, blocks, checks, total, reviewed) {
  if (mode === "checks") return checks;
  if (mode === "pages") return Array.from({ length: total }, (_, page) => page).filter(page => !reviewed.has(page));
  return blocks.filter(block => startingPage(block) !== undefined && (mode === "tables"
    ? block.kind === "table"
    : block.kind === "figure" || block.formula || block.documentKind === "equation"));
}

export function reviewStep(targets, current, direction, page, pageOf) {
  if (!targets.length) return -1;
  if (current >= 0) return (current + direction + targets.length) % targets.length;
  const found = direction > 0 ? targets.findIndex(item => pageOf(item) >= page)
    : targets.findLastIndex(item => pageOf(item) <= page);
  return found >= 0 ? found : direction > 0 ? 0 : targets.length - 1;
}

export function reviewThrough(reviewed, lastPage) {
  return [...new Set([...reviewed, ...Array.from({ length: lastPage + 1 }, (_, page) => page)])];
}

export function reviewReleaseNotice(pages = []) {
  if (!pages.length) return "";
  const ranges = [];
  for (const index of pages) {
    const page = index + 1;
    const last = ranges.at(-1);
    if (last?.end === page - 1) last.end = page;
    else ranges.push({ start: page, end: page });
  }
  const shown = ranges.slice(0, 3).map(({ start, end }) => start === end ? String(start) : `${start}–${end}`).join(", ");
  const extra = ranges.slice(3).reduce((count, { start, end }) => count + end - start + 1, 0);
  return `${shown}쪽${extra ? ` 외 ${extra}쪽` : ""}을 고쳐 검수 표시를 풀었습니다.`;
}
