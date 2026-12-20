import styleText from './screen-style.mjs';
import { evaluateSheet, resultText } from './calc/evaluate.mjs';
import { lineTree, valueTree } from './calc/mathml.mjs';
import { authoringFor, keptOnSave, savedContent } from './document-model.mjs';
import { calcLines, createDraft, insertAfter, move, remove, rows, saveBlocks, setText, setTitle } from './draft.mjs';
import { BLANK, EXAMPLE } from './example.mjs';

// 화면의 JSX는 Screen이 받은 React로 그린다.
let React;

const HISTORY_LIMIT = 200;
const COALESCE_MS = 1500;
const TITLE_KEY = 'title';

const HELP = '계산식은 ‘거리 := 12.6 km’처럼 :=로 정의하고, ‘v := 거리 / t = ? km/h’처럼 = ? 뒤에 보고 싶은 단위를 적습니다. '
  + '단위는 숫자 바로 뒤에 붙여 씁니다. 계산은 위에서 아래로 합니다. '
  + 'Enter 새 계산식, Shift+Enter 설명 줄바꿈, Alt+↑/↓ 옮기기, 빈 줄에서 Backspace 지우기, Ctrl+Z 되돌리기, Ctrl+S 저장.';

const PALETTE = [
  { label: ':=', insert: ' := ', name: '정의 기호 := 넣기' },
  { label: '= ?', insert: ' = ? ', name: '결과 보기 = ? 넣기' },
  { label: 'xʸ', insert: '^', name: '거듭제곱 ^ 넣기' },
  { label: '√', insert: '√(', after: ')', name: '제곱근 넣기' },
  { label: 'ln', insert: 'ln(', after: ')', name: '자연로그 넣기' },
  { label: 'π', insert: 'π', name: '원주율 π 넣기' },
  { label: 'x₁', insert: '_', name: '아래 첨자 _ 넣기' },
  { label: '%', insert: ' %', name: '퍼센트 넣기' },
  { label: 'μ', insert: 'μ', name: '마이크로 μ 넣기' },
  { label: 'Ω', insert: 'Ω', name: '옴 Ω 넣기' },
  { label: '°C', insert: ' °C', name: '섭씨 온도 °C 넣기' },
  { label: 'Δ°C', insert: ' Δ°C', name: '섭씨 온도차 Δ°C 넣기' },
];

const ICONS = {
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  open: 'M14 3h7v7M10 14 21 3M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5',
};

function Icon({ name }) {
  return <svg className="lm-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={ICONS[name]} /></svg>;
}

function mathElement(tree, key) {
  if (typeof tree === 'string') return tree;
  return React.createElement(tree.tag, { key, ...(tree.attrs ?? {}) }, ...tree.children.map((child, index) => mathElement(child, index)));
}

const isAbort = (error) => error?.name === 'AbortError';

function CalcResult({ result, errorId }) {
  if (!result || result.status === 'empty') return <div className="lm-result" />;
  const formula = lineTree({ ...result, status: 'formula' });
  const value = result.status === 'ok' && result.shown;
  return (
    <div className="lm-result">
      {formula ? (
        <div className="lm-math-line">
          <span className="lm-math">{mathElement(formula)}</span>
          {value ? (
            <span className="lm-math lm-value">
              <span aria-hidden="true">{mathElement({ tag: 'math', children: [{ tag: 'mrow', children: [{ tag: 'mo', children: ['='] }, valueTree(result.shown)] }] })}</span>
              <span className="lm-visually-hidden">결과 {resultText(result.shown)}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      {result.status === 'error' ? <p className="lm-error" id={errorId}>{result.message}</p> : null}
    </div>
  );
}

function RowMenu({ ui, row, open, anchor, onOpen, onClose, actions }) {
  return (
    <div className="lm-row-actions" data-open={open ? 'true' : undefined}>
      <ui.Button
        variant="ghost"
        size="icon"
        data-row-menu=""
        aria-label="줄 동작"
        title="줄 동작"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => (open ? onClose() : onOpen(row.key, event.currentTarget))}
      >
        <Icon name="more" />
      </ui.Button>
      <ui.Popover anchor={open ? anchor : null} open={open} onOpenChange={(next, reason) => { if (!next) onClose(reason); }} label="줄 동작" side="bottom" align="end" compact>
        <div className="lm-menu" role="group" aria-label="줄 동작">
          {actions.map((action) => (action.separator
            ? <div key={action.id} className="lm-menu-separator" role="separator" />
            : (
              <ui.Button key={action.id} variant="ghost" size="sm" disabled={action.disabled} onClick={action.run}>
                {action.label}
              </ui.Button>
            )))}
        </div>
      </ui.Popover>
    </div>
  );
}

export default function Screen(props) {
  React = props.React;
  const { ui, invoke, pickPath, saveDocument, openDocument, confirm, setCurrentFile, setUnsaved, fileOpen, currentFileRevision } = props;
  const { useState, useRef, useMemo, useEffect, useLayoutEffect, useCallback, useId } = React;
  const uid = useId();

  const [sheet, setSheet] = useState(null); // { path, name, revision } — 새 계산서는 path가 null
  const [draft, setDraftState] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [busy, setBusy] = useState(null); // null | 'opening' | 'saving'
  const [external, setExternal] = useState(null); // null | 'changed' | 'missing'
  const [failed, setFailed] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [menu, setMenu] = useState(null); // { key, anchor }
  const [historyVersion, setHistoryVersion] = useState(0);

  const draftRef = useRef(null);
  const sheetRef = useRef(null);
  const busyRef = useRef(null);
  const history = useRef({ past: [], future: [], last: null });
  const fields = useRef(new Map());
  const focusRequest = useRef(null);
  const lastFocus = useRef(null);
  const known = useRef(new Set());
  const sequence = useRef(0);
  const sheetElement = useRef(null);
  const sourceBlocks = useRef(new Map()); // 마지막으로 읽거나 저장한 문서의 블록(origin별)
  sheetRef.current = sheet;
  busyRef.current = busy;

  const content = useMemo(() => (draft ? savedContent({ title: draft.title, blocks: saveBlocks(draft) }) : null), [draft]);
  const dirty = Boolean(draft && content !== baseline);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const lines = useMemo(() => (draft ? calcLines(draft) : []), [draft]);
  const results = useMemo(() => {
    const evaluated = evaluateSheet(lines.map((line) => line.text));
    return new Map(lines.map((line, index) => [line.key, evaluated[index]]));
  }, [lines]);
  const errorCount = useMemo(() => [...results.values()].filter((result) => result.status === 'error').length, [results]);

  const notify = useCallback((kind, message, severity = 'error') => {
    sequence.current += 1;
    setNotifications((items) => [...items.filter((item) => !item.id.startsWith(`${kind}:`)), { id: `${kind}:${sequence.current}`, message, severity }]);
  }, []);
  const clearNotice = useCallback((kind) => setNotifications((items) => items.filter((item) => !item.id.startsWith(`${kind}:`))), []);

  // 초안 바꾸기. 글자 입력은 같은 칸에서 이어 치는 동안 되돌리기 한 번으로 묶는다.
  const commit = useCallback((next, coalesce = null) => {
    const current = draftRef.current;
    if (!next || next === current) return;
    const log = history.current;
    const now = Date.now();
    if (!(coalesce && log.last?.key === coalesce && now - log.last.time < COALESCE_MS)) {
      log.past.push(current);
      if (log.past.length > HISTORY_LIMIT) log.past.shift();
      setHistoryVersion((value) => value + 1);
    }
    log.last = coalesce ? { key: coalesce, time: now } : null;
    if (log.future.length) {
      log.future = [];
      setHistoryVersion((value) => value + 1);
    }
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const resetDraft = useCallback((next) => {
    history.current = { past: [], future: [], last: null };
    setHistoryVersion((value) => value + 1);
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const step = useCallback((from, to) => {
    const log = history.current;
    const target = log[from].pop();
    if (!target) return;
    log[to].push(draftRef.current);
    log.last = null;
    draftRef.current = target;
    setDraftState(target);
    setHistoryVersion((value) => value + 1);
  }, []);
  const undo = useCallback(() => step('past', 'future'), [step]);
  const redo = useCallback(() => step('future', 'past'), [step]);

  const requestFocus = useCallback((key, caret = 'end') => {
    if (key) focusRequest.current = { key, caret };
  }, []);

  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    const element = fields.current.get(request.key);
    if (!element) return;
    focusRequest.current = null;
    element.focus();
    const position = request.caret === 'start' ? 0 : typeof request.caret === 'number' ? request.caret : element.value.length;
    element.setSelectionRange?.(position, position);
  });

  // 설명 칸은 내용 높이에 맞춘다. 글자나 계산서 폭이 바뀐 칸만, 모두 한 번에 쓰고 한 번에 읽어 맞춘다.
  const fitted = useRef(new WeakMap());
  const fitTextareas = useCallback(() => {
    const sheetNode = sheetElement.current;
    if (!sheetNode) return;
    const width = sheetNode.clientWidth;
    const targets = [...sheetNode.querySelectorAll('textarea.lm-field-paragraph')].filter((element) => {
      const last = fitted.current.get(element);
      return !last || last.value !== element.value || last.width !== width;
    });
    if (!targets.length) return;
    let scroller = sheetNode.parentElement;
    while (scroller && !/(auto|scroll)/u.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const top = scroller?.scrollTop;
    for (const element of targets) element.style.height = 'auto';
    // border-box라 테두리 두께를 더한다.
    const heights = targets.map((element) => element.scrollHeight + element.offsetHeight - element.clientHeight);
    targets.forEach((element, index) => {
      element.style.height = `${heights[index]}px`;
      fitted.current.set(element, { value: element.value, width });
    });
    if (scroller && scroller.scrollTop !== top) scroller.scrollTop = top;
  }, []);
  useLayoutEffect(fitTextareas, [draft, fitTextareas]);
  useEffect(() => {
    if (!sheetElement.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => fitTextareas());
    observer.observe(sheetElement.current);
    return () => observer.disconnect();
  }, [Boolean(draft), fitTextareas]);

  const adoptOpened = useCallback((opened) => {
    sourceBlocks.current = new Map(opened.blocks.map((block) => [block.origin, block]));
    const next = createDraft(opened);
    known.current = new Set([opened.revision]);
    setSheet({ path: opened.path, name: opened.name, revision: opened.revision });
    resetDraft(next);
    setBaseline(savedContent({ title: next.title, blocks: saveBlocks(next) }));
    setExternal(null);
    setFailed(false);
    clearNotice('open');
    clearNotice('save');
    setCurrentFile?.(opened.path);
  }, [resetDraft, clearNotice, setCurrentFile]);

  const openPath = useCallback(async (path) => {
    setBusy('opening');
    try {
      adoptOpened(await invoke('open', { path }));
    } catch (error) {
      notify('open', error?.message || '문서를 열지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }, [adoptOpened, invoke, notify]);

  const askDiscard = useCallback(async (message) => {
    if (!dirtyRef.current) return true;
    try {
      return await confirm({ title: '저장하지 않은 변경을 버릴까요?', message, confirmLabel: '변경 버리기' });
    } catch (error) {
      if (!isAbort(error)) notify('confirm', error?.message || '확인 창을 열지 못했습니다.');
      return false;
    }
  }, [confirm, notify]);

  const startNew = useCallback(async (template) => {
    if (!(await askDiscard('지금 계산서의 저장하지 않은 변경이 사라집니다.'))) return;
    const next = createDraft(template);
    known.current = new Set();
    sourceBlocks.current = new Map();
    setSheet({ path: null, name: null, revision: null });
    resetDraft(next);
    setBaseline(savedContent({ title: next.title, blocks: saveBlocks(next) }));
    setExternal(null);
    setFailed(false);
    setCurrentFile?.(null);
    requestFocus(template === BLANK ? rows(next)[0]?.key : TITLE_KEY, 'end');
  }, [askDiscard, resetDraft, setCurrentFile, requestFocus]);

  const pickAndOpen = useCallback(async () => {
    let picked;
    try {
      picked = await pickPath({ kind: 'document' });
    } catch (error) {
      if (!isAbort(error)) notify('open', error?.message || '문서를 고르지 못했습니다.');
      return;
    }
    if (!picked) return;
    if (!(await askDiscard('다른 문서를 열면 지금 계산서의 저장하지 않은 변경이 사라집니다.'))) return;
    await openPath(picked.path);
  }, [pickPath, askDiscard, openPath, notify]);

  // 저장 뒤: 보낸 초안의 블록 id를 저장된 블록 자리에 맞춘다. 저장 중에 고친 내용과 되돌리기 기록은 그대로 둔다.
  const adoptSaved = useCallback((sent, saved) => {
    const plain = saveBlocks(sent);
    const keptIds = sent.blocks.filter((_, index) => keptOnSave(plain[index], sourceBlocks.current.get(plain[index].origin) ?? null)).map((block) => block.id);
    if (keptIds.length !== saved.blocks.length) {
      adoptOpened(saved);
      return;
    }
    const origins = new Map(keptIds.map((id, index) => [id, saved.blocks[index].origin]));
    const remap = (target) => ({ ...target, blocks: target.blocks.map((block) => ({ ...block, origin: origins.has(block.id) ? origins.get(block.id) : null })) });
    const log = history.current;
    log.past = log.past.map(remap);
    log.future = log.future.map(remap);
    const next = remap(draftRef.current);
    draftRef.current = next;
    setDraftState(next);
    known.current.add(saved.revision);
    setSheet({ path: saved.path, name: saved.name, revision: saved.revision });
    sourceBlocks.current = new Map(saved.blocks.map((block) => [block.origin, block]));
    setBaseline(savedContent({ title: saved.title ?? '', blocks: saved.blocks }));
    setExternal(null);
    setFailed(false);
    clearNotice('save');
  }, [adoptOpened, clearNotice]);

  const createNew = useCallback(async () => {
    let folder;
    try {
      folder = await pickPath({ kind: 'folder' });
    } catch (error) {
      if (!isAbort(error)) notify('save', error?.message || '폴더를 고르지 못했습니다.');
      return false;
    }
    if (!folder) return false;
    const sent = draftRef.current;
    setBusy('saving');
    try {
      const { name } = await invoke('name', { folder: folder.path, title: sent.title });
      const receipt = await saveDocument({ name, authoring: authoringFor({ title: sent.title, blocks: saveBlocks(sent) }), folder: folder.path, open: false });
      const saved = await invoke('open', { path: receipt.path });
      known.current = new Set([saved.revision]);
      adoptSaved(sent, saved);
      setCurrentFile?.(saved.path);
      return true;
    } catch (error) {
      setFailed(true);
      notify('save', error?.message || '새 문서를 만들지 못했습니다.');
      return false;
    } finally {
      setBusy(null);
    }
  }, [pickPath, invoke, saveDocument, adoptSaved, setCurrentFile, notify]);

  const save = useCallback(async () => {
    const current = sheetRef.current;
    if (!draftRef.current || busyRef.current) return false;
    if (current.path === null) return createNew();
    if (!dirtyRef.current) return true;
    const sent = draftRef.current;
    setBusy('saving');
    try {
      const saved = await invoke('save', { path: current.path, revision: current.revision, title: sent.title, blocks: saveBlocks(sent) });
      adoptSaved(sent, saved);
      return true;
    } catch (error) {
      if (error?.code === 'document_changed' || /다른 곳에서 바뀌어/u.test(error?.message ?? '')) setExternal('changed');
      else setFailed(true);
      notify('save', error?.message || '저장하지 못했습니다.');
      return false;
    } finally {
      setBusy(null);
    }
  }, [createNew, invoke, adoptSaved, notify]);

  const saveRef = useRef(save);
  saveRef.current = save;
  const saveForClose = useCallback(() => saveRef.current(), []);
  useEffect(() => {
    setUnsaved?.(dirty, dirty ? { save: saveForClose } : undefined);
  }, [dirty, saveForClose, setUnsaved]);

  const reload = useCallback(async () => {
    const current = sheetRef.current;
    if (!current?.path) return;
    if (!(await askDiscard('문서에서 다시 읽으면 이 화면의 저장하지 않은 변경이 사라집니다.'))) return;
    await openPath(current.path);
  }, [askDiscard, openPath]);

  // 파일 동작이나 다른 화면에서 이 탭으로 파일을 열었다.
  useEffect(() => {
    if (!fileOpen?.path) return;
    let active = true;
    (async () => {
      if (!(await askDiscard('다른 문서를 열면 지금 계산서의 저장하지 않은 변경이 사라집니다.')) || !active) return;
      await openPath(fileOpen.path);
    })();
    return () => { active = false; };
  }, [fileOpen?.request]);

  // 다른 곳에서 파일이 바뀌었는지 본다. 고친 것이 없으면 다시 읽고, 있으면 초안을 지키고 알린다.
  useEffect(() => {
    const observed = currentFileRevision;
    if (!observed || !sheet?.path || observed.path !== sheet.path || busy) return;
    if (observed.revision === null) {
      setExternal('missing');
      return;
    }
    if (known.current.has(observed.revision)) {
      if (external === 'missing') setExternal(null);
      return;
    }
    if (!dirtyRef.current) openPath(sheet.path);
    else setExternal('changed');
  }, [currentFileRevision?.path, currentFileRevision?.revision, sheet?.path, busy]);

  // ── 편집 동작
  const insertBelow = useCallback((key, kind) => {
    const result = insertAfter(draftRef.current, key, kind);
    commit(result.draft);
    requestFocus(result.focus, 'start');
    setMenu(null);
  }, [commit, requestFocus]);

  const removeRow = useCallback((key) => {
    const current = draftRef.current;
    const result = remove(current, key);
    if (result.draft === current) return;
    commit(result.draft);
    const list = rows(current);
    const at = list.findIndex((row) => row.key === key);
    const editable = (row) => row && row.kind !== 'fixed';
    let target = null;
    for (let index = at - 1; index >= 0 && !target; index -= 1) if (editable(list[index])) target = list[index].key;
    for (let index = at + 1; index < list.length && !target; index += 1) if (editable(list[index])) target = list[index].key;
    requestFocus(target ?? TITLE_KEY, 'end');
    setMenu(null);
  }, [commit, requestFocus]);

  const moveRow = useCallback((key, direction) => {
    const next = move(draftRef.current, key, direction);
    if (!next) return;
    commit(next);
    const element = fields.current.get(key);
    requestFocus(key, element && document.activeElement === element ? element.selectionStart : 'end');
    setMenu(null);
  }, [commit, requestFocus]);

  const focusNeighbour = useCallback((key, direction, caret) => {
    const list = rows(draftRef.current).filter((row) => row.kind !== 'fixed');
    const at = list.findIndex((row) => row.key === key);
    const target = at < 0 ? null : list[at + direction];
    if (target) requestFocus(target.key, caret);
    else if (direction < 0) requestFocus(TITLE_KEY, caret);
    else return false;
    setHistoryVersion((value) => value + 1); // 초점 요청을 처리하도록 다시 그린다.
    return true;
  }, [requestFocus]);

  const insertSymbol = useCallback((item) => {
    const target = lastFocus.current;
    const element = target && fields.current.get(target.key);
    const row = target && rows(draftRef.current).find((candidate) => candidate.key === target.key);
    if (!element || !row || row.kind !== 'calc') {
      const list = rows(draftRef.current);
      const last = [...list].reverse().find((candidate) => candidate.kind === 'calc');
      if (!last) {
        const result = insertAfter(draftRef.current, list.at(-1)?.key ?? null, 'calc');
        const withText = setText(result.draft, result.focus, item.insert.trim() + (item.after ?? ''));
        commit(withText);
        requestFocus(result.focus, item.insert.trim().length);
        return;
      }
      lastFocus.current = { key: last.key, start: last.text.length, end: last.text.length };
      insertSymbol(item);
      return;
    }
    const value = element.value;
    const start = Math.min(target.start ?? value.length, value.length);
    const end = Math.min(target.end ?? start, value.length);
    const selected = value.slice(start, end);
    const text = value.slice(0, start) + item.insert + selected + (item.after ?? '') + value.slice(end);
    commit(setText(draftRef.current, target.key, text));
    const caret = start + item.insert.length + selected.length;
    lastFocus.current = { key: target.key, start: caret, end: caret };
    requestFocus(target.key, caret);
  }, [commit, requestFocus]);

  const rememberFocus = (key) => (event) => {
    const element = event.currentTarget;
    lastFocus.current = { key, start: element.selectionStart, end: element.selectionEnd };
  };

  const fieldRef = (key) => (element) => {
    if (element) fields.current.set(key, element);
    else fields.current.delete(key);
  };

  const onFieldKeyDown = (row) => (event) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const element = event.currentTarget;
    const { key } = row;
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      event.preventDefault();
      const button = element.closest('.lm-row')?.querySelector('[data-row-menu]');
      if (button) setMenu({ key, anchor: button });
      return;
    }
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      moveRow(key, event.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      insertBelow(key, 'calc');
      return;
    }
    if (event.key === 'Enter' && event.shiftKey && row.kind !== 'paragraph') {
      event.preventDefault();
      return;
    }
    if (event.key === 'Backspace' && element.value === '' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      removeRow(key);
      return;
    }
    const multiline = row.kind === 'paragraph';
    if (event.key === 'ArrowUp' && !event.shiftKey && (!multiline || element.selectionStart === 0)) {
      if (focusNeighbour(key, -1, 'end')) event.preventDefault();
    } else if (event.key === 'ArrowDown' && !event.shiftKey && (!multiline || element.selectionEnd === element.value.length)) {
      if (focusNeighbour(key, 1, 'end')) event.preventDefault();
    }
  };

  const onRootKeyDown = (event) => {
    if (!draftRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) return;
    const letter = event.key.toLowerCase();
    if (letter === 's') {
      event.preventDefault();
      save();
    } else if (letter === 'z' && !event.shiftKey) {
      event.preventDefault();
      undo();
    } else if ((letter === 'z' && event.shiftKey) || letter === 'y') {
      event.preventDefault();
      redo();
    }
  };

  const changeText = (key) => (event) => {
    commit(setText(draftRef.current, key, event.target.value), `text:${key}`);
    lastFocus.current = { key, start: event.target.selectionStart, end: event.target.selectionEnd };
  };

  const menuActions = (row) => {
    const current = draftRef.current;
    const insert = [
      { id: 'calc', label: '아래에 계산식 넣기', run: () => insertBelow(row.key, 'calc') },
      { id: 'paragraph', label: '아래에 설명 넣기', run: () => insertBelow(row.key, 'paragraph') },
      { id: 'heading', label: '아래에 소제목 넣기', run: () => insertBelow(row.key, 'heading') },
    ];
    if (row.kind === 'fixed') return insert;
    return [
      { id: 'up', label: '위로 옮기기 (Alt+↑)', disabled: !move(current, row.key, -1), run: () => moveRow(row.key, -1) },
      { id: 'down', label: '아래로 옮기기 (Alt+↓)', disabled: !move(current, row.key, 1), run: () => moveRow(row.key, 1) },
      { id: 'sep1', separator: true },
      ...insert,
      { id: 'sep2', separator: true },
      { id: 'remove', label: '지우기', run: () => removeRow(row.key) },
    ];
  };

  // ── 머리
  const log = history.current;
  let status = null;
  if (busy === 'opening') status = <ui.Status tone="progress" label="여는 중" />;
  else if (busy === 'saving') status = <ui.Status tone="progress" label="저장 중" />;
  else if (draft) {
    if (external === 'missing') status = <ui.Status tone="error" label="파일을 읽을 수 없음" />;
    else if (external === 'changed') status = <ui.Status tone="warning" label="다른 곳에서 바뀜" />;
    else if (failed) status = <ui.Status tone="error" label="저장하지 못함" />;
    else if (sheet?.path === null) status = <ui.Status tone="neutral" label="저장 안 한 새 계산서" hideIndicator />;
    else if (dirty) status = <ui.Status tone="neutral" label="저장 안 됨" hideIndicator />;
    else status = <ui.Status tone="ok" label="저장됨" />;
  }
  const statusArea = draft ? (
    <>
      {errorCount ? <ui.Status tone="error" variant="plain" label={`계산 오류 ${errorCount}곳`} /> : null}
      {status}
    </>
  ) : status;

  const actions = draft ? (
    <>
      <ui.Button variant="ghost" size="icon" aria-label="되돌리기 (Ctrl+Z)" title="되돌리기 (Ctrl+Z)" disabled={!log.past.length} onClick={undo}><Icon name="undo" /></ui.Button>
      <ui.Button variant="ghost" size="icon" aria-label="다시 실행 (Ctrl+Y)" title="다시 실행 (Ctrl+Y)" disabled={!log.future.length} onClick={redo}><Icon name="redo" /></ui.Button>
      {sheet?.path ? (
        <ui.Button variant="ghost" size="icon" aria-label="문서 탭에서 열기" title="문서 탭에서 열기" onClick={async () => {
          try {
            const opened = await openDocument({ path: sheet.path });
            if (opened?.status === 'refused') notify('tab', opened.message || '문서 탭에서 열지 못했습니다.');
          } catch (error) {
            notify('tab', error?.message || '문서 탭에서 열지 못했습니다.');
          }
        }}><Icon name="open" /></ui.Button>
      ) : null}
      {external === 'changed' && sheet?.path ? <ui.Button onClick={reload}>다시 읽기</ui.Button> : null}
      <ui.Button onClick={pickAndOpen} disabled={Boolean(busy)}>문서 열기</ui.Button>
      <ui.Button onClick={() => startNew(BLANK)} disabled={Boolean(busy)}>새 계산서</ui.Button>
      <ui.Button variant="default" onClick={save} disabled={Boolean(busy) || (sheet?.path !== null && !dirty)}>저장</ui.Button>
    </>
  ) : null;

  // ── 본문
  const rowList = draft ? rows(draft) : [];
  const renderRow = (row, index) => {
    const menuOpen = menu?.key === row.key;
    const rowMenu = (
      <RowMenu
        ui={ui}
        row={row}
        open={menuOpen}
        anchor={menu?.anchor ?? null}
        onOpen={(key, anchor) => setMenu({ key, anchor })}
        onClose={(reason) => {
          setMenu(null);
          if (reason === 'escape' && row.kind !== 'fixed') setTimeout(() => fields.current.get(row.key)?.focus(), 0);
        }}
        actions={menuOpen ? menuActions(row) : []}
      />
    );
    if (row.kind === 'fixed') {
      const { block } = row;
      return (
        <div className="lm-row" key={row.key}>
          <div className="lm-fixed" role="group" aria-label={`${block.label} (이 화면에서는 고치지 않음)`} title="이 블록은 문서 탭에서 고칩니다. 계산서는 자리와 내용을 그대로 둡니다.">
            <span className="lm-fixed-label">{block.label}</span>
            {block.text ? <span className="lm-fixed-text">{block.text}</span> : null}
          </div>
          {rowMenu}
        </div>
      );
    }
    const common = {
      ref: fieldRef(row.key),
      onKeyDown: onFieldKeyDown(row),
      onChange: changeText(row.key),
      onFocus: rememberFocus(row.key),
      onSelect: rememberFocus(row.key),
      spellCheck: false,
    };
    if (row.kind === 'heading') {
      return (
        <div className="lm-row" key={row.key}>
          <input {...common} className="lm-field lm-field-heading" data-level={row.block.level} value={row.block.text} placeholder="소제목" aria-label="소제목" />
          {rowMenu}
        </div>
      );
    }
    if (row.kind === 'paragraph') {
      return (
        <div className="lm-row" key={row.key}>
          <textarea {...common} spellCheck className="lm-field lm-field-paragraph" rows={1} value={row.block.text} placeholder="설명" aria-label="설명" />
          {rowMenu}
        </div>
      );
    }
    const result = results.get(row.key);
    const errorId = `${uid}-error-${index}`;
    const invalid = result?.status === 'error';
    return (
      <div className="lm-row" key={row.key}>
        <div className="lm-calc">
          <input
            {...common}
            className="lm-field lm-field-calc"
            value={row.text}
            placeholder="예: 거리 := 12.6 km"
            aria-label="계산식"
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? errorId : undefined}
            autoComplete="off"
            autoCapitalize="off"
          />
          <CalcResult result={result} errorId={errorId} />
        </div>
        {rowMenu}
      </div>
    );
  };

  const lastKey = rowList.at(-1)?.key ?? null;
  return (
    <ui.ScreenLayout details={draft ? (sheet?.name ?? '새 계산서') : undefined} description={HELP} status={statusArea} actions={actions}>
      <style>{styleText}</style>
      <ui.Notifications items={notifications} />
      <div className="lm-root" onKeyDown={onRootKeyDown}>
        {!draft && busy === 'opening' ? <ui.InPlaceStatus>문서를 여는 중입니다.</ui.InPlaceStatus> : null}
        {!draft && busy !== 'opening' ? (
          <ui.EmptyState
            title="계산서를 새로 만들거나 문서를 여세요"
            description="리치오 문서를 계산서로 열면 설명과 단위가 있는 계산식을 한 장에서 고치고 결과를 바로 봅니다. 처음이면 예제로 시작해 값을 바꿔 보세요."
            action={(
              <div className="lm-add">
                <ui.Button variant="default" onClick={() => startNew(BLANK)}>새 계산서</ui.Button>
                <ui.Button onClick={() => startNew(EXAMPLE)}>예제로 시작</ui.Button>
                <ui.Button onClick={pickAndOpen}>문서 열기</ui.Button>
              </div>
            )}
          />
        ) : null}
        {draft ? (
          <>
            <div className="lm-palette" role="toolbar" aria-label="기호 넣기">
              <span className="lm-palette-label" aria-hidden="true">넣기</span>
              {PALETTE.map((item) => (
                <ui.Button key={item.label} variant="ghost" size="sm" aria-label={item.name} title={item.name} onMouseDown={(event) => event.preventDefault()} onClick={() => insertSymbol(item)}>
                  {item.label}
                </ui.Button>
              ))}
            </div>
            <div className="lm-sheet" ref={sheetElement}>
              <input
                ref={fieldRef(TITLE_KEY)}
                className="lm-title"
                value={draft.title}
                placeholder="제목 없음"
                aria-label="계산서 제목"
                spellCheck={false}
                onChange={(event) => commit(setTitle(draftRef.current, event.target.value), 'text:title')}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    const first = rows(draftRef.current).find((row) => row.kind !== 'fixed');
                    if (first) requestFocus(first.key, 'end');
                    else insertBelow(null, 'calc');
                    setHistoryVersion((value) => value + 1);
                  } else if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    const first = rows(draftRef.current).find((row) => row.kind !== 'fixed');
                    if (first) requestFocus(first.key, 'end');
                    setHistoryVersion((value) => value + 1);
                  }
                }}
              />
              {rowList.map(renderRow)}
              <div className="lm-add">
                <ui.Button size="sm" onClick={() => insertBelow(lastKey, 'calc')}>계산식 넣기</ui.Button>
                <ui.Button size="sm" onClick={() => insertBelow(lastKey, 'paragraph')}>설명 넣기</ui.Button>
                <ui.Button size="sm" onClick={() => insertBelow(lastKey, 'heading')}>소제목 넣기</ui.Button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </ui.ScreenLayout>
  );
}
