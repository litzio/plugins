import { Excalidraw, MainMenu, exportToSvg, restore } from "./editor.bundle.js";
import editorCss from "./editor.bundle.css";
import styles from "./screen.css";

const uiOptions = {
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    saveAsImage: false,
    toggleTheme: false,
  },
};

const readTheme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
const sceneKey = (api) => JSON.stringify([
  api.getAppState().viewBackgroundColor,
  api.getSceneElements().map(({ id, versionNonce }) => [id, versionNonce]),
]);

function SwitchDialog({ React, ui, request, finish }) {
  const dialog = React.useRef(null);
  const title = React.useId();
  const description = React.useId();
  React.useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className="excalidraw-switch" aria-labelledby={title} aria-describedby={description}
      onCancel={(event) => { event.preventDefault(); finish("cancel"); }}
      onKeyDown={(event) => event.stopPropagation()}>
      <h2 id={title} className="type-section-title">그림을 저장할까요?</h2>
      <p id={description}>다른 그림을 열기 전에 {request.name}의 변경 내용을 저장하거나 버릴 수 있습니다.</p>
      <div className="excalidraw-switch-actions">
        <ui.Button autoFocus onClick={() => finish("cancel")}>취소</ui.Button>
        <ui.Button variant="destructive" onClick={() => finish("discard")}>버리기</ui.Button>
        <ui.Button variant="default" onClick={() => finish("save")}>저장하고 열기</ui.Button>
      </div>
    </dialog>
  );
}

export default function Screen({ React, ui, invoke, fileOpen }) {
  const [theme, setTheme] = React.useState(readTheme);
  const [drawing, setDrawing] = React.useState(null);
  const [busy, setBusy] = React.useState("");
  const [dirty, setDirty] = React.useState(false);
  const [pending, setPending] = React.useState(null);
  const [error, setError] = React.useState("");
  const api = React.useRef(null);
  const current = React.useRef(null);
  const baseline = React.useRef(null);
  const operation = React.useRef(false);
  const queue = React.useRef(null);
  const seen = React.useRef(null);

  React.useEffect(() => {
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  function change() {
    if (!api.current) return;
    const key = sceneKey(api.current);
    if (baseline.current === null) baseline.current = key;
    setDirty(key !== baseline.current);
  }

  async function load(path) {
    setBusy("여는 중");
    const next = await invoke("open", { path });
    const initial = restore(next.scene, null, null, { repairBindings: true });
    const previous = current.current;
    api.current = null;
    baseline.current = null;
    current.current = { ...next, path, initial };
    setDrawing(current.current);
    setDirty(false);
    if (previous) void invoke("close", { id: previous.id }).catch(() => {});
  }

  async function save() {
    const editor = api.current;
    if (!editor || !current.current) return false;
    setBusy("저장 중");
    const key = sceneKey(editor);
    const svg = await exportToSvg({
      elements: editor.getSceneElements(),
      appState: {
        viewBackgroundColor: editor.getAppState().viewBackgroundColor,
        exportBackground: true,
        exportWithDarkMode: false,
        exportEmbedScene: true,
      },
      files: editor.getFiles(),
    });
    const fallback = svg.ownerDocument.createElementNS(svg.namespaceURI, "style");
    fallback.textContent = systemFallback;
    svg.querySelector("defs").append(fallback);
    await invoke("save", { id: current.current.id, svg: new XMLSerializer().serializeToString(svg) });
    baseline.current = key;
    change();
    return sceneKey(editor) === key;
  }

  function takeNext() {
    if (operation.current || !queue.current) return;
    const selection = queue.current;
    queue.current = null;
    const editor = api.current;
    if (editor && baseline.current !== null && sceneKey(editor) !== baseline.current) {
      if (selection.path !== current.current.path) {
        setPending({ path: selection.path, name: current.current.name });
        operation.current = true;
      }
      return;
    }
    void run(() => load(selection.path));
  }

  async function run(task) {
    operation.current = true;
    setError("");
    try {
      await task();
    } catch (failure) {
      setError(failure?.code ? failure.message : "작업을 마치지 못했습니다. 현재 파일과 연결 상태를 확인하세요.");
    } finally {
      setBusy("");
      operation.current = false;
      takeNext();
    }
  }

  function finish(choice) {
    const selection = queue.current ?? pending;
    queue.current = null;
    setPending(null);
    if (choice === "cancel") {
      operation.current = false;
      return;
    }
    void run(async () => {
      if (choice === "save" && !await save()) return;
      await load(selection.path);
    });
  }

  function saveCurrent() {
    if (operation.current || !api.current ||
        baseline.current === null || sceneKey(api.current) === baseline.current) return;
    void run(save);
  }

  React.useEffect(() => {
    if (fileOpen?.actionId !== "edit" || fileOpen.request === seen.current) return;
    seen.current = fileOpen.request;
    queue.current = fileOpen;
    takeNext();
  }, [fileOpen]);

  const status = busy ? <ui.Status tone="progress" label={busy} />
    : error ? <ui.Status tone="error" label={drawing && dirty ? "저장 안 됨" : "확인 필요"} />
      : drawing && <ui.Status tone={dirty ? "warning" : "ok"} label={dirty ? "저장 안 됨" : "저장됨"} />;

  return (
    <ui.ScreenLayout fillHeight details={drawing?.name} status={status}
      actions={<ui.Button variant="default" disabled={!dirty || Boolean(busy)} onClick={saveCurrent}>저장</ui.Button>}>
      <style>{editorCss}</style>
      <style>{systemFallback + styles}</style>
      {error && <ui.Notice tone="error">{error}</ui.Notice>}
      {!drawing && !busy && !error && <ui.EmptyState title="탐색기에서 Excalidraw SVG 그림을 여세요" />}
      {drawing && <div className="litzio-excalidraw" onKeyDownCapture={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          event.stopPropagation();
          // Let Excalidraw finish an in-progress text edit before taking the save snapshot.
          if (event.target instanceof HTMLTextAreaElement) event.target.blur();
          saveCurrent();
        }
      }} onDropCapture={(event) => {
        // File switching belongs to the explorer. Raster image insertion still uses the image tool.
        if (event.dataTransfer.files.length > 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      }} inert={Boolean(busy)}>
        <Excalidraw key={drawing.id} initialData={{ ...drawing.initial, scrollToContent: true }}
          excalidrawAPI={(editor) => { api.current = editor; }} onChange={change} theme={theme}
          langCode={/^ko\b/i.test(document.documentElement.lang) ? "ko-KR" : "en"}
          name={drawing.name} UIOptions={uiOptions} handleKeyboardGlobally={false}
          aiEnabled={false} validateEmbeddable={() => false}>
          <MainMenu><MainMenu.DefaultItems.SearchMenu /></MainMenu>
        </Excalidraw>
      </div>}
      {pending && <SwitchDialog React={React} ui={ui} request={pending} finish={finish} />}
    </ui.ScreenLayout>
  );
}

// Excalifont delegates CJK characters to this family in both the canvas and SVG.
const systemFallback = `@font-face {
  font-family: Xiaolai;
  src: local("Malgun Gothic"), local("Apple SD Gothic Neo"), local("Noto Sans CJK KR");
  unicode-range: U+1100-11FF, U+3130-318F, U+A960-A97F, U+AC00-D7FF;
}
@font-face {
  font-family: "Liberation Sans";
  src: local("Liberation Sans"), local("Arial");
}`;
