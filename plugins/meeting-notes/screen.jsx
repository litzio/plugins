const languages = [
  {value: "auto", label: "자동"}, {value: "ko", label: "한국어"}, {value: "en", label: "영어"},
];
const crispAsrRelease = "https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/";
const nanoModel = "cohere-transcribe-2-nano-q4_k.gguf";
const offlineFiles = [
  {name: "crispasr-windows-x86_64-cpu.zip", size: "9.9 MB", url: crispAsrRelease},
  {name: nanoModel, size: "283.6 MB",
    url: "https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/9a191d6b52e9f34aeb69411cb801c0ec4931f857/"},
  {name: "crispasr-windows-x86_64-cuda13.zip", size: "615.1 MB · NVIDIA 선택", url: crispAsrRelease},
];
const statuses = {
  not_found: {tone: "neutral", label: "대기 중"},
  setup: {tone: "progress", label: "준비 중"},
  transcribe: {tone: "progress", label: "전사 중"},
  save: {tone: "progress", label: "저장 중"},
  cancelling: {tone: "progress", label: "취소 중"},
  succeeded: {tone: "ok", label: "완료"},
  failed: {tone: "error", label: "실패"},
  interrupted: {tone: "warning", label: "중단됨"},
  cancelled: {tone: "neutral", label: "취소됨"},
};
const fileName = (path) => path?.split(/[\\/]/).at(-1);
const spacing = {display: "grid", gap: "var(--space-4)"};
const muted = {color: "var(--id-color-text-muted)", margin: 0};
const dateFormat = new Intl.DateTimeFormat("ko-KR", {dateStyle: "medium", timeStyle: "short"});
const speed = (result) => "음성 1분당 " + result.secondsPerMinute.toFixed(1) + "초";

function duration(seconds) {
  const sec = Math.max(0, Math.round(seconds));
  const hours = Math.floor(sec / 3600), minutes = Math.floor(sec / 60) % 60;
  return [hours && hours + "시간", minutes && minutes + "분", (sec % 60 || !sec) && sec % 60 + "초"].filter(Boolean).join(" ");
}

function amount(seconds) {
  return seconds >= 60 ? Math.floor(seconds / 60) + "분" : duration(seconds);
}

export default function Screen({React, ui, invoke, pickPath, openDocument}) {
  const {useEffect, useRef, useState} = React;
  const [job, setJob] = useState(null);
  const [file, setFile] = useState(null);
  const [folder, setFolder] = useState(null);
  const [language, setLanguage] = useState("auto");
  const [history, setHistory] = useState(false);
  const [failure, setFailure] = useState(null);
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
        if (alive) timer = setTimeout(refresh, 1000);
      }
    }
    refresh();
    return () => {alive = false; clearTimeout(timer);};
  }, [invoke]);

  async function perform(action, failure) {
    if (waiting) return;
    setWaiting(true);
    setFailure(null);
    try { await action(); }
    catch (reason) { if (reason?.name !== "AbortError") reportFailure(failure); }
    finally { setWaiting(false); }
  }

  function reportFailure(message) {
    setFailure({id: crypto.randomUUID(), severity: "error", message});
  }

  function chooseFile() {
    return perform(async () => {
      const picked = await pickPath({kind: "file", extensions: [".mp3", ".m4a", ".wav"]});
      if (!picked) return;
      setFile({path: picked.path});
      try {
        const info = await invoke("inspect-audio", {path: picked.path});
        setFile({path: picked.path, ...info});
      } catch {
        setFile({path: picked.path, message: "녹음 파일을 읽을 수 없습니다."});
      }
    }, "녹음 파일을 읽을 수 없습니다. 탐색기에서 녹음 파일이 있는 폴더를 열었는지 확인하세요.");
  }

  function chooseFolder() {
    return perform(async () => {
      const picked = await pickPath({kind: "folder"});
      if (picked) setFolder(picked.path);
    }, "탐색기에서 전사 엔진 파일이 있는 폴더를 먼저 여세요.");
  }

  function start() {
    return perform(async () => {
      const input = {path: file.path, language};
      if (folder) input.sourceFolder = folder;
      request.current++;
      try {
        const reply = await invoke("start", input);
        setJob({...job, ...reply});
        setFile(null);
      } catch (reason) {
        if (reason?.code !== "start_rejected") throw reason;
        reportFailure(reason.message);
      } finally {
        request.current++;
      }
    }, "전사를 시작할 수 없습니다.");
  }

  function cancel() {
    return perform(async () => {
      request.current++;
      const reply = await invoke("cancel", {id: job.id});
      request.current++;
      setJob({...job, ...reply});
    }, "취소 상태를 확인할 수 없습니다.");
  }

  function retry() {
    return perform(async () => {
      request.current++;
      const reply = await invoke("retry", {id: job.id});
      request.current++;
      if (reply.rejected) { reportFailure(reply.rejected); return; }
      setJob({...job, ...reply});
    }, "전사를 다시 시작할 수 없습니다.");
  }

  function openResult(path) {
    return perform(async () => {
      const reply = await openDocument({path});
      if (reply.status !== "opened") throw new Error();
    }, "회의록이 있는 폴더를 탐색기에서 열고 다시 시도하세요.");
  }

  const running = job?.state === "running";
  const editing = file && !running;
  const offline = job?.available === false;
  const phase = editing ? "not_found" : job?.phase ?? job?.state;
  const currentStatus = offline || unreachable ? {tone: "warning", label: offline ? "사용할 수 없음" : "연결 확인 중"}
    : statuses[phase] ?? {tone: "progress", label: "상태 확인 중"};
  const result = job?.result;
  const retryable = job?.state === "failed" || job?.state === "cancelled";
  const past = job?.history ?? [];
  const jobUnavailable = unreachable ? "전사 상태를 읽을 수 없습니다." : offline ? job.unavailable : null;
  const notifications = <ui.Notifications items={[
    failure,
    !editing && job?.id && job.state === "failed" && {id: "job-failed:" + job.id, severity: "error", message: job.message},
    !editing && result?.gpuWarning && {id: "gpu:" + job.id, severity: "warning", message: result.gpuWarning},
  ].filter(Boolean)} />;
  const progressLabel = running && [
    Number.isFinite(job.progress) && Math.floor(job.progress * 100) + "%",
    phase === "transcribe" && amount(job.seconds) + " 중 " + amount(job.processed) + " 처리",
    phase === "transcribe" && (job.remaining == null ? "남은 시간 계산 중" : "약 " + duration(job.remaining) + " 남음"),
  ].filter(Boolean).join(" · ");

  if (history) {
    return <>{notifications}<ui.ScreenLayout width="narrow" back={{label: "회의록", onBack: () => {setHistory(false); setFailure(null);}}}
      status={<ui.Status {...currentStatus}/>}>
      <section style={spacing}>
        <h2>이전 전사</h2>
        {jobUnavailable ? <ui.InPlaceStatus tone={unreachable ? "error" : "info"}>{jobUnavailable}</ui.InPlaceStatus>
          : past.length ? <ui.ItemList items={past.map((entry) => ({
          id: entry.id, label: entry.name, status: statuses.succeeded,
          details: [dateFormat.format(entry.started), "길이 " + duration(entry.result.seconds),
            "작업 " + duration(entry.result.elapsedSeconds), speed(entry.result)],
        }))} onOpen={(id) => {
          const entry = past.find((item) => item.id === id);
          if (entry) openResult(entry.result.path);
        }}/> : <ui.EmptyState title="완료된 전사가 없습니다."/>}
      </section>
    </ui.ScreenLayout></>;
  }

  return <>{notifications}<ui.ScreenLayout width="narrow"
    description="Cohere Transcribe 2 Nano로 이 PC에서 전사합니다. 다른 탭으로 이동하거나 회의록 탭을 닫은 뒤 다시 열어도 진행을 확인할 수 있습니다."
    details={running ? job.name : undefined}
    status={<ui.Status {...currentStatus}/>}
    actions={!offline && <>
      <ui.Button onClick={() => {setHistory(true); setFailure(null);}}>이전 전사</ui.Button>
      {running ? <ui.Button disabled={waiting || phase === "save" || phase === "cancelling"} onClick={cancel}>취소</ui.Button>
        : editing ? <ui.Button variant="default" disabled={waiting || unreachable || !file.seconds} onClick={start}>전사 시작</ui.Button>
        : result ? <ui.Button variant="default" disabled={waiting} onClick={() => openResult(result.path)}>문서 열기</ui.Button>
        : retryable ? <ui.Button variant="default" disabled={waiting || unreachable} onClick={retry}>다시 전사</ui.Button>
        : job && <ui.Button variant="default" disabled={waiting || unreachable} onClick={chooseFile}>녹음 파일 고르기</ui.Button>}
    </>}>
    {jobUnavailable ? <ui.InPlaceStatus tone={unreachable ? "error" : "info"}>{jobUnavailable}</ui.InPlaceStatus> : <>
    {!editing && job?.state === "not_found" && <section style={spacing}>
      <h2>녹음 파일을 고르세요</h2><p style={muted}>MP3, M4A, WAV</p>
    </section>}
    {editing && <section style={spacing}>
      <h2>전사 설정</h2>
      <section aria-label="녹음 파일" style={spacing}>
        <h3>녹음 파일</h3>
        <ui.Toolbar>
          {file.message ? <ui.InPlaceStatus tone="error">{fileName(file.path)} · {file.message}</ui.InPlaceStatus>
            : <span>{fileName(file.path)}{file.seconds ? " · " + duration(file.seconds) : waiting ? " · 길이 확인 중" : ""}</span>}
          <ui.Button onClick={chooseFile} disabled={waiting}>바꾸기</ui.Button>
        </ui.Toolbar>
      </section>
      <section style={{...spacing, justifyItems: "start"}}>
        <ui.Select label="언어" value={language} onValueChange={setLanguage} options={languages}/>
      </section>
      <details>
        <summary>고급</summary>
        <section style={{...spacing, marginTop: "var(--space-4)", justifyItems: "start"}}>
          <ui.Button disabled={waiting} onClick={chooseFolder}>전사 엔진 파일 위치 지정</ui.Button>
          {folder && <p style={muted}>{fileName(folder)} <ui.Button variant="ghost" onClick={() => setFolder(null)}>지정 해제</ui.Button></p>}
          <p style={muted}>다운로드한 파일을 이름 그대로 한 폴더에 두세요.</p>
          <ul style={{...muted, paddingInlineStart: "var(--space-4)"}}>
            {offlineFiles.map(({name, size, url}) =>
              <li key={name}><a href={url + name} target="_blank" rel="noreferrer">{name}</a> · {size}</li>)}
          </ul>
        </section>
      </details>
      {job?.downloadBytes > 0 && !folder && <p style={muted}>전사를 시작하면 전사 엔진 약 {
        Math.ceil(job.downloadBytes / 1_000_000).toLocaleString("ko-KR")
      } MB를 내려받습니다.</p>}
    </section>}
    {running && <section aria-label="작업 진행" style={spacing}>
      <ui.Steps steps={["전사 엔진 준비", "녹음 전사", "회의록 저장"]} current={phase === "setup" ? 0 : phase === "save" ? 2 : 1}/>
      <h2>{job.message}</h2>
      <ui.Progress value={phase === "save" || phase === "cancelling" ? undefined : job.progress} label={progressLabel || job.message}/>
      <p style={muted}>다른 탭에서도 전사가 계속됩니다.</p>
    </section>}
    {!editing && job && !running && job.state !== "not_found" && <section style={spacing}>
      {job.state !== "failed" && <h2>{job.message}</h2>}
      {result && <>
        <p style={muted}>이 PC의 속도 · {result.backend && (result.backend === "gpu" ? "GPU · " : "CPU · ")}{speed(result)}</p>
      </>}
      {(result || retryable) && <div><ui.Button onClick={chooseFile} disabled={waiting}>다른 녹음 파일 고르기</ui.Button></div>}
    </section>}
    </>}
  </ui.ScreenLayout></>;
}
