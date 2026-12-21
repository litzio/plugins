// 리치오 문서의 최상위 블록과 계산서 줄 사이의 변환, 그리고 저장 계획.
// 처리 코드와 화면이 함께 쓰며 SDK에 기대지 않는다(처리 코드가 계획을 SDK 연산으로 옮긴다).
//
// 계산서가 고치는 블록: 글자만 있는 제목·문단, 언어가 calc인 코드 블록(계산식), 언어가 calc-table인 코드 블록(계산 표).
// 그 밖의 블록(표·그림·수식·목록·서식 있는 문단·이름표가 붙은 제목 등)은 'fixed'로 두고
// 자리와 내용을 그대로 지킨다.

import { TABLE_LANGUAGE } from './calc/table.mjs';

export const CALC_LANGUAGE = 'calc';
export { TABLE_LANGUAGE };

export class PlanError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const SUMMARY_LENGTH = 200;
const CODE_KINDS = ['calc', 'table'];
const DERIVED_FIELDS = new Set(['section', 'numbers', 'captionNumberText', 'referenceText', 'displayNumber']);

const isPlainHeading = (content) => content.every((item) => item.kind === 'text');
const isPlainParagraph = (content) => content.every((item) => item.kind === 'text' || item.kind === 'break');

function inlineText(content) {
  return (content ?? []).map((item) => {
    if (item.kind === 'text') return item.text;
    if (item.kind === 'break') return ' ';
    if (item.kind === 'footnote') return `[${item.label}]`;
    if (item.children) return inlineText(item.children);
    return item.text ?? item.value ?? item.latex ?? item.label ?? '';
  }).join('');
}

// 문단의 줄바꿈: 강제 줄바꿈은 화면에서 줄바꿈, 원문의 일반 줄바꿈은 보이는 대로 띄어쓰기다.
export function paragraphText(content) {
  return content.map((item) => (item.kind === 'break' ? '\n' : item.text.replace(/\r?\n/gu, ' '))).join('');
}

export function normalizeParagraph(text) {
  return text.replace(/\r\n?/gu, '\n').split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
}

export function paragraphContent(text) {
  return normalizeParagraph(text).split('\n').flatMap((line, index) => (
    index ? [{ kind: 'break' }, { kind: 'text', text: line }] : [{ kind: 'text', text: line }]
  ));
}

export function normalizeHeading(text) {
  return text.replace(/\s+/gu, ' ').trim();
}

// 계산식 블록의 끝 빈 줄은 저장할 때 뺀다. 줄 끝 \r은 지운다.
export function normalizeCode(code) {
  const lines = code.replace(/\r/gu, '').split('\n');
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.join('\n');
}

function clip(text) {
  const single = String(text ?? '').replace(/\s+/gu, ' ').trim();
  return single.length > SUMMARY_LENGTH ? `${single.slice(0, SUMMARY_LENGTH - 1)}…` : single;
}

function describeFixed(node, nodes) {
  const index = node.path[0];
  const children = nodes.filter((other) => other !== node && other.path[0] === index);
  switch (node.type) {
    case 'heading':
      return { type: 'heading', level: node.level, label: '제목', text: clip(inlineText(node.content)) };
    case 'paragraph':
      return { type: 'paragraph', label: '서식 있는 문단', text: clip(inlineText(node.content)) };
    case 'target':
      return { type: 'target', label: '이름표', text: clip(node.label) };
    case 'table': {
      const cells = children.filter((child) => child.type === 'cell');
      const rows = new Set(cells.map((cell) => cell.path[1])).size;
      const columns = new Set(cells.map((cell) => cell.path[2])).size;
      const caption = inlineText(node.caption);
      return { type: 'table', label: '표', text: clip([`${rows}행 ${columns}열`, caption].filter(Boolean).join(' · ')) };
    }
    case 'figure': {
      const caption = children.find((child) => child.type === 'caption');
      return { type: 'figure', label: '그림', text: clip(caption?.text || node.imageAlt || node.imageUrl || '') };
    }
    case 'equation':
      return { type: 'equation', label: '수식', text: clip(node.latex) };
    case 'list':
      return { type: 'list', label: node.checklist ? '체크리스트' : '목록', text: clip(`${node.items?.length ?? 0}항목 · ${inlineText(node.items?.[0]?.content)}`) };
    case 'code':
      return { type: 'code', label: node.language ? `코드 · ${node.language}` : '코드', text: clip(String(node.code ?? '').split('\n')[0]) };
    case 'quote':
      return { type: 'quote', label: '인용', text: clip(inlineText(node.content)) };
    case 'admonition':
      return { type: 'admonition', label: '알림 상자', text: clip(inlineText(node.content)) };
    case 'divider':
      return { type: 'divider', label: '구분선', text: '' };
    case 'htmlComment':
      return { type: 'htmlComment', label: '숨은 주석', text: clip(String(node.source ?? '').replace(/^<!--|-->$/gu, '')) };
    default:
      return { type: String(node.type), label: '문서 블록', text: clip(node.text ?? '') };
  }
}

// machineNodes 출력에서 본문의 최상위 블록을 계산서 블록으로 읽는다.
// 결과: [{ origin, kind: 'heading' | 'paragraph' | 'calc' | 'fixed', ... }]
// 캡션 없는 그림은 보조 caption 노드가 그림과 같은 최상위 path를 쓴다. path마다 첫 노드만 블록으로 읽고
// 보조 노드는 그 블록의 설명과 fixedSignature에만 들어간다.
export function readBlocks(nodes, bodyEnd) {
  const seen = new Set();
  const top = nodes.filter((node) => {
    if (node.path.length !== 1 || node.path[0] >= bodyEnd || seen.has(node.path[0])) return false;
    seen.add(node.path[0]);
    return true;
  });
  return top.map((node, at) => {
    const origin = node.path[0];
    if (node.type === 'heading' && isPlainHeading(node.content) && top[at - 1]?.type !== 'target') {
      return { origin, kind: 'heading', level: node.level, text: node.content.map((item) => item.text).join('') };
    }
    if (node.type === 'paragraph' && isPlainParagraph(node.content)) {
      return { origin, kind: 'paragraph', text: paragraphText(node.content) };
    }
    if (node.type === 'code' && (node.language === CALC_LANGUAGE || node.language === TABLE_LANGUAGE)) {
      return { origin, kind: node.language === CALC_LANGUAGE ? 'calc' : 'table', code: node.code, ...(node.meta ? { meta: node.meta } : {}) };
    }
    return { origin, kind: 'fixed', ...describeFixed(node, nodes) };
  });
}

// 고치지 않는 블록이 그대로인지 비교할 때 쓰는 모양. 번호처럼 위치에 따라 바뀌는 값은 뺀다.
export function fixedSignature(nodes, index) {
  return JSON.stringify(nodes.filter((node) => node.path[0] === index).map((node) => {
    const copy = { ...node, path: node.path.slice(1) };
    for (const field of DERIVED_FIELDS) delete copy[field];
    return copy;
  }));
}

const invalid = (message = '계산서와 문서의 블록이 맞지 않아 저장하지 않았습니다. 문서를 다시 읽은 뒤 고치세요.') => new PlanError('invalid_draft', message);

// 화면이 보낸 블록 하나를 저장할 꼴로 맞춘다. 원래와 같으면 원래 글자를 그대로 둔다.
// 비어 있으면 저장할 때 빼되, 문서에 원래 있던 블록을 고치지 않았으면(빈 calc 블록과 그 메타 포함) 그대로 둔다.
// 문서 자리(origin)가 없는데 메타가 있는 빈 calc 블록은 지운 뒤 되돌린 블록이므로 메타와 함께 다시 넣는다.
function normalizeBlock(block, original) {
  if (block.kind === 'fixed' || block.kind === 'figure') return block;
  if (block.kind === 'calc' || block.kind === 'table') {
    const unchanged = Boolean(original) && original.code === block.code;
    const restored = !hasOrigin(block) && Boolean(block.meta);
    const code = unchanged ? block.code : normalizeCode(block.code);
    return { ...block, code, empty: !unchanged && !restored && !code.trim() };
  }
  const unchanged = Boolean(original) && original.text === block.text;
  const text = unchanged ? block.text : block.kind === 'heading' ? normalizeHeading(block.text) : normalizeParagraph(block.text);
  return { ...block, text, empty: !unchanged && !text.trim() };
}

function validate(original, draft) {
  const byOrigin = new Map(original.map((block) => [block.origin, block]));
  const seen = new Set();
  for (const block of draft) {
    if (!block || !CODE_KINDS.concat(['heading', 'paragraph', 'fixed', 'figure']).includes(block.kind)) throw invalid();
    const hasOrigin = block.origin !== null && block.origin !== undefined;
    // 가져온 그림은 새 문서를 만들 때만 넣는다(있는 문서에는 그림을 넣는 공개 블록 연산을 쓰지 않는다).
    if (block.kind === 'figure' && (hasOrigin || !isImage(block.image))) throw invalid();
    if (hasOrigin) {
      const source = byOrigin.get(block.origin);
      if (!source || seen.has(block.origin) || source.kind !== block.kind) throw invalid();
      seen.add(block.origin);
    } else if (block.kind === 'fixed') {
      throw invalid();
    }
    if (block.kind === 'heading' && !(Number.isInteger(block.level) && block.level >= 1 && block.level <= 6)) throw invalid();
    if (CODE_KINDS.includes(block.kind) && typeof block.code !== 'string') throw invalid();
    if ((block.kind === 'heading' || block.kind === 'paragraph') && typeof block.text !== 'string') throw invalid();
    if (CODE_KINDS.includes(block.kind) && block.meta !== undefined && block.meta !== null && typeof block.meta !== 'string') throw invalid();
  }
  const fixedInDraft = draft.filter((block) => block.kind === 'fixed').map((block) => block.origin);
  const fixedInDocument = original.filter((block) => block.kind === 'fixed').map((block) => block.origin);
  if (fixedInDraft.join(',') !== fixedInDocument.join(',')) {
    throw invalid('이 화면에서 고치지 않는 블록의 순서나 개수가 바뀌어 저장하지 않았습니다. 문서를 다시 읽은 뒤 고치세요.');
  }
}

// 가장 긴 증가 부분열의 위치들
function increasing(values) {
  const tails = [];
  const previous = new Array(values.length).fill(-1);
  values.forEach((value, at) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < value) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[at] = tails[low - 1];
    tails[low] = at;
  });
  const result = [];
  for (let at = tails.at(-1) ?? -1; at >= 0; at = previous[at]) result.unshift(at);
  return result;
}

// 제자리에 남는 블록: 고정 블록 전부와, 고정 블록 사이에서 원래 순서를 가장 많이 지키는 블록들
function keptInPlace(draft) {
  const kept = new Set();
  let low = 0;
  let segment = [];
  const close = (high) => {
    const candidates = segment.filter((at) => draft[at].origin > low && draft[at].origin < high);
    for (const pick of increasing(candidates.map((at) => draft[at].origin))) kept.add(candidates[pick]);
    segment = [];
  };
  draft.forEach((block, at) => {
    if (block.kind === 'fixed') {
      close(block.origin);
      kept.add(at);
      low = block.origin;
    } else if (block.origin !== null && block.origin !== undefined) {
      segment.push(at);
    }
  });
  close(Infinity);
  return kept;
}

const isImage = (image) => Boolean(image) && typeof image.key === 'string' && image.key && typeof image.mime === 'string' && typeof image.base64 === 'string';

function insertOperation(block, index) {
  if (block.kind === 'figure') return { op: 'insert-figure', index };
  if (block.kind === 'heading') return { op: 'insert-heading', index, level: block.level, text: block.text };
  if (block.kind === 'paragraph') return { op: 'insert-paragraph', index, text: block.text };
  return { op: 'insert-code', index, code: block.code, language: block.kind === 'table' ? TABLE_LANGUAGE : CALC_LANGUAGE, ...(block.meta ? { meta: block.meta } : {}) };
}

// 저장 계획. original은 지금 문서의 readBlocks 결과, draft는 화면의 블록 목록이다.
// 결과: { operations, expected } — operations는 차례대로 적용할 연산, expected는 저장 뒤 블록이다.
export function planSave({ original, originalTitle = null, draft, title = null }) {
  if (!Array.isArray(draft)) throw invalid();
  validate(original, draft);
  const byOrigin = new Map(original.map((block) => [block.origin, block]));
  const normalized = draft.map((block) => normalizeBlock(block, block.origin !== null && block.origin !== undefined ? byOrigin.get(block.origin) : null));
  const blocks = normalized.filter((block) => !block.empty).map(({ empty, ...block }) => block);
  const kept = keptInPlace(blocks);
  const keptOrigins = new Set([...kept].map((at) => blocks[at].origin));

  const operations = [];
  for (const block of [...original].reverse()) {
    if (!keptOrigins.has(block.origin)) operations.push({ op: 'remove', index: block.origin });
  }
  original.filter((block) => keptOrigins.has(block.origin)).forEach((source, position) => {
    const index = 1 + position;
    const target = blocks.find((block) => block.origin === source.origin);
    if (source.kind === 'heading' && target.text !== source.text) operations.push({ op: 'update-heading', index, text: target.text });
    if (source.kind === 'paragraph' && target.text !== source.text) operations.push({ op: 'update-paragraph', index, text: target.text });
    if (CODE_KINDS.includes(source.kind) && target.code !== source.code) operations.push({ op: 'update-code', index, code: target.code });
  });
  blocks.forEach((block, position) => {
    if (!kept.has(position)) operations.push(insertOperation(block, 1 + position));
  });

  // 제목을 보내지 않거나 원래 글자 그대로면 그대로 둔다(연속 공백 포함). 빈 글자를 보내면 제목을 뺀다.
  let nextTitle = originalTitle || null;
  if (typeof title === 'string' && title !== (originalTitle ?? '')) {
    nextTitle = normalizeHeading(title) || null;
    if (nextTitle !== (originalTitle || null)) operations.push({ op: 'title', title: nextTitle });
  }

  const expected = blocks.map((block) => (block.kind === 'fixed' ? { kind: 'fixed', origin: block.origin } : block));
  return { operations, expected, title: nextTitle };
}

// 저장 뒤 다시 읽은 블록이 계획과 같은지 확인한다. 다르면 사람이 읽을 이유를 돌려준다.
export function checkSaved({ expected, title, saved, savedTitle, fixedBefore, fixedAfter }) {
  if ((savedTitle || null) !== (title || null)) return '문서 제목이 계획과 다르게 저장됩니다.';
  if (saved.length !== expected.length) return '저장 뒤 블록 수가 계획과 다릅니다.';
  for (let at = 0; at < expected.length; at += 1) {
    const want = expected[at];
    const got = saved[at];
    if (want.kind !== got.kind) return `${at + 1}번째 블록의 종류가 계획과 다릅니다.`;
    if (want.kind === 'fixed' && fixedBefore(want.origin) !== fixedAfter(got.origin)) return `${at + 1}번째 블록(${got.label})의 내용이 바뀝니다.`;
    if (want.kind === 'heading' && (want.text !== got.text || want.level !== got.level)) return `${at + 1}번째 제목이 계획과 다르게 저장됩니다.`;
    if (want.kind === 'paragraph' && want.text !== got.text) return `${at + 1}번째 설명이 계획과 다르게 저장됩니다.`;
    if (CODE_KINDS.includes(want.kind) && (want.code !== got.code || (want.meta ?? null) !== (got.meta ?? null))) {
      return `${at + 1}번째 ${want.kind === 'table' ? '계산 표' : '계산식 블록'}가 계획과 다르게 저장됩니다.`;
    }
  }
  return null;
}

// 저장할 때 견줄 내용. 화면이 저장 안 된 변경이 있는지 볼 때 쓴다(끝 빈 줄·새 빈 행·앞뒤 공백은 변경이 아니다).
// 문서에 있던 블록(origin이 있는 블록)은 비어도 남겨 두어, 지우거나 비운 것을 변경으로 센다.
export function savedContent({ title = '', blocks }) {
  const kept = blocks.map((block) => normalizeBlock(block, null)).filter((block) => !block.empty || hasOrigin(block)).map((block) => {
    if (block.kind === 'fixed') return ['fixed', block.origin];
    if (block.kind === 'figure') return ['figure', block.image.key, block.image.base64.length];
    if (CODE_KINDS.includes(block.kind)) return [block.kind, block.code, block.meta ?? null];
    if (block.kind === 'heading') return ['heading', block.level, block.text];
    return ['paragraph', block.text];
  });
  return JSON.stringify([normalizeHeading(title ?? ''), kept]);
}

// 저장할 때 남는 블록인지. original은 같은 origin의 문서 블록이다(없으면 새 블록).
export function keptOnSave(block, original = null) {
  return !normalizeBlock(block, original).empty;
}

const hasOrigin = (block) => block.origin !== null && block.origin !== undefined;

// 새 문서의 공식 작성 입력
export function authoringFor({ title, blocks }) {
  const plan = planSave({ original: [], draft: blocks.filter((block) => block.kind !== 'fixed').map((block) => ({ ...block, origin: null })), title });
  const input = plan.expected.map((block) => {
    if (block.kind === 'heading') return { kind: 'heading', level: block.level, text: block.text };
    if (block.kind === 'paragraph') return { kind: 'paragraph', content: paragraphContent(block.text) };
    if (block.kind === 'figure') return { kind: 'figure', imageAsset: block.image.key, imageAlt: block.alt ?? '', caption: [] };
    return { kind: 'code', language: block.kind === 'table' ? TABLE_LANGUAGE : CALC_LANGUAGE, code: block.code };
  });
  return { ...(plan.title ? { title: plan.title } : {}), inputs: [{ key: 'body', blocks: input }] };
}

// 새 문서의 그림 입력({ key, mime, base64 }). 같은 key는 한 번만 보낸다.
export function authoringImages(blocks) {
  const seen = new Map();
  for (const block of blocks) {
    if (block.kind === 'figure' && isImage(block.image) && !seen.has(block.image.key)) {
      seen.set(block.image.key, { key: block.image.key, mime: block.image.mime, base64: block.image.base64 });
    }
  }
  return [...seen.values()];
}
