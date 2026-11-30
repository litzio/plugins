// Inspect nodes and visible-block reports share the saved document's top-level paths.
export function outlineHeadings(nodes) {
  return nodes.flatMap(({ type, path, level, text }) =>
    type === "heading" && path?.length === 1 && text?.trim()
      ? [{ type, path, level: Math.min(6, Math.max(1, level ?? 1)), text }]
      : [],
  ).sort((a, b) => a.path[0] - b.path[0]);
}

export function matchingHeadings(headings, query) {
  const search = query.trim().toLocaleLowerCase();
  return search ? headings.filter(heading => heading.text.toLocaleLowerCase().includes(search)) : headings;
}

export function headingAt(headings, path) {
  let start = 0, end = headings.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (headings[middle].path[0] <= path?.[0]) start = middle + 1;
    else end = middle;
  }
  return headings[start - 1];
}
