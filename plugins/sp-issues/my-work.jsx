import { cell } from "./list.mjs";
import { checkComments, compareComments, readCount, rememberComments } from "./my-work.mjs";

export const WORK_TEXT = {
  ko:{
    overview:"현황", work:"내 할 일", schedule:"내 일정", mine:"내 것만", choose:"담당자 고르기", auto:"로그인한 사용자",
    named:name => name+"의 할 일", list:"목록 보기", needs:"현황을 보려면 마감일 열을 연결하세요.",
    noOwner:"담당자 열이 연결되지 않았습니다.", notPerson:"담당자 열이 사람 형식이 아니어서 자동으로 찾을 수 없습니다.",
    verifying:"확인 중", noUser:"로그인한 사용자를 확인하지 못했습니다.", groups:"그룹 소속이나 담당자 유형을 확인할 수 없는 배정이 있습니다.",
    unknown:"상태 또는 실제 시작·종료 열을 연결해야 미완료를 확인할 수 있습니다.",
    overdue:"마감 넘김", today:"오늘", week:"이번 주 남은 날", later:"다음 주부터", undated:"마감일 없음",
    due:"마감", notes:"비고", waiting:"시작 전", active:"진행 중", dueToday:"오늘 마감",
    late:n=>n+"일 넘김", startLate:n=>"시작 "+n+"일 늦음", completed:"완료한 일",
    empty:"미완료인 일이 없습니다.", unread:n=>"새 댓글 "+n, checking:"새 댓글 확인 중",
    failed:n=>"댓글 "+n+"건은 확인하지 못했습니다.", saved:"저장했습니다.", undone:"되돌렸습니다.",
    conflict:"다른 곳에서 바뀌었습니다. 새로 고친 뒤 다시 시도하세요.", forbidden:"로그인 상태와 수정 권한을 확인하세요.",
    changed:"목록이 바뀌었습니다. 이슈를 다시 여세요.",
  },
  en:{
    overview:"Overview", work:"My work", schedule:"My schedule", mine:"Only mine", choose:"Choose assignee", auto:"Signed-in user",
    named:name => name+"’s work", list:"View list", needs:"Map a due date column to use Overview.",
    noOwner:"No assignee column is mapped.", notPerson:"Automatic matching requires a person column.",
    verifying:"Checking", noUser:"Could not identify the signed-in user.", groups:"Some group memberships or assignee types could not be verified.",
    unknown:"Map status or both actual dates to identify open work.",
    overdue:"Past due", today:"Today", week:"Rest of this week", later:"Next week onward", undated:"No due date",
    due:"Due", notes:"Notes", waiting:"Not started", active:"In progress", dueToday:"Due today",
    late:n=>n+"d overdue", startLate:n=>"Start "+n+"d late", completed:"Completed",
    empty:"No open work.", unread:n=>n+" new "+(n===1?"comment":"comments"), checking:"Checking comments",
    failed:n=>"Could not check comments on "+n+(n===1?" item.":" items."), saved:"Saved.", undone:"Undone.",
    conflict:"Changed elsewhere. Refresh and try again.", forbidden:"Check sign-in and edit permissions.",
    changed:"The list changed. Reopen the item.",
  },
};

export function useCommentCheck(React, storage, writes, invoke, endpoint, fetched, pending, report) {
  const [state,setState] = React.useState(null);
  const observed = React.useRef(new Map());
  const storageKey = "seenComments";
  function store(updates) {
    writes.current = writes.current.then(async () => {
      const previous = await storage.get(storageKey);
      await storage.set(storageKey,rememberComments(previous,endpoint,updates));
    }).catch(report);
  }
  // Run once for each loaded snapshot. Filtering, edits and tab switches do
  // not start new requests. Detail reads take priority over an older scan.
  React.useEffect(() => {
    if (!fetched) return;
    let active = true;
    const values = new Map();
    observed.current = values;
    setState(null);
    async function scan() {
      const ids = pending.map(r => r.key);
      const {found} = await checkComments(ids,
        async () => ids.length && (await invoke("comment-counts",{endpoint})).counts,
        id => invoke("comments",{endpoint,id}), () => active);
      if (!active) return;
      await writes.current;
      const saved = await storage.get(storageKey);
      if (!active) return;
      const previous = new Map(saved?.[endpoint]);
      const unread = new Map(), updates = new Map();
      for (const [id,value] of found) {
        if (values.has(id)) continue;
        values.set(id,value);
        const {seen,unread:n} = compareComments(previous.get(id),value);
        updates.set(id,seen);
        if (n) unread.set(id,n);
      }
      if (updates.size) store(updates);
      setState({unread, checked:new Set(values.keys())});
    }
    scan().catch(err => {
      if (!active) return;
      report(err);
      setState({unread:new Map(),checked:new Set()});
    });
    return () => {active=false;};
  },[fetched]);

  function markRead(id,n,more,posted=false) {
    const value = readCount(observed.current.get(id),n,more,posted);
    observed.current.set(id,value);
    store(new Map([[id,value]]));
    setState(old => {
      if (!old) return old;
      const unread = new Map(old.unread), checked = new Set(old.checked);
      unread.delete(id);
      checked.add(id);
      return {unread,checked};
    });
  }
  return { state, markRead };
}

export function MyWork({ React, ui, t, g, w, roles, fields, today, work, assignment, verifying, pick,
  filter, choose, expanded, expand, showList, schedule, scroll, rowProps, stageFor, changeStage,
  blocked, error, saving, checks, Badge }) {
  const { groups, completed, pending } = work;
  if (verifying) return <ui.Status variant="plain" tone="progress" label={w.verifying}/>;
  const { reason, options, manual, uncertain, selected } = assignment;
  const note = fields.find(f => /^(비고|메모|notes?|remarks?|memo)$/i.test(f.title) || /^(notes?|remarks?|memo)$/i.test(f.key));
  const label = k => k.startsWith("status:") ? k.slice(7) || t.none : w[k];
  const issue = reason || (!roles.hasStatus && "unknown");
  const failed = checks && pending.filter(r => !checks.checked.has(r.key)).length;
  function due(r) {
    const date = r.end && r.end.slice(5).replace("-",".");
    const warning = r.overdue ? w.late(r.delay) : !r.done && r.end===today ? w.dueToday
      : roles.dated && r.status==="Delay_Start" ? w.startLate(r.delay) : null;
    return <td title={r.end}>{warning ? <><strong style={{color:r.overdue ? "var(--id-color-danger)":"var(--id-color-warning)"}}>
      {warning}</strong><small>{date}</small></> : date || "—"}</td>;
  }
  function row(r) {
    const stage = stageFor(r);
    const unread = !r.done && checks?.unread.get(r.key);
    const status = roles.dated && !r.done ? {...r,icon:r.actualStart?"OnTrack_Start":"OnTrack_Wait",
      label:r.actualStart?w.active:w.waiting} : r;
    return <tr key={r.identity} {...rowProps(r)}>
      {roles.planEnd && due(r)}
      <td><Badge r={status} g={g}/></td>
      <td><div className="spg-work-title"><strong className="spg-wrap" title={r.action}>{r.action}</strong>
        {!!unread && <b>{w.unread(unread)}</b>}</div>
        {roles.task && <small className="spg-clip">{cell(r.raw,roles.task)}</small>}
        {error?.identity===r.identity && <div role="alert" className="spi-error">{error.message}</div>}</td>
      <td><span className="spg-wrap" title={cell(r.raw,note)}>{cell(r.raw,note) || "—"}</span></td>
      <td onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
        {stage?.editable && r.raw._etag && <ui.Button variant="ghost" size="sm" disabled={blocked}
          onClick={e=>changeStage(false,r,e.detail===0)}>{saving===r.identity ? t.saving : stage===roles.actualStart ? g.begin:g.finish}</ui.Button>}
      </td>
    </tr>;
  }
  return <>
    {(issue || manual || uncertain) && <div className="spg-line">
      {manual && <strong>{w.named(manual)}</strong>}
      {issue && <span>{w[issue]}</span>}
      {!issue && uncertain && <small>{w.groups}</small>}
      {!!options.length && (reason || manual || uncertain) && <ui.Select compact label={w.choose} hideLabel value={manual ? selected : "*"}
        options={[{value:"*",label:manual && roles.owner.type!=="Text" ? w.auto:w.choose},...options]} onValueChange={pick}/>}
      <ui.Button variant="ghost" size="sm" onClick={showList}>{w.list}</ui.Button>
    </div>}
    {!issue && <>
      <div className="spg-line spg-buckets">
        {[...groups].map(([k,list]) => <ui.Button key={k} variant="ghost" size="sm" disabled={!list.length && k!==filter}
          className={k==="overdue"?"spg-overdue":""} aria-pressed={filter===k} onClick={()=>choose(k===filter?null:k)}>
          {label(k)} <b>{list.length}</b></ui.Button>)}
        {roles.planStart && roles.planEnd && <ui.Button variant="ghost" size="sm" className="spg-push" onClick={schedule}>{w.schedule}</ui.Button>}
      </div>
      <div className="spg-scroll" ref={scroll} tabIndex={-1}>
        {!pending.length && !uncertain && <ui.EmptyState title={w.empty}/>}
        <table className="spg-ledger spg-work">
          <colgroup>{roles.planEnd && <col style={{width:126}}/>}<col style={{width:124}}/><col/><col style={{width:"30%"}}/><col style={{width:104}}/></colgroup>
          {(!!pending.length || expanded) && <thead><tr>{roles.planEnd && <th>{w.due}</th>}<th>{g.roles.status}</th>
            <th>{g.roles.title}</th><th>{w.notes}</th><th/></tr></thead>}
          {[...groups].map(([k,list]) => !list.length || filter && k!==filter ? null :
            <tbody key={k}><tr className="spg-section"><td colSpan={roles.planEnd?5:4}>{label(k)} · {list.length}</td></tr>
              {list.map(row)}</tbody>)}
          <tbody><tr className="spg-section"><td colSpan={roles.planEnd?5:4}>
            <ui.Button variant="ghost" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
              {expanded?"▾":"▸"} {w.completed} {completed.length}</ui.Button></td></tr>
            {expanded && completed.map(row)}</tbody>
        </table>
      </div>
      <small role="status">{!checks ? w.checking : failed ? w.failed(failed) : ""}</small>
    </>}
  </>;
}
