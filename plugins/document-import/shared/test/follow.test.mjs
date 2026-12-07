import test from 'node:test';
import assert from 'node:assert/strict';
import { structureOf, sameStructure, changedRange, editedBlocks, keepHistory, savedNodes, savedStructure, topsOf, compareBlocks, relinkSource } from '../follow.mjs';
import { applyTracker, SHOWN_WAIT_MS } from '../document-apply.mjs';
import { followOutcome, editStatus, editReason, useContentEdit } from '../content-edit.mjs';

test('outside changes keep exact matches and distribute the original boxes within each changed span', () => {
  const sequence = names => names.map((signature, i) => ({ at: 2 * i + 1, signature,
    kind: signature === 'figure' || signature === 'equation' ? signature : 'paragraph' }));
  const cases = [
    { old: ['figure'], next: ['equation'], inherited: [[1]], affected: [1] },
    { old: ['figure', 'B'], next: ['equation', 'C'], inherited: [[1], [2]], affected: [1, 2] },
    { old: ['B', 'C'], next: ['BC'], inherited: [[1, 2]], affected: [1, 2] },
    { old: ['BC'], next: ['B', 'C'], inherited: [[1], [1]], affected: [1] },
    { old: [], next: ['B'], inherited: [[]], affected: [] },
    { old: ['B'], next: [], inherited: [], affected: [1] },
  ];
  for (const { old, next, inherited, affected } of cases) {
    const before = sequence(['A', ...old, 'D']);
    const after = sequence(['A', ...next, 'D']);
    const blocks = before.map(({ at }, page) => ({ id: 'b' + page, path: [at], boxes: [{ page }] }));
    const plan = compareBlocks(before, after);
    assert.equal(plan.structural, true);
    const moved = relinkSource(plan, blocks, 'new');
    assert.deepEqual(moved.affected, affected);
    assert.deepEqual(moved.changed.map(b => b.boxes.map(box => box.page)), inherited);
    assert.deepEqual(moved.mapped, [blocks[0], { ...blocks.at(-1), path: [after.at(-1).at] }]);
  }

  // Same count and kinds, but an interior anchor is moved by a deletion and an insertion.
  const moved = compareBlocks(sequence(['A', 'B', 'C', 'D']), sequence(['A', 'C', 'E', 'D']));
  assert.equal(moved.structural, true);
  assert.deepEqual([...moved.paths], [[1, 1], [5, 3], [7, 7]]);
  assert.equal(compareBlocks(sequence(['A', 'B', 'C']), sequence(['X', 'B', 'Y'])), null);
});

test('outside changes stop when the middle comparison exceeds the cell limit', () => {
  const sequence = signatures => signatures.map((signature, at) => ({ at, signature, kind: 'paragraph' }));
  const before = sequence(['A', 'B', 'C', 'D']);
  const after = sequence(['A', 'X', 'Y', 'D']);
  assert.ok(compareBlocks(before, after, 9));
  assert.equal(compareBlocks(before, after, 8), null);
});
import { mountHook } from './hook-harness.mjs';

const p = (i, text, type = 'paragraph') => ({ path: [i], type, content: [{ kind: 'text', text }] });
const cell = (i, r, c, text) => ({ path: [i, r, c], type: 'cell', content: [{ kind: 'text', text }] });
const doc = texts => texts.map((t, i) => p(i, t));

test('L1 / V-13 a single click leaves the comparison when its unchanged poll ends', async () => {
  const check = Promise.withResolvers();
  const render = mountHook(React => useContentEdit(React, {
    follow: () => check.promise, apply: () => {}, revision: 'rev', enabled: true,
  }));
  let actions = 0;
  const content = render();
  content.poll();
  content.afterSave(() => actions++);
  assert.equal(actions, 0);
  check.resolve({ unchanged: true });
  await content.settled();
  render();
  assert.equal(actions, 1);
});

test('L1 / V-13 navigation waits for the last queued check and runs once', async () => {
  const poll = Promise.withResolvers(), save = Promise.withResolvers();
  const render = mountHook(React => useContentEdit(React, {
    follow: (_revision, trigger) => trigger === 'poll' ? poll.promise : save.promise,
    apply: () => {}, revision: 'rev', enabled: true,
  }));
  let actions = 0;
  const content = render();
  content.poll();
  content.documentProps.onSave({ previousRevision: 'rev', revision: 'saved' });
  content.afterSave(() => actions++);
  poll.resolve({ unchanged: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(actions, 0);
  save.resolve({ revision: 'saved' });
  await content.settled();
  render();
  assert.equal(actions, 1);
});

test('L1 / V-13 a failed save, conflict or stale correspondence cancels queued navigation', async () => {
  for (const failure of ['failed', 'conflict', 'handler error', 'stale']) {
    const check = Promise.withResolvers();
    const render = mountHook(React => useContentEdit(React, {
      follow: () => check.promise, apply: () => {}, revision: 'rev', enabled: true,
    }));
    let actions = 0;
    const content = render();
    content.documentProps.onSave({ previousRevision: 'rev', revision: 'saved' });
    content.afterSave(() => actions++);
    if (failure === 'failed' || failure === 'conflict') content.documentProps.onEditStateChange({ state: failure });
    if (failure === 'handler error') check.reject(Error('save failed'));
    else check.resolve(failure === 'stale' ? { stale: true } : { unchanged: true });
    await content.settled();
    content.documentProps.onEditStateChange({ state: 'clean', revision: 'rev' });
    render();
    assert.equal(actions, 0, failure);
  }
});

test('structure: top-level kinds without captions, compared by number and kind', () => {
  const nodes = [p(0, 'a', 'heading'), p(1, 'b'), { path: [2], type: 'table' }, cell(2, 0, 0, 'x'), { path: [2], type: 'caption' }];
  assert.deepEqual(structureOf(nodes), ['heading', 'paragraph', 'table']);
  assert.ok(sameStructure(['heading', 'paragraph'], ['heading', 'paragraph']));
  assert.ok(!sameStructure(['heading', 'paragraph'], ['heading', 'heading']));
  assert.ok(!sameStructure(['heading', 'paragraph'], ['heading']));
  assert.ok(!sameStructure(undefined, ['heading']));
});

test('edited blocks: paragraph text and table cells count as their top-level block', () => {
  const before = [p(0, 'a'), { path: [1], type: 'table' }, cell(1, 0, 0, 'x'), p(2, 'c')];
  const after = [p(0, 'a'), { path: [1], type: 'table' }, cell(1, 0, 0, 'x = 1'), p(2, 'c!')];
  assert.deepEqual(editedBlocks(before, after), [1, 2]);
  assert.deepEqual(editedBlocks(before, before), []);
});

test('changed range of a correction, with one block of margin', () => {
  // Merging blocks 2 and 3 of six: the merged block is 2 of five.
  const r = changedRange(doc(['a', 'b', 'c', 'd', 'e', 'f']), doc(['a', 'b', 'c d', 'e', 'f']));
  assert.deepEqual(r, { from: 1, to: 4, delta: 1 });
  // Splitting the last block.
  assert.deepEqual(changedRange(doc(['a', 'b', 'c d']), doc(['a', 'b', 'c', 'd'])), { from: 1, to: 4, delta: -1 });
  // A correction that changed nothing.
  assert.deepEqual(changedRange(doc(['a', 'b']), doc(['a', 'b'])), { from: 1, to: 2, delta: 0 });
});

test("a correction's range leaves out what follows from block order (section ranges, numbers)", () => {
  const heading = (i, start, end) => ({ path: [i], type: 'heading', level: 1, content: [{ kind: 'text', text: 'H' + start }], section: { start, end }, referenceText: '§ H' });
  const table = (i, n) => ({ path: [i], type: 'table', enumerator: undefined, numbers: [n], captionNumberText: 'Table ' + n, referenceText: 'Table ' + n });
  // Merging two paragraphs shifts every later heading's section and nothing else of theirs.
  const before = [p(0, 'a'), p(1, 'b'), heading(2, 2, 4), table(3, 1), heading(4, 4, 5)];
  const after = [p(0, 'a b'), { ...heading(1, 2, 4), section: { start: 1, end: 3 } }, { ...table(2, 1) }, { ...heading(3, 4, 5), section: { start: 3, end: 4 } }];
  assert.deepEqual(changedRange(before, after), { from: 0, to: 2, delta: 1 });
});

test('undo history after a content save: kept away from the edited blocks, dropped from the first that reaches one', () => {
  // Oldest first. The newest correction made blocks 10–12 of the current document and removed two;
  // the older one made blocks 3–4 of the document before it.
  const stack = [{ id: 'old', range: { from: 3, to: 5, delta: 0 } }, { id: 'new', range: { from: 10, to: 13, delta: 2 } }];
  assert.deepEqual(keepHistory(stack, []).map(x => x.id), ['old', 'new']);
  assert.deepEqual(keepHistory(stack, [0]).map(x => x.id), ['old', 'new']);
  // Block 20 of now was block 22 before the newest correction: away from both.
  assert.deepEqual(keepHistory(stack, [20]).map(x => x.id), ['old', 'new']);
  // Block 11 is one the newest correction made: undoing it would lose the edit, and so would the older one.
  assert.deepEqual(keepHistory(stack, [11]), []);
  // Block 4 lies before the newest correction and inside the older one: only the newest stays.
  assert.deepEqual(keepHistory(stack, [4]).map(x => x.id), ['new']);
  // A correction recorded without its range is not trusted.
  assert.deepEqual(keepHistory([{ id: 'x' }], [0]), []);
});

test('outcome of a check: nothing, stopped, or moved with a reread only when the view is behind', () => {
  assert.deepEqual(followOutcome({ unchanged: true }, 'a'), { kind: 'none' });
  assert.deepEqual(followOutcome({ busy: true }, 'a'), { kind: 'none' });
  assert.deepEqual(followOutcome({ stale: true, message: 'm' }, 'a'), { kind: 'stale', message: 'm' });
  // The view's own save: it already shows the revision.
  assert.deepEqual(followOutcome({ revision: 'b' }, 'b'), { kind: 'moved', revision: 'b', reload: false });
  // Changed elsewhere: the view still shows the earlier revision.
  assert.deepEqual(followOutcome({ revision: 'b' }, 'a'), { kind: 'moved', revision: 'b', reload: true });
});

test('header status and the reason structure corrections wait', () => {
  assert.equal(editStatus('clean', false), null);
  assert.equal(editStatus('unsaved', false), null);
  assert.deepEqual(editStatus('saving', false), { tone: 'progress', label: '저장 중' });
  // Checking the saved file still reads as saving.
  assert.deepEqual(editStatus('clean', true), { tone: 'progress', label: '저장 중' });
  assert.deepEqual(editStatus('failed', true), { tone: 'error', label: '저장 실패' });
  assert.deepEqual(editStatus('conflict', false), { tone: 'warning', label: '저장 충돌' });
  assert.equal(editReason('clean', false), null);
  assert.match(editReason('unsaved', false), /다른 블록을 누르면 저장/);
  assert.match(editReason('clean', true), /저장하는 중/);
  assert.match(editReason('conflict', false), /다시 읽기/);
});

test('a save of the view: its blocks take the place of theirs without reading the file', () => {
  // Top-level indexes need not start at 0.
  const before = [p(1, 'a', 'heading'), { path: [2], type: 'table' }, cell(2, 0, 0, 'x'), { path: [2], type: 'caption' }, p(3, 'c')];
  const blocks = [{ path: [2], nodes: [{ path: [2], type: 'table' }, cell(2, 0, 0, 'x = 1'), { path: [2], type: 'caption' }] }, { path: [3], nodes: [p(3, 'c!')] }];
  const after = savedNodes(before, blocks);
  assert.deepEqual(after, [p(1, 'a', 'heading'), ...blocks[0].nodes, p(3, 'c!')]);
  assert.deepEqual(editedBlocks(before, after), [2, 3]);
  assert.deepEqual(topsOf(before), [1, 2, 3]);
  assert.deepEqual(savedStructure(structureOf(before), topsOf(before), blocks), ['heading', 'table', 'paragraph']);
  // A kind the save reports differently shows as a different structure.
  assert.deepEqual(savedStructure(['heading', 'table', 'paragraph'], [1, 2, 3], [{ path: [3], nodes: [p(3, 'c', 'heading')] }]), ['heading', 'table', 'heading']);
  assert.deepEqual(savedNodes(before, []), before);
  assert.equal(savedStructure(['heading'], [1, 2], []), null);
});

test('a save whose blocks are not top-level blocks of the document before is not used', () => {
  const before = [p(0, 'a'), p(1, 'b')];
  for (const blocks of [
    [{ path: [2], nodes: [p(2, 'c')] }],
    [{ path: [-1], nodes: [p(-1, 'c')] }],
    [{ path: [1, 0], nodes: [p(1, 'b')] }],
    [{ path: [1], nodes: [p(0, 'b')] }],
    [{ path: [1], nodes: [cell(1, 0, 0, 'x')] }],
    [{ path: [1], nodes: [{ path: [1], type: 'caption' }] }],
    [{ path: [1] }],
    [null],
  ]) {
    assert.equal(savedNodes(before, blocks), null, JSON.stringify(blocks));
    assert.equal(savedStructure(structureOf(before), topsOf(before), blocks), null, JSON.stringify(blocks));
  }
});

test('apply: a change waits for the view, then the write outcome goes to the same request', async () => {
  let prop;
  const set = v => { prop = typeof v === 'function' ? v(prop) : v; };
  const tracker = applyTracker(set);
  const change = { from: 1, removed: 2, blocks: [], document: {} };
  const step = tracker.show(change, 'r0');
  assert.deepEqual(prop, { request: 1, revision: 'r0', change });
  assert.ok(tracker.holding());
  tracker.onState({ request: 9, state: 'pending', revision: 'r0' });
  tracker.onState({ request: 1, state: 'pending', revision: 'r0' });
  assert.equal(await tracker.shown(step), 'pending');
  assert.ok(step.shownAt > 0);
  tracker.finish(step, { saved: 'r1' });
  assert.deepEqual(prop, { request: 1, revision: 'r0', change, saved: 'r1' });
  tracker.onState({ request: 1, state: 'saved', revision: 'r1' });
  assert.equal((await tracker.settled(step)).state, 'saved');
  assert.ok(!tracker.holding());
  // A later request replaces the change; an outcome for the earlier one no longer applies.
  const next = tracker.show(change, 'r1');
  tracker.finish(step, { failed: 'late' });
  assert.deepEqual(prop, { request: 2, revision: 'r1', change });
  tracker.onState({ request: 2, state: 'refused', revision: 'r1', message: 'busy' });
  assert.equal(await tracker.shown(next), 'refused');
  assert.ok(!tracker.holding()); assert.ok(tracker.usable());
});

test('apply: a view that never answers stops holding after the wait', { timeout: SHOWN_WAIT_MS + 5000 }, async () => {
  const tracker = applyTracker(() => {});
  assert.ok(tracker.usable());
  const step = tracker.show({}, 'r0');
  assert.equal(await tracker.shown(step), 'timeout');
  assert.ok(!tracker.holding());
  // Later corrections read the saved file again without waiting.
  assert.ok(!tracker.usable());
});
