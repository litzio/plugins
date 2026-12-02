// Word structure (docx.mjs) → Litzio authoring blocks and the list of places to check.
export const WARNING_KINDS = [
  ["merged", "병합을 푼 표"],
  ["joined", "칸 안 목록을 줄로 적은 표"],
  ["image-failed", "그림을 옮기지 못함"],
  ["image-moved", "표 밖으로 뺀 그림"],
  ["ref-missing", "대상을 찾지 못한 참조"],
  ["math", "수식을 글자로 둠"],
  ["textbox", "글상자"],
  ["note", "확인할 각주·미주"],
  ["other", "바꿔 적은 그 밖의 것"],
];
const LIST_ITEMS = 100;

const SYMBOL = {
  0x22: "∀", 0x24: "∃", 0x27: "∋", 0x2a: "∗", 0x2d: "−", 0x40: "≅", 0x5c: "∴", 0x5e: "⊥", 0x7e: "∼",
  0xa2: "′", 0xa3: "≤", 0xa5: "∞", 0xab: "↔", 0xac: "←", 0xad: "↑", 0xae: "→", 0xaf: "↓", 0xb0: "°", 0xb1: "±",
  0xb2: "″", 0xb3: "≥", 0xb4: "×", 0xb5: "∝", 0xb6: "∂", 0xb7: "•", 0xb8: "÷", 0xb9: "≠", 0xba: "≡", 0xbb: "≈",
  0xbc: "…", 0xc4: "⊗", 0xc5: "⊕", 0xc6: "∅", 0xc7: "∩", 0xc8: "∪", 0xce: "∈", 0xcf: "∉", 0xd0: "∠", 0xd1: "∇",
  0xd6: "√", 0xd7: "⋅", 0xd8: "¬", 0xd9: "∧", 0xda: "∨", 0xdb: "⇔", 0xdc: "⇐", 0xde: "⇒", 0xe5: "∑", 0xf2: "∫",
};
"ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ".split("").forEach((c, i) => { SYMBOL[0x41 + i] = c; });
"αβχδεφγηιϕκλμνοπθρστυϖωξψζ".split("").forEach((c, i) => { SYMBOL[0x61 + i] = c; });
const WINGDINGS = { 0x9f: "•", 0xa7: "▪", 0x6c: "●", 0x6e: "■", 0xd8: "➢", 0xfc: "✓", 0xfb: "✗", 0xfe: "☑", 0xe8: "➔" };
export const symbolChar = (font, code) => (/^symbol$/i.test(font) ? SYMBOL : /^wingdings$/i.test(font) ? WINGDINGS : {})[code];

const LIST_STYLES = { decimal: "decimal", lowerLetter: "lower-alpha", upperLetter: "upper-alpha", lowerRoman: "lower-roman", upperRoman: "upper-roman" };
// "Table 3", "Figure 6.6.4-VII", "표 2-1": the kind word and the number Word's SEQ field wrote.
const CAPTION = /^\s*([Tt]able|TABLE|[Ff]igure|FIGURE|[Ff]ig\.?|표|그림)\s*((?:[A-Z]?\d+|[IVXLC]+)(?:[-.‑–](?:\d+|[IVXLC]+|[A-Za-z]))*)(?![\w])\s*(?:[:.\-–—]\s*)?/;
const captionKind = text => {
  const m = text.match(CAPTION);
  return m ? (/^(table|표)$/i.test(m[1]) ? "table" : "figure") : null;
};
const NOTE_LABEL = /^note(?:\s+(\d+))?[\s\p{P}]*$/iu;

const noteText = note => "[" + (note.display || (note.type === "footnote" ? "각주 " : "미주 ") + (note.id ?? "?")) + "]";
const plain = runs => runs.map(r => r.text ?? (r.note && !r.note.special ? noteText(r.note) : r.runs ? plain(r.runs) : "")).join("");
const short = (text, n = 48) => { const t = text.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const imagesOf = runs => runs.flatMap(r => r.image ? [r.image] : r.runs ? imagesOf(r.runs) : []);
const separator = n => n.suffix === "nothing" ? "" : " ";

function dropChars(runs, n) {
  const out = [];
  for (const r of runs) {
    if (n <= 0) { out.push(r); continue; }
    if (r.text !== undefined) {
      if (r.text.length <= n) n -= r.text.length;
      else { out.push({ ...r, text: r.text.slice(n) }); n = 0; }
    } else if (r.runs) {
      const len = plain(r.runs).length;
      if (len <= n) n -= len;
      else { out.push({ ...r, runs: dropChars(r.runs, n) }); n = 0; }
    } else out.push(r);
  }
  return out;
}

// Runs → Core InlineContent. Formatting marks never begin or end with spaces.
// Headings and captions take links = false: a REF inside them stays its result text.
function inline(runs, { breaks = false, cell = false, links = true, resolve, missing, note, inLink = false } = {}) {
  const out = [];
  const textNodes = (text, f) => {
    if (!text) return;
    const parts = breaks ? text.split("\n") : [text.replace(/\n/g, " ")];
    parts.forEach((part, i) => {
      if (i) out.push({ kind: "break" });
      const m = part.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (m[1]) out.push({ kind: "text", text: m[1] });
      if (m[2]) {
        let node = { kind: "text", text: m[2] };
        if (f.sup) node = { kind: "superscript", children: [node] };
        else if (f.sub) node = { kind: "subscript", children: [node] };
        if (f.i) node = { kind: "emphasis", children: [node] };
        if (f.b) node = { kind: "strong", children: [node] };
        out.push(node);
      }
      if (m[3]) out.push({ kind: "text", text: m[3] });
    });
  };
  for (const r of runs) {
    if (r.text !== undefined) textNodes(r.text, r);
    else if (r.note && !r.note.special) {
      const ref = note?.(r.note, inLink);
      if (ref) out.push(ref);
    }
    else if (r.link && !links) out.push(...inline(r.runs, { breaks, note }));
    else if (r.link) {
      const url = r.link.bookmark ? resolve?.(r.link.bookmark) : /^(https?:|mailto:)/i.test(r.link.url || "") ? r.link.url : null;
      const children = inline(r.runs, { breaks: cell, cell, note, inLink: !!url });
      if (r.link.bookmark && !url && plain(r.runs).trim()) missing?.(r.link.bookmark, plain(r.runs));
      if (url && children.length) out.push({ kind: "link", url: url.startsWith("#") || !r.link.bookmark ? url : "#" + url, children });
      else out.push(...children);
    }
  }
  return tidy(out, cell);
}

const same = (a, b) => a.kind === b.kind && ["strong", "emphasis", "superscript", "subscript"].includes(a.kind);
function tidy(nodes, keepBreaks = false) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.kind === "text" && last?.kind === "text") last.text += n.text;
    else if (n.kind === "link" && last?.kind === "link" && last.url === n.url) last.children = tidy([...last.children, ...n.children]);
    else if (last && same(last, n)) last.children = tidy([...last.children, ...n.children]);
    else if (last?.kind === "text" && !last.text.trim() && out.length > 1 && same(out.at(-2), n)) {
      out.pop();
      out.at(-1).children = tidy([...out.at(-1).children, last, ...n.children]);
    }
    else out.push(n.children ? { ...n, children: [...n.children] } : { ...n });
  }
  if (!keepBreaks) {
    while (out[0]?.kind === "break") out.shift();
    while (out.at(-1)?.kind === "break") out.pop();
  }
  if (out[0]?.kind === "text") out[0].text = out[0].text.trimStart();
  if (out.at(-1)?.kind === "text") out.at(-1).text = out.at(-1).text.trimEnd();
  return out.filter(n => n.kind !== "text" || n.text);
}
const textOf = nodes => nodes.map(n => n.text ?? (n.children ? textOf(n.children) : n.kind === "break" ? " " : "")).join("");

function prepareNotes(doc) {
  const definitions = new Map();
  const refs = new Map((doc.noteRefs || []).map(ref => [ref.key, ref]));
  const reserved = new Set([...refs.values()].map(ref => ref.display).filter(Boolean));
  const used = new Set();
  for (const [key, source] of doc.definitions || []) {
    const ref = refs.get(key), parts = [], reasons = [];
    let rich = false;
    const visit = items => {
      for (const item of items) {
        if (item.type === "table") {
          rich = true;
          for (const cell of new Set(item.rows.flat())) visit(cell.items);
          continue;
        }
        const runs = [...(item.number?.marker ? [{ text: item.number.marker + " " }] : []), ...item.runs];
        const addPictures = runs => runs.flatMap(run => run.image
          ? [{ text: "[그림" + (run.image.alt ? ": " + run.image.alt : "") + "]" }]
          : run.runs ? [{ ...run, runs: addPictures(run.runs) }] : [run]);
        if (imagesOf(runs).length || item.number || item.textboxes.length || item.math || item.unknownSymbols) rich = true;
        const content = inline(addPictures(runs), { breaks: true });
        if (textOf(content).trim()) parts.push(content);
        item.textboxes.forEach(visit);
      }
    };
    visit(source.items);
    const content = parts.flatMap((part, i) => i ? [{ kind: "break" }, ...part] : part);
    if (rich) reasons.push("각주·미주의 표·그림 또는 기타 구조를 글자로 옮겼습니다.");
    let label;
    if (ref && content.length) {
      const display = ref.display;
      const usable = !ref.uncertain && display && /^[^\s\[\]\\]+$/u.test(display);
      if (usable && !used.has(display)) {
        label = display;
      } else {
        const base = usable ? display : "word-" + key.replace(/[^a-z0-9-]/gi, "-");
        label = base;
        for (let i = 2; reserved.has(label) || used.has(label); i++) label = base + "-" + i;
        reasons.push(ref.uncertain
          ? "원문 표시를 파일에서 확정할 수 없어 별도 이름표를 붙였습니다."
          : "원문 표시 " + noteText(ref) + "가 겹치거나 이름표로 쓸 수 없어 별도 이름표를 붙였습니다.");
      }
      used.add(label);
    }
    definitions.set(key, { label, content, type: source.type, ref, notice: reasons.join(" ") });
  }
  return definitions;
}

function usedNoteLabels(blocks) {
  const labels = new Set();
  const visit = value => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") {
      if (value.kind === "footnote") labels.add(value.label);
      else Object.values(value).forEach(visit);
    }
  };
  blocks.forEach(visit);
  return labels;
}

function tableList(paragraphs) {
  const stack = [];
  let root;
  for (const { body, number: n, marker } of paragraphs) {
    const ordered = n.fmt === "decimal" && n.marker === n.count + "." && Number.isSafeInteger(n.count) && n.count > 0;
    if (!ordered && !(n.fmt === "bullet" && marker === "•")) return null;
    const level = n.ilvl ?? 0;
    while (stack.length && stack.at(-1).level > level) stack.pop();
    let current = stack.at(-1);
    if (current?.level !== level) {
      const list = { ordered, ...(ordered ? { start: n.count } : {}), items: [] };
      if (!root) root = list;
      else {
        const parent = current?.list.items.at(-1);
        if (!parent || parent.list) return null;
        parent.list = list;
      }
      current = { level, list };
      stack.push(current);
    }
    const { list } = current;
    if (list.ordered !== ordered || list.items.length >= LIST_ITEMS || (ordered && n.count !== list.start + list.items.length)) return null;
    list.items.push({ content: body });
  }
  return root;
}

function complexCell(paragraphs) {
  const blocks = [];
  let joined = false;
  for (let i = 0; i < paragraphs.length;) {
    const p = paragraphs[i++];
    if (!p.number) {
      blocks.push({ kind: "paragraph", content: p.body });
      continue;
    }
    const run = [p];
    while (paragraphs[i]?.number && paragraphs[i].number.numId === p.number.numId) run.push(paragraphs[i++]);
    const list = tableList(run);
    if (list) blocks.push({ kind: "list", list });
    else {
      joined = true;
      blocks.push(...run.map(item => ({ kind: "paragraph", content: item.line })));
    }
  }
  if (!blocks.length) blocks.push({ kind: "paragraph", content: [] });
  return { blocks, joined };
}

function complexGrid(table, width, limits, content) {
  const grid = table.rows;
  const headerRows = table.headerRows || 1;
  const rowLimit = Math.min(limits.tableRows, Math.floor(limits.tableCells / width));
  if (width > limits.tableColumns || headerRows > rowLimit || (headerRows === rowLimit && grid.length > rowLimit))
    return { reason: "표의 열 또는 머리글 행이 저장 한도를 넘어 기존 표 형태로 옮겼습니다." };
  const spots = new Map();
  const rows = grid.map(() => ({ cells: [] }));
  let joined = 0;
  for (let r = 0; r < grid.length; r++) {
    for (let column = 0; column < width; column++) {
      const source = grid[r][column];
      const spot = spots.get(source);
      if (spot) {
        if (column < spot.cell.column || column >= spot.cell.column + spot.cell.colspan || r >= spot.end)
          return { reason: "병합 범위가 직사각형 칸을 이루지 않아 값을 반복해 옮겼습니다." };
        continue;
      }
      let colspan = 1, rowspan = 1;
      if (source) {
        while (grid[r][column + colspan] === source) colspan++;
        while (grid[r + rowspan]?.[column] === source) rowspan++;
      }
      const end = r + rowspan;
      if (r < headerRows && end > headerRows)
        return { reason: "머리글과 본문을 가로지르는 병합을 풀어 값을 반복했습니다." };
      const perPart = rowLimit - headerRows;
      if (r >= headerRows && Math.floor((r - headerRows) / perPart) !== Math.floor((end - 1 - headerRows) / perPart))
        return { reason: "표를 나누는 경계를 가로지르는 병합을 풀어 값을 반복했습니다." };
      for (let row = r + 1; row < end; row++) {
        for (let col = column; col < column + colspan; col++) {
          if (grid[row][col] !== source)
            return { reason: "병합 범위가 직사각형 칸을 이루지 않아 값을 반복해 옮겼습니다." };
        }
      }
      const { blocks, joined: flattened } = complexCell(content.get(source)?.paragraphs || []);
      if (flattened) joined++;
      const cell = { column, rowspan, colspan, blocks };
      if (source) spots.set(source, { cell, end });
      rows[r].cells.push(cell);
    }
  }
  const header = rows.slice(0, headerRows), chunks = [];
  const perPart = rowLimit - headerRows;
  for (let i = headerRows; i === headerRows || i < rows.length; i += perPart) {
    chunks.push({ grid: "complex", headerRows, rows: [...header, ...rows.slice(i, i + perPart)] });
    if (!perPart) break;
  }
  return { chunks, joined };
}

const listItemCount = list => list.items.reduce((sum, item) => sum + 1 + (item.list ? listItemCount(item.list) : 0), 0);
function authoringBlockCount(block) {
  if (block.kind === "list") return 1 + listItemCount(block);
  if (block.grid !== "complex") return 1;
  return 1 + block.rows.reduce((sum, row) => sum + row.cells.reduce((total, cell) =>
    total + cell.blocks.reduce((count, part) => count + 1 + (part.kind === "list" ? listItemCount(part.list) : 0), 0), 0), 0);
}

// limits: the table limits of the document authoring the SDK exports (DOCUMENT_AUTHORING_LIMITS).
export function convert(doc, options = {}) {
  return convertDocument(doc, options, new Set());
}

function convertDocument(doc, { noteAdmonitions = true, complexTables = true, limits }, blockLimitFallbacks) {
  const units = [], warnings = [], records = new Map(), toc = [];
  const definitions = prepareNotes(doc);
  let heading = "";
  const warn = (kind, unit, label, detail) => warnings.push({ kind, unit, label: short(label || heading || "문서 처음"), detail });

  // Pass 1: decide what each Word paragraph and table becomes.
  function structure(items, context) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.type === "table") {
        const unit = { type: "table", item: it, record: { kind: "table" }, heading, hiddenBefore: hiddenOnly };
        hiddenOnly = 0;
        it.bookmarks.forEach(b => records.set(b, unit.record));
        units.push(unit);
        continue;
      }
      if (it.toc) { toc.push(it); continue; }
      const images = imagesOf(it.runs), text = plain(it.runs).trim();
      if (!text && !images.length && !it.textboxes.length && it.hidden) { hiddenOnly++; continue; }
      // Word shows nothing of an empty paragraph whose mark is hidden, not even its number; the
      // number still counts, so the next heading keeps the number Word shows.
      if (!text && !images.length && !it.textboxes.length && it.markHidden && it.number) {
        hiddenNumbers.count++;
        hiddenNumbers.next ??= units.length;
        continue;
      }
      // The title line of a table of contents goes with it.
      if (it.tocTitle && !it.number && !images.length) {
        let j = i + 1;
        while (j < items.length && items[j].type === "p" && !items[j].toc && !plain(items[j].runs).trim() && !imagesOf(items[j].runs).length) j++;
        if (items[j]?.toc) continue;
      }
      const before = units.length;
      if (it.level && it.level <= 6 && (text || it.number?.marker)) {
        const unit = { type: "heading", item: it, record: { kind: "heading", number: it.number?.marker }, heading };
        it.bookmarks.forEach(b => records.set(b, unit.record));
        units.push(unit);
        heading = short((it.number?.marker ? it.number.marker + " " : "") + text, 40);
      } else if (it.caption && text) {
        units.push({ type: "caption", item: it, heading, kind: captionKind(text) });
      } else if (it.number && it.number.fmt !== "none" && text && !it.level) {
        units.push({ type: "list", item: it, heading });
      } else if (text) {
        units.push({ type: "paragraph", item: it, heading });
      }
      images.forEach((image, n) => {
        const unit = { type: "figure", item: it, image, record: { kind: "figure" }, heading, inText: !!text };
        if (n === 0 && !text) it.bookmarks.forEach(b => records.set(b, unit.record));
        units.push(unit);
      });
      if (units.length > before && hiddenOnly) { units[before].hiddenBefore = hiddenOnly; hiddenOnly = 0; }
      for (const box of it.textboxes) {
        const start = units.length;
        structure(box, "textbox");
        if (units.length > start) units[start].textbox = true;
      }
    }
  }
  let hiddenOnly = 0;
  const hiddenNumbers = { count: 0, next: undefined };
  structure(doc.items, "body");

  // Captions go to the neighbouring table or figure, preferring the kind their number names.
  const neighbours = i => [units[i - 1], units[i + 1]].filter(u => u && (u.type === "table" || u.type === "figure") && !u.caption);
  units.forEach((u, i) => {
    if (u.type !== "caption") return;
    const options = neighbours(i);
    const pick = options.find(o => o.type === u.kind) || (options.length === 1 && !u.kind ? options[0] : null)
      || (!u.kind ? options.find(o => (o.type === "table") === (o === units[i + 1])) : null);
    if (!pick) { u.type = "paragraph"; return; }
    pick.caption = u;
    u.above = pick === units[i + 1];
    u.type = "consumed";
    if (u.hiddenBefore) pick.hiddenBefore = (pick.hiddenBefore || 0) + u.hiddenBefore;
    u.item.bookmarks.forEach(b => records.set(b, pick.record));
  });

  // Labels only for targets something links to.
  const referenced = new Set();
  const collectLinks = runs => { for (const r of runs) if (r.link?.bookmark) referenced.add(r.link.bookmark); else if (r.runs) collectLinks(r.runs); };
  const visitItems = items => {
    for (const it of items) {
      if (it.type === "table") for (const row of it.rows) for (const c of row) visitItems(c.items);
      else if (!it.toc) {
        // Links inside headings and captions stay text, so they label nothing.
        if (!it.caption && !(it.level && it.level <= 6 && it.context !== "cell")) collectLinks(it.runs);
        it.textboxes.forEach(visitItems);
      }
    }
  };
  visitItems(doc.items);
  const used = new Set();
  let counter = 0;
  const labelFor = (record, hint) => {
    if (record.label) return record.label;
    let base = (record.kind === "heading" ? "sec-" : record.kind === "table" ? "tbl-" : "fig-") +
      (hint || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (/-$/.test(base)) base += ++counter;
    let label = base, n = 2;
    while (used.has(label)) label = base + "-" + n++;
    used.add(label);
    return (record.label = label);
  };

  const stats = { refs: { total: 0, linked: 0, text: 0 }, images: { total: 0, byType: {} } };
  let missingHere = [];
  const resolve = bookmark => {
    stats.refs.total++;
    const record = records.get(bookmark);
    if (record?.label) { stats.refs.linked++; return "#" + record.label; }
    stats.refs.text++;
    return null;
  };
  const missing = (bookmark, text) => missingHere.push(text.trim());
  for (const [b, r] of records) if (referenced.has(b) && !r.label) r.wanted = true;

  // Pass 2: blocks.
  const blocks = [], images = [], noteTables = new Map(), complexCosts = [];
  let listRun = [];
  const emit = (unit, block) => {
    blocks.push(block);
    unit.block ??= blocks.length - 1;
    if (unit.hiddenBefore) warn("other", blocks.length - 1, unit.heading, "바로 앞의 숨긴 내용만 있는 문단 " + unit.hiddenBefore + "개를 옮기지 않았습니다.");
    unit.hiddenBefore = 0;
    return blocks.length - 1;
  };
  let notesHere = new Set();
  const note = (ref, inLink) => {
    const def = definitions.get(ref.key);
    if (!def?.label || inLink) {
      notesHere.add(inLink ? "링크 안 호출을 글자로 두었습니다." : "정의가 없거나 비어 있는 호출을 글자로 두었습니다.");
      return { kind: "text", text: noteText(ref) };
    }
    if (def.notice) notesHere.add(def.notice);
    return { kind: "footnote", label: def.label };
  };
  const content = (runs, breaks, cell = false) => inline(runs, { breaks, cell, resolve, missing, note });
  const title = (runs, breaks = false) => inline(runs, { breaks, links: false, note });
  const afterBlock = (index, unit) => {
    if (missingHere.length) warn("ref-missing", index, unit.caption ? plain(unit.caption.item.runs) : unit.heading, missingHere.map(t => "‘" + short(t, 24) + "’").join(", "));
    missingHere = [];
    if (notesHere.size) warn("note", index, unit.heading, [...notesHere].join(" "));
    notesHere = new Set();
  };
  const itemWarnings = (index, unit) => {
    const it = unit.item;
    if (it.math) warn("math", index, unit.heading, "수식 " + it.math + "개");
    if (it.hidden) warn("other", index, unit.heading, "숨긴 내용 " + it.hidden + "곳을 옮기지 않았습니다.");
    if (it.unknownSymbols) warn("other", index, unit.heading, "기호 글꼴 문자 " + it.unknownSymbols + "개를 바꾸지 못해 원래 코드로 두었습니다.");
  };
  const caption = unit => {
    if (!unit.caption) return { enumerated: false, caption: "" };
    const runs = unit.caption.item.runs, text = plain(runs), m = text.match(CAPTION);
    if (m && captionKind(text) === unit.type) {
      const enumerator = m[2];
      if (unit.record.wanted) labelFor(unit.record, enumerator);
      return { enumerator, caption: title(dropChars(runs, m[0].length)) };
    }
    if (unit.record.wanted) labelFor(unit.record, "");
    return { enumerated: false, caption: title(runs) };
  };
  // Labels must exist before any block links to them, including earlier blocks.
  for (const u of units) {
    if (!u.record?.wanted) continue;
    if (u.type === "heading") labelFor(u.record, u.record.number || "");
    else {
      const text = u.caption ? plain(u.caption.item.runs) : "", m = text.match(CAPTION);
      labelFor(u.record, m && captionKind(text) === u.type ? m[2] : "");
    }
  }

  const listInfo = it => {
    const n = it.number, ordered = LIST_STYLES[n.fmt] && new RegExp("^%" + (n.ilvl + 1) + "([.)])$").exec(n.text);
    if (ordered) return { ordered: true, style: LIST_STYLES[n.fmt], delimiter: ordered[1], start: n.count };
    if (n.fmt === "bullet") return { ordered: false };
    return { ordered: false, marker: n.marker };
  };

  for (const unit of units) {
    const it = unit.item;
    if (unit.type !== "list") listRun = [];
    if (unit.type === "consumed") continue;
    if (unit.type === "heading") {
      if (unit.record.label) emit(unit, { kind: "target", label: unit.record.label });
      const number = it.number?.marker ? it.number.marker + separator(it.number) : "";
      const index = emit(unit, { kind: "heading", level: it.level, content: tidy([{ kind: "text", text: number }, ...title(it.runs)]) });
      itemWarnings(index, unit);
      afterBlock(index, unit);
    } else if (unit.type === "paragraph" || unit.type === "caption") {
      const index = emit(unit, { kind: "paragraph", content: it.caption ? title(it.runs, true) : content(it.runs, true) });
      if (it.level > 6) warn("other", index, unit.heading, "개요 수준 " + it.level + " 제목을 문단으로 옮겼습니다.");
      if (unit.textbox) warn("textbox", index, unit.heading, short(plain(it.runs), 32));
      itemWarnings(index, unit);
      afterBlock(index, unit);
    } else if (unit.type === "list") {
      const info = listInfo(it), level = it.number.ilvl;
      const body = content(it.runs, true);
      const item = { content: info.marker ? tidy([{ kind: "text", text: info.marker + " " }, ...body]) : body };
      while (listRun.length && listRun.at(-1).level > level) listRun.pop();
      const top = listRun.at(-1);
      const fits = l => l.list.ordered === info.ordered && l.list.style === info.style && l.list.delimiter === info.delimiter &&
        (!info.ordered || info.start === (l.list.start ?? 1) + l.list.items.length) && l.list.items.length < LIST_ITEMS;
      let index;
      if (top && top.level === level && fits(top)) {
        top.list.items.push(item);
        index = top.index;
      } else if (top && top.level < level && !top.list.items.at(-1).list) {
        const list = { ordered: info.ordered, ...(info.ordered ? { style: info.style, delimiter: info.delimiter, start: info.start } : {}), items: [item] };
        top.list.items.at(-1).list = list;
        listRun.push({ level, list, index: top.index });
        index = top.index;
      } else {
        const list = { kind: "list", ordered: info.ordered, ...(info.ordered ? { style: info.style, delimiter: info.delimiter, start: info.start } : {}), items: [item] };
        index = emit(unit, list);
        listRun = [{ level, list, index }];
      }
      if (info.marker !== undefined && !blocks[index].markerWarned) {
        blocks[index].markerWarned = true;
        warn("other", index, unit.heading, "번호 모양 ‘" + short(it.number.text, 16) + "’을 글자로 두고 글머리 목록으로 옮겼습니다.");
      }
      if (unit.textbox) warn("textbox", index, unit.heading, short(plain(it.runs), 32));
      itemWarnings(index, unit);
      afterBlock(index, unit);
    } else if (unit.type === "figure") {
      const cap = caption(unit);
      const index = figure(unit, unit.image, { ...(unit.record.label ? { label: unit.record.label } : {}), ...cap },
        unit.caption ? plain(unit.caption.item.runs) : unit.heading);
      if (unit.inText) warn("other", index, unit.heading, "글과 함께 있던 그림을 문단 뒤로 뺐습니다.");
      if (unit.textbox) warn("textbox", index, unit.heading, "그림");
      afterBlock(index, unit);
    } else if (unit.type === "table") {
      const tableIndex = tableBlocks(unit);
      afterBlock(tableIndex, unit);
    }
  }

  function figure(unit, image, fields, label) {
    const key = "figure-" + String(images.length + 1).padStart(3, "0");
    const index = emit(unit, { kind: "figure", imageAsset: key, imageAlt: (image.alt || "").trim() || "그림", ...fields });
    images.push({ key, part: image.part, block: index, label: short(label || "문서 처음"), captionAbove: !!unit.caption?.above,
      ...(image.cropped ? { cropped: true } : {}),
      ...(image.extent ? { extent: image.extent } : {}) });
    stats.images.total++;
    const type = image.part ? image.part.split(".").pop().toLowerCase() : "shape";
    stats.images.byType[type] = (stats.images.byType[type] || 0) + 1;
    return index;
  }

  function cellContent(cell, moved, flags) {
    const paragraphs = [];
    const visit = items => {
      for (const it of items) {
        if (it.type === "table") {
          flags.nested = true;
          for (const row of it.rows) for (const c of new Set(row)) visit(c.items);
          continue;
        }
        if (it.toc) continue;
        moved.push(...imagesOf(it.runs));
        if (it.math) flags.math += it.math;
        if (it.hidden) flags.hidden += it.hidden;
        const body = content(it.runs, true, true);
        let line = body;
        const n = it.number;
        if (n && n.fmt !== "none" && n.marker) {
          let marker = n.marker;
          if (n.fmt === "bullet" && /^[\uF000-\uF0FF]$/u.test(marker))
            marker = symbolChar(n.font || "Symbol", marker.codePointAt(0) - 0xf000) || "•";
          line = tidy([{ kind: "text", text: marker + separator(n) }, ...body], true);
          paragraphs.push({ body, line, number: n, marker });
        } else if (body.length || (!it.hidden && !it.markHidden && !it.runs.length && !it.textboxes.length)) {
          paragraphs.push({ body, line });
        }
        it.textboxes.forEach(box => { flags.textbox++; visit(box); });
      }
    };
    visit(cell.items);
    const hasList = paragraphs.some(p => p.number);
    if (hasList) flags.joined++;
    const parts = paragraphs.map(p => p.line).filter(line => line.length);
    if (parts.length > 1) flags.multiline = true;
    return { paragraphs, inline: tidy(parts.flatMap((p, i) => i ? [{ kind: "break" }, ...p] : p), true) };
  }

  function tableBlocks(unit) {
    const t = unit.item, moved = [], flags = { joined: 0, nested: false, math: 0, hidden: 0, textbox: 0 };
    const cells = new Map();
    const cellAt = cell => {
      if (!cells.has(cell)) cells.set(cell, cellContent(cell, moved, flags));
      return cells.get(cell);
    };
    let rows = t.rows.map(row => row.map(cell => cellAt(cell).inline));
    const cap = caption(unit);
    const multipleParagraphs = [...cells.values()].some(c => c.paragraphs.length > 1);
    const note = noteAdmonitions && (!complexTables || !multipleParagraphs) && rows.length === 1 && rows[0].length === 2 && !t.horizontal &&
      textOf(rows[0][0]).match(NOTE_LABEL);
    // A numbered caption is sometimes repeated by the next part of a split table.
    const duplicateCaption = () => {
      const next = units.slice(units.indexOf(unit) + 1).find(u => u.type !== "consumed");
      if (next?.type !== "table" || next.item.rows.length < 2 || !cap.enumerator) return false;
      const nextCap = caption(next);
      return nextCap.enumerator === cap.enumerator && JSON.stringify(nextCap.caption) === JSON.stringify(cap.caption);
    };
    // Public authoring supports one inline paragraph and has no caption or label for a note.
    if (note && (!unit.caption || duplicateCaption()) && !unit.record.label && !flags.multiline && !flags.joined && !flags.nested &&
        !flags.textbox && !moved.length) {
      const [label, body] = rows[0];
      const index = emit(unit, { kind: "admonition", variant: "note", content: note[1]
        ? tidy([...label, { kind: "text", text: " " }, ...body])
        : body });
      // Match both cells as a table in the source PDF, including the label omitted from the body.
      noteTables.set(index, { kind: "table", rows, ...cap });
      if (flags.math) warn("math", index, "참고", "참고 안의 수식 " + flags.math + "개");
      if (flags.hidden) warn("other", index, "참고", "숨긴 내용 " + flags.hidden + "곳을 옮기지 않았습니다.");
      return index;
    }
    let width = Math.max(1, ...rows.map(r => r.length));
    if (!rows.length) rows = [[[]]];
    rows = rows.map(r => { const copy = [...r]; while (copy.length < width) copy.push([]); return copy; });
    const label = cap.caption ? plain(unit.caption.item.runs) : unit.heading + " 아래 표";
    if (!limits) throw Error("표 한도를 받지 못했습니다.");
    const merged = t.horizontal || t.vertical;
    let complex = null;
    if (blockLimitFallbacks.has(t)) {
      complex = { reason: "문서의 블록 수가 저장 한도를 넘어 이 표를 기존 표 형태로 옮겼습니다." };
    } else if (complexTables && (merged || multipleParagraphs || t.headerRows > 1)) {
      complex = complexGrid(t, width, limits, cells);
    }
    const wide = width > limits.tableColumns;
    if (wide) {
      rows = rows.map(r => [...r.slice(0, limits.tableColumns - 1), tidy(r.slice(limits.tableColumns - 1).flatMap((c, i) => i ? [{ kind: "text", text: " / " }, ...c] : c), true)]);
      width = limits.tableColumns;
    }
    // Each part repeats the header row and stays within both the row and the cell limit.
    const [header, ...body] = rows, chunks = [], perPart = Math.min(limits.tableRows, Math.floor(limits.tableCells / width)) - 1;
    if (complex?.chunks) {
      chunks.push(...complex.chunks);
      const legacyCount = Math.max(1, Math.ceil(body.length / perPart));
      const excess = complex.chunks.reduce((n, chunk) => n + authoringBlockCount(chunk), 0) - legacyCount;
      complexCosts.push({ table: t, merged: !!merged, excess });
    } else {
      for (let i = 0; i < Math.max(1, body.length); i += perPart) {
        const chunk = [header, ...body.slice(i, i + perPart)];
        chunks.push({ rows: chunk.map(r => r.map(c => c.length ? c : "")) });
      }
    }
    let first;
    chunks.forEach((chunk, n) => {
      const index = emit(unit, { kind: "table", ...chunk,
        ...(n === 0 ? { ...(unit.record.label ? { label: unit.record.label } : {}), ...cap } : { enumerated: false, caption: "" }) });
      if (n === 0) first = index;
    });
    if (merged && !complex?.chunks) {
      const detail = complex?.reason ?? [t.horizontal && "가로 병합 " + t.horizontal + "곳", t.vertical && "세로 병합 " + t.vertical + "곳"].filter(Boolean).join(" · ");
      warn("merged", first, label, detail);
    } else if (complex?.reason) {
      warn("other", first, label, complex.reason);
    }
    const joined = complex?.chunks ? complex.joined : flags.joined;
    if (joined) warn("joined", first, label, "칸 " + joined + "개");
    if (flags.math) warn("math", first, label, "표 안의 수식 " + flags.math + "개");
    if (flags.textbox) warn("textbox", first, label, "표 안의 글상자 " + flags.textbox + "개");
    if (flags.hidden) warn("other", first, label, "숨긴 내용 " + flags.hidden + "곳을 옮기지 않았습니다.");
    if (flags.nested) warn("other", first, label, "표 안의 표를 칸의 글자로 이어 적었습니다.");
    if (wide) warn("other", first, label, "열이 " + limits.tableColumns + "개를 넘어 남은 열을 마지막 열에 이어 적었습니다.");
    if (chunks.length > 1) warn("other", first, label, "행이 " + (perPart + 1) + "개를 넘어 표 " + chunks.length + "개로 나눴습니다.");
    moved.forEach((image, n) => {
      const index = figure(unit, image, { enumerated: false, caption: "" }, label);
      if (n === 0) warn("image-moved", index, label, "그림 " + moved.length + "개");
    });
    return first;
  }

  if (hiddenNumbers.count) {
    const unit = units.slice(hiddenNumbers.next).find(u => u.block !== undefined);
    let at = unit?.block ?? blocks.length - 1;
    if (blocks[at]?.kind === "target") at++;
    warn("other", at, blocks[at]?.content ? textOf(blocks[at].content) : unit?.heading,
      "숨긴 번호 문단 " + hiddenNumbers.count + "개를 옮기지 않았습니다. 뒤따르는 제목의 번호는 원본과 같습니다.");
  }

  // Heading numbers against the numbers the table of contents still shows.
  const tocCheck = { entries: 0, compared: 0, matched: 0, mismatches: {}, other: {} };
  const headingsByBookmark = new Map();
  for (const u of units) if (u.type === "heading") u.item.bookmarks.forEach(b => headingsByBookmark.set(b, u.item));
  for (const entry of toc) {
    const anchor = entry.anchors[0];
    if (!anchor) continue;
    tocCheck.entries++;
    const h = headingsByBookmark.get(anchor);
    if (!h) {
      const kind = ["table", "figure"].includes(records.get(anchor)?.kind) ? "그림·표 목차 항목" : "목차가 가리키는 제목 없음";
      tocCheck.other[kind] = (tocCheck.other[kind] || 0) + 1;
      continue;
    }
    tocCheck.compared++;
    const shown = plain(entry.runs).replace(/\s+/g, " ").trim(), number = h.number?.marker || "";
    const type = !number ? (/^[\dA-Z]+(\.[\dA-Z]+)*\.?\s/.test(shown) ? "제목에 번호가 없는데 목차에 번호가 있음" : null)
      : shown.startsWith(number + " ") || shown === number ? null
        : /^[\dA-Z]+(\.[\dA-Z]+)*\.?\s/.test(shown) ? "번호가 다름" : "목차에 번호가 없음";
    if (!type) tocCheck.matched++;
    else tocCheck.mismatches[type] = (tocCheck.mismatches[type] || 0) + 1;
  }

  if (definitions.size) {
    const referenced = usedNoteLabels(blocks);
    for (const def of definitions.values()) {
      if (referenced.has(def.label)) {
        blocks.push({ kind: "footnote", label: def.label, content: def.content });
        continue;
      }
      const label = def.ref ? noteText(def.ref) : (def.type === "footnote" ? "[각주]" : "[미주]");
      const detail = def.ref ? "연결할 수 있는 호출이 없어 정의를 글자로 보존했습니다." : "호출이 없는 정의를 글자로 보존했습니다.";
      warn("note", blocks.length, label, [detail, def.notice].filter(Boolean).join(" "));
      blocks.push({ kind: "paragraph", content: tidy([{ kind: "text", text: label + " " }, ...def.content]) });
    }
  }
  const headings = {};
  for (const b of blocks) if (b.kind === "heading") headings[b.level] = (headings[b.level] || 0) + 1;
  const outBlocks = blocks.map(({ markerWarned, ...b }) => b);
  if (limits?.blocks && complexCosts.length && !blockLimitFallbacks.size) {
    let excess = outBlocks.reduce((n, block) => n + authoringBlockCount(block), 0) - limits.blocks;
    // Keep merged geometry first. Within either group, flatten the most expensive tables first
    // so the remaining budget can retain more tables.
    for (const candidate of complexCosts.sort((a, b) => Number(a.merged) - Number(b.merged) || b.excess - a.excess)) {
      if (excess <= 0) break;
      blockLimitFallbacks.add(candidate.table);
      excess -= candidate.excess;
    }
    if (blockLimitFallbacks.size) return convertDocument(doc, { noteAdmonitions, complexTables, limits }, blockLimitFallbacks);
  }
  return {
    title: doc.title || undefined,
    blocks: outBlocks,
    images,
    noteTables,
    warnings: warnings.map(w => ({ ...w, block: w.unit, unit: undefined })),
    stats: {
      ...stats, headings, toc: tocCheck,
      tables: blocks.filter(b => b.kind === "table").length,
      figures: blocks.filter(b => b.kind === "figure").length,
      warnings: Object.fromEntries(WARNING_KINDS.map(([k]) => [k, warnings.filter(w => w.kind === k).length])),
    },
  };
}
// Pictures that could not become PNG: the figure becomes a paragraph that says so, keeps its
// caption, and links to it fall back to their text.
export function withImages(result, failed) {
  const gone = new Set(), warnings = [...result.warnings];
  const blocks = result.blocks.map((b, i) => {
    if (b.kind !== "figure" || !failed.has(b.imageAsset)) return b;
    if (b.label) gone.add("#" + b.label);
    const image = result.images.find(x => x.key === b.imageAsset);
    warnings.push({ kind: "image-failed", block: i, label: image.label, detail: failed.get(b.imageAsset) });
    const caption = typeof b.caption === "string" ? (b.caption ? [{ kind: "text", text: b.caption }] : []) : b.caption;
    const number = b.enumerator ? "Figure " + b.enumerator + " " : "";
    return { kind: "paragraph", content: tidy([{ kind: "text", text: "[그림을 옮기지 못함] " + number }, ...caption]) };
  });
  const unlink = (nodes, keepBreaks = false) => tidy(nodes.flatMap(n => n.kind === "link" && gone.has(n.url) ? n.children : n.children ? [{ ...n, children: unlink(n.children, keepBreaks) }] : [n]), keepBreaks);
  const visit = (x, cellContent = false) => {
    if (Array.isArray(x)) return x.map(n => visit(n, cellContent));
    if (!x || typeof x !== "object") return x;
    const out = {};
    for (const [k, v] of Object.entries(x)) {
      if ((k === "content" || k === "caption") && Array.isArray(v)) out[k] = unlink(v, k === "content" && cellContent);
      else if (k === "rows" && x.grid === "complex") out[k] = visit(v, true);
      else if (k === "rows") out[k] = v.map(row => row.map(c => Array.isArray(c) ? unlink(c, true) : c));
      else out[k] = visit(v, cellContent);
    }
    return out;
  };
  warnings.sort((a, b) => a.block - b.block);
  return { ...result, blocks: gone.size ? blocks.map(b => visit(b)) : blocks, warnings,
    stats: { ...result.stats, warnings: { ...result.stats.warnings, "image-failed": failed.size } } };
}
export { inline, textOf };
