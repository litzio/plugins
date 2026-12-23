// 글 영역(XAML FlowDocument·Section)을 문단으로 읽는다. 문단·Run·Span·LineBreak·List만 글자로 옮기고
// 그 밖의 개체(그림·UI 개체)는 알린다. WPF 위치(TextPointer 오프셋)를 함께 세어 글 속 수식의 자리를 찾는다.
//
// WPF 위치: 뿌리(Section/FlowDocument)의 내용 시작이 0이다. 요소마다 시작·끝 경계가 1씩이고 글자는 UTF-16 길이만큼이다.
// 예: <Paragraph><Run>속력은 </Run><Run> </Run>…에서 공백 Run 바로 앞은 1 + 1 + 4 + 1 = 7이다.

import { attr, elements } from './xml.mjs';

const BLOCKS = new Set(['Paragraph', 'p', 'BlockUIContainer']);
const CONTAINERS = new Set(['Section', 'FlowDocument', 'List', 'ListItem', 'Table', 'TableRowGroup', 'TableRow', 'TableCell', 'Figure', 'Floater', 'Span', 'Bold', 'Italic', 'Underline', 'Hyperlink']);
const SKIP = new Set(['Resources', 'Section.Resources', 'FlowDocument.Resources', 'Paragraph.Resources']);

function headingLevel(node) {
  const values = Object.values(node.attrs).join(' ');
  const heading = /Heading\s*([1-6])/iu.exec(values);
  if (heading) return Math.min(6, Number(heading[1]));
  if (/\bTitle\b/iu.test(values)) return 1;
  return null;
}

// 결과: { paragraphs: [{ text, level, start, end, segments: [{ from, to, at }] }], objects: [이름…] }
// segments: 글자 조각의 WPF 위치(from~to)와 문단 글자 안의 시작 자리(at)
export function readFlow(root) {
  const paragraphs = [];
  const objects = [];
  let offset = 0;
  let current = null;
  const text = (value) => {
    if (current) {
      current.segments.push({ from: offset, to: offset + value.length, at: current.text.length });
      current.text += value;
    }
    offset += value.length;
  };
  const walk = (node, listDepth) => {
    if (typeof node === 'string') {
      text(node);
      return;
    }
    if (SKIP.has(node.local) || node.local.includes('.')) {
      // 속성 요소(Paragraph.Inlines 등)는 경계 없이 내용만 센다.
      if (node.local.endsWith('.Inlines') || node.local.endsWith('.Blocks')) node.children.forEach((item) => walk(item, listDepth));
      return;
    }
    offset += 1; // 시작 경계
    if (BLOCKS.has(node.local)) {
      const paragraph = { text: listDepth ? '• ' : '', level: headingLevel(node), start: offset, end: null, segments: [] };
      const outer = current;
      current = paragraph;
      if (node.local === 'BlockUIContainer') objects.push('글 안의 개체');
      node.children.forEach((item) => walk(item, listDepth));
      current = outer;
      paragraph.end = offset;
      paragraphs.push(paragraph);
    } else if (node.local === 'Run') {
      const value = attr(node, 'Text');
      if (value !== undefined && !node.children.length) text(value);
      else node.children.forEach((item) => walk(item, listDepth));
    } else if (node.local === 'LineBreak') {
      if (current) current.text += '\n';
    } else if (node.local === 'InlineUIContainer' || node.local === 'Image') {
      objects.push('글 안의 개체');
      node.children.forEach((item) => walk(item, listDepth));
    } else if (CONTAINERS.has(node.local)) {
      node.children.forEach((item) => walk(item, node.local === 'List' ? listDepth + 1 : listDepth));
      if (node.local === 'TableRow' && current === null && paragraphs.length) paragraphs.at(-1).rowEnd = true;
    } else {
      objects.push(node.local);
      node.children.forEach((item) => walk(item, listDepth));
    }
    offset += 1; // 끝 경계
  };
  // 뿌리의 경계는 세지 않는다. 뿌리가 문단이면 그것 하나만 읽는다.
  if (BLOCKS.has(root.local)) walk(root, 0);
  else root.children.forEach((item) => walk(item, 0));
  return { paragraphs, objects };
}

// WPF 위치 position이 문단 글자의 어느 자리인지. 문단 안의 명백한 자리면 { paragraph, at }, 아니면 null
export function locate(flow, position) {
  if (!Number.isInteger(position) || position < 0) return null;
  for (const [index, paragraph] of flow.paragraphs.entries()) {
    if (position < paragraph.start || position > paragraph.end) continue;
    // 글자 조각 안이면 그 글자 자리, 조각 사이 경계면 앞 조각들의 글자 수다.
    let at = paragraph.text.startsWith('• ') ? 2 : 0;
    for (const segment of paragraph.segments) {
      if (position >= segment.to) at = segment.at + (segment.to - segment.from);
      else if (position > segment.from) return { paragraph: index, at: segment.at + (position - segment.from) };
      else break;
    }
    return { paragraph: index, at };
  }
  return null;
}

// 문단 글자에 글 속 수식 표기를 넣는다. inserts: [{ at, text }]
export function insertMentions(text, inserts) {
  let out = text;
  for (const item of [...inserts].sort((a, b) => b.at - a.at)) {
    const before = out.slice(0, item.at);
    const after = out.slice(item.at);
    const left = before && !/\s$/u.test(before) ? ' ' : '';
    const right = after && !/^\s/u.test(after) ? ' ' : '';
    out = `${before}${left}${item.text}${right}${after}`;
  }
  return out;
}

export const flowElements = elements;
