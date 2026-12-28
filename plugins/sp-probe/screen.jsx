import { sameTenant } from "./tenant.mjs";

const STATES = { ok: ["ok", "가능"], denied: ["warning", "권한 없음"], missing: ["warning", "없음"], login: ["warning", "로그인 필요"],
  failed: ["error", "실패"], skipped: ["neutral", "건너뜀"], running: ["progress", "확인 중"], waiting: ["neutral", "확인 전"] };
const cell = value => String(value ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ");

/** 이름, 파일명, 주소는 빼고 되는지와 응답 번호만 옮긴다. */
export function report(results) {
  const rows = results.filter(result => result.state !== "waiting");
  return ["| 구분 | 항목 | 결과 | HTTP | 시간(ms) | 오류 코드 |", "| --- | --- | --- | --- | --- | --- |",
    ...rows.map(r => `| ${r.group} | ${cell(r.title)}${r.unlisted ? " *" : ""} | ${STATES[r.state][1]} | ${r.http ?? ""} | ${r.ms ?? ""} | ${cell(r.code)} |`),
    "", "* 공식 문서에서 주소를 확인하지 못한 항목"].join("\n");
}

export default function Screen({ React, ui, invoke, confirm }) {
  const { useEffect, useId, useRef, useState } = React;
  const [view, setView] = useState(null);
  const [selected, setSelected] = useState(null);
  const [call, setCall] = useState(null);
  const [base, setBase] = useState("my");
  const [place, setPlace] = useState(null);
  const [url, setUrl] = useState("_api/web/lists");
  const [form, setForm] = useState(null);
  const [choices, setChoices] = useState(null);
  const [formError, setFormError] = useState("");
  const [callError, setCallError] = useState("");
  const [text, setText] = useState(null);
  const [notes, setNotes] = useState([]);
  const formErrorId = useId(), callErrorId = useId();
  const alive = useRef(true), sequence = useRef(0);
  const fail = error => { if (alive.current && error?.name !== "AbortError") setNotes([{ id: `sp-probe:${++sequence.current}`, severity: "error", message: String(error?.message ?? error) }]); };
  const show = next => { if (alive.current) setView(next); return next; };

  useEffect(() => {
    alive.current = true;
    invoke("results", {}).then(show).catch(fail);
    return () => { alive.current = false; };
  }, []);
  const working = !!(view?.run.running || view?.signing.running);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => invoke("results", {}).then(show).catch(fail), 800);
    return () => clearInterval(timer);
  }, [working]);

  const act = async (operation, input = {}) => { try { return show(await invoke(operation, input)); } catch (error) { fail(error); } };
  async function editTarget() {
    setFormError("");
    setChoices(null);
    setForm({ myUrl: view.target?.myUrl ?? "", siteUrl: view.target?.siteUrl ?? "" });
    try { setChoices(await invoke("accounts", {})); }
    catch { setChoices({ my: [], sites: [] }); }
  }
  async function saveTarget(event) {
    event?.preventDefault();
    try { show(await invoke("configure", form)); if (!form.siteUrl.trim()) setBase("my"); setForm(null); }
    catch (error) { setFormError(error.message); }
  }
  async function write() {
    if (view.target.site) return setPlace("my");
    try {
      if (await confirm({ title: "쓰기도 확인할까요?", message: "내 OneDrive에 ‘litzio-sp-probe-…’ 폴더와 목록을 잠시 만들고, 끝나면 휴지통으로 보냅니다. 기존 파일은 건드리지 않습니다.", confirmLabel: "만들고 확인" })) await act("run-write");
    } catch (error) { fail(error); }
  }
  function startWrite() {
    setPlace(null);
    if (place === "site") return act("run-site-write", { site: view.target.site });
    return act("run-write");
  }
  async function send(event) {
    event.preventDefault();
    setCallError("");
    try {
      const { id } = await invoke("call", { url, base });
      setSelected(null);
      let answer;
      do {
        answer = await invoke("call-status", { id });
        if (!alive.current) return;
        setCall(answer);
        if (answer.state === "running") await new Promise(done => setTimeout(done, 400));
      } while (alive.current && answer.state === "running");
    } catch (error) { if (alive.current) setCallError(error.message); }
  }
  function open(id) {
    setSelected(id);
    const result = view.results.find(item => item.id === id);
    if (result?.url && result.method === "GET") { setUrl(result.url); setCallError(""); }
  }

  const sites = form && choices?.sites.filter(site => {
    try { return sameTenant(form.myUrl, site); } catch { return false; }
  });
  function picker(label, key, urls) {
    if (!urls?.length) return null;
    return <ui.Select label={label} value={urls.includes(form[key]) ? form[key] : "manual"}
      options={[{ value: "manual", label: "직접 입력" }, ...urls.map(value => ({ value, label: value }))]}
      onValueChange={value => {
        const next = value === "manual" ? "" : value;
        setForm(old => {
          if (key === "myUrl" && next && old.siteUrl) {
            try { if (!sameTenant(next, old.siteUrl)) return { myUrl: next, siteUrl: "" }; } catch {}
          }
          return { ...old, [key]: next };
        });
        setFormError("");
      }} />;
  }
  const fields = form && <form className="sp-probe-form" onSubmit={saveTarget}>
    {!choices && <ui.InPlaceStatus>주소를 찾는 중</ui.InPlaceStatus>}
    {picker("이 PC의 업무용 OneDrive", "myUrl", choices?.my)}
    <label>내 OneDrive 주소
      <ui.Input value={form.myUrl} autoFocus placeholder="https://회사-my.sharepoint.com/personal/계정/…" aria-invalid={formError ? true : undefined} aria-describedby={formError ? formErrorId : undefined}
        onChange={event => { const { value } = event.target; setForm(old => ({ ...old, myUrl: value })); setFormError(""); }} /></label>
    {picker("같은 조직의 팀 사이트", "siteUrl", sites)}
    <label>팀 사이트 주소 (선택)
      <ui.Input value={form.siteUrl} placeholder="https://회사.sharepoint.com/sites/사이트/…"
        onChange={event => { const { value } = event.target; setForm(old => ({ ...old, siteUrl: value })); setFormError(""); }} /></label>
    <span className="sp-probe-muted">브라우저에서 열어 둔 주소를 그대로 붙여 넣으면 됩니다. Teams 채널은 파일 탭의 ‘SharePoint에서 열기’로 나온 주소를 쓰세요.</span>
    <ui.FieldError id={formErrorId}>{formError}</ui.FieldError>
    <button type="submit" hidden />
  </form>;
  const dialogs = <>
    <ui.Notifications items={notes} />
    {place && <ui.Dialog open size="wide" title="어디에서 쓰기를 확인할까요?" onOpenChange={value => { if (!value) setPlace(null); }}
      actions={<><ui.Button onClick={() => setPlace(null)}>취소</ui.Button><ui.Button variant="default" onClick={startWrite}>만들고 확인</ui.Button></>}>
      <div className="sp-probe-form">
        <ui.Select label="쓰기 장소" value={place} onValueChange={setPlace} options={[{ value: "my", label: "내 OneDrive" }, { value: "site", label: "팀 사이트" }]} />
        <span className="sp-probe-url">{decodeURI(view.target[place])}</span>
        <span>‘litzio-sp-probe-…’ 폴더와 목록을 잠시 만들고, 확인이 끝나면 휴지통으로 보냅니다. 기존 파일은 건드리지 않습니다.</span>
        {place === "site" && <ui.InPlaceStatus tone="warning">확인하는 동안 다른 사람에게도 보이며, 이 사이트의 알림이나 자동화가 동작할 수 있습니다.</ui.InPlaceStatus>}
      </div>
    </ui.Dialog>}
    {form && <ui.Dialog open size="wide" title="확인할 주소" onOpenChange={value => { if (!value) setForm(null); }}
      actions={<><ui.Button onClick={() => setForm(null)}>취소</ui.Button><ui.Button variant="default" onClick={saveTarget}>저장</ui.Button></>}>{fields}</ui.Dialog>}
    {text !== null && <ui.Dialog open size="wide" title="결과 요약" description="이름, 파일명, 주소는 들어 있지 않습니다." onOpenChange={value => { if (!value) setText(null); }}
      actions={<ui.Button variant="default" onClick={() => navigator.clipboard.writeText(text).then(() => setText(null), () => fail(new Error("클립보드에 복사하지 못했습니다. 글을 골라 직접 복사하세요.")))}>복사</ui.Button>}>
      <ui.Textarea className="sp-probe-report" aria-label="결과 요약" rows={18} readOnly value={text} /></ui.Dialog>}
  </>;

  if (!view) return <ui.ScreenLayout><ui.InPlaceStatus>불러오는 중</ui.InPlaceStatus>{dialogs}</ui.ScreenLayout>;
  if (!view.target) return <ui.ScreenLayout><style>{STYLE}</style>
    <ui.EmptyState title="확인할 OneDrive 주소를 정하세요"
      description={view.multiple ? "업무용 OneDrive가 여러 개입니다. 사용할 주소를 고르세요." : "업무용 OneDrive를 찾지 못했습니다. 브라우저에서 주소를 복사해 넣으세요."}
      action={<ui.Button variant="default" onClick={editTarget}>주소 넣기</ui.Button>} />{dialogs}</ui.ScreenLayout>;

  const { results, run, signing } = view;
  const done = results.filter(result => !["waiting", "running"].includes(result.state));
  const count = state => done.filter(result => result.state === state).length;
  const status = signing.running ? ["progress", "로그인 중"] : run.running ? ["progress", run.kind === "write" ? `${run.place} 쓰기 확인 중` : "읽기 확인 중"]
    : count("login") ? ["warning", "로그인 필요"] : done.length ? ["ok", `가능 ${count("ok")} · 막힘 ${count("denied") + count("missing") + count("failed")}`] : ["neutral", "확인 전"];
  const groups = [...new Set(results.map(result => result.group))];
  const current = results.find(result => result.id === selected);
  const shown = current ? { ...current, body: current.sample } : call && { ...call, title: "직접 호출", method: "GET", summary: call.message, state: { running: "running", succeeded: "ok" }[call.state] ?? "failed" };

  return <ui.ScreenLayout fillHeight details={view.target.site ? "OneDrive · 팀 사이트" : "OneDrive"}
    status={<ui.Status tone={status[0]} label={status[1]} />}
    actions={<>
      <ui.Button size="sm" disabled={run.running} onClick={editTarget}>주소</ui.Button>
      <ui.Button size="sm" disabled={working} onClick={() => act("login")}>로그인 창 열기</ui.Button>
      <ui.Button size="sm" disabled={!done.length || run.running} onClick={() => setText(report(results))}>결과 요약</ui.Button>
      <ui.Button size="sm" disabled={working} onClick={write}>쓰기 확인</ui.Button>
      <ui.Button size="sm" variant="default" disabled={working} onClick={() => act("run")}>읽기 확인</ui.Button>
    </>}>
    <style>{STYLE}</style>
    {signing.message && <ui.InPlaceStatus tone={signing.running ? "info" : "error"}>{signing.message}</ui.InPlaceStatus>}
    {view.leftovers.map(([location, names]) => <ui.InPlaceStatus key={location} tone="error">{location}에 임시 자료가 남아 있을 수 있습니다. 직접 확인하세요. {names.map(name => name.startsWith("/") ? `폴더 ${name}` : `목록 ${name}`).join(" · ")}</ui.InPlaceStatus>)}
    <div className="sp-probe">
      <div className="sp-probe-list">
        {groups.map(group => <details key={group} open className="sp-probe-group">
          <summary>{group}</summary>
          <ul>{results.filter(result => result.group === group).map(result => <li key={result.id}>
            <ui.Button variant="ghost" className="sp-probe-row" aria-current={result.id === selected ? "true" : undefined} onClick={() => open(result.id)}>
              <span className="sp-probe-state"><ui.Status variant="plain" tone={STATES[result.state][0]} label={STATES[result.state][1]} /></span>
              <span className="sp-probe-name">{result.title}</span>
              <span className="sp-probe-summary" title={result.summary || undefined}>{result.summary}</span>
              <span className="sp-probe-http">{result.http ? `HTTP ${result.http}` : ""}</span>
            </ui.Button></li>)}</ul>
        </details>)}
      </div>
      <div className="sp-probe-detail">
        <form className="sp-probe-call" onSubmit={send}>
          <span className="sp-probe-verb">GET</span>
          {view.target.site && <ui.Select compact hideLabel label="기준 사이트" value={base} onValueChange={setBase} options={[{ value: "my", label: "OneDrive" }, { value: "site", label: "팀 사이트" }]} />}
          <ui.Input compact value={url} aria-label="호출할 주소" aria-invalid={callError ? true : undefined} aria-describedby={callError ? callErrorId : undefined} onChange={event => { setUrl(event.target.value); setCallError(""); }} />
          <ui.Button size="sm" type="submit" disabled={call?.state === "running"}>호출</ui.Button>
          <ui.FieldError id={callErrorId}>{callError}</ui.FieldError>
        </form>
        {!shown ? <p className="sp-probe-muted">항목을 누르면 보낸 주소와 응답이 나옵니다. 주소를 고쳐 바로 호출할 수도 있습니다.</p> : <>
          <div className="sp-probe-head"><strong>{shown.title}</strong><ui.Status variant="tinted" tone={STATES[shown.state][0]} label={STATES[shown.state][1]} />
            <span className="sp-probe-muted">{[shown.http && `HTTP ${shown.http}`, shown.ms != null && `${shown.ms}ms`].filter(Boolean).join(" · ")}</span></div>
          {shown.summary && <p>{shown.summary}</p>}
          {shown.unlisted && ["missing", "failed"].includes(shown.state) && <p className="sp-probe-muted">공식 문서에서 주소를 확인하지 못한 항목입니다. 기능이 막힌 것이 아니라 주소가 다를 수 있습니다.</p>}
          {shown.url && <code className="sp-probe-url">{shown.method} {shown.url}</code>}
          {shown.code && <code className="sp-probe-url">{shown.code}</code>}
          {shown.body && <pre className="sp-probe-body" tabIndex={0} aria-label="응답 내용">{shown.body}</pre>}
        </>}
      </div>
    </div>
    {dialogs}
  </ui.ScreenLayout>;
}

const STYLE = `
.sp-probe { flex:1; min-height:0; display:grid; grid-template-columns:minmax(0,1.15fr) minmax(0,1fr); gap:var(--space-4); }
.sp-probe-list { overflow:auto; min-height:0; min-width:0; container-type:inline-size; }
.sp-probe-group + .sp-probe-group { margin-top:var(--space-4); }
.sp-probe-group > summary { cursor:pointer; padding:var(--space-2); color:var(--id-color-text-muted); font-size:var(--font-size-sm); }
.sp-probe-group ul { list-style:none; margin:0; padding:0; }
.sp-probe-group li { border-top:var(--border-width) solid var(--id-color-border-subtle); }
/* 칸 폭을 내용과 무관하게 정해 긴 결과가 이름을 밀어내지 못하게 한다. 전체 내용은 오른쪽에 나온다. */
.sp-probe .sp-probe-row { display:grid; grid-template-columns:7rem minmax(0,2fr) minmax(0,3fr) 5rem; column-gap:var(--space-3); align-items:baseline; justify-content:normal; width:100%; height:auto; padding:var(--space-2); border-radius:0; text-align:left; white-space:normal; font-weight:inherit; }
.sp-probe .sp-probe-row[aria-current="true"] { background:var(--id-color-surface-selected); }
.sp-probe-name { overflow-wrap:break-word; word-break:keep-all; font-weight:600; }
.sp-probe-summary { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.sp-probe-summary, .sp-probe-http { color:var(--id-color-text-muted); font-size:var(--font-size-sm); }
.sp-probe-http { text-align:right; white-space:nowrap; }
@container (width < 34rem) { .sp-probe .sp-probe-row { grid-template-columns:7rem minmax(0,1fr) 5rem; } .sp-probe-summary { grid-row:2; grid-column:2 / -1; } }
.sp-probe-detail { display:flex; flex-direction:column; gap:var(--space-2); min-height:0; min-width:0; border-left:var(--border-width) solid var(--id-color-border-subtle); padding-left:var(--space-4); }
.sp-probe-detail p { margin:0; overflow-wrap:anywhere; }
.sp-probe-call { display:flex; align-items:center; gap:var(--space-2); }
.sp-probe-call input { flex:1; min-width:0; }
.sp-probe-verb, .sp-probe-muted { color:var(--id-color-text-muted); font-size:var(--font-size-sm); }
.sp-probe-head { display:flex; align-items:center; flex-wrap:wrap; gap:var(--space-2); }
.sp-probe-url { overflow-wrap:anywhere; font-size:var(--font-size-sm); }
.sp-probe-body { flex:1; min-height:0; overflow:auto; margin:0; padding:var(--space-3); background:var(--id-color-surface-muted); border-radius:var(--id-radius-md); font-size:var(--font-size-sm); white-space:pre-wrap; overflow-wrap:anywhere; }
.sp-probe-form { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--space-3); }
.sp-probe-form label { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--space-1); }
.sp-probe-report { width:100%; font-family:monospace; }
@media (max-width:820px) { .sp-probe { grid-template-columns:minmax(0,1fr); overflow:auto; } .sp-probe-list { overflow:visible; } .sp-probe-detail { border-left:0; padding-left:0; } }
`;
