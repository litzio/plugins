import { footnoteCalls, headingClause, referenceTexts, visibleText } from './text.mjs';

// 규범 표현 목록. 이 목록은 여기 한 곳에만 둔다.
// 합성 사양 1.2절의 표(shall·해야 한다·하여야 한다, should·바람직하다, may·할 수 있다)와 정답표(must, 않아야 한다 등)에서 정했다.
export const NORMATIVE_EXPRESSIONS = Object.freeze([
  { name: 'shall, must, should, may', pattern: String.raw`\b(?:shall|must|should|may)\b` },
  { name: '~야 한다(해야 한다, 하여야 한다, 않아야 한다, …여야 한다, …야 하며)', pattern: String.raw`야\s*(?:한다|함|하며|하고|합니다)` },
  { name: '~수 있다', pattern: String.raw`\s수\s*있다` },
  { name: '바람직하다', pattern: '바람직하다' },
]);

export const NORMATIVE_EXPRESSION = new RegExp(NORMATIVE_EXPRESSIONS.map((entry) => entry.pattern).join('|'), 'i');

// 문장은 ".", "?", "!" 뒤의 빈칸에서 나눈다. 마침표가 없으면 블록 글자 전체가 한 문장이다.
export function splitSentences(text) {
  return text.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.length > 0);
}

// 원문 문서의 블록을 문서 순서로 { location, clause, path, text }로 낸다. 제목 글자는 내지 않는다.
export function sourceBlocks(nodes) {
  const references = referenceTexts(nodes);
  const text = (content) => visibleText(content, references);
  const blocks = [];
  const endnotes = [];
  const callers = new Map();
  let clause = null;
  let notes = null;

  const add = (location, path, content) => {
    for (const label of footnoteCalls(content)) if (!callers.has(label)) callers.set(label, clause);
    blocks.push({ location, clause, path, text: text(content) });
  };
  const addItems = (items, path) => {
    for (const item of items ?? []) {
      add('list-item', path, item.content);
      addItems(item.list?.items, path);
    }
  };

  for (const node of nodes) {
    // 표 주석은 그 표의 마지막 칸 뒤에 온다.
    if (notes && node.path[0] !== notes.at) {
      for (const note of notes.content) add('table-note', [notes.at], note);
      notes = null;
    }
    switch (node.type) {
      case 'heading':
        if (node.path.length === 1) clause = headingClause(text(node.content));
        break;
      case 'paragraph': {
        const inTable = node.path.length > 1 && notes;
        add(inTable ? 'table-cell' : 'paragraph', inTable ? node.path.slice(0, 3) : node.path, node.content);
        break;
      }
      case 'list':
        addItems(node.items, node.path);
        break;
      case 'table':
        if (node.caption?.length) add('table-caption', node.path, node.caption);
        notes = { at: node.path[0], content: node.notes ?? [] };
        break;
      case 'cell':
        add('table-cell', node.path, node.content);
        break;
      case 'caption':
        add('figure-caption', node.path, node.content);
        break;
      case 'admonition':
        add('admonition', node.path, node.content);
        break;
      case 'footnote':
        endnotes.push({ at: blocks.length, path: node.path, label: node.label, content: node.content });
        blocks.push(null);
        break;
      default:
        break;
    }
  }
  if (notes) for (const note of notes.content) add('table-note', [notes.at], note);

  // 미주 정의의 조항은 그 미주를 처음 부르는 블록의 조항이다.
  for (const endnote of endnotes) {
    blocks[endnote.at] = { location: 'endnote', clause: callers.get(endnote.label) ?? null, path: endnote.path, text: text(endnote.content) };
  }
  return blocks;
}

// 규범 표현이 든 문장을 문서 순서로 낸다. 규범/정보성은 판단하지 않는다.
export function findCandidates(nodes) {
  return sourceBlocks(nodes).flatMap((block) =>
    splitSentences(block.text)
      .filter((quote) => NORMATIVE_EXPRESSION.test(quote))
      .map((quote) => ({ clause: block.clause, location: block.location, path: block.path, quote })),
  );
}
