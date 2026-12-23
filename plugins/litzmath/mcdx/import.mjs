// MCDX(Mathcad Prime 작업지) 가져오기. 순수 함수 importMcdx(bytes)가 리츠매스 계산서 블록과 가져오기 보고를 돌려준다.
// 파일을 읽거나 쓰지 않고, 매크로·OLE·XAML 코드·외부 링크를 실행하거나 따라가지 않는다.
//
// 결과: {
//   title, blocks: [{ origin: null, kind: 'heading'|'paragraph'|'calc'|'table'|'figure', … }],
//   report: { summary, events, checks, excel }
// }
// checks[]: { id, resultRef, kind, name, text, location: { block, line?, column? }, status: 'match'|'mismatch'|'unsupported'|'incomparable',
//             reason, message, stored, computed, cause }
// computed: { kind: 'number'|'vector'|'text', shape, dims, values(SI·표시 전 정밀도), factors, text }

import { evaluateSheet, freeNames, present, resultText } from '../calc/evaluate.mjs';
import { parseExpression, parseLine, quoteString } from '../calc/parse.mjs';
import { serializeTable } from '../calc/table.mjs';
import { lookupUnit } from '../calc/units.mjs';
import { tableFromCode, tableItem } from '../draft.mjs';
import { bmpToPng, isBmp } from './bitmap.mjs';
import { readFlow, locate, insertMentions } from './flow.mjs';
import { MathConverter, NameMap, displayName, emit, emitFactor, engineUnit, hasBad, isPlaceholder, sourceName, temperatureOf, unitText } from './math.mjs';
import { compareValues, computedValue, linkParents, readResults } from './results.mjs';
import { attr, child, descendants, elements, parseXml, textContent } from './xml.mjs';
import { isZip, readZip } from './zip.mjs';

export class ImportError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const IMAGE_LIMITS = Object.freeze({ count: 256, bytes: 10 * 1024 * 1024, total: 32 * 1024 * 1024 });
const NESTED_LIMITS = { entries: 512, entryBytes: 16 * 1024 * 1024, totalBytes: 32 * 1024 * 1024 };
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ROW_TOLERANCE = 0.5;
const DISPLAY_ONLY = new Set(['resultFormat', 'formattingOverride', 'provenance']);
const STATUSES = ['match', 'mismatch', 'unsupported', 'incomparable'];

const isPng = (bytes) => bytes?.length > 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value);
const num = (value) => (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const mathChildren = (node) => elements(node).filter((item) => !DISPLAY_ONLY.has(item.local));
// 원소 정의 좌변(<indexer> 또는 <apply><indexer/>…)의 배열 자리. 원소 정의가 아니면 null
const elementTarget = (lhs) => {
  const parts = mathChildren(lhs);
  if (lhs.local === 'indexer') return parts[0] ?? false;
  if (lhs.local === 'apply' && parts[0]?.local === 'indexer') return parts[1] ?? false;
  return null;
};

function toBase64(bytes) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

// ── 패키지(OPC)

function dirOf(part) {
  const at = part.lastIndexOf('/');
  return at >= 0 ? part.slice(0, at) : '';
}

// 관계 대상: /로 시작하면 패키지 맨 위, 아니면 원본 부분의 폴더에서 푼다. 패키지 밖은 null.
export function resolveTarget(sourcePart, target) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(target ?? '').trim());
  } catch {
    return null;
  }
  if (!decoded || /^[a-z][a-z0-9+.-]*:/iu.test(decoded) || decoded.includes('\\')) return null;
  const parts = decoded.startsWith('/') ? [] : dirOf(sourcePart).split('/').filter(Boolean);
  for (const piece of decoded.replace(/^\/+/u, '').split('/')) {
    if (!piece || piece === '.') continue;
    if (piece === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(piece);
  }
  return parts.join('/') || null;
}

function relsPath(part) {
  const dir = dirOf(part);
  const base = part.slice(dir.length ? dir.length + 1 : 0);
  return `${dir ? `${dir}/` : ''}_rels/${base}.rels`;
}

class Package {
  constructor(zip, events) {
    this.zip = zip;
    this.events = events;
    this.xmlCache = new Map();
  }

  bytes(part) {
    return this.zip.read(part);
  }

  xml(part) {
    if (this.xmlCache.has(part)) return this.xmlCache.get(part);
    const bytes = this.zip.read(part);
    const root = bytes ? parseXml(bytes) : null;
    this.xmlCache.set(part, root);
    return root;
  }

  // Id → { target(패키지 안 경로) | external, type }
  relationships(part) {
    const root = this.xml(relsPath(part));
    const map = new Map();
    if (!root) return map;
    for (const rel of descendants(root, (item) => item.local === 'Relationship')) {
      const id = attr(rel, 'Id');
      const type = attr(rel, 'Type') ?? '';
      if (String(attr(rel, 'TargetMode') ?? '').toLowerCase() === 'external') {
        map.set(id, { external: true, type });
        continue;
      }
      map.set(id, { target: resolveTarget(part, attr(rel, 'Target')), type });
    }
    return map;
  }
}

function findWorksheet(pkg) {
  for (const rel of pkg.relationships('').values()) {
    if (rel.target && /worksheet/iu.test(rel.type) && pkg.zip.has(rel.target)) return rel.target;
  }
  return pkg.zip.has('mathcad/worksheet.xml') ? 'mathcad/worksheet.xml' : null;
}

// 배열 시작 위치: 설정의 array-origin(요소나 속성). 정수만 받는다.
function arrayOrigin(...roots) {
  for (const root of roots) {
    if (!root) continue;
    for (const node of [root, ...descendants(root, () => true)]) {
      for (const [key, value] of Object.entries(node.attrs)) {
        if (/^(?:[\w-]+:)?array-?origin$/iu.test(key) && Number.isInteger(num(value))) return num(value);
      }
      if (/^array-?origin$/iu.test(node.local) && Number.isInteger(num(textContent(node).trim()))) return num(textContent(node).trim());
    }
  }
  return 0;
}

// ── 흐름 순서: 위→아래, 같은 줄(위치 차이 0.5 이하)은 왼쪽→오른쪽, 같으면 원래 순서
export function orderRegions(regions) {
  const placed = regions.map((node, index) => {
    const top = num(attr(node, 'top'));
    const left = num(attr(node, 'left'));
    return { node, index, top, left };
  });
  let last = 0;
  for (const item of placed) {
    if (item.top === null) item.top = last;
    else last = item.top;
    if (item.left === null) item.left = 0;
  }
  const byTop = [...placed].sort((a, b) => a.top - b.top || a.index - b.index);
  const rows = [];
  for (const item of byTop) {
    const row = rows.at(-1);
    if (row && item.top - row.top <= ROW_TOLERANCE) row.items.push(item);
    else rows.push({ top: item.top, items: [item] });
  }
  return rows.flatMap((row) => row.items.sort((a, b) => a.left - b.left || a.index - b.index)).map((item) => item.node);
}

function regionList(node) {
  const container = node.local === 'regions' ? node : child(node, 'regions');
  return container ? elements(container).filter((item) => item.local === 'region') : [];
}

function regionContent(region) {
  return elements(region).filter((item) => !DISPLAY_ONLY.has(item.local));
}

// ── 계산서 만들기

class Sheet {
  constructor() {
    this.blocks = [];
  }

  heading(level, text) {
    this.blocks.push({ origin: null, kind: 'heading', level: Math.max(1, Math.min(6, level)), text });
  }

  paragraph(text) {
    const clean = String(text ?? '').replace(/\r\n?/gu, '\n').split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
    if (clean) this.blocks.push({ origin: null, kind: 'paragraph', text: clean });
  }

  calc(line) {
    const last = this.blocks.at(-1);
    if (last?.kind === 'calc') {
      last.lines.push(line);
      return { block: this.blocks.length - 1, line: last.lines.length - 1 };
    }
    this.blocks.push({ origin: null, kind: 'calc', lines: [line] });
    return { block: this.blocks.length - 1, line: 0 };
  }

  table(columns, rows) {
    this.blocks.push({ origin: null, kind: 'table', code: serializeTable({ columns, rows }) });
    return { block: this.blocks.length - 1 };
  }

  figure(image, alt) {
    this.blocks.push({ origin: null, kind: 'figure', image, alt });
    return { block: this.blocks.length - 1 };
  }

  finish() {
    return this.blocks.map((block) => (block.kind === 'calc' ? { origin: null, kind: 'calc', code: block.lines.join('\n') } : block));
  }
}

const needsQuote = (text) => !text.trim() || text !== text.trim() || /^[+\-−]?(?:\d|\.\d)/u.test(text.trim()) || /^[="“]/u.test(text.trim()) || /[\r\n]/u.test(text);

// 표 칸의 글자: 글자 값은 숫자처럼 보이거나 앞뒤 공백·빈 글자면 따옴표로 감싼다.
function textCell(value) {
  return needsQuote(value) ? quoteString(value) : value;
}

class Importer {
  constructor(pkg, worksheetPart, { origin, results, title }) {
    this.pkg = pkg;
    this.part = worksheetPart;
    this.rels = pkg.relationships(worksheetPart);
    this.origin = origin;
    this.results = results;
    this.title = title;
    this.sheet = new Sheet();
    this.names = new NameMap();
    this.defined = new Set();
    this.functions = new Set();
    this.events = [];
    this.checks = [];
    this.excel = [];
    this.images = { count: 0, bytes: 0 };
    this.singleRow = new Set(); // 지금 정의가 한 행 입력 표의 열인 원래 이름
    this.counts = { regions: 0, sections: 0, math: 0, defines: 0, evals: 0, functions: 0, displayOnly: 0, texts: 0, figures: 0, tables: 0, judgmentTables: 0, excelInputs: 0, excelOutputs: 0, unsupported: 0 };
    this.excelCount = 0;
    this.areaCount = 0;
    this.gravity = false; // 맨 앞에 Mathcad 중력 가속도 g를 정의했는가
  }

  event(kind, message, location = null) {
    this.events.push({ kind, message, ...(location ? { location } : {}) });
  }

  converter() {
    return new MathConverter({
      names: this.names,
      origin: this.origin,
      isDefined: (source) => this.defined.has(source),
      isFunction: (source) => this.functions.has(source),
      gravity: this.gravity,
    });
  }

  check(entry) {
    const id = `c${this.checks.length + 1}`;
    this.checks.push({ id, ...entry });
    return id;
  }

  unsupported(message, location, extra = {}) {
    this.counts.unsupported += 1;
    this.check({ resultRef: extra.resultRef ?? null, kind: extra.kind ?? 'region', name: extra.name ?? null, text: extra.text ?? null, location, status: 'unsupported', reason: 'unsupported', message });
  }

  // 지원하지 않는 영역: 검토 안내를 남기고, 그 안에서 정의하던 이름은 오류로 둔다(앞선 값이 아래로 새지 않게).
  unsupportedRegion(label, node) {
    this.sheet.paragraph(`검토 필요: ${label}은(는) 리츠매스로 옮기지 못했습니다. 원본에서 확인하세요.`);
    const location = { block: this.sheet.blocks.length - 1 };
    this.unsupported(`${label}을(를) 옮기지 못했습니다.`, location);
    this.event('unsupported', `${label}을(를) 옮기지 못해 검토 안내를 남겼습니다.`, location);
    const names = new Set();
    for (const define of descendants(node, (item) => item.local === 'define')) {
      const lhs = mathChildren(define)[0];
      if (lhs?.local === 'id') names.add(sourceName(lhs));
      if (lhs?.local === 'function') {
        const head = child(lhs, 'id');
        if (head) names.add(sourceName(head));
      }
    }
    for (const source of names) {
      const entry = this.names.get(source);
      if (!entry.name) continue;
      this.sheet.calc(`${entry.name} := ⟪${label}에서 정한 값⟫`);
      this.defined.add(source);
    }
  }

  run(root) {
    const top = regionList(root);
    if (!top.length && !child(root, 'regions')) throw new ImportError('no_regions', '작업지에 영역(regions)이 없습니다.');
    this.preamble(root);
    this.regions(top, 0);
  }

  // Mathcad 내장 상수 중 정의 없이 쓴 것(e, g)을 맨 앞에 정의한다.
  preamble(root) {
    const defined = new Set();
    for (const define of descendants(root, (item) => item.local === 'define' || item.local === 'localDefine')) {
      const lhs = mathChildren(define)[0];
      if (lhs?.local === 'id') defined.add(sourceName(lhs));
    }
    const lhsNodes = new Set(descendants(root, (item) => item.local === 'define' || item.local === 'localDefine').map((define) => mathChildren(define)[0]));
    const ids = descendants(root, (item) => item.local === 'id');
    // Mathcad의 단위 g는 중력 가속도다(그램은 gm). 라벨 없이 쓴 g도 정의가 없으면 같은 상수다.
    const used = new Set(ids.filter((item) => !/UNIT/iu.test(attr(item, 'labels') ?? '') || sourceName(item) === 'g').map(sourceName));
    const constants = [['g', 'g := 9.80665 m/s^2', '표준 중력 가속도 g'], ['e', 'e := 2.718281828459045', '자연로그의 밑 e']];
    const lines = constants.filter(([name]) => used.has(name) && !defined.has(name));
    // 식에서 ORIGIN을 쓰면 처음 배열 설정을 맨 앞에 둔다(작업지의 ORIGIN 정의는 문서 차례대로 그 뒤에 적용된다).
    if (ids.some((item) => !lhsNodes.has(item) && sourceName(item) === 'ORIGIN')) lines.push(['ORIGIN', `ORIGIN := ${this.origin}`, `배열 시작 번호 ORIGIN(처음 설정 ${this.origin})`]);
    this.gravity = lines.some(([name]) => name === 'g');
    if (!lines.length) return;
    this.sheet.paragraph(`원본이 정의 없이 쓴 Mathcad 내장 상수: ${lines.map(([, , label]) => label).join(', ')}.`);
    for (const [name, line] of lines) {
      this.names.get(name);
      this.defined.add(name);
      this.sheet.calc(line);
    }
    this.event('note', `Mathcad 내장 상수 ${lines.map(([name]) => name).join(', ')}를 맨 앞에 정의했습니다.`);
  }

  regions(list, depth) {
    const ordered = orderRegions(list);
    let afterArea = false;
    for (const region of ordered) {
      const [content] = regionContent(region);
      if (!content) continue;
      this.counts.regions += 1;
      const isArea = content.local.toLowerCase() === 'area';
      if (afterArea && !isArea) {
        this.sheet.heading(depth + 1, depth ? '영역 이어서' : '이어서');
        afterArea = false;
      }
      if (isArea) {
        this.area(content, depth);
        afterArea = true;
        continue;
      }
      this.region(content, region);
    }
  }

  region(content, region) {
    switch (content.local.toLowerCase()) {
      case 'math':
        this.math(content);
        return;
      case 'text':
        this.text(content);
        return;
      case 'picture':
      case 'png':
        this.picture(content);
        return;
      case 'excelcomponent':
      case 'excel':
        this.excelComponent(content);
        return;
      default:
        if (/table/iu.test(content.local)) {
          this.specTable(content);
          return;
        }
        this.unsupportedRegion(`${content.local} 영역`, region);
    }
  }

  area(node, depth) {
    this.counts.sections += 1;
    const titleNode = elements(node).find((item) => /title|name|header|label/iu.test(item.local) && item.local !== 'regions');
    const named = String(attr(node, 'name') ?? attr(node, 'title') ?? attr(node, 'label') ?? (titleNode ? textContent(titleNode) : '')).replace(/\s+/gu, ' ').trim();
    // 이름 없는 접는 영역은 문서 순서대로 ‘영역 1’, ‘영역 2’…로 가른다.
    if (!named) this.areaCount += 1;
    const label = named || `영역 ${this.areaCount}`;
    this.sheet.heading(depth + 1, label);
    this.event('section', `접는 영역 ‘${label}’을 소제목으로 옮겼습니다.`, { block: this.sheet.blocks.length - 1 });
    this.regions(regionList(node), depth + 1);
  }

  // math 하나 → 계산식 한 줄(또는 글 속 표기). 결과: { kind: 'calc', location } | { kind: 'mention', text } | null
  math(node, { inline = false } = {}) {
    this.counts.math += 1;
    const resultRef = attr(node, 'resultRef') ?? attr(mathChildren(node)[0], 'resultRef') ?? null;
    let top = mathChildren(node)[0];
    if (!top) return null;
    let outer = null;
    if (top.local === 'eval' && mathChildren(top)[0]?.local === 'define') [top, ...outer] = mathChildren(top);
    const converter = this.converter();
    if (top.local === 'define') return this.define(top, converter, resultRef, inline, outer);
    if (top.local === 'eval') {
      const [exprNode, ...rest] = mathChildren(top);
      const expr = converter.convert(exprNode);
      const show = this.show(rest, converter);
      const line = `${emit(expr)}${show.text}`;
      this.counts.evals += 1;
      const location = this.sheet.calc(line);
      this.register({ resultRef, kind: 'eval', name: null, line, location, expr, converter, show, trusted: true });
      return { kind: 'calc', location, text: line };
    }
    // 정의도 결과 보기도 아닌 식은 계산하지 않고 글로 둔다(이름만 적은 수식은 값 보기가 아니다).
    this.counts.displayOnly += 1;
    const expr = converter.convert(top);
    const text = hasBad(expr) ? textContent(top).trim() || emit(expr) : emit(expr);
    if (inline) return { kind: 'mention', text };
    this.sheet.paragraph(`수식(계산하지 않음): ${text}`);
    this.event('display', `계산하지 않는 수식 ‘${text}’을 설명으로 옮겼습니다.`, { block: this.sheet.blocks.length - 1 });
    return { kind: 'mention', text };
  }

  // eval의 unitOverride → { text: ' = ? 단위' | ' = ?', display, note }
  show(rest, converter) {
    const override = rest.find((item) => item.local === 'unitOverride');
    if (!override) return { text: ' = ?', display: null };
    const unit = converter.unitOverride(override);
    if (!unit) return { text: ' = ?', display: null };
    if (unit.unsupported) return { text: ' = ?', display: null, note: `${unit.unsupported}은(는) 리츠매스 단위가 아니라 기본 단위로 보입니다.` };
    const symbolText = unitText(unit.factors);
    const factors = unit.factors.map((factor) => ({ unit: lookupUnit(factor.symbol), exp: factor.exp }));
    const scale = factors.length === 1 && factors[0].exp === 1 ? factors[0].unit.scale ?? null : null;
    let f = 1;
    let d = [0, 0, 0, 0, 0, 0, 0];
    for (const factor of factors) {
      f *= (factor.unit.f ?? 1) ** factor.exp;
      d = d.map((value, index) => value + factor.unit.d[index] * factor.exp);
    }
    return { text: ` = ? ${symbolText}`, display: { f, d, scale, text: symbolText } };
  }

  // 옮기지 못한 정의: 알아볼 수 있는 대상 이름은 그 자리에서 오류 정의로 막아, 아래 계산이 예전 값을 쓰지 않게 한다.
  blockDefine(sources, label, resultRef) {
    const named = sources.filter(Boolean);
    if (!named.length) {
      const location = this.sheet.calc(`⟪${label}⟫`);
      this.unsupported(`${label}은(는) 옮기지 못했습니다.`, location, { resultRef, kind: 'define', text: `⟪${label}⟫` });
      return { kind: 'calc', location };
    }
    let location = null;
    for (const source of named) {
      const entry = this.names.get(source);
      const line = `${entry.name ?? `⟪${entry.reason}⟫`} := ⟪${label}⟫`;
      location = this.sheet.calc(line);
      this.defined.add(source);
      this.singleRow.delete(source);
      if (source === 'ORIGIN') this.origin = null;
      this.unsupported(`${label}은(는) 옮기지 못했습니다.`, location, { resultRef, kind: 'define', text: line });
    }
    return { kind: 'calc', location };
  }

  // 정의 좌변에서 알아볼 수 있는 대상 이름: 이름, 함수 이름, 원소 정의의 배열 이름, 여러 이름. 매개변수·원소 번호에 쓴 이름은 넣지 않는다.
  defineTargets(lhs) {
    if (!lhs) return [];
    if (lhs.local === 'id') return [sourceName(lhs)];
    if (lhs.local === 'function') {
      const head = child(lhs, 'id');
      return head ? [sourceName(head)] : [];
    }
    if (lhs.local === 'matrix') return descendants(lhs, (item) => item.local === 'id').map(sourceName);
    const element = elementTarget(lhs);
    return element?.local === 'id' ? [sourceName(element)] : [];
  }

  // outer: <eval><define/>…</eval>의 바깥 표시 설정(unitOverride 등)
  define(node, converter, resultRef, inline, outer = null) {
    const [lhs, rhs] = mathChildren(node);
    if (!lhs || !rhs) return this.blockDefine(this.defineTargets(lhs), '비어 있는 정의', resultRef);
    let exprNode = rhs;
    let show = outer ? this.show(outer, converter) : null;
    if (rhs.local === 'eval') {
      const [inner, ...rest] = mathChildren(rhs);
      exprNode = inner;
      show = this.show(rest, converter);
    }
    if (lhs.local === 'function') return this.functionDefine(lhs, exprNode, converter, resultRef);
    if (lhs.local !== 'id') {
      // 원소 정의(v[2] := …, <indexer> 또는 <apply><indexer/>…), 여러 이름에 한꺼번에 대입(<matrix> 좌변), 글자 좌변은 옮기지 않는다.
      const targets = this.defineTargets(lhs);
      if (lhs.local === 'matrix') return this.blockDefine(targets, '여러 이름에 한꺼번에 대입하는 정의', resultRef);
      if (elementTarget(lhs) !== null) return this.blockDefine(targets, `원소 정의 ${targets[0] ? displayName(targets[0]) : ''}`.trim(), resultRef);
      return this.blockDefine([], `${lhs.local} 좌변의 정의`, resultRef);
    }
    const source = sourceName(lhs);
    const entry = this.names.get(source);
    let expr = converter.convert(exprNode);
    // 한 행 입력 표의 열을 통째로 받는 정의(h := 고도)는 Mathcad에서 수 하나다. 열은 벡터로 두고,
    // 지금 행이 하나일 때만 첫 원소를 고른다(나중에 행을 늘리면 벡터 그대로).
    const aliased = expr.t === 'name' && exprNode.local === 'id' && this.singleRow.has(expr.source);
    if (aliased) {
      const column = { t: 'name', name: expr.name, source: expr.source };
      expr = { t: 'call', fn: 'if', args: [
        { t: 'cmp', op: '==', a: { t: 'call', fn: 'length', args: [column] }, b: { t: 'num', text: '1' } },
        { t: 'index', x: column, i: { t: 'num', text: '1' } },
        column,
      ] };
    }
    this.singleRow.delete(source);
    const name = entry.name ?? `⟪${entry.reason}⟫`;
    if (!entry.name) converter.issues.push(entry.reason);
    const line = `${name} := ${emit(expr)}${show ? show.text : ''}`;
    this.counts.defines += 1;
    if (show) this.counts.evals += 1;
    const location = this.sheet.calc(line);
    this.defined.add(source);
    // ORIGIN을 정수로 다시 정하면 그 아래의 원소 번호에 쓴다.
    if (source === 'ORIGIN') {
      let plain = expr;
      while (plain.t === 'paren') plain = plain.x;
      const value = plain.t === 'num' ? Number(plain.text) : plain.t === 'neg' && plain.x.t === 'num' ? -Number(plain.x.text) : null;
      if (Number.isInteger(value)) {
        this.origin = value;
        this.event('note', `ORIGIN을 ${value}로 정해 그 아래의 원소 번호를 1부터 세는 번호로 바꿨습니다.`, location);
      } else {
        // 정수 하나가 아니면 가져올 때 정하지 않고, 그 아래의 원소 번호는 계산서의 ORIGIN을 써서 바꾼다(원래 번호 - ORIGIN + 1).
        this.origin = null;
        this.event('note', 'ORIGIN을 식으로 정해 그 아래의 원소 번호는 계산서의 ORIGIN으로 바꿔 쓰도록 옮겼습니다.', location);
      }
    }
    if (show?.note) this.event('note', show.note, location);
    if (aliased) this.event('note', `‘${entry.name ?? displayName(source)}’는 한 행 입력 표의 열을 받으므로 행이 하나일 때만 첫 원소를 쓰도록 옮겼습니다.`, location);
    this.register({ resultRef, kind: show ? 'define-eval' : 'define', name: entry.name, line, location, expr, converter, show, trusted: Boolean(show) });
    return { kind: 'calc', location, text: line, inline };
  }

  functionDefine(lhs, bodyNode, converter, resultRef) {
    const head = child(lhs, 'id');
    const bound = child(lhs, 'boundVars');
    const params = bound ? descendants(bound, (item) => item.local === 'id').map(sourceName) : [];
    const source = head ? sourceName(head) : '';
    this.singleRow.delete(source);
    const entry = this.names.get(source);
    const locals = new Map(params.map((param) => [param, false]));
    converter.bound.push(locals);
    const paramNames = params.map((param) => this.names.get(param).name ?? `⟪이름 ${param}⟫`);
    const expr = converter.convert(bodyNode);
    converter.bound.pop();
    const line = `${entry.name ?? `⟪${entry.reason}⟫`}(${paramNames.join(', ')}) := ${emit(expr)}`;
    this.counts.functions += 1;
    const location = this.sheet.calc(line);
    this.defined.add(source);
    this.functions.add(source);
    this.register({ resultRef, kind: 'function', name: entry.name, line, location, expr, converter, show: null, trusted: false });
    return { kind: 'calc', location, text: line };
  }

  register({ resultRef, kind, name, line, location, expr, converter, show, trusted }) {
    const issues = [...new Set(converter.issues)];
    if (issues.length || hasBad(expr)) {
      this.counts.unsupported += 1;
      this.check({ resultRef, kind, name, text: line, location, status: 'unsupported', reason: 'unsupported', message: `옮기지 못한 부분: ${issues.join(', ') || '식'}.` });
      this.event('unsupported', `‘${line.slice(0, 60)}’에 옮기지 못한 부분(${issues.join(', ')})이 있어 계산하지 않고 표시했습니다.`, location);
      return;
    }
    if (resultRef !== null) this.check({ resultRef, kind, name, text: line, location, trusted, display: show?.display ?? null });
  }

  // ── 글
  flowRoot(node) {
    const ref = attr(node, 'item-idref');
    if (ref) {
      // 비어 있는 글과 달리, 가리키는 곳을 읽을 수 없는 글은 사유와 함께 검토 안내를 남긴다(외부 링크는 따라가지 않는다).
      const rel = this.rels.get(ref);
      if (rel?.external) throw new Error('외부 링크를 가리켜 따라가지 않음');
      if (!rel?.target) throw new Error(`관계 ${ref.slice(0, 40)}가 없음`);
      const bytes = this.pkg.bytes(rel.target);
      if (!bytes) throw new Error('가리키는 글 파일이 패키지에 없음');
      if (isZip(bytes)) {
        const inner = readZip(bytes, NESTED_LIMITS);
        const name = inner.names.find((item) => /(^|\/)document\.xaml$/iu.test(item)) ?? inner.names.find((item) => /\.xaml$/iu.test(item));
        if (!name) throw new Error('글 묶음에 XAML이 없음');
        return parseXml(inner.read(name));
      }
      return parseXml(bytes);
    }
    return elements(node).find((item) => ['Section', 'FlowDocument', 'Paragraph', 'p'].includes(item.local)) ?? null;
  }

  text(node) {
    this.counts.texts += 1;
    let root = null;
    try {
      root = this.flowRoot(node);
    } catch (error) {
      const why = String(error?.message ?? '').slice(0, 80);
      this.sheet.paragraph(`검토 필요: 글 영역 하나를 읽지 못했습니다${why ? `(${why})` : ''}. 원본에서 확인하세요.`);
      const location = { block: this.sheet.blocks.length - 1 };
      this.unsupported(`글 영역을 읽지 못했습니다${why ? `(${why})` : ''}.`, location);
      this.event('unsupported', `읽을 수 없는 글 영역에 검토 안내를 남겼습니다${why ? `(${why})` : ''}.`, location);
      // 안내는 하나만 두고, 글 영역 안에 따로 들어 있는 수식은 아래에서 자리를 정하지 못한 글 속 수식으로 살린다.
      root = null;
    }
    const flow = root ? readFlow(root) : { paragraphs: [], objects: [] };
    if (flow.objects.length) this.event('note', `글 안의 개체(${[...new Set(flow.objects)].join(', ')})는 옮기지 않았습니다.`);
    // 글 속 수식: text 안의 regions/region. text-caret-position으로 문장 속 자리를 찾는다.
    const inserts = flow.paragraphs.map(() => []);
    const after = flow.paragraphs.map(() => []);
    const loose = [];
    const inlineRegions = descendants(node, (item) => item.local === 'region');
    for (const region of inlineRegions) {
      const math = regionContent(region).find((item) => item.local === 'math');
      if (!math) continue;
      const caret = num(attr(region, 'text-caret-position'));
      const spot = caret === null ? null : locate(flow, caret);
      const entry = { math, spot };
      if (spot) after[spot.paragraph].push(entry);
      else loose.push(entry);
    }
    const emitParagraph = (paragraph, index) => {
      const pending = after[index];
      // 글 속 수식의 표기를 먼저 만들고(정의·결과 보기는 계산식 줄로도 둔다) 문장에 넣는다.
      const mentions = [];
      const calcs = [];
      for (const entry of pending) {
        const shown = this.inlineMathText(entry.math);
        mentions.push({ at: entry.spot.at, text: shown.text });
        if (shown.calc) calcs.push(entry.math);
      }
      const text = insertMentions(paragraph.text, mentions);
      if (paragraph.level) this.sheet.heading(paragraph.level, text.replace(/^•\s*/u, ''));
      else this.sheet.paragraph(text);
      for (const math of calcs) this.math(math, { inline: true });
    };
    flow.paragraphs.forEach((paragraph, index) => emitParagraph(paragraph, index));
    for (const { math } of loose) {
      const shown = this.inlineMathText(math);
      this.sheet.paragraph(`글 속 수식(자리를 정하지 못함): ${shown.text}`);
      this.event('note', `글 속 수식 ‘${shown.text}’의 문장 속 자리를 정하지 못해 문단 옆에 두었습니다.`, { block: this.sheet.blocks.length - 1 });
      if (shown.calc) this.math(math, { inline: true });
    }
  }

  // 글 속 수식을 문장에 넣을 표기. 정의·결과 보기면 calc: true(계산식 줄로도 둔다)
  inlineMathText(math) {
    let top = mathChildren(math)[0];
    if (!top) return { text: '', calc: false };
    if (top.local === 'eval' && mathChildren(top)[0]?.local === 'define') top = mathChildren(top)[0];
    const converter = this.converter();
    if (top.local === 'define') {
      const [lhs] = mathChildren(top);
      const name = lhs?.local === 'id' ? this.names.get(sourceName(lhs)).name : null;
      return { text: name ?? textContent(lhs ?? top).trim(), calc: true };
    }
    if (top.local === 'eval') {
      const expr = converter.convert(mathChildren(top)[0]);
      return { text: emit(expr), calc: true };
    }
    this.counts.math += 1;
    this.counts.displayOnly += 1;
    const expr = converter.convert(top);
    return { text: hasBad(expr) ? textContent(top).trim() || emit(expr) : emit(expr), calc: false };
  }

  // ── 그림
  picture(node) {
    const png = node.local === 'png' ? node : child(node, 'png') ?? descendants(node, (item) => item.local === 'png')[0];
    if (!png) {
      this.unsupportedRegion('PNG가 아닌 그림', node);
      return;
    }
    let bytes = null;
    const ref = attr(png, 'item-idref');
    if (ref) {
      const rel = this.rels.get(ref);
      if (rel?.target) bytes = this.pkg.bytes(rel.target);
      else if (rel?.external) this.event('note', '그림이 가리키는 외부 링크는 따라가지 않았습니다.');
    } else {
      const inline = textContent(png).replace(/\s+/gu, '');
      if (inline && /^[A-Za-z0-9+/]+=*$/u.test(inline)) bytes = new Uint8Array(Buffer.from(inline, 'base64'));
    }
    // 태그 이름과 달리 실제 바이트가 DIB 비트맵일 수 있다. 확실히 읽히는 꼴만 PNG로 무손실 변환한다.
    let fromBitmap = false;
    if (!isPng(bytes) && isBmp(bytes)) {
      const converted = bmpToPng(bytes);
      if (converted) {
        bytes = converted;
        fromBitmap = true;
      }
    }
    if (!isPng(bytes)) {
      this.unsupportedRegion(isBmp(bytes) ? '읽을 수 없는 비트맵 그림' : '읽을 수 없는 그림', node);
      return;
    }
    if (this.images.count + 1 > IMAGE_LIMITS.count || bytes.length > IMAGE_LIMITS.bytes || this.images.bytes + bytes.length > IMAGE_LIMITS.total) {
      this.unsupportedRegion('크기 제한을 넘는 그림', node);
      return;
    }
    this.images.count += 1;
    this.images.bytes += bytes.length;
    this.counts.figures += 1;
    const stem = this.title.replace(/[^\p{L}\p{Nd}_-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 40) || 'mcdx';
    const location = this.sheet.figure({ key: `${stem}-그림-${this.images.count}`, mime: 'image/png', base64: toBase64(bytes) }, '');
    this.event('figure', `그림 ${this.images.count}을(를) 옮겼습니다${fromBitmap ? '(비트맵을 PNG로 무손실 변환)' : ''}. 저장할 때 문서 그림으로 넣습니다.`, location);
  }

  // ── 입력 표: 열마다 math 정의(이름 := 벡터 또는 scale(벡터, 단위)). 길이가 다른 열은 표를 나눈다.
  specTable(node) {
    const maths = descendants(node, (item) => item.local === 'math');
    const columns = [];
    for (const math of maths) {
      const column = this.tableColumn(math);
      if (column) columns.push(column);
    }
    if (!columns.length) {
      this.unsupportedRegion('읽을 수 없는 입력 표', node);
      return;
    }
    const groups = [];
    for (const column of columns) {
      const group = groups.at(-1);
      if (group && group.length === column.cells.length) group.columns.push(column);
      else groups.push({ length: column.cells.length, columns: [column] });
    }
    if (groups.length > 1) this.event('table', `입력 표의 열 길이(${groups.map((group) => group.length).join('·')})가 달라 표 ${groups.length}개로 나눴습니다.`);
    for (const group of groups) {
      const rows = Array.from({ length: group.length }, (_, row) => group.columns.map((column) => column.cells[row]));
      const location = this.sheet.table(group.columns.map((column) => ({ name: column.name, unit: column.unit, formula: null })), rows);
      this.counts.tables += 1;
      this.event('table', `입력 표(${group.columns.map((column) => column.name).join(', ')})를 계산 표로 옮겼습니다.`, location);
      for (const column of group.columns) {
        if (group.length === 1 && !column.issues.length) this.singleRow.add(column.source);
        else this.singleRow.delete(column.source);
      }
      if (group.length === 1) {
        this.event('note', `한 행 입력 표(${group.columns.map((column) => column.name).join(', ')})의 열은 길이 1 벡터로 옮겼습니다. 원소는 이름[1]로 고르고, 다른 식에서 열을 수 하나로 쓰려면 이름[1]로 씁니다.`, location);
      }
      group.columns.forEach((column, index) => {
        if (column.issues.length) {
          this.counts.unsupported += 1;
          this.check({ resultRef: column.resultRef, kind: 'table', name: column.name, text: column.name, location: { ...location, column: index }, status: 'unsupported', reason: 'unsupported', message: `옮기지 못한 부분: ${column.issues.join(', ')}.` });
        } else if (column.resultRef !== null) {
          this.check({ resultRef: column.resultRef, kind: 'table', name: column.name, text: column.name, location: { ...location, column: index }, trusted: false, display: null });
        }
      });
    }
  }

  tableColumn(math) {
    const define = mathChildren(math).find((item) => item.local === 'define');
    const [lhs, rhs] = define ? mathChildren(define) : [];
    if (lhs?.local !== 'id') return null;
    const source = sourceName(lhs);
    const entry = this.names.get(source);
    if (!rhs) {
      // 우변 없는 열도 빼지 않고 오류 열로 둬, 위에서 정의한 같은 이름의 예전 값을 쓰지 않게 한다.
      this.defined.add(source);
      return { source, name: entry.name ?? `⟪${source}⟫`, unit: '', cells: ['= ⟪비어 있는 열 정의⟫'], resultRef: attr(math, 'resultRef') ?? null, issues: ['비어 있는 열 정의'] };
    }
    const converter = this.converter();
    const issues = [];
    if (!entry.name) issues.push(entry.reason);
    let valueNode = rhs;
    let unit = '';
    let unitCell = null;
    let temperatureUnit = false;
    if (rhs.local === 'apply' && mathChildren(rhs)[0]?.local === 'scale') {
      const [, valuePart, unitPart] = mathChildren(rhs);
      valueNode = valuePart;
      if (!isPlaceholder(unitPart)) {
        const unitExpr = converter.convert(unitPart);
        const scaled = unitExpr.t === 'unit' ? unitExpr.factors.filter((factor) => lookupUnit(factor.symbol)?.scale) : [];
        if (unitExpr.t === 'unit' && scaled.length && (unitExpr.factors.length !== 1 || scaled[0].exp !== 1)) {
          // °C·°F가 든 복합 단위는 배율이 아니라 옮기지 않는다.
          const label = textContent(unitPart).trim();
          unitCell = (raw) => `= ${raw} ⟪단위 ${label}⟫`;
          issues.push(`단위 ${label}`);
        } else if (unitExpr.t === 'unit') {
          unit = unitText(unitExpr.factors);
          temperatureUnit = scaled.length === 1;
        } else if (unitExpr.t === 'name' && unitExpr.userUnit) unitCell = (raw) => `= ${raw} * ${unitExpr.name}`;
        else {
          const label = textContent(unitPart).trim();
          unitCell = (raw) => `= ${raw} ⟪단위 ${label}⟫`;
          issues.push(`단위 ${label}`);
          converter.issues.length = 0;
        }
      }
    }
    const items = valueNode?.local === 'matrix' ? converter.matrixCells(valueNode) : { rows: 1, cols: 1, items: [valueNode] };
    if (!items || items.cols !== 1) {
      issues.push('표 열의 모양');
      return { source, name: entry.name ?? `⟪${source}⟫`, unit, cells: [`= ⟪표 열의 모양⟫`], resultRef: attr(math, 'resultRef') ?? null, issues };
    }
    const values = [...items.items];
    while (values.length && isPlaceholder(values.at(-1))) values.pop();
    const cells = values.map((item) => {
      if (isPlaceholder(item)) return '';
      if (item.local === 'str') return textCell(textContent(item));
      const expr = converter.convert(item);
      const literal = expr.t === 'num' ? expr.text : expr.t === 'neg' && expr.x.t === 'num' ? `-${expr.x.text}` : null;
      if (literal !== null) return unitCell ? unitCell(literal) : literal;
      if (expr.t === 'qty' && !unitCell) return emit(expr);
      // 식 칸은 열의 단위를 식과 함께 묶어 옮긴다(단위 칸의 단위는 숫자 칸에만 붙는다).
      if (unitCell) return unitCell(emitFactor(expr));
      if (unit && temperatureUnit) return `= ${emit(temperatureOf(expr, unit))}`;
      if (unit) return `= ${emitFactor(expr)} * 1 ${unit}`;
      return `= ${emit(expr)}`;
    });
    issues.push(...converter.issues);
    this.defined.add(source);
    this.counts.math += 1;
    this.counts.defines += 1;
    return { source, name: entry.name ?? `⟪${source}⟫`, unit, cells: cells.length ? cells : [''], resultRef: attr(math, 'resultRef') ?? null, issues };
  }

  // ── Excel 구성 요소: Excel을 실행하지 않는다. 입력(좌변이 셀 글자인 정의)은 판정 표로, 출력은 옮기지 못한 값으로 둔다.
  excelComponent(node) {
    this.excelCount += 1;
    const number = this.excelCount;
    const inputs = [];
    const outputs = [];
    const inner = elements(node).filter((item) => item.local === 'regions');
    const maths = inner.flatMap((regions) => descendants(regions, (item) => item.local === 'math'));
    for (const math of maths) {
      const define = mathChildren(math).find((item) => item.local === 'define');
      const [lhs, rhs] = define ? mathChildren(define) : [];
      if (!lhs || !rhs) continue;
      const cell = excelCell(lhs);
      if (cell !== null) inputs.push({ cell, rhs, resultRef: attr(math, 'resultRef') ?? null });
      else if (lhs.local === 'id') outputs.push({ source: sourceName(lhs), target: textContent(rhs).trim().slice(0, 40) });
    }
    const componentRef = attr(node, 'resultRef') ?? attr(node.parent, 'resultRef') ?? null;
    // Excel 안의 수식은 summary.math에 넣지 않고 따로 센다.
    this.counts.excelInputs += inputs.length;
    this.counts.excelOutputs += outputs.length;
    const ignored = elements(node).filter((item) => item.local !== 'regions').map((item) => item.local);
    if (ignored.length) this.event('note', `Excel 구성 요소 ${number}의 표시 설정·저장된 통합 문서(${[...new Set(ignored)].join(', ')})는 쓰지 않았습니다. Excel은 실행하지 않습니다.`);
    const textInputs = [];
    const numberInputs = [];
    for (const input of inputs) {
      const converter = this.converter();
      const expr = converter.convert(input.rhs);
      const item = { ...input, expr, issues: converter.issues };
      (textLike(expr) ? textInputs : numberInputs).push(item);
    }
    const build = (list, cellLabel, valueLabel, kind) => {
      if (!list.length) return;
      const cellName = this.names.reserve(`엑셀${number}_${cellLabel}`);
      const valueName = this.names.reserve(`엑셀${number}_${valueLabel}`);
      const rows = list.map((item) => {
        const literal = item.expr.t === 'str' ? textCell(item.expr.v) : null;
        return [textCell(item.cell), literal ?? `= ${emit(item.expr)}`];
      });
      const location = this.sheet.table([{ name: cellName, unit: '', formula: null }, { name: valueName, unit: '', formula: null }], rows);
      this.counts.judgmentTables += 1;
      this.event('judgment', `Excel 구성 요소 ${number}의 입력 ${list.length}개를 판정 표(${cellName}, ${valueName})로 옮겼습니다. 입력값을 바꾸면 따라 바뀝니다.`, location);
      list.forEach((item, row) => {
        this.excel.push({ component: number, componentResultRef: componentRef, inputResultRef: item.resultRef, cell: item.cell, kind, expression: rows[row][1], location: { ...location, column: 1, row }, issues: item.issues, recomputed: null, status: null });
        if (item.issues.length) this.unsupported(`Excel 입력 ${item.cell}: 옮기지 못한 부분 ${item.issues.join(', ')}.`, { ...location, column: 1, row }, { kind: 'excel' });
      });
    };
    build(textInputs, '셀', '문구', 'text');
    build(numberInputs, '수치셀', '수치', 'number');
    for (const output of outputs) {
      const entry = this.names.get(output.source);
      const line = `${entry.name ?? `⟪${entry.reason}⟫`} := ⟪Excel 출력 ${output.target}⟫`;
      const location = this.sheet.calc(line);
      this.defined.add(output.source);
      this.unsupported(`Excel에서 새로 값을 얻는 출력(${output.target})은 지원 범위 밖입니다.`, location, { kind: 'excel-output', name: entry.name, text: line });
    }
    if (!inputs.length && !outputs.length) this.unsupportedRegion(`Excel 구성 요소 ${number}`, node);
  }
}

// Excel 입력의 좌변: 셀 글자("B2") 또는 셀 글자 색인(Excel["기록!C3"]). 아니면 null
function excelCell(lhs) {
  if (lhs.local === 'str') return textContent(lhs).trim();
  const parts = lhs.local === 'apply' && mathChildren(lhs)[0]?.local === 'indexer' ? mathChildren(lhs).slice(1)
    : lhs.local === 'indexer' ? mathChildren(lhs) : null;
  if (!parts) return null;
  const cell = parts.find((item) => item.local === 'str');
  return cell ? textContent(cell).trim() : null;
}

function textLike(expr) {
  switch (expr.t) {
    case 'str': return true;
    case 'paren': return textLike(expr.x);
    case 'block': {
      const local = expr.x.t === 'name' ? [...expr.defs].reverse().find((def) => def.name === expr.x.name) : null;
      return textLike(local ? local.expr : expr.x);
    }
    case 'call': return expr.fn === 'if' && expr.args.every((arg, index) => (index % 2 === 0 && index !== expr.args.length - 1) || textLike(arg));
    default: return false;
  }
}

// ── 대조

function itemsOf(blocks) {
  const items = [];
  const places = [];
  blocks.forEach((block, index) => {
    if (block.kind === 'calc') {
      block.code.split('\n').forEach((line, lineIndex) => {
        items.push(line);
        places.push({ block: index, line: lineIndex });
      });
    } else if (block.kind === 'table') {
      items.push(tableItem(tableFromCode({ code: block.code })));
      places.push({ block: index });
    }
  });
  return { items, places };
}

function namesOfExpression(text) {
  try {
    return freeNames(parseExpression(text)).map((use) => use.name);
  } catch {
    return [];
  }
}

// 항목마다 정의하는 이름과 쓰는 이름
function usage(item) {
  if (typeof item === 'string') {
    const line = parseLine(item);
    const defines = line.name ? [line.name] : [];
    if (!line.expr) return { defines, uses: [] };
    const bound = new Set(line.kind === 'fn' ? line.params : []);
    return { defines, uses: freeNames(line.expr, bound).map((use) => use.name) };
  }
  if (item.broken) return { defines: item.names ?? [], uses: [] };
  const defines = item.columns.map((column) => column.name.trim()).filter(Boolean);
  const own = new Set(defines);
  const uses = [];
  for (const column of item.columns) if (column.formula !== null && column.formula !== undefined) uses.push(...namesOfExpression(column.formula.replace(/^\s*=(?!=)/u, '')));
  for (const row of item.rows) for (const cell of row) if (String(cell).trim().startsWith('=')) uses.push(...namesOfExpression(String(cell).trim().slice(1)).filter((name) => !own.has(name)));
  return { defines, uses: uses.filter((name, index) => uses.indexOf(name) === index) };
}

function summarizeStored(stored) {
  if (!stored) return null;
  return {
    kind: stored.kind,
    shape: stored.kind === 'vector' ? [stored.values.length] : stored.kind === 'none' ? null : [],
    dims: stored.dims,
    values: stored.values ?? null,
    unitKnown: Boolean(stored.unitKnown),
    state: stored.state,
    warnings: stored.warnings,
    errors: stored.errors,
    ...(stored.why ? { why: stored.why } : {}),
  };
}

function summarizeComputed(value, factorsShown) {
  const computed = computedValue(value);
  if (!computed) return null;
  let text = null;
  try {
    text = resultText(present(value, null));
  } catch {
    text = null;
  }
  return { kind: computed.kind, shape: computed.shape, dims: computed.d ? [...computed.d] : null, values: computed.values ?? null, factors: factorsShown ?? null, text, ...(computed.bool ? { bool: true } : {}) };
}

function verify(blocks, checks, excel, results) {
  const { items, places } = itemsOf(blocks);
  const evaluated = evaluateSheet(items);
  const placeKey = (location) => `${location.block}:${location.line ?? ''}`;
  const itemAt = new Map(places.map((place, index) => [placeKey(place), index]));
  const uses = items.map(usage);
  // 이름을 정의한 가장 가까운 앞 항목
  const lastDefinition = new Map();
  const deps = items.map((_, index) => {
    const found = new Set();
    for (const name of uses[index].uses) if (lastDefinition.has(name)) found.add(lastDefinition.get(name));
    for (const name of uses[index].defines) lastDefinition.set(name, index);
    return [...found];
  });
  const unsupportedItems = new Set();
  items.forEach((item, index) => {
    const text = typeof item === 'string' ? item : JSON.stringify(item);
    if (text.includes('⟪')) unsupportedItems.add(index);
  });
  const failed = (index) => evaluated[index].status === 'error' || (evaluated[index].status === 'table' && evaluated[index].errors > 0);
  // 앞쪽(의존) 항목 가운데 문제 있는 것들
  const memo = new Map();
  const upstream = (index, seen = new Set()) => {
    if (memo.has(index)) return memo.get(index);
    const out = new Set();
    for (const dep of deps[index]) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      if (unsupportedItems.has(dep) || failed(dep)) out.add(dep);
      for (const more of upstream(dep, seen)) out.add(more);
    }
    memo.set(index, out);
    return out;
  };
  const rootCause = (index, extra = new Set()) => {
    const problems = [...new Set([...upstream(index), ...extra])];
    const roots = problems.filter((candidate) => ![...upstream(candidate)].length || unsupportedItems.has(candidate));
    const pick = (roots.length ? roots : problems).sort((a, b) => a - b)[0];
    return pick === undefined ? null : pick;
  };

  const checkAtItem = new Map();
  for (const check of checks) {
    const index = itemAt.get(placeKey(check.location));
    if (index !== undefined) {
      check.item = index;
      if (!checkAtItem.has(index)) checkAtItem.set(index, check);
    }
  }
  const causeOf = (index) => {
    if (index === null || index === undefined) return null;
    const check = checkAtItem.get(index);
    return { item: index, location: places[index], text: typeof items[index] === 'string' ? items[index] : '계산 표', ...(check ? { check: check.id } : {}) };
  };

  for (const check of checks) {
    const index = check.item;
    if (check.status === 'unsupported') continue;
    const result = index === undefined ? null : evaluated[index];
    let value = null;
    let factors = null;
    let computedError = null;
    if (result?.status === 'ok') {
      value = result.value;
      factors = result.shown?.factors ?? null;
    } else if (result?.status === 'table') {
      const column = result.columns[check.location.column];
      if (column?.status === 'ok') {
        value = column.value;
        factors = column.shown?.factors ?? null;
      } else computedError = column?.message ?? '표를 계산하지 못했습니다.';
    } else computedError = result?.message ?? '계산하지 못했습니다.';
    check.computed = value ? summarizeComputed(value, factors) : null;
    if (value && check.computed && result?.shown) check.computed.text = resultText(result.shown);
    const stored = check.resultRef === null ? null : results.get(String(check.resultRef)) ?? null;
    check.stored = summarizeStored(stored);
    const problems = upstream(index);
    const dependsUnsupported = [...problems].some((dep) => unsupportedItems.has(dep));
    if (computedError) {
      const cause = rootCause(index);
      Object.assign(check, {
        status: 'incomparable',
        reason: dependsUnsupported ? 'depends-unsupported' : 'calc-error',
        message: dependsUnsupported ? `옮기지 못한 앞 계산에 기대어 계산하지 않았습니다. ${computedError}` : `다시 계산하지 못했습니다: ${computedError}`,
        cause: causeOf(cause ?? index),
      });
      continue;
    }
    if (dependsUnsupported) {
      Object.assign(check, { status: 'incomparable', reason: 'depends-unsupported', message: '옮기지 못한 앞 계산을 참조하므로 원본과 맞는지 판정하지 않습니다.', cause: causeOf(rootCause(index)) });
      continue;
    }
    const compared = compareValues(stored, computedValue(value), { trusted: check.trusted !== false, display: check.display ?? null });
    Object.assign(check, compared);
    if (compared.status === 'mismatch') check.cause = null; // 아래에서 정한다
  }
  // 불일치의 첫 원인: 앞쪽에서 불일치·오류·옮기지 못한 항목 가운데 가장 앞의 뿌리. 없으면 자기 자신.
  const mismatchItems = new Set(checks.filter((check) => check.status === 'mismatch' && check.item !== undefined).map((check) => check.item));
  for (const check of checks) {
    if (check.status !== 'mismatch') continue;
    const index = check.item;
    const before = new Set();
    const walk = (at, seen = new Set()) => {
      for (const dep of deps[at]) {
        if (seen.has(dep)) continue;
        seen.add(dep);
        if (mismatchItems.has(dep) || unsupportedItems.has(dep) || failed(dep)) before.add(dep);
        walk(dep, seen);
      }
    };
    walk(index);
    const first = [...before].sort((a, b) => a - b)[0];
    check.cause = causeOf(first ?? index);
  }
  // 미지원 항목의 자리 정보
  for (const check of checks) {
    if (check.status === 'unsupported' && check.cause === undefined) check.cause = causeOf(check.item ?? null);
  }
  // Excel 입력의 다시 계산한 문구
  for (const entry of excel) {
    const index = itemAt.get(placeKey(entry.location));
    const result = index === undefined ? null : evaluated[index];
    const cell = result?.columns?.[1]?.cells?.[entry.location.row];
    if (entry.issues.length) entry.status = 'unsupported';
    else if (cell?.status === 'ok') {
      entry.status = 'ok';
      entry.recomputed = 'text' in cell.shown ? cell.shown.text : resultText(cell.shown);
    } else {
      entry.status = 'error';
      entry.message = cell?.message ?? result?.columns?.[1]?.message ?? '계산하지 못했습니다.';
    }
    delete entry.issues;
  }
  for (const check of checks) {
    delete check.item;
    if (check.cause === undefined) check.cause = null;
  }
  return evaluated;
}

// ── 진입점

// bytes: MCDX 파일의 바이트(Uint8Array/Buffer). fileName: 제목과 그림 이름에 쓸 파일 이름.
export function importMcdx(bytes, { fileName = '가져온 계산서.mcdx' } = {}) {
  let zip;
  try {
    zip = readZip(bytes);
  } catch (error) {
    throw new ImportError('not_mcdx', `MCDX 파일로 읽지 못했습니다. ${error.message}`);
  }
  const events = [];
  const pkg = new Package(zip, events);
  const title = String(fileName).replace(/^.*[\\/]/u, '').replace(/\.mcdx$/iu, '').trim() || '가져온 계산서';
  let worksheetPart;
  let worksheet;
  let results = new Map();
  let origin = 0;
  try {
    worksheetPart = findWorksheet(pkg);
    if (!worksheetPart) throw new ImportError('no_worksheet', '작업지(mathcad/worksheet.xml)가 없습니다. Mathcad Prime의 MCDX 파일인지 확인하세요.');
    worksheet = pkg.xml(worksheetPart);
    linkParents(worksheet);
    const settings = pkg.xml('mathcad/settings/calculation.xml');
    origin = arrayOrigin(settings, child(worksheet, 'settings'));
    const resultRoot = pkg.xml('mathcad/result.xml');
    if (resultRoot) {
      linkParents(resultRoot);
      results = readResults(resultRoot);
    }
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('broken_mcdx', `MCDX 안의 XML을 읽지 못했습니다. ${error.message}`);
  }
  const importer = new Importer(pkg, worksheetPart, { origin, results, title });
  const risky = zip.names.filter((name) => /vbaProject|oleObject|activeX|macro|\.bin$|\.dll$|\.exe$/iu.test(name));
  if (risky.length) importer.event('note', `MCDX에 든 매크로·OLE·실행 개체 ${risky.length}개는 열거나 실행하지 않았습니다.`);
  const external = [...pkg.relationships(worksheetPart).values()].filter((rel) => rel.external).length;
  if (external) importer.event('note', `외부 링크 ${external}개는 따라가지 않았습니다.`);
  if (!results.size) importer.event('note', '저장된 결과(result.xml)가 없어 원본 결과와 대조하지 않고 다시 계산만 했습니다.');
  try {
    importer.run(worksheet);
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('broken_mcdx', `작업지를 옮기지 못했습니다. ${error.message}`);
  }
  const blocks = importer.sheet.finish();
  verify(blocks, importer.checks, importer.excel, results);
  const verified = Object.fromEntries(STATUSES.map((status) => [status, importer.checks.filter((check) => check.status === status).length]));
  return {
    title,
    blocks,
    report: {
      format: 'litzmath-mcdx-import/1',
      origin: importer.origin,
      summary: { ...importer.counts, results: results.size, verified },
      events: importer.events,
      checks: importer.checks,
      excel: importer.excel,
    },
  };
}

// 가져오기 결과에서 문서 그림 입력({ key, mime, base64 })만 모은다.
export function importedImages(blocks) {
  return blocks.filter((block) => block.kind === 'figure').map((block) => block.image);
}

export { engineUnit };
