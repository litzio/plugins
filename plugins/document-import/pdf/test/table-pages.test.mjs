import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authoring } from '../authoring.mjs';
import { extract } from '../extract.mjs';
import { convert, suggestExcludedPages } from '../rules.mjs';

const fixture = name => extract(new URL('./fixtures/' + name, import.meta.url));
const textTables = result => result.blocks.filter(b => b.table);
function plan(result) {
  const { authoring: input, units } = authoring(result);
  return input.inputs[0].blocks.map((block, i) => ({ block, ...units[i] }));
}
const tables = result => plan(result).filter(u => u.kind === 'table');

test('T-07 table-pages.pdf writes one numbered table with both source regions and no repeated header', async () => {
  const result = convert(await fixture('table-pages.pdf'));
  const output = plan(result);
  assert.deepEqual(output.map(u => u.kind), ['heading', 'paragraph', 'paragraph', 'table', 'paragraph']);
  const [table] = output.filter(u => u.kind === 'table');
  const parts = textTables(result);
  assert.deepEqual(parts.map(b => b.page), [0, 1]);
  assert.ok(parts.every(b => table.sources.includes(b.id)));
  assert.equal(table.block.enumerator, '1');
  assert.equal(table.block.label, 'tab-1');
  assert.equal(table.block.rows.length, 49);
  assert.deepEqual(table.block.rows.slice(1).map(r => r[0][0].text),
    Array.from({ length: 48 }, (_, i) => 'S-' + String(i + 1).padStart(2, '0')));
});

const lsr = await fixture('LSR-1.1-standards.pdf');
test('T-07 LSR explicit continuation moves the table rows before the intervening body and heading, with each source kept', () => {
  const result = convert(lsr, suggestExcludedPages(lsr));
  const [first, second] = textTables(result).filter(b => b.page === 5 || b.page === 6);
  const intervening = result.blocks.slice(result.blocks.indexOf(first) + 1, result.blocks.indexOf(second));
  const captions = result.blocks.filter(b => b.kind === 'caption' && /^Table 3\./.test(b.text));
  const notes = result.blocks.filter(b => b.tableNoteFor === first.id || b.tableNoteFor === second.id);
  const output = plan(result);
  const index = output.findIndex(u => u.sources.includes(first.id));
  const table = output[index];
  assert.equal(output.filter(u => u.kind === 'table').length, 7);
  assert.ok(table.sources.includes(second.id));
  assert.ok(captions.every(b => table.sources.includes(b.id)));
  assert.equal(table.block.enumerator, '3');
  assert.equal(table.block.caption[0].text, 'Fictional retention bands');
  assert.equal(table.block.rows.length, 10);
  assert.deepEqual(table.tableNotes, notes.map(b => b.id));
  assert.deepEqual(table.block.notes.map(note => note[0].children[0].text), ['a', 'b']);
  const body = intervening.filter(b => ['paragraph', 'heading'].includes(b.kind) && !b.tableNoteFor);
  assert.deepEqual(body.map(b => b.kind), ['paragraph', 'paragraph', 'paragraph', 'heading']);
  assert.deepEqual(output.slice(index + 1, index + 1 + body.length).map(u => u.sources), body.map(b => [b.id]));
});

function tableParts(counts, width) {
  const pages = counts.map(() => ({ width: 612, height: 792 }));
  const colEdges = Array.from({ length: width + 1 }, (_, i) => 54 + 500 * i / width);
  const row = text => Array.from({ length: width }, (_, i) => [{ tokens: [{ text: text + i }] }]);
  const blocks = counts.map((count, page) => ({
    id: 't' + page, kind: 'table', page, text: '',
    boxes: [{ page, top: 72, bottom: 720, x0: 54, x1: 554 }],
    grid: { colEdges: [...colEdges], cells: [] },
    table: { tokenRows: [row('Field '), ...Array.from({ length: count - 1 }, () => row('Value ' + page + '-'))] },
  }));
  return { pages, blocks, stats: {} };
}

test('T-07 three consecutive pages keep a different first row as a body row', () => {
  const result = tableParts([3, 3, 3], 4);
  result.blocks[1].table.tokenRows[0][0][0].tokens[0].text = 'Different';
  const [table] = tables(result);
  assert.deepEqual(table.sources, ['t0', 't1', 't2']);
  assert.equal(table.block.rows.length, 8);
  assert.equal(table.block.rows[3][0][0].text, 'Different');
});

test('T-07 keep separate captions, different column geometry or counts, body gaps, and skipped pages', async () => {
  const raw = await fixture('table-pages.pdf');
  const independent = convert(raw);
  independent.blocks.splice(independent.blocks.findIndex(b => b.table && b.page === 1), 0, {
    id: 'new-caption', kind: 'caption', page: 1, text: 'Table 2. Another table',
    boxes: [{page: 1, top: 55, bottom: 68, x0: 126, x1: 486}],
  });
  assert.equal(tables(independent).length, 2);

  for (const change of [
    r => { r.blocks[1].grid.colEdges[2] += 3; },
    r => { r.blocks[1].grid.colEdges.pop(); r.blocks[1].table.tokenRows.forEach(row => row.pop()); },
    r => { r.blocks[1].boxes[0].top = 170; },
    r => { r.blocks.splice(1, 0, { id: 'body', kind: 'paragraph', page: 1, text: 'Between.',
      boxes: [{ page: 1, top: 58, bottom: 68, x0: 54, x1: 121 }] }); },
    r => { r.pages.push(r.pages[0]); r.blocks[1].page = r.blocks[1].boxes[0].page = 2; },
  ]) {
    const result = tableParts([3, 3], 4);
    change(result);
    assert.equal(tables(result).length, 2);
  }
});

test('T-07 the LSR body-boundary exception requires the expected caption, columns and repeated header', () => {
  for (const change of [
    (cap) => { cap.text = cap.text.replace('Table 3', 'Table 8'); },
    (cap) => { cap.text = cap.text.replace(' (continued)', ''); },
    (cap) => { cap.text = cap.text.replace('Table', 'Figure'); },
    (_, part) => { part.grid.colEdges[2] += 5; },
    (_, part) => { part.table.tokenRows[0][0] = [{ tokens: [{ text: 'Other heading' }] }]; },
  ]) {
    const result = convert(lsr, suggestExcludedPages(lsr));
    change(result.blocks.find(b => b.kind === 'caption' && b.page === 6), textTables(result).find(b => b.page === 6));
    assert.equal(tables(result).length, 8);
  }
});

test('T-07 stops each chain at the 500-row and 8,000-cell boundaries, leaving later fragments separate', () => {
  for (const [counts, width, expected] of [
    [[100, 100, 100, 100, 100, 5, 10, 10], 4, [500, 10, 10]],
    [[100, 100, 100, 100, 4, 10, 10], 20, [400, 10, 10]],
  ]) {
    assert.deepEqual(tables(tableParts(counts, width)).map(u => u.block.rows.length), expected);
  }
});
