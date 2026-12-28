import { cell } from "./list.mjs";
import { SUMMARY_TEXT, groupLabel } from "./summary.mjs";

const short = date => date.slice(5).replace("-",".");
const tone = key => ({overdue:"danger",today:"warning",slow:"warning",done:"success"})[key] || "text-muted";
const color = key => "var(--id-color-"+tone(key)+")";
function title(section,{s,g,t}) {
  if (section.name !== undefined) return section.name || g.missing;
  if (section.status !== undefined) return section.status || t.none;
  return s[section.key];
}

function due(r,{today,s,g,roles}) {
  if (!roles.planEnd) return cell(r.raw,roles.status);
  if (r.done) return r.label;
  if (r.overdue) return s.late(r.delay);
  if (r.end === today) return s.today;
  if (r.delay) return s.lateStart(r.delay);
  return r.end ? short(r.end) : s.undated;
}

function Items({ctx,section,limit,solo}) {
  const {React,ui,s,g,model,today,openItem,openList,selected} = ctx;
  const {key,rows,field} = section;
  return <>
    {rows.slice(0,limit).map(r => {
      const date = field && cell(r.raw,field);
      const meta = field ? (date === today ? g.today : short(date))+" "+s.stamps[key] :
        key === "week" || key === "next" ? (r.end === today ? g.today : short(r.end)) :
        key === "newLate" && !r.overdue ? s.lateStart(r.delay) : due(r,ctx);
      const state = field ? key==="newDone" && "done" : r.overdue ? "overdue" : r.delay || r.end===today ? "today" : "";
      const note = key === "watch" && cell(r.raw,model.note);
      return <button type="button" className="sps-item" key={r.key} data-selected={ctx.sourceKey===key && selected===r.identity}
        onClick={e => openItem(section,r,e.currentTarget)}>
        <span className="spg-clip" title={r.action}><strong>{r.action}</strong>
          <small className="spg-clip">{[!solo && cell(r.raw,model.group),r.roles.owner && r.owner,note].filter(Boolean).join(" · ")}</small>
        </span>
        <span className="sps-meta" style={{color:color(state)}}>
          {meta}{solo && r.roles.planEnd && r.roles.hasStatus && meta!==r.label && <small>{r.label}</small>}
        </span>
      </button>;
    })}
    {rows.length>limit && <ui.Button size="sm" variant="ghost" onClick={e=>openList(section,e.currentTarget)}>{s.more(rows.length-limit)}</ui.Button>}
  </>;
}

function Progress({ctx,x}) {
  const {React,s,g} = ctx;
  const {done,overdue} = x.counts;
  const parts = [[s.done,done,"success"],[s.overdue,overdue,"danger"],[g.rest,x.rows.length-done-overdue,"accent-blue"]];
  const label = parts.map(([name,n])=>name+" "+n).join(" · ");
  return <span className="sps-progress" title={label}>
    <span className="sps-bar" role="img" aria-label={label}>
      {parts.map(([name,n,c]) => n>0 && <i key={name} style={{flex:n,background:"var(--id-color-"+c+")"}}/>)}
    </span>
    <span><b>{done}</b> / {x.rows.length}</span>
  </span>;
}

function Groups({ctx}) {
  const {React,ui,s,g,roles,model,Glyph,t,openItem} = ctx;
  const [expanded,expand] = React.useState([]);
  const [all,showAll] = React.useState(false);
  const dated = !!roles.planEnd;
  const {groups,group} = model;
  return <>
    <table className="sps-table" data-dated={dated}>
      <thead><tr>
        <th>{group.title}</th>
        {dated ? <><th>{g.roles.status}</th><th>{roles.hasStatus ? s.done : g.count}</th>
          <th>{s.first}</th><th>{s.nextDue}</th></> : <th>{roles.status ? g.roles.status : g.count}</th>}
        <th/>
      </tr></thead>
      {groups.slice(0,all ? undefined : 12).map(x => {
        const on = expanded.includes(x.key);
        const toggle = () => expand(on ? expanded.filter(v=>v!==x.key) : [...expanded,x.key]);
        const {state,first:r,counts,next} = x;
        const note = r && cell(r.raw,model.note);
        return <tbody key={x.key}>
          <tr className="sps-row" tabIndex={0} aria-expanded={on} onClick={toggle}
            onKeyDown={e => {if (e.target===e.currentTarget && (e.key==="Enter" || e.key===" ")) {e.preventDefault();toggle();}}}>
            <th scope="row"><strong className="spg-clip" title={x.name}>{x.name || g.missing}</strong>
              {x.kpi && <small className="spg-clip" title={x.kpi}>{x.kpi}</small>}</th>
            {dated ? <>
              <td>{!roles.hasStatus && state==="clear" ? "—" :
                <span className="spg-badge" style={{"--tone":color(state)}}>{groupLabel(x,s)}</span>}
                {counts.overdue>0 && counts.today>0 && <small style={{color:color("today")}}>{s.today} {counts.today}</small>}</td>
              <td>{roles.hasStatus ? <Progress ctx={ctx} x={x}/> : x.rows.length}</td>
              <td>{r ? <>
                <div className="sps-first">
                  <button type="button" className="spg-clip" title={r.action} data-selected={ctx.sourceKey===x.key && ctx.selected===r.identity}
                    onClick={e=>{e.stopPropagation();openItem(x,r,e.currentTarget);}}>{r.action}</button>
                  {roles.owner && <small className="spg-clip" title={r.owner}>{r.owner}</small>}
                  <span style={{color:color(state)}}>{due(r,ctx)}</span>
                </div>
                {note && <small className="spg-clip" title={note}>{note}</small>}
              </> : "—"}</td>
              <td>{next ? <>{next.end===ctx.today ? g.today : short(next.end)}
                <small className="spg-clip" title={next.action}>{next.action}</small></> : "—"}</td>
            </> : <td>{roles.status ? [...x.statuses].map(([k,items]) =>
              <span key={k} className="sps-status">{k || t.none} <b>{items.length}</b></span>) : t.count(x.rows.length)}</td>}
            <td><Glyph name="down"/></td>
          </tr>
          {on && <tr><td colSpan={dated ? 6 : 3} className="sps-expanded"><Items ctx={ctx} section={x} solo/></td></tr>}
        </tbody>;
      })}
    </table>
    {!all && groups.length>12 && <ui.Button variant="ghost" onClick={()=>showAll(true)}>{s.moreGroups(groups.length-12)}</ui.Button>}
  </>;
}

export function SummaryList({ctx,section,close}) {
  const {React,ui,t,Glyph} = ctx;
  return <>
    <div className="spg-line spg-dhead">
      <strong className="spg-clip">{title(section,ctx)} · {t.count(section.rows.length)}</strong>
      <ui.Button variant="ghost" size="sm" className="spg-push" aria-label={t.close} onClick={close}><Glyph name="close"/></ui.Button>
    </div>
    <div className="sps-panel">{section.rows.length ? <Items ctx={ctx} section={section}/> : <small>{ctx.g.none}</small>}</div>
  </>;
}

export function Summary({ctx,scroll,truncated,choose}) {
  const {React,ui,s,g,model,t,openList,roles,today} = ctx;
  const {range,metrics,group,upcoming,watch,recent,total} = model;
  const changes = recent.filter(x => x.rows.length);
  const options = Object.entries(s.periods).filter(([k]) => k!=="since" || range.since).map(([value,label]) => ({value,label}));
  function section(x,limit) {
    return <div key={x.key} className="sps-block">
      <h4>{x.key==="week" ? g.thisWeek : s[x.key]} {x.from && <small>{short(x.from)} – {short(x.to)}</small>} <b>{x.rows.length}</b></h4>
      {x.rows.length ? <Items ctx={ctx} section={x} limit={limit}/> : <p>{s.emptyDue}</p>}
    </div>;
  }
  return <div className="spg-scroll sps-summary" ref={scroll} tabIndex={-1}>
    {truncated && <small>{s.truncated(total)}</small>}
    {!!metrics.length && <div className="sps-strip">
      {metrics.map(x => <ui.Button variant="ghost" key={x.key} disabled={!x.rows.length}
        className={"sps-metric"+(x.key==="done" ? " spg-push":"")} onClick={e=>openList(x,e.currentTarget)}>
        {title(x,ctx)} <b style={{color:x.rows.length && ["overdue","today"].includes(x.key) ? color(x.key):undefined}}>{x.rows.length}</b>
        {x.key==="done" && " / "+total}
        {x.key==="overdue" && model.affected>0 && <small>{s.affected(group.title,model.affected)}</small>}
      </ui.Button>)}
    </div>}
    {!total ? <ui.EmptyState title={g.empty}/> : <>
      {roles.planEnd && group && <Groups ctx={ctx}/>}
      {watch && <section><h3>{s.watch}</h3>{watch.rows.length ? <Items ctx={ctx} section={watch} limit={8}/> : <p>{s.emptyWatch}</p>}</section>}
      <div className="sps-columns">
        {!!recent.length && <section>
          <header><h3>{s.recent}</h3>
            <small className="spg-push">{range.period==="since" ? new Date(range.since).toLocaleString(s===SUMMARY_TEXT.ko?"ko":"en") :
              short(range.from)+" – "+short(today)}</small>
            <ui.Select compact hideLabel label={s.recent} value={range.period} options={options} onValueChange={choose}/>
          </header>
          {changes.length ? changes.map(x=>section(x,4)) : <p>{s.none}</p>}
        </section>}
        {upcoming.length>0 && <section><header><h3>{s.upcoming}</h3></header>{upcoming.map(x=>section(x,6))}</section>}
        {!roles.planEnd && group && <section><header><h3>{s.by(group.title)}</h3></header><Groups ctx={ctx}/></section>}
      </div>
    </>}
  </div>;
}
