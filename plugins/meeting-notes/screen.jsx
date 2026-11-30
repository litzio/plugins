const languages = [
  {value: "auto", label: "자동"}, {value: "ko", label: "한국어"}, {value: "en", label: "영어"},
];
const statuses = {
  not_found: {tone: "neutral", label: "대기 중"},
  setup: {tone: "progress", label: "준비 중"},
  transcribe: {tone: "progress", label: "전사 중"},
  succeeded: {tone: "ok", label: "완료"},
  failed: {tone: "error", label: "실패"},
  cancelled: {tone: "neutral", label: "취소됨"},
};
const fileName = (path) => path?.split(/[\\/]/).at(-1);
const spacing = {display: "grid", gap: "var(--space-4)"};
const muted = {color: "var(--id-color-text-muted)", margin: 0};
const dateFormat = new Intl.DateTimeFormat("ko-KR", {dateStyle: "medium", timeStyle: "short"});

export default function Screen({React, ui, invoke, pickPath, openDocument}) {
  const {useEffect, useRef, useState} = React;
  const [job, setJob] = useState(null);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState(null);
  const [folder, setFolder] = useState(null);
  const [language, setLanguage] = useState("auto");
  const [history, setHistory] = useState(false);
  const [error, setError] = useState(null);
  const [unreachable, setUnreachable] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const request = useRef(0);

  useEffect(() => {
    let alive = true;
    let timer;
    async function refresh() {
      const sequence = request.current;
      try {
        const reply = await invoke("current", {});
        if (!alive || sequence !== request.current) return;

        setJob(reply);
        setUnreachable(false);
      } catch {
        if (alive && sequence === request.current) setUnreachable(true);
      } finally {
        if (alive) timer = setTimeout(refresh, 800);
      }
    }
    refresh();
    return () => {alive = false; clearTimeout(timer);};
  }, [invoke]);

  async function perform(action, failure) {
    if (waiting) return;
    setWaiting(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      if (reason?.name !== "AbortError") setError(failure);
    } finally {
      setWaiting(false);
    }
  }

  function chooseFile() {
    return perform(async () => {
      const picked = await pickPath({kind: "file", extensions: [".mp3", ".m4a", ".wav"]});
      if (picked) {
        setSelected(picked.path);
        setEditing(true);
      }
    }, "탐색기에서 녹음 파일이 있는 폴더를 먼저 여세요.");
  }

  function chooseFolder() {
    return perform(async () => {
      const picked = await pickPath({kind: "folder"});
      if (picked) setFolder(picked.path);
    }, "탐색기에서 준비 파일이 있는 폴더를 먼저 여세요.");
  }

  function start() {
    return perform(async () => {
      const input = {path: selected, language};
      if (folder && !job?.ready) input.sourceFolder = folder;
      request.current++;
      const reply = await invoke("start", input);
      request.current++;

      setJob(reply);
      setEditing(false);
    }, "전사를 시작할 수 없습니다.");
  }

  function cancel() {
    return perform(async () => {
      request.current++;
      const reply = await invoke("cancel", {id: job.id});
      request.current++;

      setJob(reply);
    }, "취소 상태를 확인할 수 없습니다.");
  }

  function openResult(path) {
    return perform(async () => {
      const reply = await openDocument({path});
      if (reply.status !== "opened") throw new Error();
    }, "회의록 예시 문서가 있는 폴더를 열고 다시 시도하세요.");
  }

  const running = job?.state === "running";
  const editingFile = editing && !running;
  const phase = editingFile ? "not_found" : job?.phase ?? job?.state;
  const currentStatus = unreachable ? {tone: "error", label: "상태 확인 실패"}
    : statuses[phase] ?? {tone: "progress", label: "상태 확인 중"};
  const result = job?.result;
  const past = [...(result ? [job] : []), ...(job?.history ?? [])];
  const alert = (error || unreachable) && <ui.Notice tone="error">{error ?? "전사 상태를 읽을 수 없습니다."}</ui.Notice>;
  const progressLabel = running && [
    Math.floor(job.progress * 100) + "%",
    job.phase === "transcribe" && "약 " + job.remaining + "초 남음",
  ].filter(Boolean).join(" · ");

  if (history) {
    return <ui.ScreenLayout width="narrow" back={{label: "회의록", onBack: () => {setHistory(false); setError(null);}}}
      status={<ui.Status {...currentStatus}/>}>
      <section style={spacing}>
        <h2>이전 전사</h2>
        {alert}
        {past.length ? <ui.ItemList items={past.map((entry) => ({
          id: entry.id, label: entry.name, status: statuses.succeeded,
          details: [dateFormat.format(entry.started), "문서 열기"],
        }))} onOpen={(id) => {
          const entry = past.find((item) => item.id === id);
          if (entry) openResult(entry.result.path);
        }}/> : <ui.EmptyState title="완료된 전사가 없습니다."/>}
      </section>
    </ui.ScreenLayout>;
  }

  return <ui.ScreenLayout width="narrow"
    description="녹음 파일을 고르면 이 PC에서 전사합니다. 다른 탭에서 일하거나 이 화면을 닫아도 이어집니다. 현재 화면은 진행 시연용입니다."
    details={editingFile ? fileName(selected) : job?.name}
    status={<ui.Status {...currentStatus}/>}
    actions={<>
      <ui.Button onClick={() => {setHistory(true); setError(null);}}>이전 전사</ui.Button>
      {running ? <ui.Button disabled={waiting} onClick={cancel}>취소</ui.Button>
        : editingFile ? <ui.Button variant="default" disabled={waiting || unreachable} onClick={start}>전사 시작</ui.Button>
        : result ? <ui.Button variant="default" disabled={waiting} onClick={() => openResult(result.path)}>문서 열기</ui.Button>
        : job && <ui.Button variant="default" disabled={waiting} onClick={chooseFile}>녹음 파일 고르기</ui.Button>}
    </>}>
    {alert}
    {(editingFile || job?.state === "not_found") && <section style={spacing}>
      <h2>{editingFile ? "전사 설정" : "녹음 파일을 고르세요"}</h2>
      {!editingFile ? <p style={muted}>MP3, M4A, WAV</p> : <ui.Toolbar>
        <ui.Select label="언어" value={language} onValueChange={setLanguage} options={languages}/>
        <ui.Button onClick={chooseFile} disabled={waiting}>파일 바꾸기</ui.Button>
        {!job?.ready && <ui.Button disabled={waiting} onClick={chooseFolder}>준비 파일 폴더 지정</ui.Button>}
      </ui.Toolbar>}
      {editingFile && folder && !job?.ready && <p style={muted}>준비 파일 폴더 · {fileName(folder)}</p>}
    </section>}
    {running && <section aria-label="작업 진행" style={spacing}>
      <h2>{job.message}</h2>
      <ui.Progress value={job.progress} label={progressLabel}/>
    </section>}
    {!editingFile && job && !running && job.state !== "not_found" && <section style={spacing}>
      <h2>{job.message}</h2>
      {result && <>
        <p style={muted}>이 PC의 속도 · 음성 1분당 {result.secondsPerMinute}초 (예시)</p>
        <div><ui.Button onClick={chooseFile} disabled={waiting}>다른 녹음 파일 고르기</ui.Button></div>
      </>}
    </section>}
  </ui.ScreenLayout>;
}
