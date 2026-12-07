// 검사 전용: 합성 사양이 쓰는 리치오 정규 Markdown의 부분집합만 읽는다.
// 모르는 줄을 만나면 멈춘다. 표본에 새 모양을 넣으면 여기도 함께 고친다.

const CLAUSE = /^(?:부록 ([A-Z])\b|([A-Z](?:\.\d+)+|\d+(?:\.\d+)*)\s)/;

export const NORMATIVE_EXPRESSION =
  /\b(?:shall|must|should|may)\b|야\s*(?:한다|함|하며|하고|합니다)|\s수\s*있다|바람직하다/i;

export function headingClause(text) {
  const match = CLAUSE.exec(text);
  return match ? (match[1] ?? match[2]) : null;
}

export function splitSentences(text) {
  return text.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.length > 0);
}

// 블록마다 { kind, clause, text } 를 문서 순서로 낸다. text는 리치오가 보여 주는 글자다:
// 링크는 표시 글자, 그림·표 번호 참조는 대상의 표시(리치오처럼 "Table", NBSP, 번호), 미주 호출은 뺀다.
export function readSpec(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let index = 0;
  if (lines[0] === '---') {
    index = lines.indexOf('---', 1) + 1;
    if (index === 0) throw new Error('닫히지 않은 머리말');
  }

  const raw = [];
  const headings = [];
  const references = new Map();
  let clause = null;
  const fail = (message) => {
    throw new Error(`${index + 1}번째 줄: ${message}: ${lines[index]}`);
  };

  while (index < lines.length) {
    const line = lines[index];
    if (line === '') {
      index += 1;
    } else if (/^\([\w-]+\)=$/.test(line)) {
      index += 1;
    } else if (/^#{1,6} /.test(line)) {
      const text = line.replace(/^#+ /, '');
      clause = headingClause(text);
      if (clause === null) fail('조항 번호가 없는 제목');
      headings.push({ clause, text });
      index += 1;
    } else if (line.startsWith(':::{table}')) {
      const caption = line.slice(':::{table}'.length).trim();
      const options = readOptions();
      references.set(options.name, `Table ${options.enumerator}`);
      if (caption) raw.push({ kind: 'table-caption', clause, text: caption });
      while (lines[index] === '') index += 1;
      const rows = [];
      while (lines[index]?.startsWith('|')) rows.push(lines[index++]);
      if (rows.length < 2 || !/^\|(?: -+ \|)+$/.test(rows[1])) fail('표 격자가 아님');
      for (const row of [rows[0], ...rows.slice(2)]) {
        for (const cell of row.slice(1, -1).split('|')) {
          raw.push({ kind: 'table-cell', clause, text: cell.trim() });
        }
      }
      while (lines[index] !== ':::') {
        if (index >= lines.length) fail('닫히지 않은 표');
        if (lines[index] !== '') raw.push({ kind: 'table-note', clause, text: lines[index] });
        index += 1;
      }
      index += 1;
    } else if (line === ':::{figure}') {
      const options = readOptions();
      references.set(options.name, `Figure ${options.enumerator}`);
      while (lines[index] === '') index += 1;
      if (lines[index] !== '```{mermaid}') fail('mermaid 그림만 읽는다');
      index = lines.indexOf('```', index + 1) + 1;
      if (index === 0) fail('닫히지 않은 mermaid');
      const caption = [];
      while (lines[index] !== ':::') {
        if (index >= lines.length) fail('닫히지 않은 그림');
        if (lines[index] !== '') caption.push(lines[index]);
        index += 1;
      }
      index += 1;
      if (caption.length > 1) fail('캡션은 한 줄이어야 한다');
      if (caption.length === 1) raw.push({ kind: 'figure-caption', clause, text: caption[0] });
    } else if (/^> \[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/.test(line)) {
      index += 1;
      const body = [];
      while (lines[index]?.startsWith('> ')) body.push(lines[index++].slice(2));
      raw.push({ kind: 'admonition', clause, text: body.join('\n') });
    } else if (/^(?:-|\d+\.) /.test(line)) {
      while (/^(?:-|\d+\.) /.test(lines[index] ?? '')) {
        raw.push({ kind: 'list-item', clause, text: lines[index].replace(/^(?:-|\d+\.) /, '') });
        index += 1;
      }
    } else if (/^\[\^[\w-]+\]: /.test(line)) {
      const [, label, text] = /^\[\^([\w-]+)\]: (.*)$/.exec(line);
      raw.push({ kind: 'endnote', clause: null, label, text });
      index += 1;
    } else if (/^[:`|>{\[]/.test(line)) {
      fail('읽지 않는 모양');
    } else {
      const paragraph = [];
      while (lines[index] !== '' && index < lines.length) paragraph.push(lines[index++]);
      raw.push({ kind: 'paragraph', clause, text: paragraph.join('\n') });
    }
  }

  // 미주의 조항은 처음 부르는 블록의 조항이다.
  for (const block of raw) {
    if (block.kind !== 'endnote') continue;
    const caller = raw.find((other) => other.kind !== 'endnote' && other.text.includes(`[^${block.label}]`));
    if (!caller) throw new Error(`부르는 곳이 없는 미주 ${block.label}`);
    block.clause = caller.clause;
  }

  const blocks = raw.map(({ kind, clause: at, text }) => ({ kind, clause: at, text: visibleText(text) }));
  return { headings, blocks };

  function readOptions() {
    index += 1;
    const options = {};
    while (/^:\w+: /.test(lines[index])) {
      const [, key, value] = /^:(\w+): (.*)$/.exec(lines[index]);
      options[key] = value;
      index += 1;
    }
    if (!options.name || !options.enumerator) fail('이름표와 고정 번호가 필요하다');
    return options;
  }

  function visibleText(text) {
    return text
      .replace(/\{numref\}`([\w-]+)`/g, (whole, label) => {
        if (!references.has(label)) throw new Error(`대상이 없는 참조 ${label}`);
        return references.get(label);
      })
      .replace(/\[\^[\w-]+\]/g, '')
      .replace(/\[([^\]]+)\]\(#[\w-]+\)/g, '$1')
      .replace(/\\([!-/:-@[-`{-~])/g, '$1');
  }
}
