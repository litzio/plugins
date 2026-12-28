import { listRoles } from "./list.mjs";
import { workRow } from "./my-work.mjs";

export function useOtherLists(React, {registry, home, fetched, enabled, session, views, invoke, today, g, t}) {
  const [results,setResults] = React.useState({});
  const [retry,setRetry] = React.useState({});
  const [held,hold] = React.useState([]);
  const interacting = React.useRef(false);
  const others = (registry?.lists || []).filter(l => l.id !== registry.current);
  const included = others.slice(0,9);
  const generation = JSON.stringify([home,fetched,included.map(l => l.id)]);
  const cycle = React.useRef(null);

  React.useEffect(() => {
    if (!enabled || !fetched) return;
    let live = true;
    if (cycle.current !== generation) {
      cycle.current = generation;
      setResults({});
      hold([]);
    }
    async function read(entry) {
      const {id:listId,itemsUrl:endpoint} = entry;
      const attempt = retry[listId] || 0;
      const previous = results[listId];
      if (previous?.generation === generation && previous.attempt === attempt) return;
      const roles = views[endpoint]?.roles || {};
      const input = {home,session,listId,endpoint,roles,request:JSON.stringify([session,generation,attempt])};
      let response;
      try {
        response = await invoke("work-list",input);
        while (live && response.state === "running") {
          await new Promise(resolve => setTimeout(resolve,350));
          if (live) response = await invoke("work-list",{...input,poll:true});
        }
      } catch (err) { response = {state:"failed",code:err.code}; }
      if (!live) return;
      const result = {generation,attempt,roles,...response.result,
        error:response.state === "failed" ? response.code || "failed" : null};
      if (interacting.current && result.items?.length) hold(old => [...old,listId]);
      setResults(old => ({...old,[listId]:result}));
    }
    const queue = [...included];
    async function worker() {
      while (live && queue.length) await read(queue.shift());
    }
    for (let i=0;i<3;i++) worker();
    return () => {live=false;};
  },[generation,enabled,retry]);

  function update(row,item) {
    setResults(old => {
      const data = old[row.listId];
      if (!data || data.generation !== generation) return old;
      return {...old,[row.listId]:{...data,items:data.items.map(r => r._id===row.key ? item:r)}};
    });
  }

  const combined = React.useMemo(() => {
    const rows = [], issues = [];
    let loading = 0;
    if (enabled) for (const entry of included) {
      const data = results[entry.id];
      if (!data || data.generation !== generation || data.attempt !== (retry[entry.id] || 0)) {
        loading++;
        continue;
      }
      const {error,excluded,diagnostics} = data;
      if (error || excluded || diagnostics.uncertain || diagnostics.truncated || diagnostics.recent != null) {
        issues.push({entry,error,excluded,diagnostics});
      }
      if (!data.items) continue;
      const roles = listRoles(data.fields,data.roles);
      const source = {...data,list:{...data.list,title:entry.title},listId:entry.id};
      for (const raw of data.items) rows.push(workRow(raw,source,roles,today,g,t));
    }
    return {rows,issues,loading};
  },[results,generation,enabled,retry,today,g,t]);
  return {...combined, held, deferHome:() => hold(old => [...old,undefined]), update, interacting, extra:Math.max(0,others.length-9),
    release:() => hold([]), retry:id => setRetry(old => ({...old,[id]:(old[id] || 0)+1}))};
}

export function ListStatus({React,ui,t,w,other,homeIssue,recheck,verifying}) {
  const [anchor,show] = React.useState(null);
  const issues = homeIssue ? [homeIssue,...other.issues] : other.issues;
  const failed = issues.filter(i => i.error);
  const excluded = issues.filter(i => i.excluded);
  const notes = issues.filter(i => !i.error && !i.excluded);
  const summary = [failed.length && w.failedLists(failed.length),excluded.length && w.excluded(excluded.length),
    notes.length && w.partialLists(notes.length),other.extra && w.limit(other.extra)].filter(Boolean).join(" · ");
  function reason({error,excluded,diagnostics:d}) {
    if (error) return w.errors[error] || t.failed;
    if (excluded) return w[excluded];
    return [d.recent != null ? w.recent(d.recent) : d.truncated && t.truncated, d.groups && w.groupOnly, d.untyped && w.untyped].filter(Boolean).join(" · ");
  }
  return <div className="spg-line spg-sources" role="status">
    {(other.loading > 0 || verifying) && <ui.Status variant="plain" tone="progress" label={other.loading ? w.loadingLists(other.loading) : w.verifying}/>}
    {summary && <ui.Button size="sm" variant="ghost" aria-expanded={!!anchor} onClick={e => show(e.currentTarget)}>
      <span className="spg-clip">{summary}</span> ▾</ui.Button>}
    {issues.length === 1 && <span className="spg-clip">{issues[0].entry.title} · {reason(issues[0])}</span>}
    {issues.length === 1 && failed.length === 1 && <ui.Button size="sm" variant="ghost"
      onClick={()=>recheck(failed[0].entry.id)}>{w.retry}</ui.Button>}
    {other.waiting > 0 && <ui.Button size="sm" variant="default" onClick={other.release}>{w.more(other.waiting)}</ui.Button>}
    <ui.Popover label={w.sources} anchor={anchor} open={!!anchor && !!summary} onOpenChange={v=>{if(!v) show(null);}}>
      <div className="spg-period">
        {issues.map(i => <div key={i.entry.id}>
          <strong>{i.entry.title}</strong> · {reason(i)}
          {i.error && <ui.Button size="sm" variant="ghost" onClick={()=>{show(null);recheck(i.entry.id);}}>{w.retry}</ui.Button>}
        </div>)}
        {other.extra > 0 && <span>{w.limit(other.extra)}</span>}
      </div>
    </ui.Popover>
  </div>;
}
