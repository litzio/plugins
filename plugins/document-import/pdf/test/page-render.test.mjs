import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage, cancelRender, renderFailed } from '../../shared/page-render.mjs';

class RenderingCancelledException extends Error { name = 'RenderingCancelledException'; }

// A pdf.js-like page whose render tasks settle only when cancelled or finished by the test.
function fakePage(log, tasks = []) {
  return {
    tasks,
    render() {
      let settle;
      const task = {
        promise: new Promise((resolve, reject) => { settle = { resolve, reject }; }),
        cancel() { if (this.cancelled) return; this.cancelled = true; log.push('cancel'); settle.reject(new RenderingCancelledException('Rendering cancelled')); },
        finish() { settle.resolve(); },
      };
      log.push('render');
      tasks.push(task);
      return task;
    },
  };
}
function fakeCanvas(log) {
  return {
    set width(value) { log.push('width ' + value); },
    set height(value) {},
    getContext() { return {}; },
  };
}
const viewport = { width: 100.2, height: 50 };

test('V-03 a cancelled render or a page that left the view is not a failure', () => {
  assert.equal(renderFailed(new RenderingCancelledException('x'), false), false);
  assert.equal(renderFailed(new Error('broken'), true), false);
  assert.equal(renderFailed(new Error('broken'), false), true);
  assert.equal(renderFailed(new TypeError("Cannot set properties of null (setting 'width')"), false), true);
});

test('V-03 a new render waits for the previous render of the same canvas to settle', async () => {
  const log = [], page = fakePage(log), canvas = fakeCanvas(log);
  const first = renderPage(canvas, page, viewport, () => false);
  await Promise.resolve();
  const second = renderPage(canvas, page, viewport, () => false);
  await assert.rejects(first, { name: 'RenderingCancelledException' });
  await new Promise(setImmediate);
  // The canvas is resized only after the first task was cancelled, then drawn once more.
  assert.deepEqual(log, ['width 101', 'render', 'cancel', 'width 101', 'render']);
  page.tasks[1].finish();
  assert.equal(await second, true);
});

test('V-03 a render whose owner went away while waiting does not draw', async () => {
  const log = [], page = fakePage(log), canvas = fakeCanvas(log);
  const first = renderPage(canvas, page, viewport, () => false).catch(() => {});
  let gone = false;
  const second = renderPage(canvas, page, viewport, () => gone);
  gone = true;
  cancelRender(canvas);
  await first;
  assert.equal(await second, false);
  assert.deepEqual(log, ['width 101', 'render', 'cancel']);
});

test('V-09 copies the isolated canvas at its original resolution after rendering', async () => {
  const rendered = { width: 0, height: 0, getContext: () => isolatedContext };
  const isolatedContext = {};
  const drawCalls = [];
  const visible = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: (...args) => drawCalls.push([...args, rendered.width, rendered.height]) }),
  };
  const owner = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return rendered;
    },
  };
  const page = fakePage([]);
  const start = page.render;
  page.render = options => {
    assert.equal(options.canvasContext, isolatedContext);
    return start(options);
  };
  const ready = renderPage(visible, page, viewport, () => false, owner);
  assert.deepEqual(drawCalls, []);
  page.tasks[0].finish();
  assert.equal(await ready, true);
  assert.deepEqual([visible.width, visible.height], [101, 50]);
  assert.deepEqual(drawCalls, [[rendered, 0, 0, 101, 50]]);
  assert.deepEqual([rendered.width, rendered.height], [0, 0]);
});

test('V-09 a finished isolated render is discarded after its view closes', async () => {
  const rendered = { getContext: () => ({}) };
  const visible = { getContext() { assert.fail('Canvas was updated after closing'); } };
  const owner = { createElement: () => rendered };
  const page = fakePage([]);
  let gone = false;
  const ready = renderPage(visible, page, viewport, () => gone, owner);
  gone = true;
  page.tasks[0].finish();
  assert.equal(await ready, false);
  assert.deepEqual([rendered.width, rendered.height], [0, 0]);
});
