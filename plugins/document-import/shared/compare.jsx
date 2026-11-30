import { linkedItems, sourcePagePositions, sourceOverlays } from "./linked-items.mjs";
import { browseScales, steppedScale } from "./browse-scale.mjs";
import { sourceForPath, sourceLocations, blockAtSource, sourceScrollTop, sourceVisibleTop, sourceAlignScrollTop } from "./scroll-sync.mjs";
import { renderPage, cancelRender, renderFailed } from "./page-render.mjs";
import { LABELS, kindName } from "./block-kind.mjs";
import { blocksInRect, dragStarted } from "./marquee.mjs";
import { POLL_MS } from "./content-edit.mjs";
import { checkKey, checkPage, remainingChecks, reviewStep, reviewTargets, reviewThrough } from "./review-navigation.mjs";
import CompareOutline from "./compare-outline.jsx";
import { outlineHeadings } from "./outline.mjs";

// One comparison screen for PDF and Word: source pages on the left, the converted document on the
// right, joined by ui.LinkedDocumentView. Structural corrections come in through `edit`.
export { LABELS };
export const COLORS = {
  heading: "accent",
  heading_unnumbered: "accent",
  paragraph: "info",
  note: "info",
  caption: "info",
  list: "success",
  table: "border-focus",
  figure: "text",
  equation: "interaction",
  footnote: "text-muted",
  margin: "border",
  front: "border",
};
const SCALE_KEY = "document-import-browse-scale";
const OUTLINE_KEY = "document-import-compare-outline";
const NO_HEADINGS = [];
const excludedLabel = e => e.kind === "title" ? "문서 제목으로 쓰임" : e.kind === "removed" ? "제외 · 문서에서 뺌" : "제외 · 머리글·바닥글";
const boxLabel = b => LABELS[b.kind] + (b.warning ? " · 확인할 곳: " + b.warning.reason : "");
const navigation = [
  { value: "checks", label: "확인할 곳" },
  { value: "tables", label: "표" },
  { value: "figures", label: "수식·그림" },
  { value: "pages", label: "안 본 쪽" },
];
const helpStyle = { position: "absolute", top: "100%", right: 0, width: 300, padding: "var(--space-2)", background: "var(--id-color-surface)", border: "1px solid var(--id-color-border)", zIndex: 1 };
// pdf: the pdf.js document of the source pages; pages: their sizes [{width, height}].
// blocks: [{id, path?, kind, boxes: [{page, x0, top, x1, bottom}], warning?: {reason}, level?, edited?, documentKind?}].
// excluded: regions drawn hatched, [{page, kind, box}] (kind "title": the document title's source).
// excludedPages: 0-based pages left out of the conversion. document, revision: the saved document.
// checks: places to check in order, [{blockId?, path?, reason}]. legend: block kinds in the legend.
// busy, stale: interactions wait. guide: a line that replaces the place-to-check line.
// edit (optional): {selection, menu(block) → actions | null, titleMenu(title box) → actions | null, tools,
//   extraTools, splitLines, onSplit(line), onSelect(block, shift), onSelectMany(ids, add), onDelete(),
//   onClear(), editing}. Without it the screen is read-only.
// handle (optional ref): gets {selected(), stopFollow(), show(block, focus), pick(block), keepPlace()}.
// contentEdit (optional): the document view's content editing from useContentEdit; its poll runs every
//   POLL_MS while this screen is shown.
// apply, onApplyStateChange (optional): a correction shown before its write (DocumentView apply).
export default function Compare({
  React, ui, pdf, pages, blocks, excluded = [], excludedPages, document, revision, reloadKey,
  checks = [], legend, sourceLabel, busy = false, stale = false, guide, edit, handle, onViewState, onCheckViewed, contentEdit,
  apply, onApplyStateChange, review, editor, onEditorLayoutChange, headingNodes = NO_HEADINGS,
}) {
  const { useState, useRef, useEffect, useMemo, useLayoutEffect, useCallback } = React;
  const followId = React.useId();
  const outlineId = React.useId();
  const [preferOutline, setPreferOutline] = useState(() => {
    try { return localStorage.getItem(OUTLINE_KEY) === "true"; } catch { return false; }
  });
  const [outlineFits, setOutlineFits] = useState(false);
  const outlineOpen = preferOutline && outlineFits;
  const [outlineError, setOutlineError] = useState(false);
  const stage = useRef(null), reportOutline = useRef(null);
  const requestedHeading = useRef(null);
  const outline = useMemo(() => outlineHeadings(headingNodes), [headingNodes]);
  const headingLevels = useMemo(() => new Map(outline.map(h => [h.path[0], h.level])), [outline]);
  const jumpRef = useRef(null);
  const jump = useCallback(heading => jumpRef.current?.(heading), []);
  const [browseScale, setBrowseScale] = useState(() => { try { const value = Number(localStorage.getItem(SCALE_KEY)); return browseScales.includes(value) ? value : 0.75; } catch { return 0.75; } });
  const [scaleError, setScaleError] = useState(false);
  const scaleValue = useRef(browseScale), scaleChange = useRef(null), scaleAnchor = useRef(null);
  const comparisonPair = useRef(null);
  const focusComparison = useCallback(() => comparisonPair.current?.focus({ preventScroll: true }), []);
  const [viewport, setViewport] = useState(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [pageNo, setPageNo] = useState(1), [pageLast, setPageLast] = useState(1);
  const [width, setWidth] = useState(600);
  const [pageGap, setPageGap] = useState(0);
  const [selected, setSelected] = useState(null);
  const [follow, setFollow] = useState(true), [followed, setFollowed] = useState(null);
  const [target, setTarget] = useState(null);
  const [tip, setTip] = useState(null);
  const [checkAt, setCheckAt] = useState(-1);
  const [navigationMode, setNavigationMode] = useState("checks");
  const [reviewUndo, setReviewUndo] = useState(null);
  const pane = useRef(null), scrollTimer = useRef(null), scrollOwner = useRef(null), sourceAuto = useRef(null);
  const documentLayout = useRef(null), alignRequest = useRef(0), pairHeld = useRef(false);
  const content = useRef(null), drag = useRef(null), [band, setBand] = useState(null);
  // The tab that holds this screen hides it and drops the source scroll position; it comes back on showing.
  const shown = useRef(null), hidden = useRef(false), reshow = useRef(null);
  const editing = () => !!edit?.editing?.current;
  const editRef = useRef(edit);
  editRef.current = edit;
  useEffect(() => () => clearTimeout(scrollTimer.current), []);
  useLayoutEffect(() => {
    const element = stage.current;
    // Leave the existing 800px comparison width available beside the 240px outline.
    const measure = () => setOutlineFits(element.clientWidth >= 1048);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  // The saved file is checked for changes made elsewhere while this screen is shown.
  const poll = contentEdit?.poll;
  useEffect(() => {
    if (!poll) return;
    const timer = setInterval(() => {
      if (window.document.visibilityState === "visible" && !hidden.current && pane.current?.clientHeight) poll();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [poll]);
  useEffect(() => {
    const pair = comparisonPair.current; if (!pair) return;
    const wheel = e => { if (!e.ctrlKey || !e.deltaY) return; e.preventDefault(); scaleChange.current?.(steppedScale(scaleValue.current, e.deltaY)); };
    pair.addEventListener("wheel", wheel, { capture: true, passive: false }); return () => pair.removeEventListener("wheel", wheel, true);
  }, [viewport]);
  const measurePageGap = useCallback(element => { content.current = element; if (element) setPageGap(parseFloat(getComputedStyle(element).rowGap) || 0); }, []);
  const sourceRef = useCallback(element => { pane.current = element; setViewport(element); }, []);
  useLayoutEffect(() => {
    if (!viewport) return;
    const measure = () => {
      if (!viewport.clientHeight) { hidden.current = true; return; }
      if (hidden.current) { hidden.current = false; reshow.current?.(); }
      setWidth(Math.max(1, viewport.clientWidth - 16)); setViewportHeight(viewport.clientHeight);
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [viewport]);
  useEffect(() => {
    const cancel = e => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target.closest?.("[role=menu],[role=listbox],[role=dialog]")) return;
      if (drag.current) { cancelAnimationFrame(drag.current.frame); drag.current = null; setBand(null); return; }
      setSelected(null); setTarget(null); setCheckAt(-1); editRef.current?.onClear?.();
    };
    window.addEventListener("keydown", cancel); return () => window.removeEventListener("keydown", cancel);
  }, []);

  // Pages keep a gap on every side so all four paper edges show; they stay next to the document.
  const pageWidth = width * browseScale, pageLeft = Math.max(0, width + 16 - pageWidth - pageGap);
  const lastPageWidth = useRef(pageWidth);
  const editorOpen = !!editor, editorWasOpen = useRef(false);
  const positions = useMemo(() => sourcePagePositions(pages, pageWidth, pageGap, pageGap), [pages, pageWidth, pageGap]);
  const locations = useMemo(() => sourceLocations(blocks, positions), [blocks, positions]);
  const byId = useMemo(() => new Map(blocks.map(b => [b.id, b])), [blocks]);
  const reviewed = useMemo(() => new Set(review?.data?.pages), [review?.data]);
  const cleared = useMemo(() => new Set(review?.data?.checks), [review?.data]);
  const pendingChecks = useMemo(() => remainingChecks(checks, byId, reviewed, cleared), [checks, reviewed, cleared, byId]);
  const warningByBlock = useMemo(() => {
    const warnings = new Map();
    for (const c of pendingChecks) if (c.blockId && !warnings.has(c.blockId)) warnings.set(c.blockId, c);
    return warnings;
  }, [pendingChecks]);
  const hasReview = !!review;
  const reviewDisabled = busy || stale || contentEdit?.held || !review?.data || review.pending;
  const overlays = useMemo(() => sourceOverlays(excluded), [excluded]);
  const selection = edit?.selection ?? (selected ? [selected.id] : []);
  const linkedSelection = stale || selected?.documentTitle ? undefined : selected?.id;

  function updateSourceViewport() {
    if (!pane.current) return;
    const top = pane.current.scrollTop, bottom = top + pane.current.clientHeight;
    setPageNo(Math.max(1, positions.findIndex(p => p.top + p.height > top + 1) + 1));
    const last = positions.findIndex(p => p.top >= bottom); setPageLast(last < 0 ? positions.length : last);
  }
  function anchorSource(realign = true) {
    clearTimeout(scrollTimer.current);
    if (pane.current) {
      const top = pane.current.scrollTop, y = top + pane.current.clientHeight / 3;
      // A clicked pair nobody has scrolled away from stays the anchor and is aligned again after the change.
      const held = pairHeld.current && target?.top != null && locations.find(x => x.b.id === target.id && x.bottom > top && x.top < top + pane.current.clientHeight);
      const hit = held || locations.find(x => x.top <= y && x.bottom >= y) || locations.find(x => x.top >= y) || locations.at(-1);
      if (hit) scaleAnchor.current = { index: locations.indexOf(hit), id: hit.b.id, offset: hit.top - top, realign: realign && !!held };
    }
  }
  function toggleOutline() {
    anchorSource(false);
    scrollOwner.current = null;
    const layout = documentLayout.current;
    if (!stale && layout?.revision === revision) {
      const block = layout.blocks.find(b => b.path[0] === target?.path?.[0]) ?? layout.blocks[0];
      if (block) setTarget({
        path: block.path, top: block.top, request: ++alignRequest.current,
        highlight: target?.path?.[0] === block.path[0] && target.highlight !== false,
        id: target?.path?.[0] === block.path[0] ? target.id : null,
      });
    }
    const open = !preferOutline;
    setPreferOutline(open);
    try { localStorage.setItem(OUTLINE_KEY, String(open)); setOutlineError(false); }
    catch { setOutlineError(true); }
  }
  function changeScale(value) {
    if (value === scaleValue.current || !browseScales.includes(value)) return;
    anchorSource();
    if (drag.current) { cancelAnimationFrame(drag.current.frame); drag.current = null; setBand(null); }
    scaleValue.current = value; setBrowseScale(value); setScaleError(false);
    try { localStorage.setItem(SCALE_KEY, String(value)); } catch { setScaleError(true); }
  }
  scaleChange.current = changeScale;
  useLayoutEffect(() => {
    if (!pane.current) return;
    const widthChanged = lastPageWidth.current !== pageWidth;
    lastPageWidth.current = pageWidth;
    const editorOpened = editorOpen && !editorWasOpen.current;
    editorWasOpen.current = editorOpen;
    const anchor = scaleAnchor.current, hit = anchor && locations[anchor.index];
    if (hit && hit.b.id === anchor.id) {
      pane.current.scrollTop = Math.max(0, hit.top - anchor.offset); sourceAuto.current = pane.current.scrollTop; scaleAnchor.current = null;
      if (anchor.realign) setTarget(t => t?.id === anchor.id ? sourceTarget(t, t.highlight) : t);
    }
    if ((editorOpened || widthChanged && editorOpen) && !stale && selected?.path) {
      // DocumentView pauses target movement while showing a draft. Re-anchor both panes
      // after a width or scale change, then show the same input again at the new position.
      moveSource(selected);
      setTarget(sourceTarget(selected));
      if (widthChanged) onEditorLayoutChange?.();
    }
    updateSourceViewport();
  }, [locations, viewport, viewportHeight, editorOpen]);
  function ownScroll(side, event) {
    if (event?.type === "keydown" && (!["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key) || event.ctrlKey || event.altKey || event.metaKey)) return;
    // Ctrl+wheel changes the scale; it is not a scroll.
    if (event?.type === "wheel" && event.ctrlKey) return;
    scrollOwner.current = side;
    pairHeld.current = false;
    requestedHeading.current = null;
    sourceAuto.current = null;
    clearTimeout(scrollTimer.current);
  }
  function moveSource(b) {
    if (!pane.current || !b.boxes.length) return;
    pane.current.scrollTop = Math.max(0, sourceScrollTop(b, positions, pane.current.clientHeight));
    // Remember the clamped position, including no-op moves. Only fresh input clears it.
    sourceAuto.current = pane.current.scrollTop;
  }
  // The document pair of a source box comes to the box's visible height. A new request realigns
  // the same block after the document alone was scrolled.
  function sourceTarget(b, highlight = true) {
    const el = pane.current, top = el && sourceVisibleTop(b, positions, el.scrollTop, el.clientHeight);
    pairHeld.current = top != null;
    return top == null ? { ...b, highlight } : { ...b, highlight, top, request: ++alignRequest.current };
  }
  // The source box comes to the clicked document block's visible height. True when it got there,
  // false at a scroll limit or without a reported block position.
  function alignSource(b) {
    const el = pane.current, layout = documentLayout.current;
    if (!el || !b.boxes.length) return false;
    const hit = layout?.revision === revision && layout.blocks.find(x => x.path[0] === b.path?.[0]);
    if (!hit) { moveSource(b); return false; }
    const next = sourceAlignScrollTop(b, positions, hit.top, el.scrollTop, el.scrollHeight - el.clientHeight);
    if (next !== null) el.scrollTop = next;
    sourceAuto.current = el.scrollTop;
    const top = sourceVisibleTop(b, positions, el.scrollTop, el.clientHeight);
    return top != null && Math.abs(top - hit.top) <= 8;
  }
  function sourceScroll() {
    const scrollAt = performance.now();
    clearTimeout(scrollTimer.current);
    if (scrollOwner.current !== "source" || sourceAuto.current !== null || !follow || stale || busy) return;
    scrollTimer.current = setTimeout(() => {
      if (scrollOwner.current !== "source" || !pane.current) return;
      const b = blockAtSource(locations, pane.current.scrollTop + pane.current.clientHeight / 3);
      if (b) {
        setFollowed(b);
        setTarget(old => old?.id === b.id && old.highlight === false ? old : { ...b, highlight: false });
        performance.measure("document-import-follow", { start: scrollAt, detail: { id: b.id, direction: "source" } });
      }
    }, 150);
  }
  function documentVisible(report) {
    if (scrollOwner.current !== "document" || !follow || stale || busy || editing() || report.revision !== revision) return;
    const b = sourceForPath(blocks, report.path, true);
    if (!b) return;
    clearTimeout(scrollTimer.current);
    setFollowed(b);
    // Clear a previous click highlight without navigating back into the user's scroll.
    setTarget(null);
    moveSource(b);
  }
  function selectLinkedBlock(id) {
    if (editing()) return;
    const block = byId.get(id);
    if (block) select(block, scrollOwner.current === "source" ? false : "document");
  }
  function select(b, scroll = false, shift = false) {
    if (stale || busy) return;
    requestedHeading.current = null;
    clearTimeout(scrollTimer.current);
    setFollowed(null);
    // A document click keeps the document still and moves the source to it.
    // Once the source has reached it, the pair is held like a source click (the document stays
    // within 8px and does not move); at a source limit the document keeps its place.
    const reached = scroll === "document" && alignSource(b);
    if (scroll === true) moveSource(b);
    if (scroll === "document" && !reached) pairHeld.current = false;
    setTarget(scroll === "document" && !reached ? { ...b, highlight: true } : sourceTarget(b));
    setSelected(b);
    edit?.onSelect?.(b, shift);
  }
  function selectTitle(id) {
    if (stale || busy) return;
    ownScroll("source");
    const b = { id, documentTitle: true };
    setSelected(b); setTarget(null);
    edit?.onSelect?.(b, false);
  }
  jumpRef.current = heading => {
    if (stale || busy || editing()) return;
    clearTimeout(scrollTimer.current);
    scrollOwner.current = null;
    const block = sourceForPath(blocks, heading.path);
    if (block) select(block, true);
    // A converted heading can have no corresponding source box.
    else {
      pairHeld.current = false;
      setFollowed(null); setSelected(null); edit?.onClear?.();
      setTarget({ path: heading.path, highlight: true, top: 0, request: ++alignRequest.current });
    }
    requestedHeading.current = heading.path[0];
    reportOutline.current?.(documentLayout.current);
  };
  const outlinePanel = useMemo(() => outlineOpen && <CompareOutline
    React={React} ui={ui} id={outlineId} headings={outline} report={reportOutline} layout={documentLayout} requested={requestedHeading}
    revision={revision} jump={jump} returnFocus={focusComparison} disabled={busy || stale} />,
  [outlineOpen, React, ui, outlineId, outline, revision, jump, focusComparison, busy, stale]);
  // Two checks may share a block; the one moved to stays current while its block is selected.
  const atCheck = checkAt >= 0 && checks[checkAt] && (checks[checkAt].blockId ? checks[checkAt].blockId === selected?.id : !selected);
  const checkIndex = atCheck ? checkAt : selected ? checks.findIndex(c => c.blockId && c.blockId === selected.id) : -1;
  const visibleCheck = checks[checkIndex];
  useEffect(() => { if (visibleCheck) onCheckViewed?.(visibleCheck.flowId); }, [visibleCheck, onCheckViewed]);
  function moveToCheck(index) {
    const c = checks[index];
    if (!c || stale || busy) return;
    setCheckAt(index);
    // The document moves on its own now; its reports do not move the source back.
    scrollOwner.current = null;
    const b = c.blockId && byId.get(c.blockId);
    if (b) { select(b, true); return; }
    if (!c.path) return;
    // A place without a source box: only the document goes to it.
    clearTimeout(scrollTimer.current);
    setFollowed(null); setSelected(null); edit?.onClear?.();
    setTarget({ id: null, path: c.path, highlight: true });
  }
  const checkText = c => c.reason + (c.path && !c.blockId ? " · 원본 위치 없음" : "");
  const unreadPages = useMemo(() => reviewTargets("pages", blocks, pendingChecks, pages.length, reviewed), [pages.length, reviewed]);
  const visiblePage = pageNo - 1;
  const navigationTargets = useMemo(() => navigationMode === "pages" ? unreadPages
    : reviewTargets(navigationMode, blocks, pendingChecks, pages.length, reviewed), [navigationMode, unreadPages, blocks, pendingChecks]);
  const targetIndex = navigationMode === "checks" ? pendingChecks.indexOf(visibleCheck)
    : navigationMode === "pages" ? unreadPages.indexOf(visiblePage) : navigationTargets.findIndex(b => b.id === selected?.id);
  const targetPage = item => navigationMode === "pages" ? item
    : navigationMode === "checks" ? checkPage(item, byId) ?? visiblePage : item.boxes[0].page;
  function moveToPage(index) {
    if (!pane.current || !positions[index]) return;
    clearTimeout(scrollTimer.current);
    scrollOwner.current = null;
    setSelected(null); setFollowed(null); setCheckAt(-1);
    edit?.onClear?.();
    const block = blocks.find(b => b.path && b.boxes[0]?.page === index);
    setTarget(block ? { ...block, highlight: false, request: ++alignRequest.current } : null);
    pane.current.scrollTop = Math.max(0, positions[index].top - pageGap);
    sourceAuto.current = pane.current.scrollTop;
  }
  function navigate(direction) {
    const index = reviewStep(navigationTargets, targetIndex, direction, visiblePage, targetPage);
    if (index < 0 || busy || stale || editing()) return;
    const item = navigationTargets[index];
    if (navigationMode === "checks") moveToCheck(checks.indexOf(item));
    else if (navigationMode === "pages") moveToPage(item);
    else { scrollOwner.current = null; setCheckAt(-1); select(item, true); }
  }
  async function saveReview(nextPages, nextChecks, recordUndo = true) {
    if (reviewDisabled || editing()) return;
    const previous = review.data;
    if (await review.save(nextPages, nextChecks)) setReviewUndo(recordUndo ? { ...previous, revision } : null);
  }
  function togglePage(index) {
    if (reviewDisabled || editing()) return;
    const pages = new Set(reviewed);
    if (pages.has(index)) pages.delete(index);
    else pages.add(index);
    void saveReview([...pages], [...cleared]);
  }
  function markThrough() {
    void saveReview(reviewThrough(reviewed, visiblePage), [...cleared]);
  }
  function toggleCheck() {
    if (!visibleCheck) return;
    const key = checkKey(visibleCheck, byId);
    const keys = new Set(cleared);
    if (keys.has(key)) keys.delete(key);
    else keys.add(key);
    void review.save([...reviewed], [...keys]);
  }
  reshow.current = () => {
    const el = pane.current, scrollTop = shown.current;
    if (!el || scrollTop == null) return;
    const started = performance.now();
    el.scrollTop = scrollTop; sourceAuto.current = el.scrollTop; updateSourceViewport();
    performance.measure("document-import-reshow", { start: started, detail: { scrollTop } });
  };
  // Dragging over the source pages picks every block whose box the rectangle crosses.
  const point = (x, y) => { const r = content.current.getBoundingClientRect(); return { x: x - r.left, y: y - r.top }; };
  function updateBand() {
    const d = drag.current; if (!d?.started || !content.current) return;
    const p = point(d.cx, d.cy); setBand({ x0: d.x0, y0: d.y0, x1: p.x, y1: p.y });
  }
  function dragStart(e) {
    if (!edit?.onSelectMany || e.button !== 0 || e.pointerType === "touch" || busy || stale || editing() ||
      e.target.closest(".compare-box,[data-page-render-failed],[data-review-page-header]")) return;
    const p = point(e.clientX, e.clientY);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, x0: p.x, y0: p.y, add: e.shiftKey, started: false };
  }
  function dragMove(e) {
    const d = drag.current; if (!d || e.pointerId !== d.id) return;
    d.cx = e.clientX; d.cy = e.clientY;
    if (!d.started) {
      if (!dragStarted(e.clientX - d.x, e.clientY - d.y)) return;
      d.started = true; setTip(null);
      content.current.setPointerCapture?.(e.pointerId);
      // Near the pane's top or bottom edge the pages scroll so a drag can cross pages.
      const step = () => {
        const el = pane.current; if (drag.current !== d || !el) return;
        const r = el.getBoundingClientRect(), edge = 24;
        const dy = d.cy < r.top + edge ? -Math.min(edge, r.top + edge - d.cy) : d.cy > r.bottom - edge ? Math.min(edge, d.cy - r.bottom + edge) : 0;
        if (dy) { el.scrollTop += dy; sourceAuto.current = el.scrollTop; updateBand(); }
        d.frame = requestAnimationFrame(step);
      };
      d.frame = requestAnimationFrame(step);
    }
    updateBand();
  }
  function dragEnd(e) {
    const d = drag.current; if (!d || e.pointerId !== d.id) return;
    drag.current = null; cancelAnimationFrame(d.frame); setBand(null);
    if (!d.started || e.type === "pointercancel") return;
    const p = point(e.clientX, e.clientY);
    pickMany(blocksInRect(blocks, positions, pageLeft, { x0: d.x0, y0: d.y0, x1: p.x, y1: p.y }), d.add);
  }
  function pickMany(ids, add) {
    if (stale || busy) return;
    clearTimeout(scrollTimer.current);
    setFollowed(null);
    const first = byId.get(ids[0]);
    if (!first) {
      if (!add) { setSelected(null); setTarget(null); edit.onClear?.(); }
      return;
    }
    setSelected(first); setTarget(sourceTarget(first));
    edit.onSelectMany(ids, add);
    // Delete works on what was picked: focus goes to the first picked box.
    requestAnimationFrame(() => pane.current?.querySelector('[data-linked-item="' + first.id + '"]')?.focus({ preventScroll: true }));
  }

  if (handle) handle.current = {
    selected: () => selected,
    stopFollow: () => clearTimeout(scrollTimer.current),
    pick: b => setSelected(b),
    // The document is read again: the block at the top of the document view stays where it is.
    keepPlace() {
      const blocks = documentLayout.current?.blocks || [], b = blocks.find(x => x.top >= 0) || blocks[0];
      if (!b) return;
      clearTimeout(scrollTimer.current);
      setFollowed(null);
      setTarget({ id: null, path: b.path, highlight: false, top: Math.max(0, b.top), request: ++alignRequest.current });
    },
    // After a correction: the given block is selected and its document pair comes to its height.
    show(b, focus = false) {
      clearTimeout(scrollTimer.current);
      setFollowed(null);
      setSelected(b || null);
      setTarget(b ? sourceTarget(b) : null);
      if (focus && b) requestAnimationFrame(() => pane.current?.querySelector('[data-linked-item="' + b.id + '"]')?.focus({ preventScroll: true }));
    },
  };

  const Page = useMemo(() => function Page({ index, scale }) {
    const ref = useRef(null);
    const [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
    useEffect(() => {
      let gone = false, canvas = null;
      (async () => {
        const p = await pdf.getPage(index + 1);
        canvas = ref.current;
        // The page may have left the visible range (canvas detached) before getPage resolved.
        if (gone || !canvas) return;
        if (await renderPage(canvas, p, p.getViewport({ scale }), () => gone, pdf.renderDocument) && !gone) setFailed(false);
      })().catch(e => {
        // A failure stays on this page only; it never becomes the screen's error.
        if (renderFailed(e, gone)) setFailed(true);
      });
      return () => { gone = true; cancelRender(canvas); };
    }, [index, scale, attempt]);
    return <>
      <canvas ref={ref} style={{ display: "block", width: "100%" }} />
      {failed && <div data-page-render-failed style={{ position: "absolute", top: "var(--space-4)", left: "var(--space-4)", right: "var(--space-4)", zIndex: 1 }}>
        <ui.Notice tone="error">이 쪽을 그리지 못했습니다. <ui.Button onClick={() => setAttempt(n => n + 1)}>다시 그리기</ui.Button></ui.Notice>
      </div>}
    </>;
  }, [pdf]);

  const viewState = useCallback(s => {
    if (s.state === "stale-target") setSelected(null);
    onViewState?.(s);
  }, [onViewState]);
  const items = useMemo(() => linkedItems(blocks.map(b => ({
    ...b, warning: warningByBlock.has(b.id) ? { reason: "확인할 곳: " + warningByBlock.get(b.id).reason } : undefined,
  })), positions, pageWidth, pageLeft + pageWidth, LABELS, COLORS), [blocks, positions, pageWidth, pageLeft, warningByBlock]);
  function ownComparisonScroll(event) {
    const side = pane.current?.contains(event.target) ? "source" : "document";
    ownScroll(side, event.type === "keydown" && event.key === "Enter" ? undefined : event);
  }
  const showTip = (page, top, text) => setTip({ page, top, text });
  const lastPage = positions.at(-1);
  const sourcePages = (
    <div ref={measurePageGap} onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd}
      style={{ position: "relative", rowGap: "calc(var(--size-control) + var(--space-2))", minHeight: "100%", height: lastPage ? lastPage.top + lastPage.height + pageGap : 0, background: "var(--id-color-surface-subtle)", userSelect: "none" }}>
      {positions.map((pos, i) => (
        <div data-source-page={i + 1} data-reviewed={reviewed.has(i)} key={i} style={{ height: pos.height, position: "absolute", top: pos.top, width: pageWidth, left: pageLeft, background: "var(--id-color-pdf-paper)", boxShadow: "0 0 0 var(--border-width) var(--id-color-border)" }}>
          {i + 1 >= pageNo - 2 && i + 1 <= pageLast + 2 && (
            <>
            <div data-review-page-header className="compare-page-header">
              <span className="type-helper">{i + 1}쪽</span>
              {reviewed.has(i) ? <>
                <ui.Status tone="ok" variant="plain" label="✓ 검수함" />
                <ui.Button size="sm" variant="ghost" disabled={reviewDisabled} aria-label={`${i + 1}쪽 검수 표시 취소`}
                  onClick={() => togglePage(i)}>취소</ui.Button>
              </> : <ui.Button size="sm" disabled={reviewDisabled} aria-label={`${i + 1}쪽 검수함으로 표시`}
                  title="원본 안에서 Shift+R" onClick={() => togglePage(i)}>검수함으로 표시</ui.Button>}
            </div>
            <div style={{ position: "relative", outline: excludedPages?.has(i) ? "3px solid var(--id-color-danger)" : undefined, outlineOffset: -3 }}>
              <div style={{ opacity: excludedPages?.has(i) ? 0.4 : 1 }}>
                <Page index={i} scale={pos.scale} />
              </div>
              {excludedPages?.has(i) && (
                <svg aria-label="제외" viewBox="0 0 400 500" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", color: "var(--id-color-danger)", opacity: 0.55 }}>
                  <g transform="translate(200 250) rotate(-35) scale(5)">
                    <text x="0" y="0" textAnchor="middle" dominantBaseline="central" fill="currentColor" style={{ color: "var(--id-color-danger)" }} className="type-screen-title">제외</text>
                  </g>
                </svg>
              )}
              <div style={{ position: "absolute", inset: 0, mixBlendMode: "multiply", pointerEvents: "none" }}>
                {blocks.flatMap(block => block.boxes.filter(x => x.page === i).map((x, j) => {
                  const warning = warningByBlock.get(block.id);
                  const b = { ...block, warning };
                  const level = b.level ?? headingLevels.get(b.path?.[0]);
                  const menu = edit?.menu(block);
                  const trigger = <ui.Button
                    className="compare-box"
                    data-selected={selection.includes(b.id) && b.id !== linkedSelection}
                    data-linked-item={b.path ? b.id : undefined}
                    aria-pressed={b.id === linkedSelection}
                    aria-label={boxLabel(b)}
                    onMouseEnter={() => showTip(i, x.bottom * pos.scale, boxLabel(b))}
                    onMouseLeave={() => setTip(null)}
                    onFocus={() => showTip(i, x.bottom * pos.scale, boxLabel(b))}
                    onBlur={() => setTip(null)}
                    onContextMenu={e => {
                      if (!menu) { e.preventDefault(); return; }
                      if (!busy && !stale && !editing() && !selection.includes(b.id)) select(block);
                    }}
                    onClick={e => {
                      ownScroll("source");
                      if (e.shiftKey && edit) { e.stopPropagation(); select(block, false, true); }
                    }}
                    style={{
                      pointerEvents: "auto",
                      left: x.x0 * pos.scale,
                      top: x.top * pos.scale,
                      width: Math.max(1, (x.x1 - x.x0) * pos.scale),
                      height: Math.max(1, (x.bottom - x.top) * pos.scale),
                      "--block-color": "var(--id-color-" + COLORS[b.kind] + ")",
                      "--strip-color": "var(--id-color-" + (b.warning ? "warning" : followed?.id === b.id ? "accent" : COLORS[b.kind]) + ")",
                    }}>
                    <span className="type-helper" style={{ position: "absolute", left: -x.x0 * pos.scale, top: 0, width: Math.max(0, x.x0 * pos.scale - 4), display: "flex", justifyContent: "flex-end", gap: 0, overflow: "hidden", whiteSpace: "nowrap", pointerEvents: "none", background: "var(--id-color-surface)", color: "var(--id-color-text)" }}>
                      {level && (["heading", "heading_unnumbered"].includes(b.kind) || (b.kind === "list" && level >= 2)) && <span>{browseScale === .4 ? "·" : b.kind === "list" ? level : "H" + Math.min(6, level)}</span>}
                      {b.warning && <span style={{ color: "var(--id-color-warning)" }}>!</span>}
                      {b.edited && <span>{browseScale === .4 ? "·" : "고침"}</span>}
                    </span>
                  </ui.Button>;
                  return menu ? <ui.ContextMenu key={b.id + "-" + j} disabled={busy || stale} trigger={trigger} actions={menu} /> : <React.Fragment key={b.id + "-" + j}>{trigger}</React.Fragment>;
                }))}
                {edit?.splitLines?.map((l, j) => l.page === i && <ui.Button
                  key={"line" + j} className="compare-box compare-line" data-source-line={j} disabled={j === 0 || busy}
                  aria-label={j === 0 ? "첫째 줄은 나눌 수 없습니다." : (j + 1) + "번째 줄 앞에서 나누기"}
                  onClick={() => edit.onSplit(j)}
                  style={{ pointerEvents: "auto", left: l.box.x0 * pos.scale, top: l.box.top * pos.scale, width: (l.box.x1 - l.box.x0) * pos.scale,
                    height: Math.max(1, (l.box.bottom - l.box.top) * pos.scale), outline: "1px solid var(--id-color-accent)", outlineOffset: 2 }} />)}
                {overlays.titles.map((e, j) => {
                  if (e.page !== i) return null;
                  const menu = edit?.titleMenu?.(e);
                  const trigger = <ui.Button
                  className="compare-box" data-selected={selected?.id === "title-" + j}
                  aria-label="문서 제목으로 쓰임" aria-pressed={selected?.id === "title-" + j}
                  onMouseEnter={() => showTip(i, 0, "문서 제목으로 쓰임")} onMouseLeave={() => setTip(null)}
                  onFocus={() => showTip(i, 0, "문서 제목으로 쓰임")} onBlur={() => setTip(null)}
                  onClick={() => selectTitle("title-" + j)}
                  onContextMenu={ev => {
                    if (!menu) { ev.preventDefault(); return; }
                    if (!busy && !stale && !editing() && selected?.id !== "title-" + j) selectTitle("title-" + j);
                  }}
                  style={{ pointerEvents: "auto", left: e.box.x0 * pos.scale, top: e.box.top * pos.scale, width: Math.max(1, (e.box.x1 - e.box.x0) * pos.scale), height: Math.max(1, (e.box.bottom - e.box.top) * pos.scale), "--block-color": "var(--id-color-accent)" }}>
                  <span className="type-helper" style={{ position: "absolute", left: -e.box.x0 * pos.scale, top: 0, width: Math.max(0, e.box.x0 * pos.scale - 4), display: "flex", justifyContent: "flex-end", overflow: "hidden", whiteSpace: "nowrap", pointerEvents: "none", background: "var(--id-color-surface)", color: "var(--id-color-text)" }}>제목</span>
                </ui.Button>;
                  return menu ? <ui.ContextMenu key={"title" + j} disabled={busy || stale} trigger={trigger} actions={menu} /> : <React.Fragment key={"title" + j}>{trigger}</React.Fragment>;
                })}
                {overlays.excluded.filter(x => x.page === i).map((e, j) => (
                  <div key={"e" + j} className="compare-excluded" onContextMenu={e => e.preventDefault()} tabIndex={0}
                    aria-label={excludedLabel(e)}
                    onMouseEnter={() => showTip(i, 0, excludedLabel(e))} onMouseLeave={() => setTip(null)}
                    onFocus={() => showTip(i, 0, excludedLabel(e))} onBlur={() => setTip(null)}
                    style={{ position: "absolute", pointerEvents: "auto", left: e.box.x0 * pos.scale - 3, top: e.box.top * pos.scale - 3, width: (e.box.x1 - e.box.x0) * pos.scale + 6, height: (e.box.bottom - e.box.top) * pos.scale + 6 }} />
                ))}
              </div>
            </div>
            </>
          )}
        </div>
      ))}
      {band && <div className="compare-marquee" style={{ left: Math.min(band.x0, band.x1), top: Math.min(band.y0, band.y1), width: Math.abs(band.x1 - band.x0), height: Math.abs(band.y1 - band.y0) }} />}
    </div>
  );

  const checkOnReviewedPage = visibleCheck && reviewed.has(checkPage(visibleCheck, byId));
  const checkCleared = visibleCheck && cleared.has(checkKey(visibleCheck, byId));
  const hasPageUndo = reviewUndo && reviewUndo.generation === review?.data?.generation && reviewUndo.revision === revision;
  return <>
    <style>{`
.compare-pane-labels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.compare-stage{display:flex;flex:1;min-height:0;min-width:0;gap:var(--space-2)}
.compare-pair{display:flex;flex:1;flex-direction:column;min-height:0;min-width:0}
.compare-pane-labels.compare-with-outline{margin-inline-end:calc(240px + var(--space-2))}
.compare-outline{box-sizing:border-box;flex:0 0 240px;min-width:0;min-height:0;display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-2);border:var(--border-width) solid var(--id-color-border);background:var(--id-color-surface)}
.compare-outline-search{display:flex;flex-direction:column;gap:var(--space-1)}
.compare-outline-list{min-height:0;overflow:auto;overscroll-behavior:contain}
.compare-outline-list ul{margin:0;padding:0;list-style:none}
.compare-outline .compare-outline-entry{width:100%;min-width:0;justify-content:flex-start;text-align:start}
.compare-outline-entry span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.compare-outline-entry:focus-visible{outline:2px solid var(--id-color-border-focus);outline-offset:-2px}
.compare-outline-entry[aria-current=location]{background:var(--id-color-surface-selected);font-weight:600}
.compare-outline-toggle[aria-expanded=true]{background:var(--id-color-surface-selected)}
.compare-review-tools{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2);width:100%;container-type:inline-size;container-name:compare-tools}
.compare-review-tools [data-comparison-navigation]{margin-left:auto;display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2)}
.compare-review-tools .compare-legend{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-2)}
@container compare-tools (max-width:1280px){.compare-review-tools .compare-legend{display:none}}
.compare-page-header>span:first-child{margin-right:auto}
.compare-page-header{position:absolute;inset:auto 0 100%;height:var(--size-control);display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);padding-inline:var(--space-2);background:var(--id-color-surface);color:var(--id-color-text);box-shadow:inset 0 -1px var(--id-color-border)}
[data-reviewed=true] .compare-page-header{box-shadow:inset 0 -2px var(--id-color-success)}
[data-reviewed=true]::before{content:"";position:absolute;inset:0 100% 0 auto;width:var(--space-1);background:var(--id-color-success)}
.compare-narrow{display:none}
.compare-box{position:absolute!important;min-height:0!important;padding:0!important;border-radius:0!important;border:0!important;box-shadow:none!important;background:transparent!important;color:inherit!important}
.compare-box::before{content:"";position:absolute;inset:0;background:color-mix(in srgb,var(--block-color) 12%,transparent);pointer-events:none}
.compare-box::after{content:"";position:absolute;inset:0 auto 0 -3px;width:2px;background:var(--strip-color,var(--block-color));pointer-events:none}
.compare-box:hover::before,.compare-box:focus-visible::before{background:color-mix(in srgb,var(--block-color) 18%,transparent)}
.compare-box[data-selected=true]::before{background:color-mix(in srgb,var(--block-color) 22%,transparent)}
.compare-box[data-selected=true]{outline:1px solid var(--block-color);outline-offset:4px}
.compare-box:not([data-linked-item]):focus-visible{outline:2px solid var(--id-color-border-focus)!important;outline-offset:6px}
.compare-line::before,.compare-line::after{display:none}
.compare-line{outline:1px solid var(--id-color-accent);outline-offset:2px}
.compare-excluded{position:absolute;--excluded-ink:color-mix(in srgb,var(--id-color-text-muted) 70%,var(--id-color-surface));--excluded-face:repeating-linear-gradient(135deg,color-mix(in srgb,var(--excluded-ink) 80%,transparent) 0 2px,transparent 2px 7px),color-mix(in srgb,var(--excluded-ink) 35%,transparent);background:var(--excluded-face);mix-blend-mode:multiply}
.compare-marquee{position:absolute;pointer-events:none;border:var(--border-width) solid var(--id-color-interaction);background:color-mix(in srgb,var(--id-color-interaction) 8%,transparent)}
.compare-excluded:focus-visible{outline:2px solid var(--id-color-border-focus);outline-offset:6px}
.compare-key{display:inline-block;width:16px;height:12px;margin-right:var(--space-1);background:color-mix(in srgb,var(--block-color) 12%,transparent);border-left:2px solid var(--block-color)}
.compare-key.compare-excluded{position:static;border:0;background:var(--excluded-face);mix-blend-mode:normal}
.compare-follow-help{visibility:hidden;pointer-events:none}
.compare-follow:hover .compare-follow-help,.compare-follow:focus-within .compare-follow-help{visibility:visible}
@media(max-width:800px){.compare-pane-labels{display:none}.compare-narrow{display:block}}
`}</style>
    {scaleError && <ui.Notice tone="error">배율을 기억하지 못했습니다.</ui.Notice>}
    {outlineError && <ui.Notice tone="error">개요 열림 상태를 기억하지 못했습니다.</ui.Notice>}
    <div className="compare-narrow">
      <ui.Notice>넓은 창에서 보기</ui.Notice>
    </div>
    {review?.error && <ui.Notice tone="error">{review.error}</ui.Notice>}
    <ui.Toolbar><div data-comparison-tools className="compare-review-tools">
      <div data-block-tools style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "var(--space-2)", minHeight: 32 }}>
        {edit?.tools || (selected ? <><span>1개 선택</span><span className="type-helper">{kindName(selected)}</span></> : <div className="compare-legend">
          {legend.map(k => <span key={k} className="type-helper"><span aria-hidden="true" className={"compare-key" + (k === "margin" ? " compare-excluded" : "")} style={{ "--block-color": "var(--id-color-" + COLORS[k] + ")" }} />{LABELS[k]}</span>)}
          {edit?.tools && <span className="type-helper">고침</span>}
          <span className="type-helper"><span aria-hidden="true" style={{ color: "var(--id-color-warning)", marginRight: "var(--space-1)" }}>!</span>확인할 곳</span>
        </div>)}
      </div>
      <div data-comparison-navigation>
        <span className="type-helper" aria-live="polite">확인할 곳 {pendingChecks.length}곳 남음</span>
        <ui.Select label="넘기기 대상" hideLabel options={navigation} value={navigationMode} onValueChange={setNavigationMode} />
        {navigationMode !== "checks" && <span className="type-helper">{navigationTargets.length ? `${navigationTargets.length}${navigationMode === "pages" ? "쪽" : "개"}` : "대상 없음"}</span>}
        <ui.Button disabled={busy || stale || !navigationTargets.length} onClick={() => navigate(-1)}>이전</ui.Button>
        <ui.Button disabled={busy || stale || !navigationTargets.length} onClick={() => navigate(1)}>다음</ui.Button>
        {visibleCheck && !checkOnReviewedPage && <ui.Button disabled={reviewDisabled} onClick={toggleCheck}>{checkCleared ? "확인할 곳으로 되돌리기" : "이상 없음"}</ui.Button>}
        <label className="compare-follow" style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", position: "relative" }}>
          <input type="checkbox" checked={follow} aria-labelledby={followId} aria-describedby={followId + "-help"} onChange={e => { clearTimeout(scrollTimer.current); setFollow(e.target.checked); }} />
          <span id={followId}>함께 스크롤</span>
          <span id={followId + "-help"} role="tooltip" className="type-helper compare-follow-help" style={helpStyle}>한쪽을 스크롤하면 다른 쪽이 따라옵니다.</span>
        </label>
        <ui.Select label="훑어보기 배율" hideLabel value={String(browseScale)} options={browseScales.map(value => ({ value: String(value), label: Math.round(value * 100) + "%" }))} onValueChange={value => changeScale(Number(value))} />
        <ui.Button className="compare-outline-toggle" variant="ghost" aria-expanded={outlineOpen}
          aria-controls={outlineOpen ? outlineId : undefined} disabled={!outlineFits}
          title={outlineFits ? "문서 제목 목록" : "개요는 넓은 창에서 보기"} onClick={toggleOutline}>개요</ui.Button>
        {edit?.extraTools}
      </div>
    </div></ui.Toolbar>
    <div data-comparison-guide className="type-helper" style={{ height: 24, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textAlign: !guide && !review?.notice && checkIndex >= 0 ? "right" : undefined }}>
      {guide || review?.notice ? <span role="status">{guide || review.notice}</span> : tip?.page >= 0 ? <span role="tooltip">{tip.text}</span> : visibleCheck && <span title={checkText(visibleCheck)}>
        {checkCleared || checkOnReviewedPage ? "처리됨 · " : ""}{checkText(visibleCheck)}
      </span>}
    </div>
    {editor}
    <div className={"compare-pane-labels" + (outlineOpen ? " compare-with-outline" : "")}>
      <div className="type-item-name" style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
        <span>원본 · {pageNo} / {pages.length}쪽</span>
        {hasReview && <ui.Button variant="ghost" title={`1~${pageNo}쪽을 검수함으로 표시`}
          disabled={reviewDisabled || !unreadPages.some(index => index <= visiblePage)} onClick={markThrough}>여기까지 검수함</ui.Button>}
        {hasPageUndo && <ui.Button variant="ghost" disabled={reviewDisabled}
          onClick={() => saveReview(reviewUndo.pages, [...cleared], false)}>검수 표시 되돌리기</ui.Button>}
      </div>
      <div className="type-item-name">변환된 문서</div>
    </div>
    <div className="compare-stage" ref={stage}>
    <div className="compare-pair" tabIndex={-1} ref={comparisonPair}
      onWheelCapture={ownComparisonScroll}
      onPointerDownCapture={ownComparisonScroll}
      onKeyDownCapture={ownComparisonScroll}
      onKeyDown={event => {
        if (event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat && event.code === "KeyR"
          && pane.current?.contains(event.target) && !reviewDisabled) {
          event.preventDefault();
          const page = Number(event.target.closest("[data-source-page]")?.dataset.sourcePage);
          togglePage(page ? page - 1 : visiblePage);
          return;
        }
        // Delete on the source pages removes what is picked, like the remove action.
        if (event.key !== "Delete" || event.defaultPrevented || !edit?.onDelete || !pane.current?.contains(event.target) || busy || stale || editing()) return;
        event.preventDefault(); edit.onDelete();
      }}
      onScrollCapture={event => {
        if (event.target !== pane.current) return;
        if (pane.current.clientHeight) shown.current = pane.current.scrollTop;
        updateBand();
        updateSourceViewport();
        setTip(null);
        sourceScroll();
      }}>
      <ui.LinkedDocumentView
        document={{
          reloadKey,
          path: document,
          target: target && !stale
            ? { revision, path: target.path, highlight: target.highlight !== false, ...(target.top == null ? {} : { top: target.top, request: target.request }) }
            : undefined,
          height: "fill",
          label: "변환된 문서",
          scale: browseScale,
          onStateChange: viewState,
          onVisibleBlockChange: documentVisible,
          onVisibleBlockLayoutChange: layout => { documentLayout.current = layout; reportOutline.current?.(layout); },
          ...contentEdit?.documentProps,
          apply,
          onApplyStateChange,
        }}
        revision={revision}
        source={sourcePages}
        sourceLabel={sourceLabel}
        sourceRef={sourceRef}
        sourceScale={browseScale}
        items={items}
        selectedId={linkedSelection}
        onSelect={selectLinkedBlock}
      />
    </div>
    {outlinePanel}
    </div>
  </>;
}
