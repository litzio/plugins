// 화면의 계산서 초안. 블록 목록을 고치지 않고 새 초안을 돌려준다.
// 계산식 블록은 줄마다 한 줄(행)로 보인다. 행의 key는 블록이나 계산식 줄의 id다.

let sequence = 0;
const nextId = () => `r${(sequence += 1)}`;

function splitCode(code) {
  const lines = code.split('\n');
  let tail = '';
  while (lines.length > 1 && !lines.at(-1).trim()) tail = `\n${lines.pop()}${tail}`;
  return { lines: lines.map((text) => ({ id: nextId(), text })), tail };
}

// 처리 코드가 읽은 블록(document-model의 readBlocks 꼴)으로 초안을 만든다.
export function createDraft({ title = '', blocks = [] } = {}) {
  return {
    title: title ?? '',
    blocks: blocks.map((block) => {
      if (block.kind !== 'calc') return { ...block, id: nextId() };
      const { lines, tail } = splitCode(block.code);
      return { origin: block.origin, kind: 'calc', meta: block.meta ?? null, lines, tail, id: nextId() };
    }),
  };
}

export function emptyCalcBlock(text = '') {
  return { origin: null, kind: 'calc', meta: null, tail: '', id: nextId(), lines: [{ id: nextId(), text }] };
}

export function rows(draft) {
  const list = [];
  for (const block of draft.blocks) {
    if (block.kind === 'calc') {
      block.lines.forEach((line, index) => list.push({
        key: line.id, kind: 'calc', blockId: block.id, text: line.text, first: index === 0, last: index === block.lines.length - 1,
      }));
    } else {
      list.push({ key: block.id, kind: block.kind, blockId: block.id, block });
    }
  }
  return list;
}

function locate(draft, key) {
  for (let blockIndex = 0; blockIndex < draft.blocks.length; blockIndex += 1) {
    const block = draft.blocks[blockIndex];
    if (block.id === key) return { blockIndex, block, lineIndex: -1 };
    if (block.kind === 'calc') {
      const lineIndex = block.lines.findIndex((line) => line.id === key);
      if (lineIndex >= 0) return { blockIndex, block, lineIndex };
    }
  }
  return null;
}

const withBlocks = (draft, blocks) => ({ ...draft, blocks });
const replaceAt = (list, index, ...items) => [...list.slice(0, index), ...items, ...list.slice(index + 1)];
const withLines = (block, lines) => ({ ...block, lines });

export function setTitle(draft, title) {
  return { ...draft, title };
}

export function setText(draft, key, text) {
  const found = locate(draft, key);
  if (!found) return draft;
  const { blockIndex, block, lineIndex } = found;
  if (block.kind === 'calc') {
    if (block.lines[lineIndex].text === text) return draft;
    return withBlocks(draft, replaceAt(draft.blocks, blockIndex, withLines(block, replaceAt(block.lines, lineIndex, { ...block.lines[lineIndex], text }))));
  }
  if (block.kind === 'fixed' || block.text === text) return draft;
  return withBlocks(draft, replaceAt(draft.blocks, blockIndex, { ...block, text }));
}

function headingLevelBefore(blocks, index) {
  for (let at = index; at >= 0; at -= 1) {
    const block = blocks[at];
    if (block?.kind === 'heading' || (block?.kind === 'fixed' && block.type === 'heading')) return block.level;
  }
  return 1;
}

function newBlock(kind, level) {
  if (kind === 'calc') return emptyCalcBlock();
  if (kind === 'heading') return { origin: null, kind: 'heading', level, text: '', id: nextId() };
  return { origin: null, kind: 'paragraph', text: '', id: nextId() };
}

const keyOf = (block) => (block.kind === 'calc' ? block.lines[0].id : block.id);

// key 행 아래에 새 행을 넣는다. key가 null이면 맨 앞이다. 결과: { draft, focus }
export function insertAfter(draft, key, kind) {
  const blocks = draft.blocks;
  const found = key ? locate(draft, key) : null;
  if (key && !found) return { draft, focus: null };
  if (kind === 'calc') {
    if (found?.block.kind === 'calc') {
      const line = { id: nextId(), text: '' };
      const lines = [...found.block.lines.slice(0, found.lineIndex + 1), line, ...found.block.lines.slice(found.lineIndex + 1)];
      return { draft: withBlocks(draft, replaceAt(blocks, found.blockIndex, withLines(found.block, lines))), focus: line.id };
    }
    const at = found ? found.blockIndex + 1 : 0;
    const following = blocks[at];
    if (following?.kind === 'calc') {
      const line = { id: nextId(), text: '' };
      return { draft: withBlocks(draft, replaceAt(blocks, at, withLines(following, [line, ...following.lines]))), focus: line.id };
    }
    const block = newBlock('calc');
    return { draft: withBlocks(draft, [...blocks.slice(0, at), block, ...blocks.slice(at)]), focus: keyOf(block) };
  }
  const block = newBlock(kind, headingLevelBefore(blocks, found ? found.blockIndex : -1));
  if (found?.block.kind === 'calc' && found.lineIndex < found.block.lines.length - 1) {
    // 계산식 블록 가운데에 넣으면 블록을 둘로 나눈다. 뒤쪽은 새 블록이 된다.
    const before = withLines(found.block, found.block.lines.slice(0, found.lineIndex + 1));
    const after = { ...emptyCalcBlock(), lines: found.block.lines.slice(found.lineIndex + 1), tail: found.block.tail };
    const head = { ...before, tail: '' };
    return { draft: withBlocks(draft, replaceAt(blocks, found.blockIndex, head, block, after)), focus: block.id };
  }
  const at = found ? found.blockIndex + 1 : 0;
  return { draft: withBlocks(draft, [...blocks.slice(0, at), block, ...blocks.slice(at)]), focus: block.id };
}

// 행 하나를 지운다. 고정 블록은 지우지 않는다. 결과: { draft, focus }
export function remove(draft, key) {
  const found = locate(draft, key);
  if (!found || found.block.kind === 'fixed') return { draft, focus: key };
  const list = rows(draft);
  const at = list.findIndex((row) => row.key === key);
  const focus = (list[at - 1] ?? list[at + 1])?.key ?? null;
  const { blockIndex, block, lineIndex } = found;
  if (block.kind === 'calc' && block.lines.length > 1) {
    return { draft: withBlocks(draft, replaceAt(draft.blocks, blockIndex, withLines(block, block.lines.filter((_, index) => index !== lineIndex)))), focus };
  }
  return { draft: withBlocks(draft, draft.blocks.filter((_, index) => index !== blockIndex)), focus };
}

// 계산식 한 줄을 blocks[at - 1]과 blocks[at] 사이에 둔다. 맞닿은 쪽이 계산식 블록이면 그 블록에 붙인다.
function placeLine(blocks, at, line) {
  const before = blocks[at - 1];
  if (before?.kind === 'calc') return replaceAt(blocks, at - 1, withLines(before, [...before.lines, line]));
  const after = blocks[at];
  if (after?.kind === 'calc') return replaceAt(blocks, at, withLines(after, [line, ...after.lines]));
  return [...blocks.slice(0, at), { ...emptyCalcBlock(), lines: [line] }, ...blocks.slice(at)];
}

function swap(blocks, a, b) {
  const copy = [...blocks];
  [copy[a], copy[b]] = [copy[b], copy[a]];
  return copy;
}

// 행을 한 칸 위(-1)나 아래(+1)로 옮긴다. 옮길 수 없으면 null.
export function move(draft, key, direction) {
  const found = locate(draft, key);
  if (!found || found.block.kind === 'fixed') return null;
  const { blockIndex, block, lineIndex } = found;
  const blocks = draft.blocks;
  const neighbourIndex = blockIndex + direction;
  const neighbour = blocks[neighbourIndex];
  if (block.kind === 'calc') {
    const target = lineIndex + direction;
    if (target >= 0 && target < block.lines.length) {
      const lines = [...block.lines];
      [lines[lineIndex], lines[target]] = [lines[target], lines[lineIndex]];
      return withBlocks(draft, replaceAt(blocks, blockIndex, withLines(block, lines)));
    }
    if (!neighbour) return null;
    const line = block.lines[lineIndex];
    const rest = block.lines.filter((_, index) => index !== lineIndex);
    if (neighbour.kind === 'calc') {
      // 이웃 계산식 블록의 끝(위로) 또는 처음(아래로)에 붙인다.
      const joined = withLines(neighbour, direction < 0 ? [...neighbour.lines, line] : [line, ...neighbour.lines]);
      const next = replaceAt(blocks, neighbourIndex, joined);
      return withBlocks(draft, rest.length ? replaceAt(next, blockIndex, withLines(block, rest)) : next.filter((_, index) => index !== blockIndex));
    }
    const beyond = blocks[neighbourIndex + direction];
    // 마지막 한 줄이면 블록째 옮긴다. 메타(title 등)가 있는 블록은 이웃에 합치지 않는다.
    if (!rest.length && (beyond?.kind !== 'calc' || block.meta)) return withBlocks(draft, swap(blocks, blockIndex, neighbourIndex));
    // 줄이 빠진 블록을 먼저 정리한 뒤 이웃 너머에 둔다.
    const shrunk = rest.length ? replaceAt(blocks, blockIndex, withLines(block, rest)) : blocks.filter((_, index) => index !== blockIndex);
    const neighbourAt = shrunk.indexOf(neighbour);
    return withBlocks(draft, placeLine(shrunk, direction < 0 ? neighbourAt : neighbourAt + 1, line));
  }
  if (!neighbour) return null;
  if (neighbour.kind === 'calc' && neighbour.lines.length > 1) {
    // 여러 줄 계산식 블록을 지날 때는 한 줄씩 지난다.
    const passing = direction < 0 ? neighbour.lines.at(-1) : neighbour.lines[0];
    const remaining = direction < 0 ? neighbour.lines.slice(0, -1) : neighbour.lines.slice(1);
    const next = replaceAt(blocks, neighbourIndex, withLines(neighbour, remaining));
    return withBlocks(draft, placeLine(next, direction < 0 ? blockIndex + 1 : blockIndex, passing));
  }
  return withBlocks(draft, swap(blocks, blockIndex, neighbourIndex));
}

export function canMove(draft, key, direction) {
  return move(draft, key, direction) !== null;
}

// 처리 코드에 보낼 블록 목록(planSave의 draft)
export function saveBlocks(draft) {
  return draft.blocks.map((block) => {
    if (block.kind === 'calc') {
      return { origin: block.origin, kind: 'calc', code: block.lines.map((line) => line.text).join('\n') + block.tail, ...(block.meta ? { meta: block.meta } : {}) };
    }
    if (block.kind === 'fixed') return { origin: block.origin, kind: 'fixed' };
    if (block.kind === 'heading') return { origin: block.origin, kind: 'heading', level: block.level, text: block.text };
    return { origin: block.origin, kind: 'paragraph', text: block.text };
  });
}

export function snapshot(draft) {
  return JSON.stringify({ title: draft.title, blocks: saveBlocks(draft) });
}

export function calcLines(draft) {
  return rows(draft).filter((row) => row.kind === 'calc');
}
