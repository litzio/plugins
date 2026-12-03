import * as pdfjs from "pdfjs-dist/build/pdf.mjs";
import Flow from "./shared/flow.jsx";
import PdfScreen from "./pdf/screen.jsx";
import WordScreen from "./word/screen.jsx";
import workerSource from "./shared/worker-source.js";
import { readFolders, rememberFolder, saveFolders } from "./shared/recent-folders.mjs";
import { recentDate } from "./shared/time.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));

const reviewTones = { "검토 중": "warning", "초안": "neutral", "검토 완료": "ok" };
const listError = "변환한 문서 목록을 읽지 못했습니다.";

function importKind(path) {
  return /\.pdf$/i.test(path) ? "pdf" : /\.docx$/i.test(path) ? "word" : null;
}

export default function Screen(props) {
  const { React, ui, invoke, pickPath, fileOpen, storage } = props;
  const [request, setRequest] = React.useState(null);
  const [recent, setRecent] = React.useState(null);
  const [failure, setFailure] = React.useState(null);
  const [pickerError, setPickerError] = React.useState("");
  const [recentError, setRecentError] = React.useState("");
  const pickerErrorId = React.useId();
  const setError = message => setFailure(message ? { id: crypto.randomUUID(), severity: "error", message } : null);
  const [foldersUnavailable, setFoldersUnavailable] = React.useState(false);
  const folders = React.useRef([]);
  const folderRead = React.useRef(null);
  const folderNotice = foldersUnavailable
    ? <ui.Notifications items={[{ id: foldersUnavailable, severity: "warning", message: "최근 폴더 목록을 읽거나 보관하지 못했습니다." }]} /> : null;
  function loadFolders() {
    folderRead.current ??= readFolders(storage, () => setFoldersUnavailable(crypto.randomUUID())).then(value => {
      folders.current = value;
    });
    return folderRead.current;
  }

  function updateFolders(next) {
    folders.current = next;
    saveFolders(storage, next).then(() => setFoldersUnavailable(false), () => setFoldersUnavailable(crypto.randomUUID()));
  }

  async function recordFolder(folder) {
    await loadFolders();
    updateFolders(rememberFolder(folders.current, folder));
  }

  const [choosing, setChoosing] = React.useState(false);
  const content = React.useRef(null);
  const focusHome = React.useRef(false);
  const handledFileOpens = React.useRef(new Set());
  const fileRequest = fileOpen?.request;
  const filePath = fileOpen?.path;
  const fileAction = fileOpen?.actionId;
  const handoff = React.useMemo(() => {
    if (fileAction !== "convert" || handledFileOpens.current.has(fileRequest)) return null;
    const kind = importKind(filePath);
    if (!kind) return null;
    return () => {
      if (handledFileOpens.current.has(fileRequest)) return;
      handledFileOpens.current.add(fileRequest);
      setRequest({ kind, path: filePath, fileRequest });
    };
  }, [fileAction, fileRequest, filePath]);

  React.useEffect(() => {
    if (!request && !choosing) handoff?.();
  }, [request, choosing, handoff]);

  React.useEffect(() => {
    if (request) return;
    let gone = false;
    async function listRecent() {
      await loadFolders();
      if (gone) return;
      const listedFolders = folders.current;
      try {
        const found = await invoke("recent", { folders: listedFolders });
        if (gone) return;
        setRecent(found.rows);
        setRecentError(found.incomplete
          ? (found.rows.length ? "변환한 문서 목록에서 일부 결과를 읽지 못했습니다." : listError) : "");
        if (!found.incomplete && folders.current === listedFolders && found.folders.length < listedFolders.length) updateFolders(found.folders);
      } catch {
        if (gone) return;
        setRecent([]);
        setRecentError(listError);
      }
    }
    void listRecent();
    return () => { gone = true; };
  }, [request]);

  React.useLayoutEffect(() => {
    if (request || recent === null || !focusHome.current) return;
    content.current?.querySelector("button")?.focus();
    focusHome.current = false;
  }, [request, recent]);

  function home(message = "") {
    focusHome.current = true;
    setRecent(null);
    setRecentError("");
    setPickerError("");
    setError(message);
    setRequest(null);
  }

  async function choose() {
    setChoosing(true);
    setPickerError("");
    setError("");
    try {
      const picked = await pickPath({ kind: "file" });
      if (!picked) return;
      const kind = importKind(picked.path);
      if (kind) setRequest({ kind, path: picked.path });
      else setPickerError("PDF 또는 워드 문서(.docx)를 골라 주세요.");
    } catch (e) {
      if (e?.name !== "AbortError") setError("문서를 고를 수 없습니다. 왼쪽 탐색기에서 문서가 든 폴더를 열었는지 확인해 주세요.");
    } finally {
      setChoosing(false);
    }
  }

  function open(row) {
    if (row.kind === "pdf" && row.state) {
      setError(row.state === "원본 없음"
        ? "원본 PDF가 없어 저장된 결과를 열 수 없습니다."
        : "원본 PDF가 바뀌어 저장된 결과를 열 수 없습니다. PDF를 다시 골라 주세요.");
      return;
    }
    setRequest({ kind: row.kind, path: row.path, cachedOnly: true });
  }

  if (request) {
    const ImportScreen = request.kind === "pdf" ? PdfScreen : WordScreen;
    return <>{folderNotice}
      <ImportScreen key={request.fileRequest} {...props} request={request} onHome={home} recordFolder={recordFolder}
        handoff={handledFileOpens.current.has(fileRequest) ? null : handoff}
        invoke={(operation, input) => invoke(request.kind + "-" + operation, input)} />
    </>;
  }

  const rows = recent ?? [];
  const names = new Map();
  for (const row of rows) names.set(row.name, (names.get(row.name) ?? 0) + 1);
  const now = Date.now();
  const items = rows.map(row => {
    const pdf = row.kind === "pdf";
    const review = row.reviewStatus || "상태 미지정";
    return {
      id: row.id,
      label: names.get(row.name) > 1 ? `${row.name} (${row.folder})` : row.name,
      status: pdf ? { tone: reviewTones[review] ?? "neutral", label: review } : { tone: "neutral", label: "변환 완료" },
      details: [
        pdf ? "PDF" : "워드",
        recentDate(row.convertedAt, now),
        row.reviewProgress ? `검수 ${row.reviewProgress}` : pdf ? `${row.pages}쪽` : null,
        row.reviewProgress ? null : pdf ? (review !== "검토 완료" && row.warnings > 0 ? `확인할 곳 ${row.warnings}` : null) : `확인할 곳 ${row.warnings}`,
        row.state || null,
      ],
    };
  });
  const chooseButton = <ui.Button variant="default" disabled={choosing} onClick={choose}
    aria-describedby={pickerError ? pickerErrorId : undefined}>문서 고르기</ui.Button>;
  return (<>{folderNotice}
    <ui.ScreenLayout width="full"
      status={recent === null ? <ui.Status tone="progress" label="변환한 문서 목록 읽는 중" /> : undefined}
      actions={items.length > 0 || recentError ? chooseButton : undefined}>
      <Flow React={React} ui={ui} />
      <ui.Notifications items={failure ? [failure] : []} />
      <ui.FieldError id={pickerErrorId}>{pickerError}</ui.FieldError>
      {recent !== null && (
        <section ref={content} aria-label="변환한 문서">
          {recentError && !items.length ? <ui.InPlaceStatus tone="error">{recentError}</ui.InPlaceStatus> : items.length > 0 ? (
            <>
              <h2 className="type-section-title">변환한 문서</h2>
              <ui.Notifications items={recentError ? [{ id: "recent-partial", severity: "warning", message: recentError }] : []} />
              <ui.ItemList items={items} onOpen={item => open(rows.find(row => row.id === item.id))} />
            </>
          ) : (
            <ui.EmptyState title="변환한 문서가 없습니다"
              description="PDF 또는 워드 문서(.docx)를 고르면 변환된 문서와 원본을 나란히 확인할 수 있습니다."
              action={chooseButton} />
          )}
        </section>
      )}
    </ui.ScreenLayout>
  </>);
}
