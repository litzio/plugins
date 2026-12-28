import { clampWidth, MAX_WIDTH, MIN_WIDTH, moveColumn, tableWidths } from "./columns.mjs";

export const COLUMN_TEXT = {
  ko: {
    visible:"표시 열", hidden:n => n+"개 숨김", show:"모두 보이기", reset:"처음 상태로", find:"열 이름 검색",
    up:"위로", down:"아래로", left:"왼쪽으로", right:"오른쪽으로", move:"열 이동", menu:"열 메뉴",
    asc:"오름차순", desc:"내림차순", clear:"정렬 해제", filter:"이 열로 필터", filtered:"필터 적용 중",
    fit:"내용에 맞추기", hide:"숨기기", resize:"열 너비", narrower:"너비 줄이기", wider:"너비 늘리기",
    noMatch:"일치하는 열이 없습니다.", failed:"표시 열 설정을 저장하지 못했습니다.",
  },
  en: {
    visible:"Visible columns", hidden:n => n+" hidden", show:"Show all", reset:"Reset to defaults", find:"Search columns",
    up:"Move up", down:"Move down", left:"Move left", right:"Move right", move:"Move column", menu:"Column menu",
    asc:"Sort ascending", desc:"Sort descending", clear:"Clear sort", filter:"Filter by this column", filtered:"Filtered",
    fit:"Fit to content", hide:"Hide", resize:"Column width", narrower:"Decrease width", wider:"Increase width",
    noMatch:"No matching columns.", failed:"Could not save column settings.",
  },
};

export function columnActions({state,all}, save) {
  return {
    move(key,target,after) {
      const order=moveColumn(state.order,key,target,after);
      if (order!==state.order) save({...state,order});
    },
    resize(key,width) {
      save({...state,widths:{...state.widths,[key]:clampWidth(width)}});
    },
    toggle(c) {
      if (c.kind!=="title") save({...state,hidden:c.hidden ? state.hidden.filter(k => k!==c.key) : [...state.hidden,c.key]});
    },
    show() { save({...state,hidden:state.hidden.filter(k => !all.some(c => c.key===k))}); },
    reset() { save(null); },
  };
}

// Track one gesture outside React. A cancelled gesture must not turn into a sort click.
function track(e, threshold, preview, finish, suppress) {
  if (e.button!==0 || !e.isPrimary) return;
  const node=e.currentTarget, id=e.pointerId, doc=node.ownerDocument;
  const x=e.clientX, y=e.clientY;
  let active=false;
  function move(event) {
    if (event.pointerId!==id) return;
    if (!active && Math.hypot(event.clientX-x,event.clientY-y)<threshold) return;
    active=true;
    if (suppress) suppress.current=true;
    preview(event);
  }
  function stop(event) {
    if (event.pointerId!=null && event.pointerId!==id) return;
    node.removeEventListener("pointermove",move);
    node.removeEventListener("pointerup",stop);
    doc.removeEventListener("lostpointercapture",stop,true);
    doc.removeEventListener("keydown",cancel,true);
    if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
    if (active) finish(event.type==="pointerup" ? event : null);
  }
  function cancel(event) {
    if (event.key!=="Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (suppress) suppress.current=true;
    stop(event);
  }
  if (suppress) suppress.current=false;
  node.setPointerCapture(id);
  node.addEventListener("pointermove",move);
  node.addEventListener("pointerup",stop);
  doc.addEventListener("lostpointercapture",stop,true);
  doc.addEventListener("keydown",cancel,true);
}

function dragColumn(e, box, items, source, move, suppress) {
  const vertical=!suppress;
  const line=vertical ? null : box.querySelector(".spg-insertion");
  const start=vertical ? "top":"left", end=vertical ? "bottom":"right";
  const offset=vertical ? "scrollTop":"scrollLeft";
  let frame, point, target, after;
  function mark() {
    target?.removeAttribute("data-drop");
    if (line) line.hidden=true;
    target=null;
    if (!source.isConnected) return;
    const rect=box.getBoundingClientRect();
    const {clientX:x,clientY:y}=point;
    if (x<rect.left || x>=rect.right || y<rect.top || y>=rect.bottom) return;
    const pos=vertical ? y:x;
    const cells=Array.from(items, node => ({node,rect:node.getBoundingClientRect()}));
    const pin=vertical ? null : cells.find(c => c.node.classList.contains("spg-pinned"));
    const overPin=pin && pos>=pin.rect.left && pos<pin.rect.right;
    const hit=overPin ? pin : cells.find(c => pos<c.rect[end]);
    if (!hit || (!vertical && y>source.closest("table").getBoundingClientRect().bottom)) return;
    target=hit.node;
    after=pos>(hit.rect[start]+hit.rect[end])/2;
    target.setAttribute("data-drop",after ? "after":"before");
    if (line) {
      // The nearest boundary can be clipped by the viewport or the pinned title.
      const left=pin && x>=pin.rect.right ? pin.rect.right : rect.left;
      const right=pin && x<pin.rect.left ? pin.rect.left : rect.left+box.clientWidth;
      const edge=after ? hit.rect.right : hit.rect.left;
      line.style.left=box.scrollLeft+Math.max(left,Math.min(edge-1,right-3))-rect.left+"px";
      line.style.top=box.scrollTop+"px";
      line.style.height=box.clientHeight+"px";
      line.hidden=false;
    }
    const speed=pos<rect[start]+36 ? -14 : pos>rect[end]-36 ? 14 : 0;
    if (speed && !frame) frame=requestAnimationFrame(() => {
      frame=null;
      const previous=box[offset];
      box[offset]+=speed;
      if (box[offset]!==previous) mark();
    });
  }
  track(e,5,event => {
    point=event;
    source.setAttribute("data-moving","");
    mark();
  },event => {
    if (event) { point=event; mark(); }
    cancelAnimationFrame(frame);
    if (line) line.hidden=true;
    source.removeAttribute("data-moving");
    target?.removeAttribute("data-drop");
    if (event && target) move(source.dataset.column,target.dataset.column,after);
  },suppress);
}

export function ColumnPicker({React,ui,text,layout,actions}) {
  const [anchor,open]=React.useState(null);
  const [query,search]=React.useState("");
  const {all,shown}=layout;
  const count=all.length-shown.length;
  const matches=all.filter(c => c.label.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <ui.Button size="sm" variant="ghost" className="spg-picker" aria-expanded={!!anchor}
      onClick={e => {search("");open(e.currentTarget);}}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
        <rect x="1.5" y="2.5" width="13" height="11" rx="1"/><path d="M6 3v10m4-10v10"/>
      </svg>{text.visible}{count ? " · "+text.hidden(count):""}
    </ui.Button>
    <ui.Popover label={text.visible} anchor={anchor} open={!!anchor} onOpenChange={v => {if (!v) open(null);}}>
      <div className="spg-picker-body">
        {all.length>8 && <ui.Input compact aria-label={text.find} placeholder={text.find} value={query} onChange={e => search(e.target.value)}/>}
        <div className="spg-picker-list">
          {!matches.length && text.noMatch}
          {matches.map((c,i) => {
            const step=(delta,label,icon) => <ui.Button size="sm" variant="ghost" aria-disabled={!matches[i+delta]}
              aria-label={c.label+" · "+label} title={label} onClick={e => {
                if (!matches[i+delta]) return;
                const row=e.currentTarget.parentElement;
                actions.move(c.key,matches[i+delta].key,delta>0);
                requestAnimationFrame(() => row.scrollIntoView({block:"nearest"}));
              }}>{icon}</ui.Button>;
            return <div key={c.key} className="spg-picker-row" data-column={c.key}>
              <span aria-hidden="true" title={text.move} className="spg-grip" onPointerDown={e => {
                const row=e.currentTarget.parentElement, box=row.parentElement;
                dragColumn(e,box,box.children,row,actions.move);
              }}>⠿</span>
              <div title={c.label}><ui.Checkbox label={c.label} checked={!c.hidden} disabled={c.kind==="title"} onCheckedChange={() => actions.toggle(c)}/></div>
              {step(-1,text.up,"↑")}{step(1,text.down,"↓")}
            </div>;
          })}
        </div>
        <div className="spg-line">
          <ui.Button size="sm" variant="ghost" onClick={() => {if (count) actions.show();}} aria-disabled={!count}>{text.show}</ui.Button>
          <ui.Button size="sm" variant="ghost" onClick={actions.reset}>{text.reset}</ui.Button>
        </div>
      </div>
    </ui.Popover>
  </>;
}

// Measure just this page, with its actual fonts, badges and stacked labels.
function fitWidth(table,index) {
  const sample=table.cloneNode(false);
  sample.classList.add("spg-measure");
  sample.style.width="max-content";
  for (const row of table.rows) sample.insertRow().append(row.cells[index].cloneNode(true));
  table.after(sample);
  const width=sample.offsetWidth+6;
  sample.remove();
  return width;
}

function resizeColumn(e,table,index,key,resize) {
  const col=table.querySelectorAll("col")[index];
  const initial=col.style.width, total=table.style.width;
  const x=e.clientX, width=parseFloat(initial);
  const size=event => clampWidth(width+event.clientX-x);
  let frame;
  // Fixed layout plus a single col update avoids reconciling every row on pointermove.
  track(e,2,event => {
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(() => {
      col.style.width=size(event)+"px";
      table.style.width=parseFloat(total)-width+size(event)+"px";
    });
  },event => {
    cancelAnimationFrame(frame);
    col.style.width=initial;
    table.style.width=total;
    if (event && size(event)!==width) resize(key,size(event));
  });
}

export function Ledger({React,ui,g,text,layout,actions,chunk,rowProps,scroll,sort,reorder,filterFor,openFilter,render}) {
  const table=React.useRef(null), suppress=React.useRef(false);
  const [menu,setMenu]=React.useState(null);
  const [space,measure]=React.useState(0);
  React.useLayoutEffect(() => {
    const box=table.current.parentElement;
    const observer=new ResizeObserver(() => measure(box.clientWidth));
    observer.observe(box);
    measure(box.clientWidth);
    return () => observer.disconnect();
  },[]);
  const {shown}=layout;
  const {sizes,pinIndex}=tableWidths(layout,space);
  const pinned=i => i===pinIndex ? "spg-pinned":"";
  const fit=i => actions.resize(shown[i].key,fitWidth(table.current,i));
  const direction=c => sort.key===c.key ? sort.direction : 0;
  function options(c,i) {
    const item=(label,action,disabled=false) => <ui.Button variant="ghost" size="sm" disabled={disabled}
      onClick={() => {setMenu(null);action();}}>{label}</ui.Button>;
    const filter=filterFor(c);
    const width=delta => actions.resize(c.key,sizes[i]+delta);
    return <div className="spg-column-menu">
      <strong className="spg-clip" title={c.label}>{c.label}</strong>
      {item(text.asc,() => reorder({key:c.key,direction:1}))}
      {item(text.desc,() => reorder({key:c.key,direction:-1}))}
      {!!direction(c) && item(text.clear,() => reorder({key:"original"}))}
      {filter && item(text.filter,() => openFilter(filter,menu.anchor))}
      {item(text.left,() => actions.move(c.key,shown[i-1].key,false),!i)}
      {item(text.right,() => actions.move(c.key,shown[i+1].key,true),i===shown.length-1)}
      {item(text.fit,() => fit(i))}
      <div className="spg-line">
        <ui.Button variant="ghost" size="sm" aria-label={text.narrower} disabled={sizes[i]<=MIN_WIDTH} onClick={() => width(-16)}>−</ui.Button>
        <span>{sizes[i]} px</span>
        <ui.Button variant="ghost" size="sm" aria-label={text.wider} disabled={sizes[i]>=MAX_WIDTH} onClick={() => width(16)}>+</ui.Button>
      </div>
      {c.kind!=="title" && item(text.hide,() => actions.toggle(c))}
    </div>;
  }
  const current=shown.findIndex(c => c.key===menu?.key);
  return <>
    <table className="spg-ledger" style={{width:sizes.reduce((a,b) => a+b,0),"--pin-width":(sizes[pinIndex] || 0)+"px"}} ref={table}>
      <colgroup>{shown.map((c,i) => <col key={c.key} style={{width:sizes[i]}}/>)}</colgroup>
      <thead><tr>{shown.map((c,i) => {
        const dir=direction(c);
        const popup=anchor => setMenu({key:c.key,anchor});
        return <th key={c.key} data-column={c.key} className={pinned(i)} scope="col"
          aria-sort={dir ? dir===1 ? "ascending":"descending" : "none"}
          onContextMenu={e => {e.preventDefault();popup(e.currentTarget.querySelector(".spg-options"));}}>
          <div className="spg-heading">
            <ui.Button size="sm" variant="ghost" className="spg-sort" title={c.label+" · "+g.sort}
              onPointerDown={e => dragColumn(e,scroll.current,table.current.tHead.rows[0].cells,e.currentTarget.closest("th"),actions.move,suppress)}
              onClick={e => {if (!e.detail || !suppress.current) reorder({key:c.key,direction:dir===1 ? -1:1});}}>
              <span className="spg-clip">{c.label}</span>{dir===1 ? "↑":dir ? "↓":""}
            </ui.Button>
            {filterFor(c)?.active && <span className="spg-filtered" title={text.filtered} aria-label={text.filtered} role="img"/>}
            <ui.Button size="sm" variant="ghost" className="spg-options" aria-label={c.label+" · "+text.menu}
              aria-expanded={menu?.key===c.key} onClick={e => popup(e.currentTarget)}>▾</ui.Button>
          </div>
          <span className="spg-divider" tabIndex={0} role="separator" aria-label={c.label+" · "+text.resize}
            aria-orientation="vertical" aria-valuemin={MIN_WIDTH} aria-valuemax={Math.max(MAX_WIDTH,sizes[i])} aria-valuenow={sizes[i]}
            title={text.resize+" · "+text.fit} onDoubleClick={() => fit(i)}
            onPointerDown={e => resizeColumn(e,table.current,i,c.key,actions.resize)}
            onKeyDown={e => {
              if (e.key==="Enter") fit(i);
              else if (e.key==="ArrowLeft" || e.key==="ArrowRight") actions.resize(c.key,sizes[i]+(e.key==="ArrowLeft" ? -16:16));
              else return;
              e.preventDefault();
            }}/>
        </th>;
      })}</tr></thead>
      <tbody>{chunk.map(r => <tr key={r.key} {...rowProps(r)}>
        {shown.map((c,i) => <td key={c.key} className={pinned(i)}>{render(c,r)}</td>)}
      </tr>)}</tbody>
    </table>
    <div hidden className="spg-insertion" aria-hidden="true"/>
    <ui.Popover label={text.menu} open={current>=0} anchor={menu?.anchor || null} onOpenChange={v => {if (!v) setMenu(null);}}>
      {current>=0 && options(shown[current],current)}
    </ui.Popover>
  </>;
}
