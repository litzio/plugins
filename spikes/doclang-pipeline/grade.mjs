// Existing absolute score for LSR, source-backed comparisons and review candidates for IEEE.
import { readFile } from 'node:fs/promises';
import { score, tableNorm } from '../../plugins/document-import/pdf/score-answer-key.mjs';
import { compareTables } from '../../plugins/document-import/pdf/compare-tables.mjs';
import { compare } from '../../plugins/document-import/pdf/compare-paragraphs.mjs';
import ieeeProfile from '../../plugins/document-import/pdf/profiles/ieee.mjs';

const read = async path => JSON.parse(await readFile(path, 'utf8'));
const area = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.bottom - b.top);
const intersection = (a, b) => a.page === b.page ? area({
  x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1),
  top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom),
}) : 0;
const iou = (a, b) => intersection(a, b) / (area(a) + area(b) - intersection(a, b)) || 0;
const wordKey = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const q = (page, [x0, top, x1, bottom]) => ({ page, x0, top, x1, bottom });
const heading = b => ['heading', 'heading_unnumbered'].includes(b.kind);
const frequency = values => Object.fromEntries(Object.entries(Object.groupBy(values, x => x)).map(([k, v]) => [k, v.length]));
const clean = s => (s || '').replace(/\s+/g, ' ').trim();
const formulaTag = /\\tag\{([^{}]+)\}/g;
const simpleFormula = s => s.replace(formulaTag, '').replace(/([_^])\{([A-Za-z0-9])\}/g, '$1$2').trim();

function position(a, b) {
  const classes = b => b.formula ? 'formula' : b.kind === 'heading_unnumbered' ? 'heading' : b.kind;
  const references = Object.groupBy(a.blocks.flatMap(block => block.boxes.map(box => ({
    box, kind: classes(block),
  }))), ({ box, kind }) => box.page + ':' + kind);
  const values = b.blocks.flatMap(block => block.boxes.map(box => Math.max(
    0, ...(references[box.page + ':' + classes(block)] ?? []).map(r => iou(r.box, box)),
  ))).sort((a, b) => a - b);
  const percentile = p => values[Math.floor((values.length - 1) * p)] ?? null;
  return {
    boxes: values.length, boxlessBlocks: b.blocks.filter(x => !x.boxes.length).length,
    zero: values.filter(v => v === 0).length, ge50: values.filter(v => v >= 0.5).length,
    ge75: values.filter(v => v >= 0.75).length, p10: percentile(0.1), median: percentile(0.5), p90: percentile(0.9),
  };
}

function lsr(a, b, oracle) {
  const report = score({ ...b, blocks: b.blocks.filter(block => block.boxes.length) }, oracle);
  report.position = position(a, b);
  report.independentTextFormulas = oracle.elements.filter(e => e.role === 'formula').map(e => {
    const hits = b.blocks.filter(x => x.kind === 'formula' && x.boxes.some(box => {
      const expected = q(e.page - 1, e.bbox);
      return intersection(box, expected) / Math.min(area(box), area(expected)) >= 0.5;
    }));
    const observed = hits.map(x => x.text);
    return {
      page: e.page, id: e.id, expected: e.text, observed,
      simpleMatch: observed.some(text => simpleFormula(text) === simpleFormula(e.text)),
      numberMatch: observed.some(text => [...text.matchAll(formulaTag)].some(m => m[1] === e.source_number)),
    };
  });
  report.protectedTokens = oracle.elements.filter(e => e.layer !== 'furniture' && e.role !== 'picture' &&
    !b.excludedPages.includes(e.page)).map(e => {
    const found = b.blocks.filter(x => x.boxes.some(box => iou(box, q(e.page - 1, e.bbox)) >= 0.25));
    const text = e.table ? e.table.cells.map(c => c.text).join(' ') : e.text;
    const observed = found.map(x => x.grid ? x.grid.cells.map(c => c.text).join(' ') : x.text).join(' ');
    return { page: e.page, id: e.id, ...tokenDelta(text, observed) };
  }).filter(e => e.edits.length);
  report.protectedTokenCounts = tokenCounts(report.protectedTokens);
  report.tableProtectedTokens = report.tables.flatMap(t => t.cells.filter(c => !c.math && c.span)
    .map(c => ({ page: t.page, id: c.id, ...tokenDelta(c.expected, c.actual) }))).filter(c => c.edits.length);
  report.tableProtectedTokenCounts = tokenCounts(report.tableProtectedTokens);
  return report;
}

const asText = b => b.grid ? b.grid.cells.map(c => c.text).join(' ') : b.text;
const protectedPattern = /[+\-−]?\p{Nd}+(?:[.,]\p{Nd}+)*(?:[eE][+\-−]?\p{Nd}+)?|(?:[µμmkMGT]?Hz|kWh|[µμmkMGT]?(?:VAr|var|VA|V|W|A|Ω|s)|pu|p\.u\.)\b|[%‰°±×÷≤≥≠≈=<>ΩΩµμ−]/gu;
function protectedTokens(text) {
  // Detect unit words without counting the last letter of unrelated words.
  return [...(text || '').matchAll(protectedPattern)].filter(m => !/^\p{L}/u.test(m[0]) ||
    !/\p{L}/u.test(text[m.index - 1] ?? '')).map(m => m[0]);
}

function tokenDelta(source, observed) {
  const a = protectedTokens(source), b = protectedTokens(observed);
  const width = b.length + 1;
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(width));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j < width; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j < width; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]));
    }
  }
  const edits = [];
  let i = a.length, j = b.length;
  while (i || j) {
    if (i && j && a[i - 1] === b[j - 1]) {
      i--; j--;
    } else if (i && j && dp[i][j] === dp[i - 1][j - 1] + 1) {
      edits.push({ kind: 'changed', source: a[--i], observed: b[--j] });
    } else if (i && dp[i][j] === dp[i - 1][j] + 1) {
      edits.push({ kind: 'missing', source: a[--i] });
    } else {
      edits.push({ kind: 'added', observed: b[--j] });
    }
  }
  return { expected: a.length, observed: b.length, edits: edits.reverse() };
}

function tokenCounts(issues) {
  const edits = issues.flatMap(row => row.edits);
  const category = value => /\p{Nd}/u.test(value) ? 'number' : /^\p{L}/u.test(value) ? 'unit' : 'symbol';
  return {
    ...frequency(edits.map(e => e.kind)),
    byType: frequency(edits.map(e => [e.kind, category(e.source ?? e.observed)].join(':'))),
  };
}

function tableReference(a, source) {
  const pages = Object.fromEntries(a.pages.map((p, i) => [i + 1, { size: p }]));
  const tables = a.blocks.filter(b => b.grid).map(b => {
    const box = b.boxes[0], g = b.grid;
    const table_cells = g.cells.map(c => {
      const words = source.pages[b.page].raw.flatMap(line => line.metrics.filter(w =>
        (w.x0 + w.x1) / 2 >= g.colEdges[c.c0] && (w.x0 + w.x1) / 2 < g.colEdges[c.c1] &&
        w.base > g.rowEdges[c.r0] && w.base <= g.rowEdges[c.r1],
      ).map(w => w.text));
      return {
        start_row_offset_idx: c.r0, end_row_offset_idx: c.r1,
        start_col_offset_idx: c.c0, end_col_offset_idx: c.c1, text: words.join(' '),
        sourceTextMatchesA: tableNorm(words.join(' ')) === tableNorm(c.text),
      };
    });
    return {
      prov: [{ page_no: box.page + 1, bbox: { l: box.x0, t: box.top, r: box.x1, b: box.bottom, coord_origin: 'TOPLEFT' } }],
      data: { num_rows: g.rows, num_cols: g.cols, table_cells },
    };
  });
  return { tables, pages };
}

function paragraphReference(result) {
  return {
    texts: result.blocks.filter(b => ['paragraph', 'list'].includes(b.kind)).map(b => ({
      text: b.marker && b.text.startsWith(b.marker) ? b.text.slice(b.marker.length).trimStart() : b.text,
      label: b.kind === 'list' ? 'list_item' : 'text',
      prov: [{ page_no: b.page + 1 }],
    })),
  };
}

function ieee(a, b, source) {
  const marginLines = source.pages.flatMap(({ raw }, page) => {
    const margin = a.excluded.filter(e => e.page === page && e.kind === 'margin').map(e => e.box);
    return raw.filter(line => {
      const box = q(page, line.bbox);
      return margin.some(m => intersection(m, box) / area(box) >= 0.5);
    }).map(line => ({ page: page + 1, text: clean(line.spans.map(s => s.text).join('')), box: q(page, line.bbox) }));
  });
  const repeated = Object.groupBy(marginLines, line => wordKey(line.text).replace(/\d/g, '#'));
  const recurring = Object.entries(repeated).filter(([key, rows]) => key && new Set(rows.map(r => r.page)).size >= 5).flatMap(([, rows]) => rows);
  const leaked = recurring.filter(line => b.blocks.some(block =>
    wordKey(asText(block)).includes(wordKey(line.text)) &&
    block.boxes.some(box => intersection(box, line.box) / area(line.box) >= 0.35),
  ));
  const numbered = source.toc.filter(([, title]) => ieeeProfile.heading(title));
  const headings = b.blocks.filter(heading);
  const matches = (h, [, title]) => wordKey(h.text.replace(/\[\^\w+\]/g, '')) === wordKey(title);
  const candidates = headings.filter(h => !numbered.some(t => matches(h, t)) &&
    !a.blocks.some(x => heading(x) && x.page === h.page && wordKey(x.text) === wordKey(h.text)));
  const headingsToReview = candidates.map(h => {
    const reference = a.blocks.filter(block => block.page === h.page).map(block => ({
      kind: block.kind,
      iou: Math.max(0, ...h.boxes.flatMap(left => block.boxes.map(right => iou(left, right)))),
      sameText: wordKey(h.text) === wordKey(block.text),
    })).sort((x, y) => y.iou - x.iou)[0];
    return { page: h.page + 1, id: h.id, text: h.text, reference };
  });
  const live = new Set(headings);
  let matchedBookmarks = 0, levelCorrect = 0;
  for (const bookmark of numbered) {
    const found = [...live].find(h => matches(h, bookmark));
    if (!found) continue;
    live.delete(found);
    matchedBookmarks++;
    if (found.level === bookmark[0]) levelCorrect++;
  }

  const byPage = Object.groupBy(b.blocks.flatMap(block => block.boxes.map(box => ({ block, box }))), r => r.box.page);
  const tokenIssues = [];
  for (const [page, { raw }] of source.pages.entries()) {
    if (b.excludedPages.includes(page + 1)) continue;
    const targets = byPage[page] ?? [];
    const assigned = new Map();
    for (const line of raw) {
      const lineBox = q(page, line.bbox);
      if (marginLines.some(m => m.box.page === page && iou(m.box, lineBox) > 0.99)) continue;
      for (const word of line.metrics) {
        const x = (word.x0 + word.x1) / 2;
        const target = targets.filter(({ box }) =>
          x >= box.x0 - 2 && x <= box.x1 + 2 && word.base >= box.top - 2 && word.base <= box.bottom + 2,
        ).sort((i, j) => area(i.box) - area(j.box))[0]?.block;
        if (target?.kind === 'figure' || target?.kind === 'formula') continue;
        if (!assigned.has(target)) assigned.set(target, []);
        assigned.get(target).push(word.text);
      }
    }
    const visited = new Set();
    for (const { block } of targets) {
      if (block.page !== page || visited.has(block) || ['figure', 'formula'].includes(block.kind)) continue;
      visited.add(block);
      const delta = tokenDelta(assigned.get(block)?.join(' '), asText(block));
      if (delta.edits.length) tokenIssues.push({ page: page + 1, id: block.id, kind: block.kind, ...delta });
    }
    const delta = tokenDelta(assigned.get(undefined)?.join(' '), '');
    if (delta.edits.length) tokenIssues.push({ page: page + 1, kind: 'outside_blocks', ...delta });
  }
  const table = tableReference(a, source);
  const compareTableRegions = result => {
    const comparison = compareTables(result, table);
    return {
      ...comparison,
      details: comparison.details.map((detail, i) => ({
        ...detail,
        region: i + 1,
        bbox: table.tables[i].prov[0].bbox,
      })),
    };
  };
  const tableTokenIssues = [];
  let checkedTableCells = 0;
  for (const t of table.tables) {
    const { page_no: page, bbox } = t.prov[0];
    const region = q(page - 1, [bbox.l, bbox.t, bbox.r, bbox.b]);
    const hit = (byPage[page - 1] ?? []).filter(({ block, box }) => block.grid && iou(box, region) >= 0.25)
      .sort((x, y) => iou(y.box, region) - iou(x.box, region))[0];
    if (!hit || hit.block.grid.rows !== t.data.num_rows || hit.block.grid.cols !== t.data.num_cols) continue;
    for (const c of t.data.table_cells) {
      const observed = hit.block.grid.cells.find(x => x.r0 === c.start_row_offset_idx && x.r1 === c.end_row_offset_idx &&
        x.c0 === c.start_col_offset_idx && x.c1 === c.end_col_offset_idx);
      if (!observed) continue;
      checkedTableCells++;
      const diff = tokenDelta(c.text, observed.text);
      if (diff.edits.length) tableTokenIssues.push({
        page, id: hit.block.id, row: observed.r0 + 1, column: observed.c0 + 1,
        sourceText: c.text, observedText: observed.text, sourceTextMatchesA: c.sourceTextMatchesA, ...diff,
      });
    }
  }
  return {
    headingCount: headings.length, bookmarks: numbered.length,
    matchedBookmarks, levelCorrect,
    headingCandidates: headingsToReview,
    marginOccurrences: recurring.length, marginLeaks: leaked.map(({ page, text }) => ({ page, text })),
    independentFormulas: b.blocks.filter(x => (x.kind === 'formula' || x.formula) && x.boxes.length).length,
    tablesA: compareTableRegions(a), tables: compareTableRegions(b),
    paragraphs: compare(b, paragraphReference(a), 16), paragraphsReverse: compare(a, paragraphReference(b), 16),
    position: position(a, b), tokenCounts: tokenCounts(tokenIssues),
    tokenIssues,
    checkedTableCells, tableTokenCounts: tokenCounts(tableTokenIssues),
    matchedSourceTableTokenCounts: tokenCounts(tableTokenIssues.filter(t => t.sourceTextMatchesA)),
    tableTokenIssues,
  };
}

function word(a, b) {
  const inline = nodes => (nodes || []).map(n => n.text ?? inline(n.children ?? n.content)).join('');
  const lists = (items, level = 1) => items.flatMap(item => [level, ...lists(item.list?.items ?? [], level + 1)]);
  const headingsA = a.blocks.filter(heading);
  const headingsB = b.blocks.filter(heading);
  const tablesA = a.blocks.filter(x => x.kind === 'table');
  const tablesB = b.blocks.filter(x => x.kind === 'table');
  const missing = (reference, observed) => {
    const counts = new Map(Object.entries(frequency(observed)));
    return reference.filter(key => {
      const count = counts.get(key) ?? 0;
      if (count) counts.set(key, count - 1);
      return count === 0;
    }).length;
  };
  const spansA = t => t.rows.flatMap((r, row) => r.cells.filter(c => c.rowspan > 1 || c.colspan > 1)
    .map(c => [row, c.column, c.rowspan, c.colspan].join(','))).sort().join(';');
  const spansB = t => t.grid.cells.filter(c => c.r1 - c.r0 > 1 || c.c1 - c.c0 > 1)
    .map(c => [c.r0, c.c0, c.r1 - c.r0, c.c1 - c.c0].join(',')).sort().join(';');
  return {
    countsA: frequency(a.blocks.map(x => x.kind)), countsB: frequency(b.blocks.map(x => x.kind)),
    headingLevelsA: frequency(headingsA.map(x => x.level)), headingLevelsB: frequency(headingsB.map(x => x.level)),
    headingTextAndLevelMissing: missing(headingsA.map(h => h.level + ':' + wordKey(inline(h.content))),
      headingsB.map(h => h.level + ':' + wordKey(h.text))),
    listLevelsA: frequency(a.blocks.filter(x => x.kind === 'list').flatMap(x => lists(x.items))),
    listLevelsB: frequency(b.blocks.filter(x => x.kind === 'list').map(x => x.level)),
    mergedCellsA: tablesA.reduce((s, t) => s + (t.grid === 'complex' ? t.rows.flatMap(r => r.cells).filter(c => c.rowspan > 1 || c.colspan > 1).length : 0), 0),
    mergedCellsB: tablesB.reduce((s, t) => s + t.grid.cells.filter(c => c.r1 - c.r0 > 1 || c.c1 - c.c0 > 1).length, 0),
    mergedPatternsMissing: missing(tablesA.filter(x => x.grid === 'complex').map(spansA).filter(Boolean),
      tablesB.map(spansB).filter(Boolean)),
    noteDefinitionLabels: b.blocks.filter(x => ['footnote', 'endnote'].includes(x.label)).length,
    figuresWithPayload: b.blocks.filter(x => x.kind === 'figure' && x.image_present).length,
    doclang: b.doclang,
  };
}

const [mode, baseline, candidate, reference] = process.argv.slice(2);
if (!['lsr', 'ieee', 'word'].includes(mode) || !baseline || !candidate || (mode !== 'word' && !reference)) {
  throw new Error('Usage: node grade.mjs lsr|ieee|word baseline.json candidate.json [reference.json]');
}
const a = await read(baseline), b = await read(candidate);
const result = mode === 'lsr' ? lsr(a, b, await read(reference)) :
  mode === 'ieee' ? ieee(a, b, await read(reference)) : word(a, b);
console.log(JSON.stringify(result, null, 2));
