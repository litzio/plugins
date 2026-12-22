// 작은 XML 읽개. MCDX 안의 XML(작업지, 결과, 설정, 관계, XAML)만 읽는다.
// DTD·엔터티 선언은 받지 않고(엔터티 확장 공격을 막는다), 미리 정한 다섯 엔터티와 숫자 문자 참조만 푼다.
// 결과 나무: { name, local, ns, attrs: { 원래 이름: 값 }, children: [요소 또는 글자] }.
// 속성 이름의 접두어는 지우지 않는다. 요소 이름공간은 xmlns 선언으로 푼다.

export class XmlError extends Error {}

const LIMITS = { depth: 256, nodes: 2_000_000 };
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const NAME = /^[^\s/>=<"']+/u;

function decode(text, at) {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);?/gu, (whole, body) => {
    if (!whole.endsWith(';')) throw new XmlError(`XML의 ${at}번째 글자 근처에 끝나지 않은 엔터티가 있습니다.`);
    if (body[0] === '#') {
      const code = body[1] === 'x' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) throw new XmlError('XML의 문자 참조가 올바르지 않습니다.');
      return String.fromCodePoint(code);
    }
    if (!(body in ENTITIES)) throw new XmlError(`XML에 알 수 없는 엔터티 &${body};가 있습니다.`);
    return ENTITIES[body];
  });
}

function localOf(name) {
  const colon = name.indexOf(':');
  return colon >= 0 ? name.slice(colon + 1) : name;
}

function prefixOf(name) {
  const colon = name.indexOf(':');
  return colon >= 0 ? name.slice(0, colon) : '';
}

// bytes(Uint8Array) 또는 글자를 읽는다. UTF-8(BOM 허용)과 UTF-16(BOM)만 받는다.
export function textOf(bytes) {
  if (typeof bytes === 'string') return bytes;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new XmlError('XML이 UTF-8 글자가 아닙니다.');
  }
}

export function parseXml(input, limits = {}) {
  const { depth: maxDepth, nodes: maxNodes } = { ...LIMITS, ...limits };
  const text = textOf(input);
  let at = 0;
  let count = 0;
  const root = { name: '#document', local: '#document', ns: null, attrs: {}, children: [] };
  const stack = [{ element: root, scope: new Map([['xml', 'http://www.w3.org/XML/1998/namespace']]) }];
  const fail = (message) => new XmlError(`${message} (XML ${at}번째 글자 근처)`);
  while (at < text.length) {
    const lt = text.indexOf('<', at);
    const top = stack.at(-1);
    if (lt < 0 || lt > at) {
      const chunk = text.slice(at, lt < 0 ? text.length : lt);
      if (stack.length === 1) {
        if (chunk.trim()) throw fail('뿌리 요소 밖에 글자가 있습니다.');
      } else {
        top.element.children.push(decode(chunk, at));
        count += 1;
      }
      if (lt < 0) break;
      at = lt;
      continue;
    }
    if (text.startsWith('<!--', at)) {
      const end = text.indexOf('-->', at + 4);
      if (end < 0) throw fail('닫히지 않은 주석이 있습니다.');
      at = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', at)) {
      const end = text.indexOf(']]>', at + 9);
      if (end < 0) throw fail('닫히지 않은 CDATA가 있습니다.');
      if (stack.length === 1) throw fail('뿌리 요소 밖에 CDATA가 있습니다.');
      top.element.children.push(text.slice(at + 9, end));
      at = end + 3;
      continue;
    }
    if (text.startsWith('<?', at)) {
      const end = text.indexOf('?>', at + 2);
      if (end < 0) throw fail('닫히지 않은 처리 명령이 있습니다.');
      at = end + 2;
      continue;
    }
    if (text.startsWith('<!', at)) throw fail('DTD나 엔터티 선언은 받지 않습니다.');
    if (text[at + 1] === '/') {
      const end = text.indexOf('>', at);
      if (end < 0) throw fail('닫는 태그가 끝나지 않았습니다.');
      const name = text.slice(at + 2, end).trim();
      if (stack.length === 1 || top.element.name !== name) throw fail(`닫는 태그 </${name}>가 여는 태그와 맞지 않습니다.`);
      stack.pop();
      at = end + 1;
      continue;
    }
    // 여는 태그
    at += 1;
    const nameMatch = NAME.exec(text.slice(at, at + 512));
    if (!nameMatch) throw fail('태그 이름이 없습니다.');
    const name = nameMatch[0];
    at += name.length;
    const attrs = {};
    let selfClosing = false;
    for (;;) {
      while (/\s/u.test(text[at] ?? '')) at += 1;
      if (at >= text.length) throw fail('태그가 끝나지 않았습니다.');
      if (text[at] === '>') {
        at += 1;
        break;
      }
      if (text.startsWith('/>', at)) {
        at += 2;
        selfClosing = true;
        break;
      }
      const attrMatch = NAME.exec(text.slice(at, at + 512));
      if (!attrMatch) throw fail('속성 이름이 없습니다.');
      const attrName = attrMatch[0];
      at += attrName.length;
      while (/\s/u.test(text[at] ?? '')) at += 1;
      if (text[at] !== '=') throw fail(`속성 ${attrName}에 값이 없습니다.`);
      at += 1;
      while (/\s/u.test(text[at] ?? '')) at += 1;
      const quote = text[at];
      if (quote !== '"' && quote !== "'") throw fail(`속성 ${attrName}의 값에 따옴표가 없습니다.`);
      const end = text.indexOf(quote, at + 1);
      if (end < 0) throw fail(`속성 ${attrName}의 값이 끝나지 않았습니다.`);
      if (Object.hasOwn(attrs, attrName)) throw fail(`속성 ${attrName}을 두 번 썼습니다.`);
      attrs[attrName] = decode(text.slice(at + 1, end), at).replace(/[\t\n\r]/gu, ' ');
      at = end + 1;
    }
    if (stack.length === 1 && root.children.some((child) => typeof child !== 'string')) throw fail('뿌리 요소가 둘 이상입니다.');
    const scope = new Map(top.scope);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'xmlns') scope.set('', value);
      else if (key.startsWith('xmlns:')) scope.set(key.slice(6), value);
    }
    const prefix = prefixOf(name);
    const ns = scope.get(prefix) ?? null;
    if (prefix && ns === null) throw fail(`이름공간 접두어 ${prefix}가 선언되지 않았습니다.`);
    const element = { name, local: localOf(name), ns, attrs, children: [] };
    count += 1;
    if (count > maxNodes) throw fail('XML 노드가 너무 많습니다.');
    top.element.children.push(element);
    if (!selfClosing) {
      if (stack.length > maxDepth) throw fail('XML이 너무 깊게 겹쳐 있습니다.');
      stack.push({ element, scope });
    }
  }
  if (stack.length > 1) throw new XmlError(`<${stack.at(-1).element.name}> 태그가 닫히지 않았습니다.`);
  const documentElement = root.children.find((child) => typeof child !== 'string');
  if (!documentElement) throw new XmlError('XML에 뿌리 요소가 없습니다.');
  return documentElement;
}

// ── 나무 다루기

export const elements = (node) => (node?.children ?? []).filter((child) => typeof child !== 'string');
export const childrenNamed = (node, local) => elements(node).filter((child) => child.local === local);
export const child = (node, local) => elements(node).find((item) => item.local === local) ?? null;

export function descendants(node, predicate, out = []) {
  for (const item of elements(node)) {
    if (predicate(item)) out.push(item);
    descendants(item, predicate, out);
  }
  return out;
}

// 요소 안의 글자 전체
export function textContent(node) {
  if (typeof node === 'string') return node;
  return (node?.children ?? []).map(textContent).join('');
}

// 접두어와 관계없이 속성 하나(로컬 이름 기준)
export function attr(node, local) {
  if (!node) return undefined;
  if (Object.hasOwn(node.attrs, local)) return node.attrs[local];
  const key = Object.keys(node.attrs).find((name) => localOf(name) === local);
  return key === undefined ? undefined : node.attrs[key];
}
