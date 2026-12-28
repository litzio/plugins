import { cell } from "./list.mjs";
import { ListStatus } from "./all-work.jsx";
import { target, checkComments, compareComments, readCount, rememberComments } from "./my-work.mjs";

export const WORK_TEXT = {
  ko:{
    groupOnly:"그룹 소속을 확인할 수 없습니다.", untyped:"담당자의 유형이나 ID를 확인할 수 없는 배정이 있습니다.",
    scope:"조회 범위", all:n=>"모든 목록 "+n, here:"이 목록만", open:"이 목록 열기", sources:"목록별 조회 결과",
    more:n=>n+"건 더 읽음", retry:"다시 읽기", failedLists:n=>"목록 "+n+"개를 읽지 못했습니다",
    loadingLists:n=>"목록 "+n+"개 읽는 중", excluded:n=>"제외한 목록 "+n+"개", partialLists:n=>"일부만 확인한 목록 "+n+"개",
    recent:n=>"최근 "+n+"건에서 찾음", limit:n=>"최대 10개까지 조회 · "+n+"개 제외", partial:"일부", noResult:"확인한 범위에 미완료인 일이 없습니다.",
    errors:{noUser:"로그인한 사용자를 확인하지 못했습니다.",auth_rejected:"로그인 또는 읽기 권한을 확인하세요.",login_required:"로그인이 필요합니다.",
      auth_required:"인증이 필요합니다.",secret_origin:"다른 출처에는 인증 정보를 보내지 않습니다.",timeout:"응답 시간이 초과되었습니다.",
      list_not_found:"목록을 찾지 못했습니다.",network:"연결하지 못했습니다.",changed:"목록이 바뀌었습니다."},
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
    groupOnly:"Group membership could not be verified.", untyped:"Some assignee types or IDs could not be verified.",
    scope:"Scope", all:n=>"All lists "+n, here:"This list only", open:"Open this list", sources:"List results",
    more:n=>n+" more loaded", retry:"Retry", failedLists:n=>"Could not read "+n+(n===1?" list":" lists"),
    loadingLists:n=>"Reading "+n+(n===1?" list":" lists"), excluded:n=>"Excluded lists: "+n, partialLists:n=>"Partial lists: "+n,
    recent:n=>"Searched the latest "+n+" items", limit:n=>"10-list limit · "+n+" excluded", partial:"Partial", noResult:"No open work in the results so far.",
    errors:{noUser:"Could not identify the signed-in user.",auth_rejected:"Check sign-in and read permission.",login_required:"Sign in required.",
      auth_required:"Authentication required.",secret_origin:"Credentials cannot be sent to another origin.",timeout:"Request timed out.",
      list_not_found:"List not found.",network:"Connection failed.",changed:"List changed."},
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

export function useCommentCheck(React, storage, writes, invoke, fetched, ready, pending, report) {
  const [state,setState] = React.useState(null);
  const scan = React.useMemo(() => ({observed:new Map(), pages:new Map(), batches:new Map(), read:new Set()}),[fetched]);
  function store(updates) {
    writes.current = writes.current.then(async () => {
      let saved = await storage.get("seenComments");
      for (const [endpoint,values] of updates) saved = rememberComments(saved,endpoint,values);
      await storage.set("seenComments",saved);
    }).catch(report);
  }
  // Share page reads across all lists and scope changes for this refresh.
  React.useEffect(() => {
    if (!ready || !fetched) return;
    let active = true;
    async function check() {
      const batches = new Map();
      for (const r of pending) {
        if (batches.has(r.endpoint)) continue;
        if (!scan.batches.has(r.endpoint)) scan.batches.set(r.endpoint,
          invoke("comment-counts",target(r)).catch(() => null));
        batches.set(r.endpoint,scan.batches.get(r.endpoint));
      }
      const byKey = new Map(pending.map(r => [r.identity,r]));
      const counts = {};
      for (const [endpoint,batch] of batches) {
        const result = await batch;
        for (const [id,n] of Object.entries(result?.counts || {})) counts[JSON.stringify([endpoint,Number(id)])] = n;
      }
      if (!active) return;
      const {found} = await checkComments([...byKey.keys()],async () => counts, async key => {
        const r = byKey.get(key);
        if (!scan.pages.has(key) && scan.pages.size<30) scan.pages.set(key,invoke("comments",{...target(r),id:r.key}));
        return scan.pages.get(key);
      },() => active,batches.size>3 ? 3 : 4);
      if (!active) return;
      await writes.current;
      const saved = await storage.get("seenComments");
      if (!active) return;
      const previous = new Map([...batches.keys()].map(k => [k,new Map(saved?.[k])]));
      const unread = new Map(), updates = new Map();
      for (const [key,value] of found) {
        if (scan.read.has(key)) continue;
        scan.observed.set(key,value);
        const {endpoint,key:id} = byKey.get(key);
        const {seen,unread:n} = compareComments(previous.get(endpoint).get(id),value);
        if (!updates.has(endpoint)) updates.set(endpoint,new Map());
        updates.get(endpoint).set(id,seen);
        if (n) unread.set(key,n);
      }
      if (updates.size) store(updates);
      setState({scan,unread,checked:new Set(scan.observed.keys())});
    }
    check().catch(err => {
      if (!active) return;
      report(err);
      setState({scan,unread:new Map(),checked:new Set()});
    });
    return () => {active=false;};
  },[scan,ready]);

  function markRead(row,n,more,posted=false) {
    const {identity,endpoint,key} = row;
    const value = readCount(scan.observed.get(identity),n,more,posted);
    scan.observed.set(identity,value);
    scan.read.add(identity);
    store(new Map([[endpoint,new Map([[key,value]])]]));
    setState(old => {
      if (old?.scan !== scan) return old;
      const unread = new Map(old.unread), checked = new Set(old.checked);
      unread.delete(identity);
      checked.add(identity);
      return {scan,unread,checked};
    });
  }
  return {state:ready && state?.scan===scan ? state:null,markRead};
}


export function MyWork({ React, ui, t, g, w, roles, fields, today, work, assignment, verifying, pick,
  filter, choose, expanded, expand, showList, schedule, scroll, rowProps, stageFor, changeStage,
  blocked, error, saving, checks, Badge, all, count, changeScope, other, homeIssue, recheck, partial }) {
  const { groups, completed, pending } = work;
  const scope = count>1 && <div className="spg-push"><ui.Select compact hideLabel label={w.scope}
    value={all?"all":"here"} options={[{value:"all",label:w.all(count)},{value:"here",label:w.here}]}
    onValueChange={changeScope} disabled={blocked}/></div>;
  const dated = all || roles.planEnd;
  const span = all ? 6 : dated ? 5 : 4;
  if (verifying && !all) return <div className="spg-line"><ui.Status variant="plain" tone="progress" label={w.verifying}/>{scope}</div>;
  const { reason, options, manual, uncertain, selected } = assignment;
  const warning = [assignment.groups && w.groupOnly,assignment.untyped && w.untyped].filter(Boolean).join(" ");
  const noteFor = fields => fields.find(f => /^(비고|메모|notes?|remarks?|memo)$/i.test(f.title) || /^(notes?|remarks?|memo)$/i.test(f.key));
  const label = k => k.startsWith("status:") ? k.slice(7) || t.none : w[k];
  const issue = !all && (reason || (!roles.hasStatus && "unknown"));
  const failed = checks && pending.filter(r => !checks.checked.has(r.identity)).length;
  function due(r) {
    const date = r.end && r.end.slice(5).replace("-",".");
    const warning = r.overdue ? w.late(r.delay) : !r.done && r.end===today ? w.dueToday
      : r.roles.dated && r.status==="Delay_Start" ? w.startLate(r.delay) : null;
    return <td title={r.end}>{warning ? <><strong style={{color:r.overdue ? "var(--id-color-danger)":"var(--id-color-warning)"}}>
      {warning}</strong><small>{date}</small></> : date || "—"}</td>;
  }
  function row(r) {
    const {roles} = r;
    const note = noteFor(r.source.fields);
    const stage = stageFor(r);
    const unread = !r.done && checks?.unread.get(r.identity);
    const status = roles.dated && !r.done ? {...r,icon:r.actualStart?"OnTrack_Start":"OnTrack_Wait",
      label:r.actualStart?w.active:w.waiting} : r;
    return <tr key={r.identity} {...rowProps(r)}>
      {dated && due(r)}
      <td><Badge r={status} g={g}/></td>
      <td><div className="spg-work-title"><strong className="spg-wrap" title={r.action}>{r.action}</strong>
        {!!unread && <b>{w.unread(unread)}</b>}</div>
        {roles.task && <small className="spg-clip">{cell(r.raw,roles.task)}</small>}
        {error?.identity===r.identity && <div role="alert" className="spi-error">{error.message}</div>}</td>
      {all && <td><span className="spg-wrap" title={r.source.list.title}>{r.source.list.title}</span></td>}
      <td><span className="spg-wrap" title={cell(r.raw,note)}>{cell(r.raw,note) || "—"}</span></td>
      <td onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
        {stage?.editable && r.raw._etag && <ui.Button variant="ghost" size="sm" disabled={blocked}
          onClick={e=>changeStage(false,r,e.detail===0)}>{saving===r.identity ? t.saving : stage===roles.actualStart ? g.begin:g.finish}</ui.Button>}
      </td>
    </tr>;
  }
  return <>
    {!all && (issue || manual || uncertain) && <div className="spg-line">
      {manual && <strong>{w.named(manual)}</strong>}
      {issue && <span>{issue==="groups"?warning:w[issue]}</span>}
      {!issue && uncertain && <small>{warning}</small>}
      {!!options.length && (reason || manual || uncertain) && <ui.Select compact label={w.choose} hideLabel value={manual ? selected : "*"}
        options={[{value:"*",label:manual && roles.owner.type!=="Text" ? w.auto:w.choose},...options]} onValueChange={pick}/>}
      <ui.Button variant="ghost" size="sm" onClick={showList}>{w.list}</ui.Button>{issue && scope}
    </div>}
    {!issue && <>
      <div className="spg-line spg-buckets">
        {[...groups].map(([k,list]) => <ui.Button key={k} variant="ghost" size="sm" disabled={!list.length && k!==filter}
          className={k==="overdue"?"spg-overdue":""} aria-pressed={filter===k} onClick={()=>choose(k===filter?null:k)}>
          {label(k)} <b>{list.length}</b></ui.Button>)}
        {scope}
        {roles.planStart && roles.planEnd && <ui.Button variant="ghost" size="sm" className={scope?"":"spg-push"} onClick={schedule}>{w.schedule}</ui.Button>}
      </div>
      {all && <ListStatus React={React} ui={ui} w={w} t={t} other={other} homeIssue={homeIssue} recheck={recheck} verifying={verifying}/>}
      <div className="spg-scroll" ref={scroll} tabIndex={-1}
        onPointerMove={()=>{other.interacting.current=!!(pending.length || expanded);}} onPointerLeave={e=>{other.interacting.current=e.currentTarget.matches(":focus-within");}}
        onFocus={()=>{other.interacting.current=true;}} onBlur={e=>{other.interacting.current=e.currentTarget.matches(":hover");}}>
        {!pending.length && !verifying && !other.loading && (all || !uncertain) && <ui.EmptyState title={all && partial?w.noResult:w.empty}/>}
        <table className="spg-ledger spg-work" data-all={all}>
          <colgroup>{dated && <col style={{width:126}}/>}<col style={{width:124}}/><col/>{all && <col style={{width:"14%"}}/>}<col style={{width:all?"24%":"30%"}}/><col style={{width:104}}/></colgroup>
          {(!!pending.length || expanded) && <thead><tr>{dated && <th>{w.due}</th>}<th>{g.roles.status}</th>
            <th>{g.roles.title}</th>{all && <th>{g.list}</th>}<th>{w.notes}</th><th/></tr></thead>}
          {[...groups].map(([k,list]) => !list.length || filter && k!==filter ? null :
            <tbody key={k}><tr className="spg-section"><td colSpan={span}>{label(k)} · {list.length}</td></tr>
              {list.map(row)}</tbody>)}
          <tbody><tr className="spg-section"><td colSpan={span}>
            <ui.Button variant="ghost" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
              {expanded?"▾":"▸"} {w.completed} {completed.length}</ui.Button></td></tr>
            {expanded && completed.map(row)}</tbody>
        </table>
      </div>
      <small role="status">{!checks ? w.checking : failed ? w.failed(failed) : ""}</small>
    </>}
  </>;
}
