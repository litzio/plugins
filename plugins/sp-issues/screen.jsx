import { accepts, cell, completionValue, day, groupable, isoDay, listRoles, localDate, monday, pad, ROLE_TYPES, systemField, weeklyCounts, weeklyRows } from "./list.mjs";
import { PersonInput } from "./people.jsx";
import { Comments, COMMENT_TEXT } from "./comments.jsx";
import { columnLayout, headerSort, listColumns, withColumns } from "./columns.mjs";
import { columnActions, ColumnPicker, COLUMN_TEXT, Ledger } from "./columns.jsx";
import { useOtherLists } from "./all-work.jsx";
import { assignments, groupWork, mergeWork, restoreTabs, stageFor, target, workRow } from "./my-work.mjs";
import { MyWork, WORK_TEXT, useCommentCheck } from "./my-work.jsx";
import { buildSummary, summaryBaseline, summaryPeriod, SUMMARY_TEXT } from "./summary.mjs";
import { Summary, SummaryList } from "./summary.jsx";
import STYLE from "./screen.css";

const TEXT = {
  ko: {
    description: "SharePoint 목록을 REST API로 읽어 이슈 현황을 보여 줍니다. 인증 값은 플러그인 설정의 비밀 값에 넣습니다.",
    refresh: "새로 고침", probe: "연결 진단", signin: "Microsoft 로그인", signout: "로그아웃",
    loading: "SharePoint에서 읽는 중", ready: "연결됨", failed: "읽기 실패", idle: "준비", auth: "인증 필요", signing: "로그인 중",
    total: "전체", groupBy: "묶음 기준", search: "검색", none: "(비어 있음)", choosePerson: "추천에서 사람을 고르거나 검색어를 지워 주세요.", peopleFailed: "사람을 찾지 못했습니다. 다시 시도하세요.",
    detail: "이슈 상세", openInSp: "SharePoint에서 열기", close: "닫기",
    diag: "스파이크 진단", endpoint: "엔드포인트", authMode: "인증 방식", http: "마지막 HTTP", requests: "요청 수·페이지",
    timing: "서버 응답 합계 / 전체", fetched: "읽은 시각", fields: "필드", truncated: "최대 항목 수에 도달해 일부만 읽었습니다.",
    probeResult: "진단 결과", noData: "아직 읽은 이슈가 없습니다", noMatch: "조건에 맞는 이슈가 없습니다",
    cookieSteps: [
      "브라우저(Edge/Chrome)에서 SharePoint 목록 페이지를 엽니다.",
      "F12 → 네트워크 탭 → 페이지를 새로 고친 뒤 sharepoint.com 요청 하나를 고릅니다.",
      "요청 헤더의 Cookie 값 전체(FedAuth=…; rtFa=… 포함)를 복사합니다. FedAuth는 HttpOnly라 document.cookie로는 보이지 않습니다.",
      "리치오 설정 → 플러그인 → SharePoint 이슈 → ‘SharePoint 쿠키’ 비밀 값에 붙여 넣고 새로 고침을 누릅니다.",
    ],
    tokenSteps: ["플러그인 설정의 ‘Bearer 토큰’ 비밀 값에 SharePoint 리소스용 액세스 토큰을 넣고 새로 고침을 누릅니다."],
    oauthSteps: ["플러그인 설정에 Entra 앱 클라이언트 ID와 테넌트를 입력합니다.", "헤더의 Microsoft 로그인을 누르고 브라우저에서 로그인합니다."],
    modes: { browser: "Windows 계정 자동 로그인", cookie: "브라우저 쿠키", token: "Bearer 토큰", oauth: "Entra 앱 로그인" },
    browserSignin: "SharePoint 로그인", browserWaiting: "Edge 창에서 회사 계정으로 로그인하세요. 로그인이 끝나면 창이 자동으로 닫힙니다.",
    signedOut: "로그아웃했습니다. 새로 고침을 누르면 다시 자동 로그인합니다.", signedInAt: at => `로그인 ${at}`,
    browserSteps: [
      "‘SharePoint 로그인’을 누르면 Edge 창이 열립니다.",
      "조직 계정으로 로그인합니다.",
      "로그인이 끝나면 창이 저절로 닫히고 이슈를 불러옵니다.",
    ],
    missing: { cookie: "SharePoint 쿠키 비밀 값이 없습니다.", token: "Bearer 토큰 비밀 값이 없습니다.", oauth: "Entra 앱 로그인이 필요합니다." },
    edit: "수정", save: "저장", cancel: "취소", saving: "저장 중", saveFailed: "저장하지 못했습니다.",
    emptyChoice: "(선택 안 함)", nobody: "(없음)", clear: "비우기", personHint: "이름 또는 이메일", searching: "찾는 중…", noPeople: "찾은 사람이 없습니다.",
    richTextNote: "서식 있는 글은 저장 시 일반 텍스트로 바뀝니다.", noEtag: "이 이슈는 버전 정보가 없어 수정할 수 없습니다. 새로 고침하세요.",
    changedCount: n => `${n}개 항목 변경됨`, required: f => `'${f}'은(는) 비울 수 없습니다.`, notNumber: f => `'${f}'에는 숫자를 넣으세요.`,
    discardTitle: "수정 내용을 버릴까요?", discardMessage: "저장하지 않은 변경 내용이 사라집니다.", discard: "버리기",
    first: "SharePoint 목록 주소를 붙여 넣으세요. 사이트 주소를 넣으면 그 안에서 목록을 고를 수 있습니다.",
    needSite: "전체 검색을 하려면 어느 조직에서 찾을지 알아야 합니다. 먼저 목록이나 사이트 주소를 추가하세요.",
    list: "목록", manage: "목록 관리", manageHint: "볼 목록을 등록하고 고릅니다.", registered: "등록된 목록", noRegistered: "아직 등록한 목록이 없습니다.",
    viewing: "보는 중", view: "보기", remove: "빼기", addByUrl: "주소로 추가", urlHint: "목록 주소(…/Lists/<목록>/AllItems.aspx) 또는 사이트 주소(…/sites/<사이트>)", add: "추가", added: "추가됨",
    discover: "접근 가능한 목록 찾기", discoverHint: "SharePoint 검색으로 내가 볼 수 있는 목록을 찾습니다. 검색에 없는 목록은 사이트 주소를 ‘주소로 추가’에 붙여 넣으면 그 사이트의 목록이 나옵니다.",
    find: "찾기", findAgain: "다시 찾기", searchAll: "전체 검색", foundCount: n => `${n}개 찾음`, filterHint: "이름·사이트로 거르기",
    secretState: (c, t) => `쿠키 ${c ? "입력됨" : "없음"} · 토큰 ${t ? "입력됨" : "없음"}`,
    count: n => `${n}건`,
  },
  en: {
    description: "Reads a SharePoint list through the REST API and shows issue status. Put credentials in the plugin secret settings.",
    refresh: "Refresh", probe: "Diagnose", signin: "Microsoft sign-in", signout: "Sign out",
    loading: "Reading SharePoint", ready: "Connected", failed: "Read failed", idle: "Ready", auth: "Sign-in needed", signing: "Signing in",
    total: "Total", groupBy: "Group by", search: "Search", none: "(empty)", choosePerson: "Choose a suggestion or clear the search text.", peopleFailed: "Search failed. Try again.",
    detail: "Issue details", openInSp: "Open in SharePoint", close: "Close",
    diag: "Spike diagnostics", endpoint: "Endpoint", authMode: "Authentication", http: "Last HTTP", requests: "Requests · pages",
    timing: "Server total / overall", fetched: "Read at", fields: "Fields", truncated: "Reached the item limit; only part of the list was read.",
    probeResult: "Diagnosis", noData: "No issues read yet", noMatch: "No issues match",
    cookieSteps: [
      "Open the SharePoint list page in Edge or Chrome.",
      "F12 → Network → reload and pick a sharepoint.com request.",
      "Copy the whole Cookie request header (including FedAuth=…; rtFa=…). FedAuth is HttpOnly and not visible in document.cookie.",
      "Paste it into Litzio Settings → Plugins → SharePoint Issues → ‘SharePoint cookie’ secret, then refresh.",
    ],
    tokenSteps: ["Put a SharePoint access token into the ‘Bearer token’ secret and refresh."],
    oauthSteps: ["Enter the Entra app client ID and tenant in the plugin settings.", "Press Microsoft sign-in and sign in in the browser."],
    modes: { browser: "Windows account sign-in", cookie: "Browser cookie", token: "Bearer token", oauth: "Entra app sign-in" },
    browserSignin: "SharePoint sign-in", browserWaiting: "Sign in with your work account in the Edge window. It closes by itself when done.",
    signedOut: "Signed out. Refresh to sign in automatically again.", signedInAt: at => `Signed in ${at}`,
    browserSteps: [
      "Press ‘SharePoint sign-in’ to open an Edge window.",
      "Sign in with your work account as usual.",
      "The window closes by itself and the issues load.",
    ],
    missing: { cookie: "The SharePoint cookie secret is not set.", token: "The bearer token secret is not set.", oauth: "Entra app sign-in is required." },
    edit: "Edit", save: "Save", cancel: "Cancel", saving: "Saving", saveFailed: "Could not save.",
    emptyChoice: "(none)", nobody: "(nobody)", clear: "Clear", personHint: "Name or email", searching: "Searching…", noPeople: "No people found.",
    richTextNote: "Formatted text becomes plain text when saved.", noEtag: "This issue has no version information and cannot be edited. Refresh.",
    changedCount: n => `${n} changed`, required: f => `'${f}' cannot be empty.`, notNumber: f => `Enter a number for '${f}'.`,
    discardTitle: "Discard your changes?", discardMessage: "Unsaved changes will be lost.", discard: "Discard",
    first: "Paste a SharePoint list address, or enter a site address to choose a list from that site.",
    needSite: "Add a list or site address first so SharePoint knows which organization to search.",
    list: "List", manage: "Manage lists", manageHint: "Register and choose the lists to view.", registered: "Registered lists", noRegistered: "No lists registered yet.",
    viewing: "Viewing", view: "View", remove: "Remove", addByUrl: "Add by address", urlHint: "List address (…/Lists/<list>/AllItems.aspx) or site address (…/sites/<site>)", add: "Add", added: "Added",
    discover: "Find lists I can access", discoverHint: "Uses SharePoint search to find lists you can see. For lists not in search, paste the site address under ‘Add by address’ to see that site's lists.",
    find: "Find", findAgain: "Find again", searchAll: "Search all", foundCount: n => `${n} found`, filterHint: "Filter by name or site",
    secretState: (c, t) => `Cookie ${c ? "set" : "missing"} · token ${t ? "set" : "missing"}`,
    count: n => `${n}`,
  },
};

function draftValue(field, row) {
  const value = row[field.key];
  if (field.type === "User") return { id: row._users?.[field.key] ?? null, name: value ?? "", key: null, ...row._contacts?.[field.key] };
  if (field.type === "Boolean") return Boolean(value);
  if (field.type === "DateTime") {
    if (!value) return "";
    const d = new Date(value);
    const day = localDate(value, field.dateOnly);
    return field.dateOnly ? day : `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return value === null || value === undefined ? "" : String(value);
}

function sameDraft(field, a, b) {
  if (field.type === "User") return (a?.key ?? a?.id ?? null) === (b?.key ?? b?.id ?? null);
  return a === b;
}

function outgoing(field, value) {
  if (field.type === "User") return value.key ? value.key : value.id ?? null;
  if (field.type === "Boolean") return value;
  if (value === "") return null;
  if (field.type === "DateTime") return new Date(field.dateOnly ? `${value}T00:00:00` : value).toISOString();
  if (field.type === "Number" || field.type === "Currency") return Number(value);
  return value;
}

function scopedInvoke(invoke,row) {
  if (!row?.listId) return invoke;
  return (name,input) => {
    if (name==="update-status") return invoke(name,input);
    const op = {"update-item":"work-update","search-people":"work-people"}[name] || name;
    return invoke(op,{...input,...target(row)});
  };
}

async function saveItem(invoke, endpoint, row, values, alive, progress, t) {
  if (!row._etag) throw new Error(t.noEtag);
  let job = await invoke("update-item", { endpoint, id: row._id, etag: row._etag, values });
  const id = job.id;
  while (alive.current && (job.state === "queued" || job.state === "running")) {
    await new Promise(resolve => setTimeout(resolve, 700));
    if (!alive.current) return null;
    job = await invoke("update-status", { id });
    if (job.message && alive.current && job.state === "running") progress(job.message);
  }
  if (job.state !== "succeeded") {
    const w = t === TEXT.en ? WORK_TEXT.en : WORK_TEXT.ko;
    throw new Error(({conflict:w.conflict,auth_rejected:w.forbidden,changed:w.changed})[job.code] || job.message || t.saveFailed);
  }
  return job;
}

function IssueEditor({ React, ui, t, g, roles, endpoint, row, fields, invoke, onSaved, onCancel, onDirty, lock, local, cache }) {
  const editable = fields.filter(f => f.editable);
  const initial = React.useMemo(() => Object.fromEntries(editable.map(f => [f.key, draftValue(f, row)])), [row]);
  const [draft, setDraft] = React.useState(initial);
  const [saving, setSaving] = React.useState("");
  const [error, setError] = React.useState("");
  const [search, setSearch] = React.useState({});
  const errorId = React.useId();
  const alive = React.useRef(true);
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const changed = editable.filter(f => !sameDraft(f, draft[f.key], initial[f.key]));
  const unpicked = Object.values(search).some(q => q.trim());
  React.useEffect(() => { onDirty(changed.length > 0 || unpicked); }, [changed.length, unpicked]);
  const set = (key, value) => { setDraft(d => ({ ...d, [key]: value })); setError(""); };

  async function save() {
    if (unpicked) { setError(t.choosePerson); return; }
    for (const f of editable) {
      if (f.required && (draft[f.key] === "" || (f.type === "User" && !draft[f.key]?.key && !draft[f.key]?.id))) {
        setError(t.required(f.title)); return;
      }
      if ((f.type === "Number" || f.type === "Currency") && draft[f.key] !== "" && !Number.isFinite(Number(draft[f.key]))) {
        setError(t.notNumber(f.title)); return;
      }
    }
    const values = Object.fromEntries(changed.map(f => [f.key, outgoing(f, draft[f.key])]));
    lock(true);
    setSaving(t.saving);
    setError("");
    try {
      const job = await saveItem(invoke, endpoint, row, values, alive, setSaving, t);
      if (alive.current && job) onSaved(job.result?.item || null, job.message);
    } catch (err) {
      if (alive.current) setError(err.message || t.saveFailed);
    } finally {
      if (alive.current) { setSaving(""); lock(false); }
    }
  }

  function control(f) {
    const value = draft[f.key];
    const id = `spi-edit-${f.key}`;
    const label = <span className="spi-label">{f.title}{f.required ? " *" : ""}</span>;
    if (f.type === "Choice" && f.choices?.length) {
      const options = [...(f.required ? [] : [{ value: "", label: t.emptyChoice }]),
        ...f.choices.map(c => ({ value: c, label: c })),
        ...(value && !f.choices.includes(value) ? [{ value, label: value }] : [])];
      return <div key={f.key} className="spi-edit-field"><div aria-hidden="true">{label}</div>
        <ui.Select hideLabel label={f.title + (f.required ? " *" : "")} value={value} onValueChange={v => set(f.key, v)}
          options={options} placeholder={t.emptyChoice} disabled={Boolean(saving)} /></div>;
    }
    if (f.type === "Boolean") {
      return <div key={f.key} className="spi-check"><ui.Checkbox label={f.title + (f.required ? " *" : "")}
        checked={value} onCheckedChange={v => set(f.key, v)} disabled={Boolean(saving)} /></div>;
    }
    if (f.type === "Note") {
      return <label key={f.key} className="spi-edit-field" htmlFor={id}>{label}
        <ui.Textarea id={id} rows={5} value={value} onChange={e => set(f.key, e.target.value)} disabled={Boolean(saving)} />
        {f.richText && <span className="spi-muted">{t.richTextNote}</span>}
      </label>;
    }
    if (f.type === "User") {
      return <PersonInput key={f.key} React={React} ui={ui} t={t} field={f} value={value}
        query={search[f.key] || ""} setQuery={q => {setSearch(old => ({...old,[f.key]:q}));setError("");}}
        select={v => set(f.key,v)} cache={cache} local={local} invoke={invoke} disabled={!!saving}/>;
    }
    const type = f.type === "DateTime" ? (f.dateOnly ? "date" : "datetime-local") : f.type === "Number" || f.type === "Currency" ? "number" : "text";
    return <label key={f.key} className="spi-edit-field" htmlFor={id}>{label}
      <ui.Input id={id} type={type} value={value} maxLength={f.type === "Text" ? 255 : undefined}
        onChange={e => set(f.key, e.target.value)} disabled={Boolean(saving)} />
    </label>;
  }

  return <div className="spi-edit">
    <FieldGroups React={React} g={g} fields={editable} roles={roles} render={control} editing/>
    <div className="spi-edit-actions">
      {!row._etag ? <span id={errorId} className="spi-muted spi-no-etag">{t.noEtag}</span>
        : error && <div id={errorId} role="alert" className="spi-error">{error}</div>}
      <ui.Button variant="default" onClick={save} disabled={unpicked || !changed.length || Boolean(saving) || !row._etag}
        aria-invalid={error ? true : undefined} aria-describedby={error || !row._etag ? errorId : undefined}>{t.save}</ui.Button>
      <ui.Button variant="ghost" onClick={onCancel} disabled={Boolean(saving)}>{t.cancel}</ui.Button>
      {saving && <ui.Status variant="plain" tone="progress" label={saving} />}
      {!saving && changed.length > 0 && <span className="spi-muted">{t.changedCount(changed.length)}</span>}
    </div>
  </div>;
}

const ACTION_COLORS = { OnTrack_Comp:"success", OnTrack_Start:"accent-blue", Delay_Start:"warning", Delay_End:"danger",
  OnTrack_Wait:"text-muted", "No Plan":"text-muted" };
const actionColor = s => "var(--id-color-" + ACTION_COLORS[s] + ")";
const actionShort = d => d ? d.slice(5).replace("-", ".") : "—";
const actionToggle = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];

function filterValues(r,field) {
  const value=cell(r.raw,field);
  return field.type.includes("Multi") ? value.split(", ") : [value];
}

function ActionFilter({ React, ui, title, values, selected, change, display, t, g, popup }) {
  const local = React.useState(null);
  const [anchor, setAnchor] = popup || local;
  const [q, setQ] = React.useState("");
  React.useEffect(() => {if (!anchor) setQ("");},[anchor]);
  return <>
    <ui.Button variant="ghost" size="sm" aria-expanded={!!anchor} className={selected.length ? "spg-active" : ""} onClick={e => { setQ(""); setAnchor(e.currentTarget); }}>{title}{selected.length ? ` · ${selected.length}` : ""} ▾</ui.Button>
    <ui.Popover label={title} anchor={anchor} open={!!anchor} onOpenChange={open => { if (!open) setAnchor(null); }}>
      <label className="spg-pop-search">{title} · {t.search} <ui.Input compact value={q} onChange={e => setQ(e.target.value)} /></label>
      <ui.Button variant="ghost" size="sm" onClick={() => change([])}>{g.clear}</ui.Button>
      <div className="spg-pop-list">
        {values.filter(v => display(v).toLowerCase().includes(q.toLowerCase())).map(v =>
          <ui.Checkbox key={v} label={display(v)} checked={selected.includes(v)} onCheckedChange={() => change(actionToggle(selected, v))} />)}
      </div>
    </ui.Popover>
  </>;
}

function Glyph({ name }) {
  const paths = {
    summary: "M3 4h7v7H3zM14 4h7v4h-7zM3 15h7v5H3zM14 12h7v8h-7z",
    weekly: "M4 20V10h3v10zM11 20V4h3v16zM18 20V8h3v12z",
    list: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
    timeline: "M3 4h10v2H3zM8 11h10v2H8zM13 18h8v2h-8z",
    close: "M6 6l12 12M6 18L18 6", left: "M15 6l-6 6 6 6", right: "M9 6l6 6-6 6", down: "M6 9l6 6 6-6",
    refresh: "M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-14-3M4 14a8 8 0 0 0 14 3",
    more: "M5 12a1 1 0 1 0 .01 0M12 12a1 1 0 1 0 .01 0M19 12a1 1 0 1 0 .01 0",
    search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5",
    cal: "M3 6h18v15H3ZM3 10h18M7 3v4M17 3v4M8 15l3 3 5-5",
    Delay_End: "M12 7v6m0 3v.2", Delay_Start: "M12 7v5l3 2", OnTrack_Comp: "M8 12l3 3 5-6",
    OnTrack_Start: "M12 7a5 5 0 0 1 0 10Z",
  };
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ACTION_COLORS[name] && <circle cx="12" cy="12" r="9" />}{paths[name] && <path d={paths[name]} />}
  </svg>;
}

function Owner({ r, g }) {
  const tones = ["accent", "warning", "accent-blue", "success", "danger"];
  return <span className="spg-owner" title={r.owner}>{r.owner !== g.missing &&
    <span aria-hidden="true" className="spg-avatar" style={{ "--tone": "var(--id-color-" + tones[r.owner.charCodeAt(0) % tones.length] + ")" }}>{Array.from(r.owner)[0]}</span>}
    <span className="spg-clip">{r.owner}</span></span>;
}

const ACTION_TEXT = {
  ko: {
    list:"목록", timeline:"일정", weekly:"주차별", detail:"상세", missing:"미지정", untitled:"제목 없음",
    delay:"지연", pending:"미완료", rate:"완료율", plan:"계획", actual:"실제", from:"마감일 하한", to:"마감일 상한",
    overdue:"마감 넘김", invalid:"시작일이 종료일보다 늦습니다.", reset:"전체 초기화", hint:"전체 열 검색", clear:"선택 해제",
    sort:"정렬", prev:"이전", next:"다음", sorts:{late:"지연 우선",end:"마감일 빠른 순",desc:"마감일 늦은 순",owner:"담당자순",status:"상태순",original:"기본 순서"},
    labels:{ Delay_End:"마감 지남", Delay_Start:"시작 늦음", OnTrack_Start:"진행", OnTrack_Wait:"예정", OnTrack_Comp:"완료", "No Plan":"계획 없음" },
    check:"데이터 확인", noWarnings:"확인할 항목이 없습니다.", noPlan:"날짜 없음", noGroup:"구분 미지정", today:"오늘", week:"주", thisWeek:"이번 주",
    more:"더 보기", none:"조건에 맞는 항목이 없습니다.", empty:"등록된 항목이 없습니다.", outside:"현재 조건 밖", days:"일", other:"같은 과제의 항목",
    begin:"시작 처리", finish:"완료 처리", undo:"되돌리기", previous:"이전 항목", following:"다음 항목", info:"목록 정보", fold:"묶음 모두 접기 또는 펼치기",
    mapping:"열 연결", auto:"자동", off:"없음", restore:"자동으로 되돌리기", duplicate:"한 열은 한 역할에만 연결하세요.",
    roles:{ title:"제목", status:"상태", owner:"담당자", planStart:"시작일", planEnd:"마감일", actualStart:"실제 시작", actualEnd:"실제 종료" },
    groups:["","담당 및 일정","설명 및 비고","추가 정보","기록"], width:"상세 너비", basis:"기준", range:"표시 기간",
    needsBoth:"일정에는 시작일과 마감일이 필요합니다.", needsEnd:"주차별 보기에는 마감일이 필요합니다.",
    chooseWeek:"막대를 누르면 그 주만 봅니다.", choosePart:"색을 누르면 해당 구분만, 합계나 주 이름을 누르면 그 주 전체를 봅니다.",
    rest:"남은 일", count:"건수", columns:"열 필터", before:"주 전", after:"주 뒤",
    past:(n,d) => "마감이 지난 "+n+"건 중 "+d+"건 완료", summary:n => "항목 "+n+"건", closed:"완료만", group:"묶음",
  },
  en: {
    list:"List", timeline:"Schedule", weekly:"Weekly", detail:"Details", missing:"Unassigned", untitled:"Untitled",
    delay:"Delayed", pending:"Open", rate:"Completion", plan:"Plan", actual:"Actual", from:"Due from", to:"Due through",
    overdue:"Past due", invalid:"The start date is after the end date.", reset:"Reset all", hint:"Search all columns", clear:"Clear selection",
    sort:"Sort", prev:"Previous", next:"Next", sorts:{late:"Delays first",end:"Due first",desc:"Due last",owner:"Owner",status:"Status",original:"Default order"},
    labels:{ Delay_End:"Past due", Delay_Start:"Late start", OnTrack_Start:"Active", OnTrack_Wait:"Planned", OnTrack_Comp:"Done", "No Plan":"No plan" },
    check:"Check data", noWarnings:"No issues found.", noPlan:"Missing dates", noGroup:"Missing group", today:"Today", week:"w", thisWeek:"This week",
    more:"More", none:"No matching items.", empty:"No items yet.", outside:"Outside current filters", days:"d", other:"Same task",
    begin:"Start", finish:"Complete", undo:"Undo", previous:"Previous item", following:"Next item", info:"List information", fold:"Collapse or expand groups",
    mapping:"Map columns", auto:"Auto", off:"None", restore:"Reset to automatic", duplicate:"Use each column for just one role.",
    roles:{ title:"Title", status:"Status", owner:"Owner", planStart:"Start date", planEnd:"Due date", actualStart:"Actual start", actualEnd:"Actual end" },
    groups:["","Assignment and dates","Description and notes","Additional details","History"], width:"Details width", basis:"Group weeks by", range:"Time span",
    needsBoth:"Schedule requires start and due dates.", needsEnd:"Weekly view requires a due date.",
    chooseWeek:"Select a bar to see that week.", choosePart:"Select a color to filter by status, or the total or week label for the whole week.",
    rest:"Remaining", count:"Count", columns:"Column filters", before:"w ago", after:"w ahead",
    past:(n,d) => d+" of "+n+" past-due items completed", summary:n => n+" items", closed:"Closed only", group:"Group",
  },
};

function Mapping({ React, ui, fields, g, t, initial, save, close }) {
  const [draft, change] = React.useState(initial);
  const [error, fail] = React.useState("");
  const [busy, wait] = React.useState(false);

  const duplicate = Object.values(draft).filter(Boolean).some((v,i,a) => a.indexOf(v) !== i);
  async function apply() {
    wait(true);
    try { await save(draft); close(); }
    catch (err) { fail(err.message); wait(false); }
  }
  return <ui.Dialog open title={g.mapping} onOpenChange={v => {if (!v && !busy) close();}} actions={<>
    <ui.Button variant="ghost" disabled={busy} onClick={() => change({})}>{g.restore}</ui.Button>
    <ui.Button variant="ghost" disabled={busy} onClick={close}>{t.cancel}</ui.Button>
    <ui.Button variant="default" onClick={apply} disabled={busy || duplicate}>{t.save}</ui.Button></>}>
    <div className="spg-period">{Object.keys(ROLE_TYPES).map(k =>
      <ui.Select key={k} label={g.roles[k]} disabled={busy}
        value={draft[k] === null ? "-" : draft[k] || "*"}
        options={[{value:"*",label:g.auto+" · "+(listRoles(fields,{...draft,[k]:undefined})[k]?.title || g.off)},
          {value:"-",label:g.off}, ...fields.filter(f => accepts(k,f)).map(f => ({value:f.key,label:f.title}))]}
        onValueChange={v => {
          const next = {...draft,[k]:v === "-" ? null : v};
          if (v === "*") delete next[k];
          change(next);
        }}/>)}
      {(duplicate || error) && <div role="alert" className="spi-error">{duplicate ? g.duplicate : error}</div>}
    </div>
  </ui.Dialog>;
}

function FieldGroups({ React, g, fields, roles, render, editing }) {
  const { title, status, owner, planStart, planEnd, actualStart, actualEnd } = roles;
  const primary = [title,status,owner,planStart,planEnd,actualStart,actualEnd];
  const extra = fields.filter(f => !primary.includes(f) && f.key !== "ID");
  const short = f => f.type === "Choice" || /priority|우선순위/i.test(f.title);
  const long = f => f.type === "Note" || /설명|비고|description|notes/i.test(f.title);
  const rest = extra.filter(f => !systemField(f));
  const groups = [[editing && title,status], [owner,planStart,planEnd,actualStart,actualEnd,...rest.filter(short)],
    rest.filter(f => !short(f) && long(f)), rest.filter(f => !short(f) && !long(f)), extra.filter(systemField)];
  return groups.map((group,i) => {
    const present = group.filter(f => fields.includes(f));
    return !present.length ? null : <section key={i} className={"spi-section"+(i===4 ? " spi-history":"")}>
      {fields.length > 4 && i > 0 && present.length > 1 && <h4>{g.groups[i]}</h4>}
      <div className={editing ? "spi-inputs" : "spi-facts"}>{present.map(f =>
        <div key={f.key} className={long(f) || f===title || (editing && f.type==="User") ? "spi-wide" : ""}>{render(f)}</div>)}</div>
    </section>;
  });
}

function Badge({ r, g }) {
  return <span className="spg-badge" title={r.label} style={{ "--tone":actionColor(r.icon) }}>
    <Glyph name={r.icon}/><span className="spg-clip">{r.label}</span>
  </span>;
}

function displayCell(row, field, g) {
  if (field.type === "Boolean" && row[field.key]!=null) {
    return row[field.key] ? (g===ACTION_TEXT.en ? "Yes":"예") : (g===ACTION_TEXT.en ? "No":"아니요");
  }
  return cell(row,field);
}

function ledgerCell({kind,field,second},r,g) {
  if (kind==="status") return <Badge r={r} g={g}/>;
  if (kind==="delay") return r.delay ? <b style={{color:actionColor(r.overdue?"Delay_End":"Delay_Start")}}>{r.delay}{g.days}</b> : "—";
  if (kind==="title") return <strong className="spg-wrap" title={r.action}>{r.action}</strong>;
  if (kind==="owner") return <Owner r={r} g={g}/>;
  if (kind==="task") return <><span className="spg-clip" title={cell(r.raw,field)}>{cell(r.raw,field)}</span>
    {second && <small className="spg-clip">{cell(r.raw,second)}</small>}</>;
  if (second) {
    const start=cell(r.raw,second), end=cell(r.raw,field);
    return <span className="spg-clip" title={(start || "—")+" ~ "+(end || "—")}>{actionShort(start)} ~ {actionShort(end)}</span>;
  }
  const text = displayCell(r.raw,field,g);
  return <span className="spg-wrap" title={text}>{text || "—"}</span>;
}

function Timeline({ React, ui, g, chunk, rowProps, roles, group, now, first, weeks, folded, setFolded }) {
  const span = weeks*7;
  const pct = d => (d-first)/span*100+"%";
  const groups = Map.groupBy(chunk,r => r.group);
  function bar(a,b,cls,title) {
    if (a==null || b==null || b<first || a>=first+span || b<a) return null;
    return <i className={cls} title={title} style={{left:pct(Math.max(a,first)),right:Math.max(0,(first+span-b-1)/span*100)+"%"}}/>;
  }
  return <div className="spg-timeline" style={{"--weeks":weeks}}>
    <div className="spg-thead">
      <div className="spg-line">
        <ui.Button size="sm" title={g.fold} variant="ghost" disabled={!group} onClick={() => setFolded(folded.length ? [] : [...groups.keys()])}>
          {group && <Glyph name={folded.length ? "right":"down"}/>}<span className="spg-clip">{[group?.title,roles.title?.title].filter(Boolean).join(" · ") || "ID"}</span></ui.Button>
        <small className="spg-push"><i className="spg-plan"/>{g.plan}</small>
        {roles.dated && <small><i className="spg-actual"/>{g.actual}</small>}
        {roles.canDelay && <small><i className="spg-lag"/>{g.delay}</small>}
      </div>
      <div className="spg-ruler">{Array.from({length:weeks},(_,i) => {
        const d=first+i*7, iso=isoDay(d);
        return <span key={i} title={iso} className={now>=d && now<d+7 ? "spg-active":""}>
          <b>{actionShort(iso)}</b><small><em>{!i || Number(iso.slice(8))<=7 ? iso.slice(5,7) : " "}</em>{iso.slice(8)}</small></span>;
      })}</div>
    </div>
    {[...groups].map(([id,list]) => <React.Fragment key={id}>
      {group && <ui.Button variant="ghost" className="spg-group" aria-expanded={!folded.includes(id)} onClick={() => setFolded(actionToggle(folded,id))}>
        <Glyph name={folded.includes(id) ? "right":"down"}/><strong className="spg-clip" title={list[0].groupName}>{list[0].groupName}</strong> {list.length}
      </ui.Button>}
      {!folded.includes(id) && list.map(r => <div role="button" key={r.key} {...rowProps(r)} className="spg-time">
        <div className="spg-info"><span className="spg-wrap" title={r.action}>{r.action}</span>
          <div>{roles.owner && <Owner r={r} g={g}/>}</div>{roles.hasStatus && <Badge r={r} g={g}/>}</div>
        <div className="spg-track" style={{"--tone":actionColor(r.icon)}}>
          {bar(day(r.start),day(r.end),roles.dated ? "spg-plan":"spg-single",g.plan+" "+r.start+" ~ "+r.end)}
          {roles.dated && bar(day(r.actualStart),r.actualEnd ? day(r.actualEnd) : now,"spg-actual",g.actual+" "+r.actualStart+" ~ "+(r.actualEnd || isoDay(now)))}
          {r.delay>0 && bar(now-r.delay+1,now,roles.dated ? "spg-lag":"spg-lag spg-single",g.delay+" "+r.delay+g.days)}
          {now>=first && now<first+span && <em style={{left:pct(now)}}/>}
        </div>
      </div>)}
    </React.Fragment>)}
  </div>;
}

const weekRange = week => isoDay(week)+" ~ "+isoDay(week+6);
const weekNames = (g,t) => ({total:t.total, done:g.labels.OnTrack_Comp, overdue:g.overdue, rest:g.rest});
const weekLabel = ({week,part}, g, t) => weekRange(week)+" · "+weekNames(g,t)[part];

function Weekly({ React, g, t, roles, basis, base, first, weeks, selected, count, choose, today }) {
  const {bars,missing} = weeklyCounts(base,basis,first,weeks);
  const names = weekNames(g,t);
  const parts = roles.hasStatus
    ? [["done",names.done,"success"],["overdue",names.overdue,"danger"],["rest",names.rest,"accent-blue"]]
    : [["total",g.count,"accent-blue"]];
  const peak = Math.max(1,...bars.map(b => b.total));
  const step = Math.ceil(peak/5), max = step*Math.ceil(peak/step);
  const past = base.filter(r => r.end && r.end<today);
  const field = basis==="end" ? roles.planEnd : roles.created;
  return <section className="spg-weekly">
    <div className="spg-line"><strong>{field.title} · {g.weekly}</strong>
      {parts.map(([k,label,tone]) => <span key={k} className="spg-legend"><i style={{background:"var(--id-color-"+tone+")"}}/>{label}</span>)}
      {roles.hasStatus && <small className="spg-push">{g.past(past.length,past.filter(r => r.done).length)}</small>}
    </div>
    <div className="spg-plot" data-filtered={!!selected}>
      {Array.from({length:max/step+1},(_,i) => <span key={i} className="spg-gridline" style={{bottom:i*step/max*100+"%"}}>{i*step}</span>)}
      {bars.map(b => {
        const offset=(b.week-monday(today))/7;
        const counts=parts.map(([k,name]) => name+" "+t.count(b[k]));
        if (roles.hasStatus) counts.unshift(t.total+" "+t.count(b.total));
        const week=b.week;
        const active=selected?.week===week;
        const height=k => b[k]/max*100+"%";
        function button(part, label, style, children) {
          const pressed=active && selected.part===part;
          return <React.Fragment key={part}>
            <button type="button" className={part==="total" ? "spg-week":"spg-part"} style={style}
              aria-label={label} aria-pressed={pressed} aria-current={!offset && part==="total" ? "date":undefined}
              onClick={() => choose(pressed ? null : {week,part})}>{children}</button>
            <span className="spg-tip" role="tooltip">{label}</span>
          </React.Fragment>;
        }
        return <div className="spg-col" key={week}>
          {button("total",weekRange(week)+" · "+counts.join(" · "),{"--total":height("total")},<>
            {!roles.hasStatus && b.total>0 && <span className="spg-bar"/>}
            {b.total>0 && <b>{b.total}</b>}
            <small>{actionShort(isoDay(week))}<span>{!offset ? g.thisWeek:Math.abs(offset)+(offset<0 ? g.before:g.after)}</span></small>
          </>)}
          {roles.hasStatus && parts.map(([k,name,tone]) => b[k]>0 && button(k,weekRange(week)+" · "+name+" "+t.count(b[k]),
            {height:height(k),"--tone":"var(--id-color-"+tone+")"},<>
              {b[k]/max>=.13 && b[k]}<span className="spg-hit" aria-hidden="true"/>
            </>))}
        </div>;
      })}
    </div>
    <div className="spg-line"><strong aria-live="polite">{selected ? weekLabel(selected,g,t)+" "+t.count(count):t.total+" "+t.count(base.length)}</strong>
      <small>{roles.hasStatus ? g.choosePart:g.chooseWeek} {missing>0 && " · "+g.noPlan+" "+t.count(missing)}</small></div>
  </section>;
}

function usePanel(React, storage, report) {
  const root = React.useRef(null);
  const panel = React.useRef(null);
  const drag = React.useRef(null);
  const [space, measure] = React.useState(0);
  const [preferred, resize] = React.useState(null);
  const [motion, move] = React.useState("");
  const [closing, retain] = React.useState(null);
  const stop = () => {move(""); retain(null);};
  React.useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {measure(Math.floor(entry.contentRect.width));stop();});
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  React.useEffect(() => {
    let active = true;
    storage.get("detailWidth").then(v => {if (active && Number.isFinite(v)) resize(v);}).catch(report);
    return () => {active=false;};
  }, []);
  const min = 324, max = Math.min(820,space-580);
  const overlay = max<min;
  const clamp = v => Math.min(max,Math.max(min,Math.round(v)));
  const width = overlay ? space : clamp(preferred ?? Math.min(432,space*.31));
  const commit = v => {
    resize(v);
    storage.set("detailWidth",v).catch(report);
  };
  function slide(previous,next) {
    if (!!previous===!!next) {stop();return;}
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {stop();return;}
    retain(next ? null : previous);
    move(next ? "enter":"exit");
  }
  const handle = {
    role:"separator", tabIndex:0, "aria-orientation":"vertical", "aria-valuenow":width,
    "aria-valuemin":min, "aria-valuemax":max, "aria-valuetext":width+" px",
    onDoubleClick:() => commit(null),
    onKeyDown:e => {
      if (!["ArrowLeft","ArrowRight"].includes(e.key)) return;
      e.preventDefault(); stop(); commit(clamp(width+(e.key==="ArrowLeft" ? 16:-16)));
    },
    onPointerDown:e => {
      if (e.button!==0) return;
      e.preventDefault(); stop();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,width,preferred};
      root.current.classList.add("spg-drag");
    },
    onPointerMove:e => {if (drag.current) resize(clamp(drag.current.width+drag.current.x-e.clientX));},
    onPointerUp:e => {
      if (!drag.current) return;
      const {x,width,preferred}=drag.current;
      drag.current=null;
      root.current.classList.remove("spg-drag");
      if (x!==e.clientX) commit(clamp(width+x-e.clientX));
      else resize(preferred);
    },
    onLostPointerCapture:() => {
      if (drag.current) resize(drag.current.preferred);
      drag.current=null;
      root.current?.classList.remove("spg-drag");
    },
  };
  return {root,panel,space,width,handle,overlay,motion,closing,slide,stop};
}

const INITIAL = { mine:false, query:"", filters:{}, status:[], tab:"all", from:"", to:"", overdue:false, selected:null };
function ListView({ React, ui, t, g, snap, invoke, onSaved, markDirty, discardOk, review, setReview, storage,
  lock, locked, reset, muted, mapping, setMapping, caches, writes, registry, switchList, session, workScope, setWorkScope, baselines }) {
  const {fields}=snap;
  const listKey = snap.list.endpoint;
  const [views,setViews] = React.useState({});
  const [previous,setPrevious] = React.useState(null);
  const [prefs,setPrefs] = React.useState(null);
  const [draftColumns,setDraftColumns]=React.useState(undefined);
  const [columnError,setColumnError]=React.useState(false);
  const statusPopup=React.useState(null);
  const text=g===ACTION_TEXT.en ? COLUMN_TEXT.en : COLUMN_TEXT.ko;
  const [problem,setProblem] = React.useState("");
  const report = err => setProblem(err.message || t.saveFailed);
  const w = t===TEXT.en ? WORK_TEXT.en : WORK_TEXT.ko;
  const [user,setUser] = React.useState(undefined);
  const [location,setLocation] = React.useState(null);
  const listFilters = React.useState(INITIAL), overviewFilters = React.useState(INITIAL);
  const listSort = React.useState({key:"default"}), overviewSort = React.useState({key:"default"});
  const [bucket,setBucket] = React.useState(null);
  const [expanded,setExpanded] = React.useState(false);
  const [rowError,setRowError] = React.useState(null);
  const [savingRow,setSavingRow] = React.useState(null);
  const [notice,setNotice] = React.useState(null);
  const noticeRef = React.useRef(null);
  React.useLayoutEffect(() => {
    if (notice?.focus) noticeRef.current?.querySelector("button")?.focus();
  },[notice]);
  const [period,setPeriod] = React.useState(null);
  const [column,setColumn] = React.useState(null);
  const [folded,setFolded] = React.useState([]);
  const [weeks,setWeeks] = React.useState(13);
  const [duration,setDuration] = React.useState(9);
  const [shift,setShift] = React.useState(0);
  const [preferredBasis,setBasis] = React.useState("end");
  const [page,setPage] = React.useState(0);
  const [origin,setOrigin] = React.useState(null);
  const [opened,setOpened] = React.useState(null);
  const openKey = opened?.identity ?? null;
  const commentSection = React.useRef(null);
  const [commentCount,setCommentCount] = React.useState("");
  const comments = t === TEXT.ko ? COMMENT_TEXT.ko : COMMENT_TEXT.en;
  const commentTitle = comments.title + commentCount;
  const [editing,setEditing] = React.useState(false);
  const [saving,setSaving] = React.useState("");
  const [undo,setUndo] = React.useState({});
  const [today,setToday] = React.useState(() => localDate(new Date()));
  const alive=React.useRef(true), scroll=React.useRef(null), opener=React.useRef(null);
  const dock=usePanel(React,storage,report);
  const {panel}=dock;
  React.useLayoutEffect(() => {
    if (openKey===null && !origin && dock.overlay && opener.current) {
      const row=opener.current;
      (row.isConnected ? row : scroll.current)?.focus({preventScroll:true});
    }
  },[openKey,origin]);
  React.useEffect(() => {
    alive.current=true;
    const timer=setInterval(() => setToday(localDate(new Date())),60000);
    writes.current.then(() => storage.get("listViews")).then(all => {
      if (!alive.current) return;
      const saved = all?.[listKey] || {};
      setPrevious(summaryBaseline(baselines,listKey,saved.summarySeen));
      setViews(all || {});
      setPrefs(saved);
    }).catch(err => {report(err);setPrefs({});});

    return () => {alive.current=false; clearInterval(timer);};
  }, []);
  async function savePrefs(patch) {
    const save = writes.current.then(async () => {
      const all = await storage.get("listViews");
      const previous = all?.[listKey];
      const next = typeof patch==="function" ? patch(previous) : {...previous, ...patch};
      await storage.set("listViews",{...all,[listKey]:next});
      if (alive.current && typeof patch!=="function") setPrefs(next);
    });
    writes.current = save.catch(() => {});
    return save;
  }
  React.useEffect(() => {
    setOrigin(null); setOpened(null); setEditing(false); setUndo({}); dock.stop();
    setNotice(null); setRowError(null);
  }, [reset]);
  React.useEffect(() => {
    let active = true;
    if (snap.state==="failed") {setUser(null);return;}
    if (snap.state!=="succeeded") return;
    other.interacting.current=false;
    setUser(undefined);
    invoke("current-user",{endpoint:listKey,session}).then(result => {
      if (!active) return;
      if (other.interacting.current && result.id) other.deferHome();
      setUser(result.id ?? null);
    }, () => {if (active) setUser(null);});
    return () => {active=false;};
  },[snap.state,snap.diagnostics?.fetchedAt]);
  const roles=React.useMemo(() => listRoles(fields,prefs?.roles),[fields,prefs?.roles]);
  const columns=React.useMemo(() => listColumns(fields,roles,g),[fields,roles,g]);
  const layout=columnLayout(columns,draftColumns===undefined ? prefs?.columns?.list : draftColumns);
  const actions=columnActions(layout,value => {
    setDraftColumns(value);
    savePrefs(previous => withColumns(previous,"list",value))
      .then(() => setColumnError(false),() => setColumnError(true));
  });
  const basis=roles.created ? preferredBasis:"end";
  const groups=fields.filter(x => groupable(x) && x!==roles.title);
  const groupKey = (location?.tab || prefs?.tab)==="overview" ? "overviewGroup":"listGroup";
  const group=groups.find(x => x.key===(prefs?.[groupKey] ?? prefs?.group)) || roles.task || roles.group ||
    groups.find(x => x.type==="Choice" && x!==roles.status) || roles.owner || groups[0];
  const rows=React.useMemo(() => snap.items.map(raw => {
    const r=workRow(raw,snap,roles,today,g,t);
    r.groupName=cell(raw,group) || g.missing;
    r.group=group===roles.task && group ? JSON.stringify([r.groupName,cell(raw,roles.kpi),cell(raw,roles.group)]) : r.groupName;
    return r;
  }),[snap.items,roles,today,g,group]);
  const verifying = user===undefined;
  const assignment = React.useMemo(() => assignments(rows,roles.owner,user,prefs?.picked),[rows,user,prefs?.picked]);
  const localWork = React.useMemo(() => groupWork(assignment.mine,roles,today),[assignment,roles,today]);
  const count = registry?.lists.length || 0;
  const all = count>1 && workScope==="all";
  const failedHome = snap.state==="failed";
  const fetched = failedHome ? snap.startedAt : snap.diagnostics?.fetchedAt;
  const sources = useOtherLists(React,{registry,home:listKey,fetched,enabled:all && !!prefs && snap.state!=="running",
    session,views,invoke,today,g,t});
  const combined = React.useMemo(() => all && mergeWork(rows,roles,user,sources,today),[all,rows,roles,user,sources.rows,sources.held,today]);
  const other = {...sources,waiting:combined.waiting || 0};
  const work = all ? combined.work : localWork;
  const homeAssignment = combined.assignment;
  const homeIssue = all && !verifying && (() => {
    const entry = registry.lists.find(l => l.id===registry.current);
    if (failedHome) return {entry,error:snap.code || "failed"};
    const excluded = !roles.owner ? "noOwner" : roles.owner.type==="Text" ? "notPerson" : !roles.hasStatus ? "unknown" : null;
    if (excluded) return {entry,excluded};
    if (!user) return {entry,error:snap.code || "noUser"};
    if (homeAssignment.uncertain || snap.diagnostics.truncated) return {entry,diagnostics:{...snap.diagnostics,groups:homeAssignment.groups,untyped:homeAssignment.untyped}};
  })();
  const partial = all && !!(verifying || other.loading || other.issues.length || other.extra || homeIssue || other.waiting || snap.state!=="succeeded");
  const canSchedule = !!(roles.planStart && roles.planEnd);
  const finding = verifying || (all && !work.pending.length && other.loading);
  const restored = restoreTabs(location || (failedHome && count>1 ? {tab:"work"} : prefs || {}),roles,finding ? undefined : work.pending.length);
  const tab = restored.tab ?? "list", sub = restored.sub;
  const ready = !!prefs && workScope!==null;
  const overview=tab==="overview", myWork=tab==="work";
  const summary=overview && (failedHome || sub==="summary");
  const s = t===TEXT.en ? SUMMARY_TEXT.en : SUMMARY_TEXT.ko;
  const visited = React.useRef(false);
  const model = React.useMemo(() => summary && !failedHome && ready ?
    buildSummary(rows,roles,fields,today,summaryPeriod(prefs,previous,today)) : null,
    [summary,failedHome,ready,rows,roles,fields,today,prefs?.summaryPeriod,previous]);
  React.useEffect(() => {
    if (!model || snap.state!=="succeeded" || visited.current) return;
    visited.current=true;
    savePrefs({summarySeen:Date.now()}).catch(report);
  },[model,snap.state]);
  // The last row can leave a bucket after a save. Back still opens its empty list.
  const section = model?.sections.get(origin?.key);
  const sideList = model && origin?.list && (section || {...origin,rows:[]});
  const timeline=overview && sub==="timeline", weekly=overview && sub==="weekly";
  const [f,setF] = overview ? overviewFilters : listFilters;
  const [sort,setSort] = overview ? overviewSort : listSort;
  React.useEffect(() => {
    if (ready && !location && restored.tab) {
      setLocation({tab,overviewSub:sub});
      if (!failedHome && (prefs.tab!==tab || prefs.overviewSub!==sub)) savePrefs({tab,overviewSub:sub}).catch(report);
    }
  },[ready,restored.tab]);
  const checks = useCommentCheck(React,storage,writes,invoke,fetched,
    ready && !verifying && snap.state!=="running" && (!all || !other.loading),all ? combined.pending : work.pending,report);
  const activeBucket = work.groups.get(bucket)?.length ? bucket : null;
  const workOrder = activeBucket ? work.groups.get(activeBucket) : work.pending;
  const workRows = expanded ? [...workOrder,...work.completed] : workOrder;
  async function changeScope(value) {
    if (locked || !(await discardOk())) return;
    setOpened(null); setEditing(false); setCommentCount(""); setBucket(null); setExpanded(false); dock.stop();
    setNotice(null); setRowError(null); setProblem(""); jump(0);
    other.interacting.current=false; other.release();
    setWorkScope(value);
    storage.set("workScope",value).catch(report);
  }
  function saved(row,item,message) {
    if (row.listId && item) other.update(row,item);
    onSaved(row.listId ? null : item,message,!item);
  }

  async function switchTab(next,child=sub,mine=false) {
    if ((next===restored.tab && child===sub && !mine) || locked || !(await discardOk())) return;
    other.interacting.current=false; other.release();
    setOpened(null); setEditing(false); setCommentCount(""); setProblem(""); dock.stop();
    if (mine) {
      overviewFilters[1]({...INITIAL,mine:true});
      setShift(0);
    }
    setOrigin(null);
    const dest = {tab:next,overviewSub:child};
    setLocation(dest);
    jump(0);
    savePrefs(dest).catch(report);
  }
  async function pick(value) {
    if (locked || !(await discardOk())) return;
    setOpened(null); setEditing(false); setBucket(null); setExpanded(false); dock.stop();
    overviewFilters[1](old => ({...old,mine:false}));
    savePrefs({picked:value==="*" ? null:value}).catch(report);
  }
  const jump=p => {setPage(p);setFolded([]);if (scroll.current) scroll.current.scrollTop=0;};
  const update=patch => {setF({...f,...patch});jump(0);};
  const reorder=value => {setSort(value); jump(0);};
  const scope=React.useMemo(() => {
    const q=f.query.trim().toLowerCase();
    const filters=fields.filter(x => f.filters[x.key]?.length);
    return rows.filter(r => (!f.mine || assignment.reason || assignment.mine.has(r)) && filters.every(x => filterValues(r,x).some(v => f.filters[x.key].includes(v))) &&
      (!f.from || r.end>=f.from) && (!f.to || r.end && r.end<=f.to) && (!f.overdue || r.overdue) &&
      (!q || fields.some(x => cell(r.raw,x).toLowerCase().includes(q) || String(r.raw[x.key]??"").toLowerCase().includes(q))));
  },[rows,f,fields,assignment]);
  const done=scope.filter(r => r.done).length;
  const rate=scope.length ? done/scope.length*100 : 0;
  const statuses=Array.from(new Set(rows.map(r => r.status)));
  const counts=new Map();
  for (const r of scope) counts.set(r.status,(counts.get(r.status)||0)+1);
  const labels=roles.dated ? Object.keys(g.labels).filter(k => statuses.includes(k)) :
    [...new Set([...(roles.status?.choices || []),...statuses])];
  const label=v => roles.dated ? g.labels[v] : v || t.none;
  const tabs=[["all",t.total,scope.length]];
  if (roles.canDelay) tabs.push(["late",g.delay,scope.filter(r => r.delay).length]);
  if (roles.hasStatus) {
    tabs.push(["pending",g.pending,scope.length-done]);
    if (!roles.dated && new Set(rows.filter(r => r.done).map(r => r.status)).size>1) tabs.push(["closed",g.closed,done]);
    for (const k of labels) tabs.push(["value:"+k,label(k),counts.get(k) || 0]);
  }
  const base=React.useMemo(() => scope.filter(r => (!f.status.length || f.status.includes(r.status)) &&
    (f.tab==="late" ? r.delay>0 : f.tab==="pending" ? !r.done : f.tab==="closed" ? r.done : true)),[scope,f]);
  const visible=React.useMemo(() => weekly && f.selected!==null
    ? weeklyRows(base,basis,f.selected) : base,[weekly,f.selected,base,basis]);
  const orderedRows=React.useMemo(() => {
    const {direction}=sort;
    const key=!direction && sort.key==="default" ? roles.defaultSort : sort.key;
    const value=r => key===":status" || (!roles.dated && key===roles.status?.key) ? r.label : key===":delay" ? r.delay : r.raw[key];
    const ordered=[...visible].sort((a,b) => {
      if (direction) return direction*String(value(a)??"").localeCompare(String(value(b)??""),undefined,{numeric:true});
      if (key==="original") return 0;
      const first=key==="late" ? b.delay-a.delay || Number(a.done)-Number(b.done)
        : key==="owner" ? a.owner.localeCompare(b.owner) : key==="status" ? a.label.localeCompare(b.label) : 0;
      return first || (key==="desc" ? -1:1)*(a.end || "9999").localeCompare(b.end || "9999");
    });
    return timeline ? [...Map.groupBy(ordered,r => r.group).values()].flat() : ordered;
  },[visible,sort,timeline,roles]);
  const sorted=myWork ? workRows : orderedRows;
  const size=30,pages=Math.ceil(sorted.length/size),at=Math.max(0,Math.min(page,pages-1));
  const chunk=sorted.slice(at*size,(at+1)*size);
  const navigation=summary ? section?.rows || [] : timeline ? sorted.filter(r => !folded.includes(r.group)) : sorted;
  const index=navigation.findIndex(r => r.identity===opened?.identity);
  const n=sorted.length;
  // A refresh may move the item beyond the list limit. Keep the open draft accessible.
  const current=navigation[index] || other.rows.find(r => r.identity===opened?.identity) || rows.find(r => r.identity===opened?.identity) || opened;
  const selected=current || dock.closing;
  const detail = selected?.source || snap;
  const detailRoles = selected?.roles || roles;
  const detailFields = detail.fields;
  const detailKey = detail.list.endpoint;
  const detailInvoke = React.useMemo(() => scopedInvoke(invoke,selected),[invoke,detailKey,selected?.listId]);
  if (!caches.has(detailKey)) caches.set(detailKey,new Map());
  const searchCache = caches.get(detailKey);
  const local = React.useMemo(() => {
    const byId = new Map();
    for (const field of detailFields.filter(x => x.type==="User")) {
      for (const row of detail.items) {
        const id=row._users?.[field.key], name=cell(row,field);
        if (Number.isInteger(id) && id>0 && name && detail.diagnostics?.expanded!==false) {
          byId.set(id,{id,name,...row._contacts?.[field.key]});
        }
      }
    }
    return [...byId.values()];
  },[detail.items,detailFields]);
  const stage=stageFor(current);
  const stepsFor = r => r && undo[r.identity]?.etag===r.raw._etag ? undo[r.identity]?.steps : null;
  const last=stepsFor(current);
  const blocked=locked || muted;
  const undoRow=notice && (all ? rows.concat(other.rows) : rows).find(r => r.identity===notice.identity && r.raw._etag===notice.etag);

  async function changeStage(back, row, focus=false) {
    const target = row || current;
    if (!target || blocked || !target.raw._etag) return;
    const prior = stepsFor(target) || [];
    const field = back ? prior.at(-1)?.field : stageFor(target);
    if (!field?.editable || (row && !(await discardOk()))) return;
    if (row) {
      setOpened(null); setEditing(false); setCommentCount(""); dock.stop();
    }
    const value = back ? prior.at(-1).value
      : field===target.roles.status ? completionValue(field)
      : field.dateOnly ? outgoing(field, localDate(new Date())) : new Date().toISOString();
    const {identity,endpoint,raw}=target;
    lock(true); setNotice(null); setSaving(t.saving); setSavingRow(identity); setProblem(""); setRowError(null);
    try {
      const job = await saveItem(scopedInvoke(invoke,target), endpoint, raw, { [field.key]: value }, alive, setSaving, t);
      if (!alive.current || !job) return;
      const item = job.result?.item;
      if (item?._etag && item._id === target.key) {
        const steps = back ? prior.slice(0,-1) : [...prior, {field, value:raw[field.key] ?? null}];
        setUndo(old => ({ ...old, [identity]: { etag:item._etag, steps } }));
        setNotice({identity,focus,etag:item._etag,message:back ? w.undone : w.saved});
      }
      saved(target,item, item?._etag ? null : job.message);
    } catch (err) {
      if (!alive.current) return;
      const message=err.message || t.saveFailed;
      if (row && myWork && !back) setRowError({identity,message});
      else setProblem(message);
    } finally {
      if (alive.current) { lock(false); setSaving(""); setSavingRow(null); }
    }
  }

  async function openList(source,node) {
    if (locked || !(await discardOk())) return;
    if (node) opener.current=node;
    setOpened(null); setEditing(false); setCommentCount(""); setProblem(""); dock.stop();
    setOrigin({key:source.key,status:source.status,list:true});
  }
  async function open(r,node,source) {
    if (r && !editing && r.identity === openKey) {
      if (source) {
        opener.current=node;
        setOrigin({key:source.key,list:false});
        panel.current?.focus({preventScroll:true});
      }
      return;
    }
    if (locked || !(await discardOk())) return;
    if (node) opener.current=node;
    if (source) setOrigin({key:source.key,list:false});
    if (!r) setOrigin(null);
    if (sideList) dock.stop();
    else dock.slide(current,r);
    setProblem(""); setEditing(false); setCommentCount(""); setOpened(r);
    if (r) {
      const pos=sorted.indexOf(r);
      if (!myWork && !summary && pos>=0 && Math.floor(pos/size)!==at) jump(Math.floor(pos/size));
      setFolded(old => old.filter(k => k!==r.group));
    } else {
      if (summary) {
        if (!dock.overlay) (opener.current?.isConnected ? opener.current : scroll.current)?.focus({preventScroll:true});
        return;
      }
      const target=scroll.current?.querySelector('[data-selected="true"]') || opener.current;
      if (dock.overlay) opener.current=target;
      else if (target?.isConnected && target.dataset.selected==="true") target.focus({preventScroll:true});
      else scroll.current?.focus();
    }
  }
  React.useLayoutEffect(() => {
    if (!current && !sideList) return;
    panel.current?.focus({preventScroll:true});
    if (panel.current) panel.current.scrollTop=0;
    if (!summary) scroll.current?.querySelector('[data-selected="true"]')?.scrollIntoView({block:"nearest"});
  },[openKey,editing,sideList?.key]);
  React.useLayoutEffect(() => {
    if (summary && current && !locked && document.activeElement===document.body) {
      panel.current?.focus({preventScroll:true});
    }
  },[locked]);
  const rowProps=r => ({
    tabIndex:0, "data-selected":r.identity===openKey, onClick:e => open(r,e.currentTarget),
    onKeyDown:e => {if (e.key==="Enter" || e.key===" ") {e.preventDefault();open(r,e.currentTarget);}},
  });
  const nav=(name,label,onClick,disabled) => <ui.Button size="sm" variant="ghost" aria-label={label} title={label} onClick={onClick} disabled={disabled}><Glyph name={name}/></ui.Button>;
  const when=f.from || f.to || f.overdue;
  const activeFilters=fields.filter(x => f.filters[x.key]?.length);
  const filtered=f.mine || activeFilters.length>0 || when || f.tab!=="all" || f.status.length || f.selected!==null || !!f.query;
  const resetFilters=() => {update(INITIAL);setSort({key:"default"});};
  const warnings=review ? rows.filter(r => (roles.planStart && !r.start) || (roles.planEnd && !r.end) || (roles.group && !cell(r.raw,roles.group))) : [];
  const siblings=selected && detailRoles.task && cell(selected.raw,detailRoles.task) ? (selected.listId ? other.rows : rows)
    .filter(r => r.endpoint===selected.endpoint && r.identity!==openKey &&
      [detailRoles.task,detailRoles.group,detailRoles.kpi].every(x => cell(r.raw,x)===cell(selected.raw,x))) : [];
  function filterFor(c) {
    const active=[c.field,c.second].some(x => x && f.filters[x.key]?.length);
    if (c.kind==="status") return {type:"status",active:active || f.status.length || ["pending","closed"].includes(f.tab)};
    if (c.kind==="plan" && roles.planEnd) return {type:"period",active:active || when};
    return c.field && {field:c.field,active};
  }
  function openFilter(filter,anchor) {
    if (filter.type==="status") statusPopup[1](anchor);
    else if (filter.type==="period") setPeriod(anchor);
    else setColumn({anchor,key:filter.field.key});
  }
  const common={React,ui,g,t};
  const summaryContext={...common,s,roles,today,model,Glyph,openList,selected:openKey,sourceKey:origin?.key,
    openItem:(source,r,node)=>open(r,node,source)};
  const quick=[...new Set([roles.owner,roles.task,roles.kpi,roles.group,...fields.filter(x => /Choice/.test(x.type) && x!==roles.status && x!==roles.title)])].filter(Boolean).slice(0,4);
  const setFilter=(x,v) => update({filters:{...f.filters,[x.key]:v}});
  function filter(x) {
    const counts=new Map();
    for (const r of rows) {
      for (const v of filterValues(r,x)) counts.set(v,(counts.get(v)||0)+1);
    }
    return <ActionFilter {...common} key={x.key} title={x.title} values={[...counts.keys()].sort()}
      selected={f.filters[x.key] || []} display={v => (v || t.none)+" · "+counts.get(v)} change={v => setFilter(x,v)}/>;
  }
  const changeStatus=status => update({status,tab:"all"});
  const span=timeline ? duration:weeks;
  const first=monday(today)+(shift-Math.floor(span*.55))*7;
  const move=offset => {setShift(offset);update({selected:null});};
  const sortOptions=Object.entries(g.sorts).filter(([k]) => k==="original" || k==="owner" && roles.owner || k==="status" && roles.hasStatus ||
    k==="late" && roles.canDelay || ["end","desc"].includes(k) && roles.planEnd).map(([value,label]) => ({value,label}));
  if (!ready) return <div className="spg-root" ref={dock.root}><ui.Progress label={verifying ? w.verifying : t.loading}/></div>;
  return <div className="spg-root" ref={dock.root} data-motion={dock.motion} data-overlay={dock.overlay}
    style={{"--panel":dock.width+"px"}} onKeyDown={e => {
      if ((current || sideList) && e.key==="Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing && !period && !column && !review && !mapping) {
        if (statusPopup[0] || e.currentTarget.querySelector(':is(.spg-picker,.spg-options)[aria-expanded="true"]')) return;
        e.stopPropagation();open(null);
      }
    }}>
    <div className="spg-main" inert={dock.overlay && (current || sideList) ? true:undefined}
      onFocusCapture={() => {
        // Never redirect someone already using the provisional list.
        if (!restored.tab && !location) {
          setLocation({tab,overviewSub:sub});
          savePrefs({tab,overviewSub:sub}).catch(report);
        }
      }}>
      <div className="spg-line spg-views">
        <ui.Button variant="ghost" aria-pressed={overview} disabled={locked}
          onClick={()=>switchTab("overview")}>{w.overview}</ui.Button>
        <ui.Button variant="ghost" aria-pressed={myWork} disabled={locked} onClick={()=>switchTab("work")}>
          {w.work}{all ? <b>{verifying && !work.pending.length ? w.verifying : work.pending.length+(partial ? " · "+w.partial : "")}</b> : verifying ? <small>{w.verifying}</small> : roles.hasStatus && !assignment.reason && (work.pending.length>0 || !assignment.uncertain) && <b>{work.pending.length}</b>}</ui.Button>
        <ui.Button variant="ghost" aria-pressed={tab==="list"} disabled={locked} onClick={()=>switchTab("list")}>{g.list}</ui.Button>
        {overview && roles.planEnd && !failedHome && <div className="spg-subviews">
          {(canSchedule ? ["summary","timeline","weekly"] : ["summary","weekly"]).map(k => <ui.Button variant="ghost" key={k} size="sm" disabled={locked}
            aria-pressed={sub===k} onClick={()=>switchTab("overview",k)}><Glyph name={k}/>{k==="summary" ? s.summary : g[k]}</ui.Button>)}
        </div>}
        <span className="spg-date"><Glyph name="cal"/>{today.replaceAll("-", ". ")}</span>
        {!myWork && !summary && roles.hasStatus && <span className="spg-push spg-rate">{g.rate} <b>{scope.length ? Number(rate.toFixed(1))+"%" : "—"}</b>
          <i><em style={{width:rate+"%"}}/></i></span>}
      </div>
      {undoRow && <div className="spg-line spg-notice" role="status" ref={noticeRef}>
        <span className="spg-clip">{undoRow.action} · {notice.message}</span>
        {!!stepsFor(undoRow)?.length && <ui.Button variant="ghost" size="sm" disabled={blocked} onClick={()=>changeStage(true,undoRow)}>{g.undo}</ui.Button>}
        {nav("close",t.close,()=>setNotice(null))}
      </div>}
      {problem && !current && <div role="alert" className="spi-error">{problem}</div>}
      {summary ? failedHome ? <ui.InPlaceStatus tone="error">{s.unavailable}</ui.InPlaceStatus> :
        <Summary ctx={summaryContext} scroll={scroll} truncated={snap.diagnostics?.truncated}
          choose={summaryPeriod=>savePrefs({summaryPeriod}).catch(report)}/> :
      myWork ? <MyWork {...common} w={w} roles={roles} fields={fields} today={today} work={work} assignment={assignment}
        all={all} count={count} other={other} homeIssue={homeIssue} partial={partial} changeScope={changeScope}
        recheck={id=>id===registry.current ? onSaved(null,null,true) : other.retry(id)}
        verifying={verifying} pick={pick} filter={activeBucket} choose={k=>{setBucket(k);jump(0);}} expanded={expanded}
        expand={setExpanded} showList={()=>switchTab("list")} schedule={()=>switchTab("overview","timeline",true)}
        scroll={scroll} rowProps={rowProps} stageFor={stageFor} changeStage={changeStage} blocked={blocked}
        error={rowError} saving={savingRow} checks={checks.state} Badge={Badge}/> : <>
      <div className="spg-line spg-tabs">{tabs.map(([k,text,num]) =>
        <ui.Button key={k} variant="ghost" size="sm" className={k==="late"?"spg-delay":""}
          aria-pressed={k.startsWith("value:") ? f.status.length===1 && f.status[0]===k.slice(6) : !f.status.length && f.tab===k}
          onClick={() => k.startsWith("value:") ? changeStatus([k.slice(6)]):update({status:[],tab:k})}>
          <span className="spg-clip" title={text}>{text}</span><b>{num}</b></ui.Button>)}
      </div>
      <div className="spg-line spg-tools">
        {overview && <span title={verifying ? w.verifying : w[assignment.reason]}><ui.Button size="sm" variant="ghost" aria-pressed={f.mine}
          disabled={verifying || (!!assignment.reason && !f.mine)} className={f.mine?"spg-active":""} onClick={()=>update({mine:!f.mine})}>
          {assignment.manual ? w.named(assignment.manual) : w.mine}</ui.Button></span>}
        <label className="spg-search"><Glyph name="search"/><ui.Input compact aria-label={g.hint} placeholder={g.hint}
          value={f.query} onChange={e => update({query:e.target.value})}/></label>
        {quick.map(filter)}
        {roles.hasStatus && <ActionFilter {...common} popup={statusPopup} title={g.roles.status} values={labels} selected={f.status} display={label} change={changeStatus}/>}
        {roles.planEnd && <ui.Button variant="ghost" size="sm" className={when ? "spg-active":""} onClick={e => setPeriod(e.currentTarget)}>{roles.planEnd.title} ▾</ui.Button>}
        <ui.Popover label={g.roles.planEnd} anchor={period} open={!!period} onOpenChange={o => {if (!o) setPeriod(null);}}>
          <div className="spg-period">
            <strong>{roles.planEnd?.title}</strong>
            <div className="spg-line"><input type="date" aria-label={g.from} value={f.from} onChange={e => update({from:e.target.value})}/> ~
              <input type="date" aria-label={g.to} value={f.to} onChange={e => update({to:e.target.value})}/></div>
            {roles.canDelay && <ui.Checkbox label={g.overdue+" · "+today} checked={f.overdue} onCheckedChange={overdue => update({overdue})}/>}
            <ui.Button variant="ghost" size="sm" onClick={() => update({from:"",to:"",overdue:false})}>{g.clear}</ui.Button>
          </div>
        </ui.Popover>
        <ui.Button variant="ghost" size="sm" onClick={e => setColumn({anchor:e.currentTarget})}>{g.columns} ▾</ui.Button>
        <ui.Popover label={g.columns} anchor={column?.anchor || null} open={!!column} onOpenChange={o => {if (!o) setColumn(null);}}>
          <ColumnMenu {...common} key={column?.key} initial={column?.key} fields={fields} rows={rows} filters={f.filters} setFilter={setFilter}/>
        </ui.Popover>
        {group && <GroupMenu {...common} groups={groups} group={group} rows={scope} filters={f.filters} setFilter={setFilter}
          change={v => {savePrefs({[groupKey]:v}).catch(report);jump(0);}}/>}
        {!timeline && <ColumnPicker {...common} text={text} layout={layout} actions={actions}/>}
        {(filtered || weekly) && <ui.Button variant="ghost" size="sm" style={filtered ? undefined:{visibility:"hidden"}} onClick={resetFilters}>{g.reset}</ui.Button>}
        {(timeline || weekly) && <div className="spg-line spg-push">
          {weekly && roles.created && <ui.Select compact hideLabel label={g.basis} value={basis}
            options={[{value:"end",label:g.basis+" · "+roles.planEnd.title},{value:"created",label:g.basis+" · "+roles.created.title}]}
            onValueChange={v => {setBasis(v);move(0);}}/>}
          <ui.Select compact hideLabel label={g.range} value={String(span)}
            options={(weekly ? [9,13]:[5,7,9,13]).map(w => ({value:String(w),label:w+g.week}))}
            onValueChange={v => {(weekly ? setWeeks:setDuration)(Number(v));move(0);}}/>
          {nav("left",g.prev,() => move(shift-1))}
          <ui.Button variant="ghost" size="sm" onClick={() => move(0)}>{g.today}</ui.Button>
          {nav("right",g.next,() => move(shift+1))}
        </div>}
      </div>
      {columnError && <div role="alert" className="spi-error">{text.failed}</div>}
      {f.from && f.to && f.from>f.to && <span className="spi-error" role="alert">{g.invalid}</span>}
      <div className="spg-line spg-tags">
        {weekly && f.selected && <ui.Button variant="ghost" size="sm" onClick={() => update({selected:null})}>
          {weekLabel(f.selected,g,t)} ×</ui.Button>}
        {activeFilters.flatMap(x => f.filters[x.key].map(v => <ui.Button variant="ghost" key={x.key+":"+v} size="sm" onClick={() => setFilter(x,actionToggle(f.filters[x.key],v))}>
          <span className="spg-clip">{x.title} · {v || t.none}</span> ×</ui.Button>))}
        {f.status.length>1 && f.status.map(v => <ui.Button variant="ghost" key={v} size="sm" onClick={() => changeStatus(actionToggle(f.status,v))}>{label(v)} ×</ui.Button>)}
        {(f.from || f.to) && <ui.Button variant="ghost" size="sm" onClick={() => update({from:"",to:""})}>{f.from} ~ {f.to} ×</ui.Button>}
        {roles.canDelay && f.overdue && <ui.Button variant="ghost" size="sm" onClick={() => update({overdue:false})}>{g.overdue} ×</ui.Button>}
      </div>
      {weekly && <Weekly {...common} roles={roles} basis={basis} base={base} first={first} weeks={weeks} selected={f.selected} count={n}
        choose={selected => update({selected})} today={today}/>}
      <div className="spg-scroll" ref={scroll} tabIndex={-1}>
        {!n ? <ui.EmptyState title={rows.length ? g.none:g.empty} action={filtered ? <ui.Button variant="ghost" onClick={resetFilters}>{g.reset}</ui.Button>:null}/> :
          timeline ? <Timeline {...common} chunk={chunk} rowProps={rowProps} roles={roles} group={group} now={day(today)} first={first}
            weeks={duration} folded={folded} setFolded={setFolded}/> :
          <Ledger {...common} text={text} layout={layout} actions={actions} chunk={chunk} rowProps={rowProps}
            scroll={scroll} sort={headerSort(sort,roles)} reorder={reorder} filterFor={filterFor} openFilter={openFilter} render={(c,r) => ledgerCell(c,r,g)}/>}
      </div>
      <div className="spg-line spg-footer">
        <span>{g.summary(n)}{group && " · "+group.title+" "+new Set(visible.map(r => r.group)).size}</span>
        {snap.diagnostics?.fetchedAt && <small>{t.fetched} · {new Date(snap.diagnostics.fetchedAt).toLocaleTimeString(g===ACTION_TEXT.en ? "en":"ko")}</small>}
        <div className="spg-push spg-line">
          <ui.Select compact hideLabel label={g.sort} value={sort.direction ? ":custom":sort.key==="default" ? roles.defaultSort : sort.key}
            options={sort.direction ? [{value:":custom",label:(sort.direction===1?"↑ ":"↓ ")+(columns.find(c => c.key===sort.key)?.label || g.sort)},...sortOptions]:sortOptions}
            onValueChange={key => {if (key!==":custom") reorder({key});}}/>
          {nav("left",g.prev,() => jump(at-1),!at)}{n ? at+1:0} / {pages}{nav("right",g.next,() => jump(at+1),at+1>=pages)}
        </div>
      </div>
      </>}
    </div>

    {mapping && <Mapping {...common} fields={fields} initial={Object.fromEntries(Object.entries(prefs.roles || {}).filter(([k,v]) =>
      k in ROLE_TYPES && (v===null || fields.some(x => x.key===v && accepts(k,x)))))}
      save={async roles => {await savePrefs({roles,picked:null});listFilters[1](INITIAL);overviewFilters[1](INITIAL);resetFilters();setBasis("end");setUndo({});}} close={() => setMapping(false)}/>}
    {review && <ui.Dialog open title={g.check} onOpenChange={setReview} actions={<ui.Button variant="ghost" onClick={() => setReview(false)}>{t.close}</ui.Button>}>
      <p>{g.today} · {today} · {t.count(warnings.length)}</p>
      {warnings.length ? warnings.map(r => <p className="spg-fact" key={r.key}>#{r.key} {r.action} · {[
        roles.planStart && !r.start && roles.planStart.title,roles.planEnd && !r.end && roles.planEnd.title,
        roles.group && !cell(r.raw,roles.group) && g.noGroup].filter(Boolean).join(" · ")}</p>) : g.noWarnings}
    </ui.Dialog>}
    {(selected || sideList) && <div className="spg-dock" aria-hidden={!current && !sideList} inert={!current && !sideList ? true:undefined}
      onAnimationEnd={e => {if (e.target===e.currentTarget) dock.stop();}}>
      {!dock.overlay && <div className="spg-resize" aria-label={g.width} {...dock.handle}/>}
      <aside className="spg-detail" tabIndex={-1} ref={panel} aria-label={selected ? g.detail : g.list}>
        {!selected ? <SummaryList ctx={{...summaryContext,openItem:(_,r)=>open(r)}} section={sideList} close={()=>open(null)}/> : <>
        <div className="spg-line spg-dhead">
          {sideList && <ui.Button size="sm" variant="ghost" disabled={locked} onClick={()=>openList(sideList)}><Glyph name="left"/>{s.back}</ui.Button>}
          <span className="spg-clip" title={detail.list.title}>{editing ? t.edit:g.detail} · {all && myWork && detail.list.title+" "}#{selected.key}</span>
          <div className="spg-push spg-line">
            <small>{index>=0 ? (index+1)+" / "+navigation.length:g.outside}</small>
            {nav("left",g.previous,() => open(navigation[index-1]),locked || index<=0)}
            {nav("right",g.following,() => open(navigation[index+1]),locked || index<0 || index+1>=navigation.length)}
            {nav("close",t.close,() => open(null),locked)}
          </div>
        </div>
        <div className="spg-title">{selected.action}</div>
        {(detailRoles.hasStatus || !editing) && <div className="spg-line">
          {detailRoles.hasStatus && <Badge r={selected} g={g}/>}
          {selected.delay>0 && <span className="spi-error">{g.delay} {selected.delay}{g.days}</span>}
          {!editing && <ui.Button variant="ghost" size="sm" onClick={() => {
            commentSection.current?.focus({preventScroll:true});
            commentSection.current?.scrollIntoView({block:"start"});
          }}>{commentTitle}</ui.Button>}
        </div>}
        {editing && current ? <IssueEditor key={current.identity+":"+current.raw._etag} endpoint={current.endpoint} {...common} roles={detailRoles} row={current.raw} fields={detailFields} invoke={detailInvoke}
          cache={searchCache} local={local} lock={lock} onDirty={markDirty}
          onCancel={async () => {if (await discardOk()) setEditing(false);}}
          onSaved={(item,message) => {markDirty(false);setEditing(false);saved(current,item,message);}}/> : <>
          <div className="spg-line">
            {stage?.editable && selected.raw._etag && <ui.Button variant="default" disabled={blocked} onClick={() => changeStage(false)}>{stage===detailRoles.actualStart ? g.begin:g.finish}</ui.Button>}
            {detailFields.some(x => x.editable) && <ui.Button variant="ghost" disabled={blocked} onClick={async () => {
              if (await discardOk()) {setProblem("");setCommentCount("");setEditing(true);}
            }}>{t.edit}</ui.Button>}
            {!!last?.length && <ui.Button variant="ghost" disabled={blocked} onClick={() => changeStage(true)}>{g.undo}</ui.Button>}
          </div>
          {problem && <div role="alert" className="spi-error">{problem}</div>}
          {saving && <ui.Status variant="plain" tone="progress" label={saving}/>}
          {!selected.raw._etag && <span className="spi-muted">{t.noEtag}</span>}
          <FieldGroups React={React} g={g} roles={detailRoles} fields={detailFields.filter(x => detailRoles.dated || x!==detailRoles.status)} render={x =>
            <><span className="spi-label">{x.title}</span><span className="spg-fact">{x.type==="DateTime" && !x.dateOnly && selected.raw[x.key]
              ? new Date(selected.raw[x.key]).toLocaleString(g===ACTION_TEXT.en ? "en":"ko") : displayCell(selected.raw,x,g) || "—"}</span></>}/>
          {(selected.listId || detail.list.formBase) && <div className="spg-line">
            {selected.listId && <ui.Button className="spg-open-list" variant="ghost" size="sm" disabled={blocked} onClick={()=>switchList(selected.listId)}>{w.open}</ui.Button>}
            {detail.list.formBase && <a className="spi-link" href={detail.list.formBase+selected.key} target="_blank" rel="noreferrer">{t.openInSp} ↗</a>}
          </div>}
          {!!siblings.length && <div className="spg-related"><strong>{g.other} · {siblings.length}</strong>
            {siblings.slice(0,8).map(r => <ui.Button variant="ghost" key={r.key} disabled={locked} onClick={() => open(r)}>
              <span className="spg-clip">{r.action}</span><small className="spg-push spg-clip">{r.owner}</small></ui.Button>)}
          </div>}
          {current && <Comments key={current.identity} React={React} ui={ui} t={comments} today={today} invoke={detailInvoke}
            endpoint={current.endpoint} id={current.key} section={commentSection} title={commentTitle}
            markDirty={markDirty} onCount={(n,more,posted) => {
              setCommentCount(" "+n+(more ? "+":""));
              checks.markRead(current,n,more,posted);
            }}/>}
        </>}
        </>}
      </aside>
    </div>}
  </div>;
}

function ColumnMenu({ React, ui, fields, t, g, rows, filters, setFilter, initial }) {
  const [key,choose]=React.useState(initial || fields[0]?.key);
  const [q,search]=React.useState("");
  const field=fields.find(f => f.key===key) || fields[0];
  const selected=filters[key] || [];
  const options=[...new Set(rows.flatMap(r => filterValues(r,field)))].sort();
  return <div className="spg-period">
    <ui.Select label={g.columns} value={key} options={fields.map(f => ({value:f.key,label:f.title}))} onValueChange={v => {choose(v);search("");}}/>
    <ui.Input compact aria-label={t.search} placeholder={t.search} value={q} onChange={e => search(e.target.value)}/>
    <ui.Button size="sm" variant="ghost" onClick={() => setFilter(field,[])}>{g.clear}</ui.Button>
    <div className="spg-pop-list">{options.filter(v => v.toLowerCase().includes(q.toLowerCase())).map(v =>
      <ui.Checkbox key={v} checked={selected.includes(v)} label={v || t.none} onCheckedChange={() => setFilter(field,actionToggle(selected,v))}/>)}</div>
  </div>;
}

function GroupMenu({ React, ui, t, groups, group, rows, filters, setFilter, change }) {
  const [anchor,show]=React.useState(null);
  const counts=new Map();
  for (const r of rows) {
    for (const v of filterValues(r,group)) counts.set(v,(counts.get(v)||0)+1);
  }
  return <>
    <ui.Button variant="ghost" size="sm" onClick={e => show(e.currentTarget)}>{t.groupBy} ▾</ui.Button>
    <ui.Popover label={t.groupBy} anchor={anchor} open={!!anchor} onOpenChange={o => {if (!o) show(null);}}>
      <div className="spg-period">
        <ui.Select label={t.groupBy} value={group.key} options={groups.map(f => ({value:f.key,label:f.title}))} onValueChange={change}/>
        <div className="spg-pop-list">{[...counts].sort((a,b) => b[1]-a[1]).map(([v,n]) =>
          <ui.Button variant="ghost" key={v} onClick={() => {setFilter(group,filters[group.key]?.includes(v) ? []:[v]);show(null);}}>
            <span className="spg-clip">{v || t.none}</span><b className="spg-push">{n}</b></ui.Button>)}</div>
      </div>
    </ui.Popover>
  </>;
}

function ListManager({ React, ui, t, first, open, onOpenChange, invoke, registry, onRegistry, onSelect }) {
  const [url, setUrl] = React.useState("");
  const [siteUrl, setSiteUrl] = React.useState("");
  const [urlError, setUrlError] = React.useState("");
  const [busy, setBusy] = React.useState("");
  const [disc, setDisc] = React.useState(null);
  const [filter, setFilter] = React.useState("");
  const [note, setNote] = React.useState("");
  const urlErrorId = React.useId();
  const alive = React.useRef(true);
  const timer = React.useRef(null);
  React.useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, []);

  const follow = React.useCallback(async () => {
    clearTimeout(timer.current);
    try {
      const view = await invoke("discover-state", {});
      if (!alive.current) return;
      setDisc(view);
      if (view.state === "running") timer.current = setTimeout(follow, 1000);
    } catch (err) { if (alive.current) setNote(err.message); }
  }, [invoke]);

  React.useEffect(() => { if (open) follow(); else clearTimeout(timer.current); }, [open]);

  async function find(refresh) {
    setNote("");
    try {
      const view = await invoke("discover-lists", first ? { siteUrl, searchAll: true, refresh } : { refresh });
      if (!alive.current) return;
      setDisc(view);
      if (view.state === "running") timer.current = setTimeout(follow, 1000);
    } catch (err) { if (alive.current) setNote(err.message); }
  }

  async function browseSite(siteUrl) {
    setNote("");
    setFilter("");
    try {
      const view = await invoke("discover-lists", { siteUrl, refresh: true });
      if (alive.current) setSiteUrl(siteUrl);
      if (!alive.current) return;
      setDisc(view);
      if (view.state === "running") timer.current = setTimeout(follow, 1000);
    } catch (err) { if (alive.current) setUrlError(err.message); }
  }

  async function add(payload, key) {
    setBusy(key);
    try {
      const view = await invoke("add-list", payload);
      if (!alive.current) return true;
      onRegistry(view);
      setDisc(d => d && { ...d, lists: d.lists.map(l => (l.id === view.added ? { ...l, added: true } : l)) });
      return true;
    } catch (err) {
      if (key === "url" && err?.code === "site_url") {
        await browseSite(payload.url);
        return true;
      }
      if (alive.current) { if (key === "url") setUrlError(err.message); else setNote(err.message); }
      return false;
    } finally { if (alive.current) setBusy(""); }
  }

  async function remove(id) {
    setBusy("remove:" + id);
    try {
      const view = await invoke("remove-list", { id });
      if (!alive.current) return;
      onRegistry(view);
      setDisc(d => d && { ...d, lists: d.lists.map(l => (l.id === id ? { ...l, added: false } : l)) });
    } catch (err) { if (alive.current) setNote(err.message); }
    finally { if (alive.current) setBusy(""); }
  }

  const q = filter.trim().toLowerCase();
  const found = (disc?.lists || []).filter(l => !q || `${l.title} ${l.site}`.toLowerCase().includes(q));
  const lists = registry?.lists || [];

  const content = <div className={first ? "spi-manager spi-first" : "spi-manager"}>
      {!first && <ui.Section title={t.registered}>
        {lists.length
          ? <ul className="spi-rows">{lists.map(l => <li key={l.id} className="spi-row">
              <div className="spi-row-text"><strong>{l.title}</strong><span className="spi-muted">{l.site}</span></div>
              {l.id === registry.current
                ? <ui.Status variant="tinted" tone="ok" label={t.viewing} hideIndicator />
                : <ui.Button variant="ghost" size="sm" onClick={() => { onSelect(l.id); onOpenChange(false); }}>{t.view}</ui.Button>}
              <ui.Button size="sm" variant="ghost" disabled={busy === "remove:" + l.id} onClick={() => remove(l.id)}>{t.remove}</ui.Button>
            </li>)}</ul>
          : <span className="spi-muted">{t.noRegistered}</span>}
      </ui.Section>}
      <ui.Section title={t.addByUrl} description={first ? t.first : undefined}>
        <div className="spi-inline">
          <ui.Input value={url} placeholder={t.urlHint} aria-label={t.addByUrl}
            aria-invalid={urlError ? true : undefined} aria-describedby={urlError ? urlErrorId : undefined}
            onChange={e => { setUrl(e.target.value); setUrlError(""); }}
            onKeyDown={async e => { if (e.key === "Enter" && url.trim()) { e.preventDefault(); if (await add({ url: url.trim() }, "url")) setUrl(""); } }} />
          <ui.Button variant={first ? "default" : "ghost"} disabled={!url.trim() || busy === "url"} onClick={async () => { if (await add({ url: url.trim() }, "url")) setUrl(""); }}>{t.add}</ui.Button>
        </div>
        <ui.FieldError id={urlErrorId}>{urlError || null}</ui.FieldError>
      </ui.Section>
      <ui.Section title={t.discover} description={first && !siteUrl ? t.needSite : t.discoverHint}>
        <div className="spi-inline">
          <ui.Button variant="ghost" disabled={(first && !siteUrl) || disc?.state === "running"}
            onClick={() => find(Boolean(disc?.lists?.length))}>{first || disc?.source === "site" ? t.searchAll : disc?.lists?.length ? t.findAgain : t.find}</ui.Button>
          {disc?.state === "running" && <ui.Status variant="plain" tone="progress" label={disc.message} />}
          {disc?.state === "failed" && <ui.Status variant="plain" tone="error" label={disc.message} />}
          {disc?.state === "succeeded" && <span className="spi-muted">{disc.source === "site" ? disc.message : t.foundCount(disc.lists.length)}</span>}
          {disc?.lists?.length > 0 && <ui.Input compact value={filter} placeholder={t.filterHint} aria-label={t.filterHint} onChange={e => setFilter(e.target.value)} />}
        </div>
        {note && <span className="spi-error">{note}</span>}
        {found.length > 0 && <ul className="spi-rows spi-found">{found.map(l => <li key={l.id} className="spi-row">
          <div className="spi-row-text"><strong>{l.title}</strong>
            <span className="spi-muted">{l.site}{l.modified ? ` · ${localDate(l.modified)}` : ""}</span></div>
          {l.added
            ? <span className="spi-muted">{t.added}</span>
            : <ui.Button variant="ghost" size="sm" disabled={busy === l.id} onClick={() => add({ url: l.itemsUrl, title: l.title, site: l.site, pageUrl: l.pageUrl }, l.id)}>{t.add}</ui.Button>}
        </li>)}</ul>}
        {disc?.state === "succeeded" && q && !found.length && <span className="spi-muted">{t.noMatch}</span>}
      </ui.Section>
    </div>;
  if (first) return content;
  return <ui.Dialog open={open} onOpenChange={onOpenChange} title={t.manage} description={t.manageHint} size="wide"
    actions={<ui.Button variant="ghost" onClick={() => onOpenChange(false)}>{t.close}</ui.Button>}>
    {content}
  </ui.Dialog>;
}

export default function Screen({ React, ui, invoke, storage, language, confirm, setUnsaved }) {
  const t = TEXT[language] || TEXT.en;
  const [mapping, setMapping] = React.useState(false);
  const [session] = React.useState(() => crypto.randomUUID());
  const [workScope,setWorkScope] = React.useState(null);
  React.useEffect(() => {
    storage.get("workScope").then(value => setWorkScope(value==="here" ? "here":"all"),()=>setWorkScope("all"));
  },[]);
  const cache = React.useRef(new Map());
  const [baselines] = React.useState(() => new Map());
  const writes = React.useRef(Promise.resolve());
  const g = ACTION_TEXT[language] || ACTION_TEXT.en;
  const [anchor,setAnchor] = React.useState(null);
  const [review,setReview] = React.useState(false);
  const [diagnosing,setDiagnosing] = React.useState(false);
  const [locked,lock] = React.useState(false);
  const [reset,setReset] = React.useState(0);
  const dirty = React.useRef(false);
  const markDirty = React.useCallback((value, kind = "edit") => {
    if (!!dirty.current === value) return;
    dirty.current = value && kind;
    setUnsaved?.(value);
  }, [setUnsaved]);
  const discardOk = async (clear = true) => {
    if (locked) return false;
    if (!dirty.current) return true;
    try {
      const ok = await confirm({ title: t.discardTitle, message: t.discardMessage, confirmLabel: t.discard });
      if (ok && clear) markDirty(false);
      return ok;
    } catch { return false; }
  };
  const [managing, setManaging] = React.useState(false);
  const [config, setConfig] = React.useState(null);
  const [loaded, setSnap] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [probe, setProbe] = React.useState(null);
  const [busy, setBusy] = React.useState("");
  const [notes, setNotes] = React.useState([]);
  const seq = React.useRef(0);
  const alive = React.useRef(true);
  const timer = React.useRef(null);

  const report = React.useCallback((kind, err) => {
    setNotes([{ id: `${kind}:${++seq.current}`, severity: "error", message: String(err?.message || err) }]);
  }, []);

  const poll = React.useCallback(async (op = "items") => {
    clearTimeout(timer.current);
    try {
      const result = await invoke("screen-list",{session,refresh:op==="refresh"});
      if (!alive.current) return;
      setSnap(result);
      setError(result.state === "failed" ? { code: result.code || "load_failed", message: result.message } : null);
      if (result.state === "running") timer.current = setTimeout(() => poll("items"), 900);
      else loadConfig();
    } catch (err) {
      if (!alive.current) return;
      setError({ code: err?.code || "error", message: String(err?.message || err) });
    }
  }, [invoke]);

  const loadConfig = React.useCallback(async () => {
    try {
      const value = await invoke("config", {});
      if (alive.current) setConfig(value);
      return value;
    } catch (err) {
      report("config", err);
      return null;
    }
  }, [invoke, report]);

  React.useEffect(() => {
    alive.current = true;
    loadConfig().then(value => {
      if (!value || (!value.registry?.current && !value.hasSettingsUrl)) return;
      const missing = value.authMode === "cookie" ? !value.hasCookie
        : value.authMode === "token" ? !value.hasToken
          : value.authMode === "oauth" ? !value.oauth?.signedIn : false;
      if (missing) setError({ code: "auth_required", message: t.missing[value.authMode] });
      else poll("items");
    });
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, []);

  async function refresh() {
    if (dirty.current !== "comment") {
      if (!(await discardOk())) return;
      setReset(n=>n+1);
    }
    await poll("refresh");
  }

  async function runProbe() {
    setBusy("probe"); setDiagnosing(true); setProbe(null);
    try {
      const value = await invoke("probe", {});
      if (alive.current) setProbe(value);
    } catch (err) { report("probe", err); }
    finally { if (alive.current) setBusy(""); }
  }

  async function signin() {
    setBusy("signin");
    try {
      let state = await invoke("signin", {});
      while (alive.current && state.state === "running") {
        await new Promise(r => setTimeout(r, 1500));
        state = await invoke("oauth-state", {});
      }
      await loadConfig();
      if (state.state === "failed") report("signin", state.message);
      else if (state.signedIn) await poll("refresh");
    } catch (err) { report("signin", err); }
    finally { if (alive.current) setBusy(""); }
  }

  async function signout() {
    try { await invoke("signout", {}); setSnap(null); cache.current.forEach(entries => entries.clear()); await loadConfig(); } catch (err) { report("signout", err); }
  }

  async function browserSignin() {
    setBusy("signin");
    clearTimeout(timer.current);
    try {
      let state = await invoke("browser-login", {});
      while (alive.current && state.state === "running") {
        await new Promise(r => setTimeout(r, 1500));
        state = await invoke("browser-state", {});
      }
      await loadConfig();
      if (state.signedIn) await poll("refresh");
      else if (state.state === "failed") setError({ code: "login_required", message: state.message });
    } catch (err) { report("signin", err); }
    finally { if (alive.current) setBusy(""); }
  }

  async function browserSignout() {
    try {
      await invoke("browser-signout", {});
      cache.current.forEach(entries => entries.clear());
      setSnap(null);

      setError({ code: "login_required", message: t.signedOut });
      await loadConfig();
    } catch (err) { report("signout", err); }
  }

  const registry = config?.registry;
  const first = config && !registry?.current && !config.hasSettingsUrl;
  const setRegistry = view => setConfig(c => ({ ...(c || {}), registry: { current: view.current, lists: view.lists } }));

  async function switchList(id) {
    if (!id || id === registry?.current) return;
    if (!(await discardOk(false))) return;
    clearTimeout(timer.current);
    try {
      setRegistry(await invoke("select-list", { id }));
      markDirty(false);
      setSnap(null);
      setError(null);
      setProbe(null);

      await poll("items");
    } catch (err) { report("select", err); }
  }

  // One inaccessible home list must not hide reachable registrations.
  const canCombine = registry?.lists.length>1;
  const home = registry?.lists.find(l => l.id===registry.current);
  const snap = React.useMemo(() => loaded?.state==="failed" && canCombine && !loaded.fields
    ? {...loaded,fields:[],items:[],list:{endpoint:home.itemsUrl,title:home.title},diagnostics:{}}
    : loaded,[loaded,canCombine,home]);
  const fields = snap?.fields || [];
  const rows = snap?.items || [];
  const mode = config?.authMode || "browser";
  const authProblem = error && /^(auth_|login_|no_permission)/.test(error.code || "");
  const running = snap?.state === "running";
  const status = running ? { tone: "progress", label: snap?.message || t.loading }
    : busy === "signin" ? { tone: "progress", label: t.signing }
      : authProblem ? { tone: "warning", label: t.auth }
        : error ? { tone: "error", label: t.failed }
          : snap?.state === "succeeded" ? { tone: "ok", label: t.ready } : { tone: "neutral", label: t.idle };
  const diag = snap?.diagnostics;
  const steps = mode === "browser" ? t.browserSteps : mode === "cookie" ? t.cookieSteps : mode === "token" ? t.tokenSteps : t.oauthSteps;

  const signedIn = mode === "oauth" ? config?.oauth?.signedIn : config?.browser?.signedIn;
  const canLogin = mode === "oauth" || mode === "browser";
  const showLogin = canLogin && (authProblem || (mode === "oauth" && config && !signedIn));
  const waiting = locked || running || busy === "signin";
  async function leaveFor(action) {
    setAnchor(null);
    if (!(await discardOk())) return;
    setReset(n => n+1);
    await action();
  }
  const login = <ui.Button variant={showLogin && !rows.length ? "default" : "ghost"} disabled={waiting}
    onClick={() => leaveFor(mode === "browser" ? browserSignin : signin)}>{mode === "browser" ? t.browserSignin : t.signin}</ui.Button>;
  const diagnose = <ui.Button variant="ghost" disabled={busy === "probe"} onClick={() => {setAnchor(null);runProbe();}}>{t.probe}</ui.Button>;
  const actions = <>
    {!!registry?.lists?.length && <ui.Select label={t.list} hideLabel compact value={registry.current || ""}
      onValueChange={switchList} disabled={waiting}
      options={registry.lists.map(l => ({ value:l.id, label:l.title }))} placeholder={t.list}/>}
    {showLogin && login}
    {error && diagnose}
    <ui.Button variant="ghost" onClick={refresh} disabled={waiting}><Glyph name="refresh"/>{t.refresh}</ui.Button>
    <ui.Button variant="ghost" aria-label={g.more} title={g.more} aria-expanded={!!anchor} onClick={e => setAnchor(e.currentTarget)}><Glyph name="more"/></ui.Button>
    <ui.Popover label={g.more} anchor={anchor} open={!!anchor} onOpenChange={o => {if (!o) setAnchor(null);}}>
      <div className="spi-more">
        {canLogin && !signedIn && !showLogin && login}
        {canLogin && signedIn && <ui.Button variant="ghost" disabled={waiting} onClick={() => leaveFor(mode==="browser" ? browserSignout : signout)}>{t.signout}</ui.Button>}
        {!error && diagnose}
        <ui.Button variant="ghost" disabled={waiting} onClick={() => leaveFor(() => setManaging(true))}>{t.manage}</ui.Button>
        {snap?.fields && <ui.Button variant="ghost" disabled={waiting} onClick={() => {setAnchor(null);setMapping(true);}}>{g.mapping}</ui.Button>}
        {snap?.fields && <ui.Button variant="ghost" onClick={() => {setAnchor(null);setReview(true);}}>{g.check}</ui.Button>}
        {diag && <ui.Button variant="ghost" onClick={() => {setAnchor(null);setDiagnosing(true);}}>{g.info}</ui.Button>}
      </div>
    </ui.Popover>
  </>;
  const details = snap?.state==="failed" ? snap.list?.title : snap?.list?.title ? `${snap.list.title} · ${t.count(rows.length)}` : undefined;
  const keepDetail = rows.length || (snap?.fields && (dirty.current === "comment" || canCombine));

  function body() {
    if (!keepDetail && running) return <ui.Progress label={snap?.message || t.loading} />;
    if (!rows.length && busy === "signin") return <ui.Progress label={t.browserWaiting} />;
    if (!keepDetail && error) {
      return <ui.InPlaceStatus tone={authProblem ? "info" : "error"}>
        <div>
          <div>{error.message}</div>
          {authProblem && <ol className="spi-steps">{steps.map(s => <li key={s}>{s}</li>)}</ol>}
          {config && mode !== "browser" && <div className="spi-muted">{t.modes[mode]} · {t.secretState(config.hasCookie, config.hasToken)}</div>}
        </div>
      </ui.InPlaceStatus>;
    }
    if (!snap?.fields) return <ui.EmptyState title={t.noData} />;
    return <ListView key={snap.list.endpoint} React={React} ui={ui} t={t} snap={snap} invoke={invoke}
        registry={registry} switchList={switchList} session={session} workScope={workScope} setWorkScope={setWorkScope} baselines={baselines}
        mapping={mapping} setMapping={setMapping} caches={cache.current} writes={writes}
        storage={storage} g={g} review={review} setReview={setReview} lock={lock} locked={locked} reset={reset} muted={waiting}
        markDirty={markDirty} discardOk={discardOk}
        onSaved={(item, message, reload) => {
          setNotes(!message ? [] : [{ id: `saved:${++seq.current}`, severity: "info", message }]);
          if (item) setSnap(s => s?.list?.endpoint===snap.list.endpoint ? { ...s, items: s.items.map(r => (r._id === item._id ? item : r)) } : s);
          else if (reload) refresh();
        }} />;
  }

  return <ui.ScreenLayout title="SharePoint" fillHeight={!!snap?.fields} details={details} description={first ? undefined : t.description}
    status={<ui.Status tone={status.tone} label={status.label} />} actions={first ? undefined : actions}>
    <style>{STYLE}</style>
    <ui.Notifications items={notes} />
    <div className={snap?.fields ? "spi-root spi-fill" : "spi-root"}>
    <ListManager key={first ? "first" : "manage"} first={first} React={React} ui={ui} t={t} open={managing} onOpenChange={setManaging} invoke={invoke}
      registry={registry} onRegistry={view => {
        setRegistry(view);
        if (view.current !== registry?.current) {
          setSnap(null); setProbe(null); setError(null);
          clearTimeout(timer.current);
          if (view.current || config.hasSettingsUrl) poll("items");
          else { setManaging(false); setNotes([]); }
        }
      }} onSelect={switchList} />
      {error && !!keepDetail && <div role="alert" className="spi-error">{error.message}</div>}
      {diag?.truncated && <div className="spi-error">{t.truncated}</div>}
      {!first && body()}
      {diagnosing && <ui.Dialog open title={t.probe} onOpenChange={setDiagnosing} actions={<ui.Button variant="ghost" onClick={() => setDiagnosing(false)}>{t.close}</ui.Button>}>
        {busy==="probe" && <ui.Progress label={t.probe}/>}
        <ui.Section title={g.info}>
        {probe && <ui.Row label={t.probeResult} kind="fact">
          <ui.Status variant="tinted" tone={probe.ok ? "ok" : "warning"} label={probe.message} />
        </ui.Row>}
        <ui.Row label={t.endpoint} kind="fact"><code>{snap?.list?.endpoint || probe?.endpoint || config?.endpoint || "-"}</code></ui.Row>
        <ui.Row label={t.authMode} kind="fact">{t.modes[mode]}{config && (mode === "cookie" || mode === "token") ? ` · ${t.secretState(config.hasCookie, config.hasToken)}` : ""}{mode === "browser" && config?.browser?.signedInAt ? ` · ${t.signedInAt(new Date(config.browser.signedInAt).toLocaleTimeString())}` : ""}{config?.oauth?.account ? ` · ${config.oauth.account}` : ""}</ui.Row>
        <ui.Row label={t.http} kind="fact">{diag?.httpStatus ?? probe?.httpStatus ?? "-"}</ui.Row>
        {diag && <ui.Row label={t.requests} kind="fact">{diag.requests} · {diag.pages}</ui.Row>}
        {(diag || probe) && <ui.Row label={t.timing} kind="fact">{diag ? `${diag.serverMs} ms / ${diag.elapsedMs} ms` : `${probe.elapsedMs} ms`}</ui.Row>}
        {(diag || probe?.fieldCount != null) && <ui.Row label={t.fields} kind="fact">{fields.length || probe?.fieldCount}</ui.Row>}
        {diag && <ui.Row label={t.fetched} kind="fact">{new Date(diag.fetchedAt).toLocaleString()}</ui.Row>}
        {diag?.truncated && <ui.Row label="!" kind="fact">{t.truncated}</ui.Row>}
        {(diag?.warnings || []).map(w => <ui.Row key={w} label="!" kind="fact">{w}</ui.Row>)}
      </ui.Section></ui.Dialog>}
    </div>
  </ui.ScreenLayout>;
}
