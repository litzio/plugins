// Following a saved document whose content changed in place (the comparison view's own content
// edits, or a document tab or the assistant editing the same file). Independent of the SDK.

// The kinds of the top-level blocks, the part of a document the source correspondence relies on.
export const structureOf = nodes => nodes.filter(n => n.path.length === 1 && n.type !== 'caption').map(n => n.type);
export const sameStructure = (a, b) => !!a && !!b && a.length === b.length && a.every((t, i) => t === b[i]);

// Read-model fields that follow from a block's place, not from what it holds: a heading's section
// range and the numbers and reference words given by order.
const PLACED = ['section', 'numbers', 'captionNumberText', 'referenceText'];
// One string per top-level block with everything inspect exposes under it (cells, captions, notes).
export function blockSignatures(nodes) {
  const groups = [];
  for (const n of nodes) {
    const i = n.path[0], own = { ...n, path: n.path.slice(1) };
    for (const key of PLACED) delete own[key];
    (groups[i] ||= []).push(own);
  }
  return Array.from(groups, g => JSON.stringify(g || []));
}

const MIN_UNCHANGED = 0.5;
const MAX_LCS_CELLS = 16_000_000;
export const RELINKED_REASON = '밖에서 바뀐 블록입니다. 이어받은 원본 위치를 확인해 주세요.';

// Keep the exact prefix and suffix, then find a longest common subsequence in the middle.
// `at` is the document path, which need not be the ordinal of a block in the sequence.
export function compareBlocks(before, after, maxCells = MAX_LCS_CELLS) {
  const equal = (i, j) => before[i].signature === after[j].signature;
  let start = 0, end = before.length, stop = after.length;
  while (start < end && start < stop && equal(start, start)) start++;
  while (end > start && stop > start && equal(end - 1, stop - 1)) { end--; stop--; }

  const width = stop - start + 1;
  const cells = (end - start + 1) * width;
  if (cells > maxCells) return null;
  const lengths = new Uint32Array(cells);
  const cell = (i, j) => (i - start) * width + j - start;
  for (let i = end - 1; i >= start; i--) {
    for (let j = stop - 1; j >= start; j--) {
      lengths[cell(i, j)] = equal(i, j) ? 1 + lengths[cell(i + 1, j + 1)]
        : Math.max(lengths[cell(i + 1, j)], lengths[cell(i, j + 1)]);
    }
  }
  if (start + lengths[0] + before.length - end < before.length * MIN_UNCHANGED) return null;

  const paths = new Map(), ranges = [];
  let from = start, to = start, shifted = end !== stop && end < before.length;
  const match = (i, j) => paths.set(before[i].at, after[j].at);
  const gap = (i, j) => {
    if (i > from || j > to) ranges.push({ old: before.slice(from, i), next: after.slice(to, j) });
  };
  for (let i = 0; i < start; i++) match(i, i);
  for (let i = start, j = start; i < end && j < stop;) {
    if (equal(i, j)) {
      gap(i, j);
      match(i, j);
      shifted ||= i !== j;
      from = ++i;
      to = ++j;
    } else if (lengths[cell(i + 1, j)] >= lengths[cell(i, j + 1)]) i++;
    else j++;
  }
  gap(end, stop);
  for (let i = end, j = stop; i < before.length; i++, j++) match(i, j);
  return { paths, ranges, structural: shifted || !sameStructure(before.map(b => b.kind), after.map(b => b.kind)) };
}

// Keep identical blocks' source entries intact. For a changed span, distribute whole boxes
// in order. When there are fewer boxes than blocks, adjacent blocks can share a box.
export function relinkSource({ paths, ranges }, blocks, revision) {
  const groups = new Map(), affected = [];
  const mapped = [];
  for (const block of blocks) {
    const at = block.path[0];
    if (paths.has(at)) mapped.push({ ...block, path: [paths.get(at), ...block.path.slice(1)] });
    else {
      if (!groups.has(at)) groups.set(at, []);
      groups.get(at).push(...block.boxes);
    }
  }
  const changed = [];
  for (const { old, next } of ranges) {
    const boxesAt = block => groups.get(block.at) ?? [];
    const boxes = old.flatMap(boxesAt);
    for (const box of boxes) affected.push(box.page);
    const targets = next.filter(block => block.kind !== 'target');
    targets.forEach((block, i) => {
      const start = Math.floor(i * boxes.length / targets.length);
      const end = Math.floor((i + 1) * boxes.length / targets.length);
      changed.push({ ...block, id: `outside:${revision}:${block.at}`, path: [block.at],
        boxes: old.length === targets.length ? boxesAt(old[i]) : boxes.slice(start, Math.max(start + 1, end)) });
    });
  }
  return { mapped, changed, affected };
}

// The blocks a correction made, as a range of the corrected document: everything between the
// unchanged blocks before and after it. delta is how many more blocks the document had before.
// One block of margin on each side covers equal neighbours, which the comparison cannot tell apart.
export function changedRange(before, after) {
  const b = blockSignatures(before), a = blockSignatures(after);
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from++;
  let tail = 0;
  while (tail < a.length - from && tail < b.length - from && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { from: Math.max(0, from - 1), to: Math.min(a.length, a.length - tail + 1), delta: b.length - a.length };
}

// Top-level blocks whose content differs between two snapshots of the same structure.
export function editedBlocks(before, after) {
  const b = blockSignatures(before), a = blockSignatures(after);
  return a.flatMap((s, i) => s === b[i] ? [] : [i]);
}

// Undo history after a content save. Undoing restores the blocks of its range from the time of the
// correction, so a correction whose range holds an edited block would drop that edit: it goes with
// every older one. Newer corrections stay. stack: oldest first, [{range, ...}]; edited: block
// indexes of the current document; known: whether the content before the save was known.
export function keepHistory(stack, edited, known = true) {
  if (!edited.length) return stack;
  if (!known) return [];
  let at = edited;
  for (let i = stack.length - 1; i >= 0; i--) {
    const r = stack[i].range;
    if (!r || at.some(d => d >= r.from && d < r.to)) return stack.slice(i + 1);
    at = at.map(d => d < r.from ? d : d + r.delta);
  }
  return stack;
}

// A save of the comparison view tells the top-level blocks it changed, as the Host accepted them:
// [{path:[i], nodes}] with nodes in the inspect shape (DocumentView onSave, SDK 0.17.0). The index i
// of such a block when it is one of the top-level indexes `tops`, or -1.
function savedBlockAt(block, tops) {
  const i = Array.isArray(block?.path) && block.path.length === 1 ? block.path[0] : -1;
  if (!tops.includes(i) || !Array.isArray(block.nodes)) return -1;
  if (!block.nodes.some(n => n?.path?.length === 1 && n.type !== 'caption')) return -1;
  return block.nodes.every(n => Array.isArray(n?.path) && n.path[0] === i) ? i : -1;
}

// The nodes after such a save: the saved blocks' nodes take the place of their blocks' nodes.
// null when a saved block is not one top-level block of nodes.
export function savedNodes(nodes, blocks) {
  const groups = new Map();
  for (const n of nodes) {
    if (!groups.has(n.path[0])) groups.set(n.path[0], []);
    groups.get(n.path[0]).push(n);
  }
  const tops = [...groups.keys()];
  for (const b of blocks || []) {
    const i = savedBlockAt(b, tops);
    if (i < 0) return null;
    groups.set(i, b.nodes);
  }
  return [...groups.values()].flat();
}

// The top-level kinds (structureOf) after such a save, or null. tops: the top-level index of each kind.
export function savedStructure(structure, tops, blocks) {
  if (!Array.isArray(tops) || tops.length !== structure.length) return null;
  const next = [...structure];
  for (const b of blocks || []) {
    const i = savedBlockAt(b, tops);
    if (i < 0) return null;
    next[tops.indexOf(i)] = b.nodes.find(n => n.path.length === 1 && n.type !== 'caption').type;
  }
  return next;
}
// The top-level index of each kind of structureOf.
export const topsOf = nodes => nodes.filter(n => n.path.length === 1 && n.type !== 'caption').map(n => n.path[0]);
