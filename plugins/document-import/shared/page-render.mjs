// Each canvas keeps its latest pdf.js render task so a new render never overlaps the previous one.
const tasks = new WeakMap();

// A cancelled render, or one for a page that is no longer shown, is not a failure.
export function renderFailed(error, gone) {
  return !gone && error?.name !== 'RenderingCancelledException';
}

export function cancelRender(canvas) {
  if (canvas) tasks.get(canvas)?.cancel();
}

// Cancels the canvas's previous render and waits for it to settle before sizing and drawing.
// Returns false without drawing when the caller went away meanwhile.
export async function renderPage(canvas, page, viewport, gone, renderDocument) {
  const previous = tasks.get(canvas);
  if (previous) {
    previous.cancel();
    await previous.promise.catch(() => {});
  }
  if (gone()) return false;
  // Canvas text uses the font set of the document that owns the canvas.
  const target = renderDocument?.createElement('canvas') ?? canvas;
  target.width = Math.ceil(viewport.width);
  target.height = Math.ceil(viewport.height);
  const task = page.render({ canvasContext: target.getContext('2d'), viewport });
  tasks.set(canvas, task);
  try {
    await task.promise;
    if (gone()) return false;
    if (target !== canvas) {
      canvas.width = target.width;
      canvas.height = target.height;
      canvas.getContext('2d').drawImage(target, 0, 0);
    }
  } finally {
    if (target !== canvas) target.width = target.height = 0;
    if (tasks.get(canvas) === task) tasks.delete(canvas);
  }
  return true;
}
