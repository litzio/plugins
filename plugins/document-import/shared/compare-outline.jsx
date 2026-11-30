import { headingAt, matchingHeadings } from "./outline.mjs";

export default function CompareOutline({ React, ui, id, headings, report, layout, requested, revision, jump, returnFocus, disabled }) {
  const { useLayoutEffect, useMemo, useRef, useState } = React;
  const [query, setQuery] = useState("");
  const matches = useMemo(() => matchingHeadings(headings, query), [headings, query]);
  const search = useRef(null), list = useRef(null), rows = useRef(new Map());
  const current = useRef(null), manualUntil = useRef(0), automaticTop = useRef(null);

  useLayoutEffect(() => {
    const update = (view, resultsChanged = false) => {
      // Use the same reading height as source-side jumps, with the alignment tolerance.
      const path = view?.revision === revision && (view.blocks.find(block => block.path[0] === requested.current)?.path
        ?? view.blocks.findLast(block => block.top <= view.height / 3 + 8)?.path);
      const heading = headingAt(headings, path);
      const row = rows.current.get(heading?.path[0]);
      if (row !== current.current) {
        current.current?.removeAttribute("aria-current");
        current.current = row;
        row?.setAttribute("aria-current", "location");
      } else if (!resultsChanged) return;
      if (!row) return;
      if (performance.now() >= manualUntil.current) {
        const bounds = list.current.getBoundingClientRect(), item = row.getBoundingClientRect();
        if (item.top < bounds.top) list.current.scrollTop += item.top - bounds.top;
        else if (item.bottom > bounds.bottom) list.current.scrollTop += item.bottom - bounds.bottom;
        automaticTop.current = list.current.scrollTop;
      }
    };
    report.current = update;
    update(layout.current, true);
    return () => { report.current = null; };
  }, [headings, matches, report, layout, requested, revision]);
  useLayoutEffect(() => { search.current?.focus({ preventScroll: true }); }, []);

  function keyboard(event) {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (query) { manualUntil.current = 0; setQuery(""); search.current.focus(); }
      else returnFocus();
      return;
    }
    if (disabled || !["ArrowUp", "ArrowDown"].includes(event.key) || !matches.length) return;
    event.preventDefault();
    const down = event.key === "ArrowDown";
    const focused = event.target.closest("[data-outline-row]");
    const at = focused ? matches.findIndex(heading => heading.path[0] === Number(focused.dataset.outlineRow)) : -1;
    const next = at < 0 ? (down ? 0 : matches.length - 1) : Math.max(0, Math.min(matches.length - 1, at + (down ? 1 : -1)));
    rows.current.get(matches[next].path[0])?.focus();
  }

  return <section id={id} aria-label="문서 개요" className="compare-outline" onKeyDown={keyboard}>
    <label className="compare-outline-search type-helper">제목 검색
      <ui.Input ref={search} type="search" value={query} onChange={event => {
        manualUntil.current = 0;
        setQuery(event.target.value);
      }}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || disabled || !matches.length) return;
          event.preventDefault();
          jump(matches[0]);
        }} />
    </label>
    <div className="compare-outline-list" ref={list} onScroll={event => {
      if (event.currentTarget.scrollTop !== automaticTop.current) manualUntil.current = performance.now() + 500;
      automaticTop.current = null;
    }} onWheel={() => { manualUntil.current = performance.now() + 500; }}>
      {matches.length ? <ul aria-label="제목 목록" role="list">
        {matches.map(({ path, level, text }, index) => <li key={path[0]}>
          <div role="heading" aria-level={level}>
            <ui.Button variant="ghost" className="compare-outline-entry" disabled={disabled}
              ref={element => { if (element) rows.current.set(path[0], element); else rows.current.delete(path[0]); }}
              data-outline-row={path[0]} title={text} tabIndex={index === 0 ? 0 : -1}
              style={{ paddingInlineStart: `calc(var(--space-2) + var(--space-2) * ${level - 1})` }}
              onClick={() => jump({ path })}>
              <span>{text}</span>
            </ui.Button>
          </div>
        </li>)}
      </ul> : <span className="type-helper" role="status">{query.trim() ? "제목을 찾지 못했습니다." : "문서에 제목이 없습니다."}</span>}
    </div>
  </section>;
}
