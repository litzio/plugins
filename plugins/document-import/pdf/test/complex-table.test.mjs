import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authoring } from '../authoring.mjs';
import { blockActions } from '../block-actions.mjs';
import { extract } from '../extract.mjs';
import { convert, suggestExcludedPages } from '../rules.mjs';
import { joinPlan } from '../structure.mjs';
import { flattenGrid } from '../table-grid.mjs';

const fixture = name => new URL('./fixtures/' + name + '.pdf', import.meta.url);
const raw = await extract(fixture('LSR-1.1-standards'));
const lsr = () => convert(raw, suggestExcludedPages(raw));
const limits = { blocks: 5000, tableRows: 500, tableColumns: 32, tableCells: 8000 };
const authored = plan => plan.authoring.inputs[0].blocks;

test('T-12 LSR 4 and 5 preserve two header rows, original spans, table notes and graphic checks', () => {
  const result = lsr();
  const plan = authoring(result, limits);
  const tables = authored(plan).filter(b => b.grid === 'complex');
  assert.deepEqual(tables.map(b => [b.label, b.headerRows]), [['tab-1', 2], ['tab-2', 2]]);
  assert.ok(tables.every(b => b.rows.flatMap(row => row.cells).some(c => c.rowspan > 1)));
  assert.ok(tables.every(b => b.rows.flatMap(row => row.cells).some(c => c.colspan > 1)));
  for (const source of result.blocks.filter(b => b.table && [3, 4].includes(b.page))) {
    const ix = plan.units.findIndex(u => u.sources.includes(source.id));
    const { tableNotes, tableWarnings } = plan.units[ix];
    assert.equal(authored(plan)[ix].notes.length, source.page === 3 ? 2 : 1);
    assert.ok(tableNotes.every(id => result.blocks.find(b => b.id === id).tableNoteFor === source.id));
    const warning = tableWarnings[source.id];
    if (source.page === 3) assert.equal(warning, null);
    else assert.match(warning.reason, /^글자가 아닌 내용 의심:/);
    assert.ok(!warning?.reason.includes('병합 칸을 풀어 적음'));
  }
});

test('T-12 an unmerged table and the T-07 flat continuation use their original writing shape', () => {
  const result = lsr();
  const plan = authoring(result);
  const tables = authored(plan).filter(b => b.kind === 'table');
  const continued = tables.find(b => b.label === 'tab-3');
  assert.equal(continued.grid, undefined);
  assert.equal(continued.rows.length, 10);
  assert.equal(continued.notes.length, 2);
  const parts = result.blocks.filter(b => b.table && [5, 6].includes(b.page));
  const target = plan.units.find(u => parts.every(b => u.sources.includes(b.id)));
  assert.equal(target?.tableWarnings, undefined);
  assert.deepEqual(tables.find(b => b.label === 'tab-L.2').rows[0],
    [[{ kind: 'text', text: 'Field' }], [{ kind: 'text', text: 'Value' }]]);
});

test('T-12 a full-width footnote row becomes a table note without a merge warning', async () => {
  const input = await extract(fixture('table-pages'));
  const page = input.pages[1];
  const bounds = page.tables[0];
  const bottom = bounds[3];
  bounds[3] += 10;
  page.rulings.push({ axis: 'h', pos: bounds[3], a: bounds[0], b: bounds[2] });
  const note = 'NOTE The log was checked.';
  page.words.push({ text: note, x0: bounds[0] + 6, x1: bounds[0] + 104,
    top: bottom + 1, bottom: bottom + 9, base: bottom + 7, size: 8, font: 'Times-Roman', upright: true });
  const result = convert(input);
  const source = result.blocks.find(b => b.page === 1 && b.grid);
  assert.equal(source.table.record.exportedRows, 1);
  assert.equal(source.warning, undefined);
  const block = authored(authoring(result)).find(b => b.kind === 'table');
  assert.equal(block.grid, undefined);
  assert.deepEqual(block.notes, [[{ kind: 'text', text: note }]]);
});

test('T-12 an inline table reference and a numeric endnote call survive in a merged cell', () => {
  const result = lsr();
  const b = result.blocks.find(source => source.table && source.page === 3);
  const cell = b.grid.cells.find(c => c.r0 === 0 && c.c0 === 0);
  assert.ok(cell.r1 - cell.r0 > 1);
  cell.tokens = [{text: 'See Table 2 '}, {text: '99', superscript: true}];
  cell.refs = [{kind: 'table', number: '2', label: 'tab-2'}];
  result.blocks.push({id: 'endnote-99', page: 3, boxes: [], kind: 'footnote', text: '[^99]: Reference note.'});
  const blocks = authored(authoring(result));
  const content = blocks.find(t => t.label === 'tab-1').rows[0].cells[0].blocks[0].content;
  assert.deepEqual(content.filter(c => c.kind === 'reference' || c.kind === 'footnote'), [
    {kind: 'reference', role: 'numref', label: 'tab-2'}, {kind: 'footnote', label: '99'},
  ]);
  assert.equal(blocks.find(t => t.kind === 'footnote' && t.label === '99').text, 'Reference note.');
});

function part(id, page, cells, rows) {
  const grid = {
    rows, cols: 2, colEdges: [52, 152, 252],
    cells: cells.map(([r0, r1, c0, c1, text]) => ({r0, r1, c0, c1, text, tokens: [{text}]})),
  };
  return { id, page, kind: 'table', text: '', grid, table: flattenGrid(grid),
    boxes: [{page, x0: 52, top: 70, x1: 252, bottom: 720}] };
}

test('T-12 header-to-body spans and the document block budget fall back with a reason', () => {
  const source = part('span', 0, [[0, 2, 0, 1, 'Name'], [0, 1, 1, 2, 'Value'], [1, 2, 1, 2, '1']], 2);
  let plan = authoring({blocks: [source], stats: {}}, limits);
  assert.equal(authored(plan)[0].grid, undefined);
  assert.match(plan.units[0].tableWarnings.span.reason, /머리글과 본문을 가로지르는 병합/);
  plan = authoring(lsr(), {...limits, blocks: 150});
  assert.ok(plan.units.some(u => Object.values(u.tableWarnings || {}).some(w => /문서 블록 저장 한도/.test(w?.reason))));
});

test('T-12 repeated multirow complex headers are removed whole when consecutive parts join', () => {
  // A vertically spanning first column and subdivided second column give two header rows.
  const stem = [[0, 2, 0, 1, 'Name'], [0, 1, 1, 2, 'Group'], [1, 2, 1, 2, 'Value']];
  const first = part('a', 0, [...stem, [2, 3, 0, 1, 'A'], [2, 3, 1, 2, '1']], 3);
  const second = part('b', 1, [...stem, [2, 3, 0, 1, 'B'], [2, 3, 1, 2, '2']], 3);
  const plan = authoring({blocks: [first, second], pages: [{height: 792}, {height: 792}], stats: {}});
  assert.equal(authored(plan).length, 1);
  const [table] = authored(plan);
  assert.equal(table.headerRows, 2);
  assert.equal(table.rows.length, 4);
  assert.equal(table.rows[0].cells[0].rowspan, 2);
  assert.equal(table.rows[3].cells[0].blocks[0].content[0].text, 'B');
  assert.deepEqual(plan.units[0].sources, ['a', 'b']);
});

test('T-12 the menu and correction plan disable manual joining for complex grids', () => {
  const nodes = [{type: 'table', path: [1], grid: 'complex'}, {type: 'table', path: [2]}];
  const mapped = nodes.map(({path}, i) => ({id: 'b' + i, kind: 'table', documentKind: 'table', path}));
  const action = blockActions(mapped, mapped, nodes, {tables: {1: 2, 2: 2}}).find(a => a.id === 'merge');
  assert.equal(action.visible, true);
  assert.equal(action.disabled, true);
  assert.match(action.disabledReason, /복잡한 표/);
  assert.equal(joinPlan(nodes, []).reason, action.disabledReason);
});
