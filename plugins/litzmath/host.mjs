import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import {
  PluginPublicError, bodyEndIndex, getEditableDocument, insertCodeBlock, insertHeading, insertParagraph, machineNodes, parse,
  removeBlock, serialize, updateCodeBlock, updateDocumentTitle, updateHeadingInlineContent, updateParagraphInlineContent,
} from '@litzio/plugin-sdk';
import { FileChangedError, readDocument, writeDocument } from '@litzio/plugin-sdk/node';
import { CALC_LANGUAGE, PlanError, checkSaved, fixedSignature, paragraphContent, planSave, readBlocks } from './document-model.mjs';
import { ImportError, importMcdx } from './mcdx/import.mjs';

function checkPath(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || !/\.md$/iu.test(path)) {
    throw new PluginPublicError('invalid_path', '리치오 문서(.md)를 골라 여세요.');
  }
}

function load(path) {
  checkPath(path);
  try {
    return readDocument(path);
  } catch {
    throw new PluginPublicError('document_unreadable',
      `${basename(path)}을 리치오 문서로 읽지 못했습니다. 파일이 있는지, 문서 탭에서 열리는지 확인하세요.`);
  }
}

function view(document) {
  const editable = getEditableDocument(document);
  const nodes = machineNodes(editable);
  return { title: editable.title ?? null, nodes, blocks: readBlocks(nodes, bodyEndIndex(document)) };
}

const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const IMAGE_LIMIT = 4 * 1024 * 1024;

// 문서 옆의 그림 파일만 읽는다. 웹 주소, 큰 파일, 읽지 못한 그림은 이름만 보인다.
function imageData(path, url) {
  if (typeof url !== 'string' || !url || /^[a-z][a-z\d+.-]*:|^[\\/]/iu.test(url)) return null;
  try {
    const file = resolve(dirname(path), decodeURIComponent(url.split(/[?#]/u)[0]));
    const type = IMAGE_TYPES[extname(file).toLowerCase()];
    if (!type || statSync(file).size > IMAGE_LIMIT) return null;
    return `data:${type};base64,${readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

// 이 화면에서 고치지 않는 블록을 문서에서 보이는 모습대로 그릴 내용. 저장과 비교에는 쓰지 않는다.
function fixedView(path, nodes, index) {
  const [node, ...rest] = nodes.filter((item) => item.path[0] === index);
  switch (node?.type) {
    case 'paragraph':
    case 'quote':
      return { type: node.type, content: node.content };
    case 'heading':
    case 'divider':
      return { type: node.type };
    case 'equation':
      return { type: 'equation', latex: node.latex };
    case 'code':
      return { type: 'code', code: node.code };
    case 'list':
      return node.checklist ? null : { type: 'list', ordered: node.ordered, start: node.start, items: node.items };
    case 'table': {
      const cells = rest.filter((item) => item.type === 'cell');
      const spans = cells.some((cell) => (cell.colspan ?? cell.colSpan ?? 1) > 1 || (cell.rowspan ?? cell.rowSpan ?? 1) > 1);
      if (spans || !cells.length) return null;
      const rows = [];
      for (const cell of cells) (rows[cell.path[1]] ??= []).push({ header: cell.header, content: cell.content });
      return { type: 'table', caption: node.caption, rows: rows.filter(Boolean) };
    }
    case 'figure': {
      const src = imageData(path, node.imageUrl);
      return src ? { type: 'figure', src, alt: node.imageAlt ?? '', caption: rest.find((item) => item.type === 'caption')?.content } : null;
    }
    default:
      return null;
  }
}

function describe(path, revision, document) {
  const { title, nodes, blocks } = view(document);
  const shown = blocks.map((block) => {
    const look = block.kind === 'fixed' ? fixedView(path, nodes, block.origin) : null;
    return look ? { ...block, view: look } : block;
  });
  return { path, name: basename(path), revision, title, blocks: shown };
}

const APPLY = {
  remove: (document, op) => removeBlock(document, op.index),
  'update-heading': (document, op) => updateHeadingInlineContent(document, [op.index], [{ kind: 'text', text: op.text }]),
  'update-paragraph': (document, op) => updateParagraphInlineContent(document, [op.index], paragraphContent(op.text)),
  'update-code': (document, op) => updateCodeBlock(document, [op.index], { code: op.code }),
  'insert-heading': (document, op) => insertHeading(document, op.index, op.level, op.text),
  'insert-paragraph': (document, op) => insertParagraph(document, op.index, paragraphContent(op.text)),
  'insert-code': (document, op) => insertCodeBlock(document, op.index, { code: op.code, language: op.language ?? CALC_LANGUAGE, ...(op.meta ? { meta: op.meta } : {}) }),
  title: (document, op) => updateDocumentTitle(document, op.title),
};

// 계산서의 블록 목록을 문서에 반영한다. 고치지 않는 블록이 그대로인지 다시 읽어 확인한 뒤에만 쓴다.
export function saveWorksheet({ path, revision, title, blocks }) {
  if (typeof revision !== 'string' || !revision) {
    throw new PluginPublicError('missing_revision', '문서를 읽을 때 받은 revision이 필요합니다. 문서를 다시 여세요.');
  }
  const snapshot = load(path);
  if (snapshot.revision !== revision) {
    throw new PluginPublicError('document_changed', `${basename(path)}이 다른 곳에서 바뀌어 저장하지 않았습니다. 다시 읽은 뒤 고치세요.`);
  }
  const before = view(snapshot.document);
  let plan;
  try {
    plan = planSave({ original: before.blocks, originalTitle: before.title, draft: blocks, title });
  } catch (error) {
    if (error instanceof PlanError) throw new PluginPublicError(error.code, error.message);
    throw error;
  }
  if (!plan.operations.length) return { ...describe(path, snapshot.revision, snapshot.document), changed: false };
  if (plan.operations.some((operation) => operation.op === 'insert-figure')) {
    throw new PluginPublicError('figure_unsupported', '가져온 그림은 새 문서로 처음 저장할 때만 넣습니다. 문서를 다시 연 뒤 고치세요.');
  }

  let document = snapshot.document;
  let reread;
  try {
    for (const operation of plan.operations) document = APPLY[operation.op](document, operation);
    reread = parse(serialize(document));
  } catch {
    throw new PluginPublicError('content_refused',
      '리치오 문서가 받지 않는 내용이 있어 저장하지 않았습니다. 마지막으로 고친 줄의 글자를 확인하세요.');
  }
  const after = view(reread);
  const reason = checkSaved({
    expected: plan.expected,
    title: plan.title,
    saved: after.blocks,
    savedTitle: after.title,
    fixedBefore: (origin) => fixedSignature(before.nodes, origin),
    fixedAfter: (origin) => fixedSignature(after.nodes, origin),
  });
  if (reason) {
    throw new PluginPublicError('unsafe_write', `문서의 다른 내용을 그대로 지킬 수 없어 저장하지 않았습니다. ${reason}`);
  }
  let receipt;
  try {
    receipt = writeDocument(path, document, snapshot.revision);
  } catch (error) {
    if (error instanceof FileChangedError) {
      throw new PluginPublicError('document_changed', `${basename(path)}이 다른 곳에서 바뀌어 저장하지 않았습니다. 다시 읽은 뒤 고치세요.`);
    }
    throw new PluginPublicError('write_failed', `${basename(path)}에 저장하지 못했습니다. 파일을 쓸 수 있는지 확인하세요.`);
  }
  return { ...describe(path, receipt.revision, receipt.document), changed: true };
}

export function openWorksheet({ path }) {
  const snapshot = load(path);
  return describe(path, snapshot.revision, snapshot.document);
}

const MCDX_LIMIT = 64 * 1024 * 1024;

// MCDX 가져오기: 고른 파일을 읽기만 하고(원본은 그대로) 새 계산서 블록과 가져오기 보고를 돌려준다.
export function importWorksheet({ path }) {
  if (typeof path !== 'string' || !isAbsolute(path) || !/\.mcdx$/iu.test(path)) {
    throw new PluginPublicError('invalid_path', 'Mathcad Prime 파일(.mcdx)을 골라 가져오세요.');
  }
  let bytes;
  try {
    if (statSync(path).size > MCDX_LIMIT) throw new PluginPublicError('mcdx_too_large', `${basename(path)}이 너무 커서(64 MiB 초과) 가져오지 않았습니다.`);
    bytes = readFileSync(path);
  } catch (error) {
    if (error instanceof PluginPublicError) throw error;
    throw new PluginPublicError('mcdx_unreadable', `${basename(path)}을 읽지 못했습니다. 파일이 있는지 확인하세요.`);
  }
  try {
    return { name: basename(path), ...importMcdx(bytes, { fileName: basename(path) }) };
  } catch (error) {
    if (error instanceof ImportError) throw new PluginPublicError(error.code, `${basename(path)}: ${error.message}`);
    throw new PluginPublicError('mcdx_failed', `${basename(path)}을 가져오지 못했습니다. 파일이 손상되지 않았는지 확인하세요.`);
  }
}

const NAME_LIMIT = 80;

// 새 계산서의 파일 이름: 제목에서 파일 이름에 못 쓰는 글자를 빼고, 폴더에 같은 이름이 있으면 (2), (3)…을 붙인다.
export function freeName({ folder, title }) {
  if (typeof folder !== 'string' || !isAbsolute(folder)) throw new PluginPublicError('invalid_folder', '저장할 폴더를 고르세요.');
  const base = String(title ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/gu, ' ').replace(/\s+/gu, ' ').trim()
    .replace(/[. ]+$/u, '').slice(0, NAME_LIMIT).trim() || '계산서';
  for (let count = 1; count < 1000; count += 1) {
    const name = count === 1 ? `${base}.md` : `${base} (${count}).md`;
    if (!existsSync(join(folder, name))) return { name };
  }
  throw new PluginPublicError('name_unavailable', '이 폴더에 같은 이름의 문서가 너무 많습니다. 다른 폴더를 고르세요.');
}

export function activate() {
  return {
    status: () => ({ available: true, message: '준비됨' }),
    operations: {
      open: (input) => openWorksheet(input ?? {}),
      save: (input) => saveWorksheet(input ?? {}),
      name: (input) => freeName(input ?? {}),
      import: (input) => importWorksheet(input ?? {}),
    },
    dispose() {},
  };
}
