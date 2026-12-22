import styleText from './screen-style.mjs';
import { evaluateSheet, resultText } from './calc/evaluate.mjs';
import { expressionTree, lineTree, nameTree, valueTree, vectorTree } from './calc/mathml.mjs';
import { parseExpression } from './calc/parse.mjs';
import { authoringFor, authoringImages, keptOnSave, savedContent } from './document-model.mjs';
import {
  canonicalOf, createDraft, filledCells, findTable, insertAfter, insertTableColumn, insertTableRow, move, moveTableColumn, remove, removeTableColumn,
  removeTableRow, rows, saveBlocks, setCell, setColumn, setColumnFormula, setText, setTitle, sheetItems, tableCode, tableItem, tableProblems,
} from './draft.mjs';
import { BLANK, EXAMPLE } from './example.mjs';

// 화면의 JSX는 Screen이 받은 React로 그린다.
let React;

const HISTORY_LIMIT = 200;
const COALESCE_MS = 1500;
const TITLE_KEY = 'title';

const HELP = '계산식은 ‘거리 := 120 m’처럼 :=로 정의하고, ‘v := 거리 / t = ? km/h’처럼 = ? 뒤에 보고 싶은 단위를 적습니다. '
  + '단위는 숫자 바로 뒤에 붙여 씁니다. 벡터는 [20, 24, 30] s, 원소는 t[2], 원소별 계산은 vec(거리 / t)입니다. '
  + '함수는 f(x) := …, 조건은 if(조건, 참일 때, 거짓일 때)입니다. 계산 표의 열 이름은 그 아래에서 벡터로 씁니다. '
  + 'Enter 새 계산식, Alt+↑/↓ 옮기기, Shift+F10 줄 동작, Ctrl+Z 되돌리기, Ctrl+S 저장.';

const PALETTE = [
  { label: ':=', insert: ' := ', name: '정의 기호 := 넣기' },
  { label: '= ?', insert: ' = ? ', name: '결과 보기 = ? 넣기' },
  { label: 'xʸ', insert: '^', name: '거듭제곱 ^ 넣기' },
  { label: '√', insert: '√(', after: ')', name: '제곱근 넣기' },
  { label: 'ln', insert: 'ln(', after: ')', name: '자연로그 넣기' },
  { label: 'π', insert: 'π', name: '원주율 π 넣기' },
  { label: 'x₁', insert: '_', name: '이름의 아래첨자 _ 넣기' },
  { label: '[ ]', insert: '[', after: ']', name: '벡터 [ ] 넣기' },
  { label: 'x₍ᵢ₎', insert: '[', after: ']', name: '원소 번호 [ ] 넣기 (예: t[2])' },
  { label: 'vec', insert: 'vec(', after: ')', name: '원소별 계산 vec( ) 넣기' },
  { label: 'f(x)', insert: 'f(x) := ', name: '함수 정의 넣기' },
  { label: 'if', insert: 'if(', after: ', "예", "아니오")', name: '조건 if( ) 넣기' },
  { label: '≤', insert: ' ≤ ', name: '작거나 같다 ≤ 넣기' },
  { label: '≥', insert: ' ≥ ', name: '크거나 같다 ≥ 넣기' },
  { label: '" "', insert: '"', after: '"', name: '글자 따옴표 넣기' },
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
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
};

function Icon({ name }) {
  return <svg className="lm-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={ICONS[name]} /></svg>;
}

function mathElement(tree, key) {
  if (typeof tree === 'string') return tree;
  return React.createElement(tree.tag, { key, ...(tree.attrs ?? {}) }, ...tree.children.map((child, index) => mathElement(child, index)));
}

const math = (...children) => ({ tag: 'math', children: [{ tag: 'mrow', children }] });
const mo = (text) => ({ tag: 'mo', children: [text] });

const isAbort = (error) => error?.name === 'AbortError';
const isHeadingRow = (row) => row.kind === 'heading' || (row.kind === 'fixed' && row.block.type === 'heading');
const cellKey = (blockId, rowId, columnId) => `${blockId}|${rowId}|${columnId}`;
const headKey = (blockId, columnId, field) => `${blockId}|h|${columnId}|${field}`;
const isMcdx = (path) => /\.mcdx$/iu.test(String(path ?? ''));

// 계산에 쓰는 내용(계산식 줄과 계산 표). 가져온 뒤 이것이 그대로일 때만 원본 대조를 지금 값의 표시로 붙인다.
const calcSignature = (list) => JSON.stringify(list.map((item) => (item.kind === 'calc' ? item.text : tableCode(item.block))));

const CHECK_LABEL = { match: '원본과 일치', mismatch: '원본과 다름', unsupported: '옮기지 못함', incomparable: '대조 못 함' };
const CHECK_TONE = { match: 'ok', mismatch: 'error', unsupported: 'warning', incomparable: 'neutral' };
// 확인이 필요한 차례: 다름 → 옮기지 못함 → 그 밖의 대조 못 함(원본 오류·오래된 값·모양이 다른 기록 등).
// 저장된 결과가 없을 뿐인 정의(no-stored)는 따로 접어 둔다.
const CHECK_ORDER = { mismatch: 0, unsupported: 1, incomparable: 2 };
const isQuiet = (check) => check.status === 'incomparable' && check.reason === 'no-stored';

function formulaTree(text) {
  try {
    return expressionTree(parseExpression(text.replace(/^\s*=(?!=)/u, '')));
  } catch {
    return null;
  }
}

// 한 줄 아래의 가벼운 안내: 재정의, 단위로 읽은 이름, 다른 절의 정의
function Notes({ ui, notes, refs, onJump }) {
  if (!notes.length && !refs.length) return null;
  return (
    <div className="lm-notes">
      {notes.map((note) => (
        <p className="lm-note" data-kind={note.kind} key={note.message}>
          <span>{note.message}</span>
          {note.target ? <ui.Button variant="ghost" size="sm" onClick={() => onJump(note.target)}>앞선 정의로 이동</ui.Button> : null}
        </p>
      ))}
      {refs.length ? (
        <p className="lm-note" data-kind="ref">
          <span>다른 절의 정의:</span>
          {refs.map((ref) => (
            <ui.Button key={ref.name} variant="ghost" size="sm" aria-label={`${ref.name}의 정의로 이동 (${ref.section})`} title={`‘${ref.section}’ 절의 정의로 이동`} onClick={() => onJump(ref)}>
              {ref.name} · {ref.section}
            </ui.Button>
          ))}
        </p>
      ) : null}
    </div>
  );
}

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
              <span aria-hidden="true">{mathElement(math(mo('='), valueTree(result.shown)))}</span>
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
        aria-label={row.kind === 'table' ? '표 동작' : '줄 동작'}
        title={row.kind === 'table' ? '표 동작' : '줄 동작'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => (open ? onClose() : onOpen(row.key, event.currentTarget))}
      >
        <Icon name="more" />
      </ui.Button>
      <ui.Popover anchor={open ? anchor : null} open={open} onOpenChange={(next, reason) => { if (!next) onClose(reason); }} label={row.kind === 'table' ? '표 동작' : '줄 동작'} side="bottom" align="end" compact>
        <div className="lm-menu" role="group" aria-label={row.kind === 'table' ? '표 동작' : '줄 동작'}>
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
  const [active, setActive] = useState(null); // 초점이 있는 행의 key
  const [selected, setSelected] = useState(null); // 표에서 고른 칸 { blockId, rowId, columnId }
  const [folded, setFolded] = useState(() => new Set()); // 접은 소제목의 id(화면에만 둔다)
  const [tocAnchor, setTocAnchor] = useState(null);
  const [imported, setImported] = useState(null); // MCDX 가져오기: { name, report, signature, keys }
  const [reportOpen, setReportOpen] = useState(true);

  const draftRef = useRef(null);
  const sheetRef = useRef(null);
  const busyRef = useRef(null);
  const history = useRef({ past: [], future: [], last: null });
  const fields = useRef(new Map());
  const focusRequest = useRef(null);
  const lastFocus = useRef(null);
  const known = useRef(new Set()); // 이 화면이 읽거나 쓴 revision(그 알림이 늦게 와도 다시 읽지 않는다)
  const handled = useRef(null); // 마지막으로 처리한 파일 revision 알림(같은 알림은 한 번만 본다)
  const sequence = useRef(0);
  const sheetElement = useRef(null);
  const sourceBlocks = useRef(new Map()); // 마지막으로 읽거나 저장한 문서의 블록(origin별)
  sheetRef.current = sheet;
  busyRef.current = busy;

  const content = useMemo(() => (draft ? savedContent({ title: draft.title, blocks: saveBlocks(draft) }) : null), [draft]);
  const dirty = Boolean(draft && content !== baseline);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  // 계산: 계산식 줄과 계산 표를 위에서 아래로
  const items = useMemo(() => (draft ? sheetItems(draft) : []), [draft]);
  const results = useMemo(() => {
    const evaluated = evaluateSheet(items.map((item) => (item.kind === 'calc' ? item.text : tableItem(item.block))));
    return new Map(items.map((item, index) => [item.key, evaluated[index]]));
  }, [items]);
  const errorOf = (result) => (result?.status === 'error' ? 1 : result?.status === 'table' ? result.errors : 0);
  const errorCount = useMemo(() => [...results.values()].reduce((sum, result) => sum + errorOf(result), 0), [results]);

  // MCDX 대조: 계산 내용이 가져온 때와 같을 때만 줄마다 붙인다. 값을 고친 뒤에는 지금 값의 확인처럼 보이지 않게 뗀다.
  const importCurrent = Boolean(imported && imported.signature === calcSignature(items));
  const importChecks = useMemo(() => {
    const map = new Map();
    if (!imported) return map;
    for (const check of imported.report.checks) {
      const at = imported.keys.get(check.id);
      if (!at?.key) continue;
      if (!map.has(at.key)) map.set(at.key, []);
      map.get(at.key).push({ check, ...at });
    }
    return map;
  }, [imported]);

  // 행마다 속한 절(바로 위 소제목)과 정의의 자리
  const rowList = useMemo(() => (draft ? rows(draft) : []), [draft]);
  const layout = useMemo(() => {
    const sectionOf = new Map();
    let current = null;
    for (const row of rowList) {
      if (isHeadingRow(row)) current = { key: row.key, text: (row.block.text || '').trim() || '제목 없는 절' };
      sectionOf.set(row.key, current);
    }
    const rowOfItem = items.map((item) => (item.kind === 'calc' ? item.key : item.block.id));
    const definitions = new Map();
    items.forEach((item) => {
      const result = results.get(item.key);
      const names = item.kind === 'table'
        ? (result?.columns ?? []).map((column) => column.name).filter(Boolean)
        : result?.parsed?.name ? [result.parsed.name] : [];
      for (const name of names) definitions.set(name, (definitions.get(name) ?? 0) + 1);
    });
    return { sectionOf, rowOfItem, definitions };
  }, [rowList, items, results]);

  const notify = useCallback((kind, message, severity = 'error') => {
    sequence.current += 1;
    setNotifications((list) => [...list.filter((item) => !item.id.startsWith(`${kind}:`)), { id: `${kind}:${sequence.current}`, message, severity }]);
  }, []);
  const clearNotice = useCallback((kind) => setNotifications((list) => list.filter((item) => !item.id.startsWith(`${kind}:`))), []);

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
    setFolded(new Set());
    setSelected(null);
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

  const revealRef = useRef(null); // 접힌 절을 펴는 함수(아래에서 정한다). 저장 전 확인이 쓴다.
  const requestFocus = useCallback((key, caret = 'end', scroll = false) => {
    if (key) focusRequest.current = { key, caret, scroll };
  }, []);

  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    const element = fields.current.get(request.key);
    if (!element) return;
    focusRequest.current = null;
    element.focus();
    if (request.scroll) element.scrollIntoView?.({ block: 'center' });
    if (typeof element.value !== 'string') return;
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
  useLayoutEffect(fitTextareas, [draft, folded, fitTextareas]);
  useEffect(() => {
    if (!sheetElement.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => fitTextareas());
    observer.observe(sheetElement.current);
    return () => observer.disconnect();
  }, [Boolean(draft), fitTextareas]);

  const adoptOpened = useCallback((opened) => {
    sourceBlocks.current = new Map(opened.blocks.map((block) => [block.origin, block]));
    const next = createDraft(opened);
    // 같은 파일을 다시 열면 앞서 읽거나 쓴 revision을 지운다면, 늦게 오는 그 알림을 바깥 변경으로 보고 되풀이해 다시 읽는다.
    const samePath = sheetRef.current?.path === opened.path;
    known.current = samePath ? new Set([...known.current, opened.revision]) : new Set([opened.revision]);
    handled.current = null; // 지금 알림을 새 revision에 견줘 한 번 다시 본다.
    setSheet({ path: opened.path, name: opened.name, revision: opened.revision });
    resetDraft(next);
    setBaseline(savedContent({ title: next.title, blocks: saveBlocks(next) }));
    setExternal(null);
    setFailed(false);
    setImported(null);
    clearNotice('open');
    clearNotice('save');
    setCurrentFile?.(opened.path);
  }, [resetDraft, clearNotice, setCurrentFile]);

  // auto: 바깥 변경을 따라 저절로 다시 읽기. 읽는 사이 사용자가 고쳤으면 늦게 온 내용으로 덮지 않고 충돌로 알린다.
  const openPath = useCallback(async (path, { auto = false } = {}) => {
    const before = draftRef.current;
    setBusy('opening');
    try {
      const opened = await invoke('open', { path });
      if (draftRef.current !== before) {
        // 읽는 사이 고친 초안은 늦게 온 내용으로 덮지 않는다.
        if (auto) setExternal('changed');
        else notify('open', '여는 사이 계산서를 고쳐서 열지 않았습니다. 고친 내용은 그대로입니다. 다시 열면 지금 변경을 버릴지 묻습니다.');
        return;
      }
      adoptOpened(opened);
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
    handled.current = null;
    sourceBlocks.current = new Map();
    setSheet({ path: null, name: null, revision: null });
    resetDraft(next);
    setBaseline(savedContent({ title: next.title, blocks: saveBlocks(next) }));
    setExternal(null);
    setFailed(false);
    setImported(null);
    setCurrentFile?.(null);
    requestFocus(template === BLANK ? rows(next)[0]?.key : TITLE_KEY, 'end');
  }, [askDiscard, resetDraft, setCurrentFile, requestFocus]);

  // MCDX 가져오기: 고른 파일을 새 계산서(아직 저장 안 함)로 연다. 열린 계산서·파일과 섞지 않고 원본 파일은 건드리지 않는다.
  const importPath = useCallback(async (path) => {
    const before = draftRef.current;
    setBusy('importing');
    try {
      const result = await invoke('import', { path });
      if (draftRef.current !== before) {
        notify('open', 'MCDX를 읽는 사이 계산서를 고쳐서 가져온 내용으로 바꾸지 않았습니다. 고친 내용은 그대로입니다.');
        return;
      }
      const next = createDraft({ title: result.title, blocks: result.blocks });
      const keys = new Map();
      const keyOf = (location) => {
        const block = next.blocks[location?.block];
        if (!block) return null;
        if (block.kind === 'calc') return block.lines[location.line ?? 0]?.id ?? null;
        return block.id;
      };
      for (const check of result.report.checks) {
        keys.set(check.id, {
          key: keyOf(check.location), column: check.location?.column ?? null,
          cause: check.cause ? keyOf(check.cause.location) : null, causeColumn: check.cause?.location?.column ?? null,
        });
      }
      known.current = new Set();
      handled.current = null;
      sourceBlocks.current = new Map();
      setSheet({ path: null, name: null, revision: null });
      resetDraft(next);
      setBaseline(savedContent({ title: next.title, blocks: saveBlocks(next) }));
      setExternal(null);
      setFailed(false);
      setCurrentFile?.(null);
      const problems = result.report.checks.some((check) => check.status !== 'match');
      setReportOpen(problems);
      setImported({ name: result.name, report: result.report, signature: calcSignature(sheetItems(next)), keys });
      clearNotice('open');
    } catch (error) {
      notify('open', error?.message || 'MCDX 파일을 가져오지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }, [invoke, resetDraft, setCurrentFile, clearNotice, notify]);

  const pickAndImport = useCallback(async () => {
    let picked;
    try {
      picked = await pickPath({ kind: 'file', extensions: ['.mcdx'] });
    } catch (error) {
      if (!isAbort(error)) notify('open', error?.message || 'MCDX 파일을 고르지 못했습니다.');
      return;
    }
    if (!picked) return;
    if (!(await askDiscard('MCDX를 가져오면 지금 계산서의 저장하지 않은 변경이 사라집니다.'))) return;
    await importPath(picked.path);
  }, [pickPath, askDiscard, importPath, notify]);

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
    const origins = new Map(keptIds.map((id, index) => [id, saved.blocks[index]]));
    // 저장된 표는 저장한 글자를 원래 글자로 삼는다(다음 저장의 비교 기준).
    const rebase = (block) => {
      const savedBlock = origins.get(block.id);
      const origin = savedBlock ? savedBlock.origin : null;
      if (block.kind === 'table' && savedBlock && sent.blocks.some((item) => item === block)) {
        return { ...block, origin, code: savedBlock.code, canonical: canonicalOf(savedBlock.code) };
      }
      // 가져온 그림은 저장 뒤 문서의 고정 블록(그림)이 된다.
      if (block.kind === 'figure' && savedBlock?.kind === 'fixed') return { ...savedBlock, id: block.id };
      return { ...block, origin };
    };
    const remap = (target) => ({ ...target, blocks: target.blocks.map(rebase) });
    const log = history.current;
    log.past = log.past.map(remap);
    log.future = log.future.map(remap);
    const next = remap(draftRef.current);
    draftRef.current = next;
    setDraftState(next);
    known.current.add(saved.revision);
    handled.current = null;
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
    // 보낸 초안 뒤의 입력은 되돌리기 한 번에 저장 전 입력과 묶지 않는다(저장한 값을 건너뛰어 되돌리지 않게).
    history.current.last = null;
    setBusy('saving');
    try {
      const { name } = await invoke('name', { folder: folder.path, title: sent.title });
      const blocks = saveBlocks(sent);
      const receipt = await saveDocument({ name, authoring: authoringFor({ title: sent.title, blocks }), images: authoringImages(blocks), folder: folder.path, open: false });
      const saved = await invoke('open', { path: receipt.path });
      known.current = new Set([saved.revision]);
      handled.current = null;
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
    // 다시 읽으면 뜻이 바뀌는 표 머리는 저장하지 않고 고칠 열로 옮겨 간다(초안은 그대로다).
    const [problem] = tableProblems(draftRef.current);
    if (problem) {
      notify('save', `저장하지 않았습니다. ${problem.message}`);
      revealRef.current?.(problem.blockId);
      requestFocus(headKey(problem.blockId, problem.columnId, problem.message.includes('열 이름') ? 'name' : 'unit'), 'end', true);
      return false;
    }
    if (current.path === null) return createNew();
    if (!dirtyRef.current) return true;
    const sent = draftRef.current;
    history.current.last = null; // 저장 경계 밖 입력을 저장 전 입력과 한 번에 되돌리지 않는다.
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
  }, [createNew, invoke, adoptSaved, notify, requestFocus]);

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
    let alive = true;
    (async () => {
      if (!(await askDiscard('다른 문서를 열면 지금 계산서의 저장하지 않은 변경이 사라집니다.')) || !alive) return;
      if (isMcdx(fileOpen.path)) await importPath(fileOpen.path);
      else await openPath(fileOpen.path);
    })();
    return () => { alive = false; };
  }, [fileOpen?.request]);

  // 다른 곳에서 파일이 바뀌었는지 본다. 고친 것이 없으면 다시 읽고, 있으면 초안을 지키고 알린다.
  useEffect(() => {
    const observed = currentFileRevision;
    if (!observed || !sheet?.path || observed.path !== sheet.path || busy) return;
    const key = `${observed.path}\n${observed.revision}`;
    if (handled.current === key) return;
    handled.current = key;
    if (observed.revision === null) {
      setExternal('missing');
      return;
    }
    if (observed.revision === sheet.revision) {
      // 지금 가진 revision의 알림이 왔으면 그보다 앞의 revision은 더는 기다리지 않는다(나중에 그 내용으로 되돌린 바깥 수정은 변경이다).
      known.current = new Set([observed.revision]);
      if (external === 'missing') setExternal(null);
      return;
    }
    if (known.current.has(observed.revision)) {
      if (external === 'missing') setExternal(null);
      return;
    }
    if (!dirtyRef.current) openPath(sheet.path, { auto: true });
    else setExternal('changed');
  }, [currentFileRevision?.path, currentFileRevision?.revision, sheet?.path, sheet?.revision, busy]);

  // ── 접기와 보이는 행
  // 접은 소제목 아래로 같은 단계 이상의 소제목이 나올 때까지 숨긴다. 계산에는 영향이 없다.
  const visible = useMemo(() => {
    const list = [];
    const hidden = new Map(); // 접은 소제목 key → { rows, errors }
    let hiding = null;
    for (const row of rowList) {
      const level = isHeadingRow(row) ? row.block.level : null;
      if (hiding && level !== null && level <= hiding.level) hiding = null;
      if (hiding) {
        const summary = hidden.get(hiding.key);
        summary.rows += row.kind === 'calc' && !row.text.trim() ? 0 : 1;
        summary.errors += errorOf(results.get(row.key));
        continue;
      }
      list.push(row);
      if (row.kind === 'heading' && folded.has(row.key)) {
        hiding = { key: row.key, level };
        hidden.set(row.key, { rows: 0, errors: 0 });
      }
    }
    return { list, hidden };
  }, [rowList, folded, results]);

  // key 행을 숨기고 있는 접힌 조상 소제목만 편다. 같은 단계의 앞 절이나 무관한 형제 절은 그대로 둔다.
  // openSelf: key 행이 소제목이면 그 절 자신도 편다(목차에서 고를 때).
  const reveal = useCallback((rowKey, openSelf = false) => {
    const list = rows(draftRef.current);
    const at = list.findIndex((row) => row.key === rowKey);
    if (at < 0) return;
    const open = new Set(folded);
    const self = list[at];
    let level = isHeadingRow(self) ? self.block.level : Infinity;
    if (openSelf) open.delete(self.key);
    for (let index = at - 1; index >= 0; index -= 1) {
      const row = list[index];
      if (!isHeadingRow(row) || row.block.level >= level) continue;
      level = row.block.level;
      open.delete(row.key);
    }
    if (open.size !== folded.size) setFolded(open);
  }, [folded]);

  revealRef.current = reveal;

  const toggleFold = useCallback((key) => {
    setFolded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // 정의의 자리로 옮겨 간다. target: { at, column? } (계산 차례의 자리)
  const jumpTo = useCallback((target) => {
    const item = items[target.at];
    if (!item) return;
    const rowKey = item.kind === 'calc' ? item.key : item.block.id;
    reveal(rowKey);
    let field = item.key;
    if (item.kind === 'table') {
      const column = item.block.columns[target.column ?? 0];
      field = column && !item.block.broken ? headKey(item.block.id, column.id, 'name') : null;
    }
    if (field) requestFocus(field, 'end', true);
    else document.getElementById(`${uid}-row-${rowKey}`)?.scrollIntoView({ block: 'center' });
    setHistoryVersion((value) => value + 1);
  }, [items, reveal, requestFocus, uid]);

  // 가져오기 보고에서 고른 행(계산식 줄·표·설명)으로 옮겨 간다. column: 표의 열 차례
  const jumpKey = useCallback((rowKey, column = null) => {
    if (!rowKey) return;
    const current = draftRef.current;
    const row = current ? rows(current).find((item) => item.key === rowKey) : null;
    if (!row) return;
    reveal(rowKey);
    let field = ['calc', 'paragraph', 'heading'].includes(row.kind) ? rowKey : null;
    if (row.kind === 'table') {
      const target = row.block.columns[column ?? 0] ?? row.block.columns[0];
      field = target && !row.block.broken ? headKey(row.block.id, target.id, 'name') : null;
    }
    if (field) requestFocus(field, 'end', true);
    else document.getElementById(`${uid}-row-${rowKey}`)?.scrollIntoView({ block: 'center' });
    setHistoryVersion((value) => value + 1);
  }, [reveal, requestFocus, uid]);

  // ── 편집 동작
  const focusKeyFor = (nextDraft, key) => {
    const table = findTable(nextDraft, key);
    return table && table.columns[0] ? headKey(table.id, table.columns[0].id, 'name') : key;
  };

  const insertBelow = useCallback((key, kind) => {
    const result = insertAfter(draftRef.current, key, kind);
    commit(result.draft);
    requestFocus(focusKeyFor(result.draft, result.focus), 'start');
    setMenu(null);
  }, [commit, requestFocus]);

  const removeRow = useCallback((key) => {
    const current = draftRef.current;
    const result = remove(current, key);
    if (result.draft === current) return;
    commit(result.draft);
    const list = visible.list;
    const at = list.findIndex((row) => row.key === key);
    const editable = (row) => row && row.kind !== 'fixed' && row.kind !== 'table' && row.kind !== 'figure';
    let target = null;
    for (let index = at - 1; index >= 0 && !target; index -= 1) if (editable(list[index])) target = list[index].key;
    for (let index = at + 1; index < list.length && !target; index += 1) if (editable(list[index])) target = list[index].key;
    requestFocus(target ?? TITLE_KEY, 'end');
    setMenu(null);
  }, [commit, requestFocus, visible]);

  const moveRow = useCallback((key, direction, focusKey = key) => {
    const next = move(draftRef.current, key, direction);
    if (!next) return;
    commit(next);
    const element = fields.current.get(focusKey);
    requestFocus(focusKey, element && document.activeElement === element ? element.selectionStart : 'end');
    setMenu(null);
  }, [commit, requestFocus]);

  // 위·아래 행으로 초점을 옮긴다. 표는 위에서 들어오면 머리, 아래에서 들어오면 마지막 행이다.
  const focusNeighbour = useCallback((key, direction, caret) => {
    const list = visible.list.filter((row) => row.kind !== 'fixed' && row.kind !== 'figure');
    const at = list.findIndex((row) => row.key === key);
    const target = at < 0 ? null : list[at + direction];
    if (target?.kind === 'table') {
      const table = target.block;
      if (table.broken || !table.columns.length) return false;
      const lastRow = table.rows.at(-1);
      const column = table.columns[0];
      requestFocus(direction > 0 || !lastRow || column.formula !== null ? headKey(table.id, column.id, 'name') : cellKey(table.id, lastRow.id, column.id), caret);
    } else if (target) requestFocus(target.key, caret);
    else if (direction < 0) requestFocus(TITLE_KEY, caret);
    else return false;
    setHistoryVersion((value) => value + 1); // 초점 요청을 처리하도록 다시 그린다.
    return true;
  }, [requestFocus, visible]);

  const insertSymbol = useCallback((item) => {
    const target = lastFocus.current;
    const element = target && fields.current.get(target.key);
    const calcRow = target && rows(draftRef.current).find((candidate) => candidate.key === target.key && candidate.kind === 'calc');
    const tableField = target?.table;
    if (!element || (!calcRow && !tableField)) {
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
    const chosen = value.slice(start, end);
    const text = value.slice(0, start) + item.insert + chosen + (item.after ?? '') + value.slice(end);
    commit(tableField ? tableField.apply(draftRef.current, text) : setText(draftRef.current, target.key, text));
    const caret = start + item.insert.length + chosen.length;
    lastFocus.current = { ...target, start: caret, end: caret };
    requestFocus(target.key, caret);
  }, [commit, requestFocus]);

  const fieldRef = (key) => (element) => {
    if (element) fields.current.set(key, element);
    else fields.current.delete(key);
  };

  const remember = (key, rowKey, table = null) => (event) => {
    const element = event.currentTarget;
    lastFocus.current = { key, start: element.selectionStart, end: element.selectionEnd, table };
    if (event.type === 'focus' && active !== rowKey) setActive(rowKey);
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

  // ── 계산 표 동작
  const tableRowAt = (block, rowId) => block.rows.findIndex((row) => row.id === rowId);
  const tableColumnAt = (block, columnId) => block.columns.findIndex((column) => column.id === columnId);

  const addTableRow = useCallback((blockId, at, columnId) => {
    const result = insertTableRow(draftRef.current, blockId, at);
    if (!result.rowId) return;
    commit(result.draft);
    const block = findTable(result.draft, blockId);
    const column = block.columns.find((item) => item.id === columnId && item.formula === null) ?? block.columns.find((item) => item.formula === null);
    if (column) requestFocus(cellKey(blockId, result.rowId, column.id), 'start');
    setMenu(null);
  }, [commit, requestFocus]);

  const addTableColumn = useCallback((blockId, at, formula = null) => {
    const result = insertTableColumn(draftRef.current, blockId, at, formula);
    if (!result.columnId) return;
    commit(result.draft);
    requestFocus(headKey(blockId, result.columnId, 'name'), 'start');
    setMenu(null);
  }, [commit, requestFocus]);

  const dropTableRow = useCallback((blockId, rowId) => {
    const block = findTable(draftRef.current, blockId);
    const at = tableRowAt(block, rowId);
    commit(removeTableRow(draftRef.current, blockId, rowId));
    const next = findTable(draftRef.current, blockId);
    const neighbour = next.rows[Math.min(at, next.rows.length - 1)];
    const column = next.columns.find((item) => item.formula === null);
    requestFocus(neighbour && column ? cellKey(blockId, neighbour.id, column.id) : headKey(blockId, next.columns[0].id, 'name'), 'end');
    setSelected(null);
    setMenu(null);
  }, [commit, requestFocus]);

  const dropTableColumn = useCallback((blockId, columnId) => {
    const block = findTable(draftRef.current, blockId);
    const at = tableColumnAt(block, columnId);
    commit(removeTableColumn(draftRef.current, blockId, columnId));
    const next = findTable(draftRef.current, blockId);
    const neighbour = next.columns[Math.max(0, Math.min(at, next.columns.length - 1))];
    requestFocus(headKey(blockId, neighbour.id, 'name'), 'end');
    setSelected(null);
    setMenu(null);
  }, [commit, requestFocus]);

  // 값 열을 수식 열로 바꾸면 칸의 값이 지워진다. 값이 있으면 먼저 묻는다.
  const toggleFormula = useCallback(async (blockId, columnId) => {
    const block = findTable(draftRef.current, blockId);
    const column = block?.columns.find((item) => item.id === columnId);
    if (!column) return;
    setMenu(null);
    if (column.formula === null) {
      const filled = filledCells(block, columnId);
      if (filled) {
        let ok = false;
        try {
          ok = await confirm({
            title: '이 열의 값을 지우고 수식 열로 바꿀까요?',
            message: `‘${column.name || '이름 없는 열'}’ 열에 적힌 값 ${filled}개가 지워집니다. 되돌리기(Ctrl+Z)로 되살릴 수 있습니다.`,
            confirmLabel: '값 지우고 바꾸기',
          });
        } catch (error) {
          if (!isAbort(error)) notify('confirm', error?.message || '확인 창을 열지 못했습니다.');
        }
        if (!ok) return;
      }
      commit(setColumnFormula(draftRef.current, blockId, columnId, ''));
      requestFocus(headKey(blockId, columnId, 'formula'), 'end');
    } else {
      commit(setColumnFormula(draftRef.current, blockId, columnId, null));
      requestFocus(headKey(blockId, columnId, 'name'), 'end');
    }
  }, [commit, confirm, notify, requestFocus]);

  const tableActions = (block) => {
    const pick = selected?.blockId === block.id ? selected : null;
    const hasData = block.columns.some((item) => item.formula === null);
    const rowAt = pick?.rowId ? tableRowAt(block, pick.rowId) : -1;
    const columnAt = pick?.columnId ? tableColumnAt(block, pick.columnId) : -1;
    const column = block.columns[columnAt];
    const list = [];
    if (!block.broken) {
      list.push(
        { id: 'row-above', label: '위에 행 넣기', disabled: !hasData || rowAt < 0, run: () => addTableRow(block.id, rowAt, pick?.columnId) },
        { id: 'row-below', label: '아래에 행 넣기', disabled: !hasData, run: () => addTableRow(block.id, rowAt < 0 ? block.rows.length : rowAt + 1, pick?.columnId) },
        { id: 'row-remove', label: rowAt < 0 ? '행 지우기 (칸을 고르세요)' : `${rowAt + 1}행 지우기`, disabled: !hasData || rowAt < 0, run: () => dropTableRow(block.id, pick.rowId) },
        { id: 'sep-t1', separator: true },
        { id: 'col-left', label: '왼쪽에 열 넣기', disabled: columnAt < 0, run: () => addTableColumn(block.id, columnAt) },
        { id: 'col-right', label: '오른쪽에 열 넣기', run: () => addTableColumn(block.id, columnAt < 0 ? block.columns.length : columnAt + 1) },
        { id: 'col-formula', label: '오른쪽에 수식 열 넣기', run: () => addTableColumn(block.id, columnAt < 0 ? block.columns.length : columnAt + 1, '') },
        { id: 'col-kind', label: column?.formula === null || !column ? '이 열을 수식 열로 바꾸기' : '이 열을 값 열로 바꾸기', disabled: !column, run: () => toggleFormula(block.id, column.id) },
        { id: 'col-move-left', label: '열을 왼쪽으로', disabled: columnAt <= 0, run: () => { commit(moveTableColumn(draftRef.current, block.id, column.id, -1)); setMenu(null); } },
        { id: 'col-move-right', label: '열을 오른쪽으로', disabled: columnAt < 0 || columnAt >= block.columns.length - 1, run: () => { commit(moveTableColumn(draftRef.current, block.id, column.id, 1)); setMenu(null); } },
        { id: 'col-remove', label: column ? `‘${column.name || `${columnAt + 1}열`}’ 열 지우기` : '열 지우기 (칸을 고르세요)', disabled: !column || block.columns.length <= 1, run: () => dropTableColumn(block.id, column.id) },
        { id: 'sep-t2', separator: true },
      );
    }
    return list;
  };

  const menuActions = (row) => {
    const current = draftRef.current;
    const insert = [
      { id: 'calc', label: '아래에 계산식 넣기', run: () => insertBelow(row.key, 'calc') },
      { id: 'table', label: '아래에 계산 표 넣기', run: () => insertBelow(row.key, 'table') },
      { id: 'paragraph', label: '아래에 설명 넣기', run: () => insertBelow(row.key, 'paragraph') },
      { id: 'heading', label: '아래에 소제목 넣기', run: () => insertBelow(row.key, 'heading') },
    ];
    if (row.kind === 'fixed') return insert;
    return [
      ...(row.kind === 'table' ? tableActions(row.block) : []),
      { id: 'up', label: row.kind === 'table' ? '표를 위로 옮기기 (Alt+↑)' : '위로 옮기기 (Alt+↑)', disabled: !move(current, row.key, -1), run: () => moveRow(row.key, -1) },
      { id: 'down', label: row.kind === 'table' ? '표를 아래로 옮기기 (Alt+↓)' : '아래로 옮기기 (Alt+↓)', disabled: !move(current, row.key, 1), run: () => moveRow(row.key, 1) },
      { id: 'sep1', separator: true },
      ...insert,
      { id: 'sep2', separator: true },
      { id: 'remove', label: row.kind === 'table' ? '표 지우기' : '지우기', run: () => removeRow(row.key) },
    ];
  };

  // ── 머리
  const log = history.current;
  let status = null;
  if (busy === 'opening') status = <ui.Status tone="progress" label="여는 중" />;
  else if (busy === 'importing') status = <ui.Status tone="progress" label="MCDX 가져오는 중" />;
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
      <ui.Button onClick={pickAndImport} disabled={Boolean(busy)}>MCDX 가져오기</ui.Button>
      <ui.Button onClick={() => startNew(BLANK)} disabled={Boolean(busy)}>새 계산서</ui.Button>
      <ui.Button variant="default" onClick={save} disabled={Boolean(busy) || (sheet?.path !== null && !dirty)}>저장</ui.Button>
    </>
  ) : null;

  // ── 안내: 재정의·단위로 읽은 이름은 늘 보이고, 단위와 같은 이름·다른 절의 정의는 초점이 있는 행에서 보인다.
  const notesFor = (rowKey, result, column = null) => {
    if (!result) return { notes: [], refs: [] };
    const focused = active === rowKey;
    const notes = (result.warnings ?? []).filter((note) => (note.kind !== 'unit-clash' || focused) && (column === null || note.column === undefined || note.column === column));
    const here = layout.sectionOf.get(rowKey);
    const refs = [];
    for (const ref of result.refs ?? []) {
      const defRow = layout.rowOfItem[ref.at];
      const there = layout.sectionOf.get(defRow);
      if (!there || there.key === here?.key) continue;
      if (!focused && (layout.definitions.get(ref.name) ?? 0) < 2) continue;
      refs.push({ ...ref, section: there.text });
    }
    return { notes, refs };
  };

  // ── MCDX 대조 표시(줄 아래)
  const importNotes = (rowKey) => {
    const list = importCurrent ? importChecks.get(rowKey)?.filter(({ check }) => !isQuiet(check)) : null;
    if (!list?.length) return null;
    return (
      <div className="lm-notes">
        {list.map(({ check, cause }) => (
          <p className="lm-note lm-import-note" data-kind="import" data-status={check.status} key={check.id}>
            <span className="lm-import-tag" data-tone={CHECK_TONE[check.status]}>{CHECK_LABEL[check.status]}</span>
            {check.status === 'match' ? null : <span>{check.message}</span>}
            {cause && cause !== rowKey ? <ui.Button variant="ghost" size="sm" onClick={() => jumpKey(cause, imported.keys.get(check.id)?.causeColumn ?? null)}>첫 원인으로 이동</ui.Button> : null}
          </p>
        ))}
      </div>
    );
  };

  const renderImport = () => {
    if (!imported || !draft) return null;
    const { report, name } = imported;
    const { summary } = report;
    const { verified } = summary;
    const problems = report.checks.filter((check) => check.status !== 'match' && !isQuiet(check))
      .sort((a, b) => CHECK_ORDER[a.status] - CHECK_ORDER[b.status]);
    const quiet = report.checks.filter(isQuiet);
    const noResults = !summary.results;
    const where = (check) => imported.keys.get(check.id) ?? {};
    const counts = [
      ['구역', summary.sections], ['수식', summary.math], ['결과 확인', summary.evals], ['함수', summary.functions],
      ['설명', summary.texts], ['그림', summary.figures], ['표', summary.tables], ['판정 표', summary.judgmentTables], ['Excel 입력', summary.excelInputs], ['Excel 출력', summary.excelOutputs], ['옮기지 못함', summary.unsupported],
    ].filter(([, count]) => count);
    return (
      <section className="lm-import" aria-label="MCDX 가져오기 결과">
        <div className="lm-import-head">
          <ui.Button variant="ghost" size="icon" aria-expanded={reportOpen} aria-label={reportOpen ? '가져오기 결과 접기' : '가져오기 결과 펼치기'} title={reportOpen ? '접기' : '펼치기'} onClick={() => setReportOpen((open) => !open)}>
            <Icon name={reportOpen ? 'down' : 'right'} />
          </ui.Button>
          <span className="lm-import-title">{`‘${name}’에서 가져옴`}</span>
          <span className="lm-import-counts">
            {noResults ? <span className="lm-import-tag" data-tone="neutral">대조할 저장 결과 없음</span> : (['match', 'mismatch', 'unsupported', 'incomparable']).map((status) => (
              <span key={status} className="lm-import-tag" data-tone={CHECK_TONE[status]}>{`${CHECK_LABEL[status]} ${verified[status]}`}</span>
            ))}
          </span>
          <ui.Button variant="ghost" size="sm" onClick={() => setImported(null)}>결과 닫기</ui.Button>
        </div>
        {!importCurrent ? <p className="lm-import-stale">계산 내용을 고쳐 지금 값은 가져올 때와 다릅니다. 아래 대조는 가져올 때의 결과이며 지금 값을 확인한 것이 아닙니다.</p> : null}
        {reportOpen ? (
          <div className="lm-import-body">
            <p className="lm-import-line">{counts.map(([label, count]) => `${label} ${count}`).join(' · ') || '옮긴 내용이 없습니다.'}</p>
            {noResults ? <p className="lm-import-line">원본에 저장된 결과가 없어 대조할 자료가 없습니다. 값은 다시 계산만 했습니다.</p> : null}
            {problems.length ? (
              <ul className="lm-import-list" aria-label="원본과 맞춰 보지 못했거나 다른 곳">
                {problems.map((check) => {
                  const at = where(check);
                  return (
                    <li key={check.id}>
                      <span className="lm-import-tag" data-tone={CHECK_TONE[check.status]}>{CHECK_LABEL[check.status]}</span>
                      <span className="lm-import-text">{check.text || check.name || '식'}</span>
                      <span className="lm-import-message">{check.message}</span>
                      {at.key ? <ui.Button variant="ghost" size="sm" onClick={() => jumpKey(at.key, at.column)}>식으로 이동</ui.Button> : null}
                      {at.cause && at.cause !== at.key ? <ui.Button variant="ghost" size="sm" onClick={() => jumpKey(at.cause, at.causeColumn)}>첫 원인으로 이동</ui.Button> : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {!problems.length && !noResults ? <p className="lm-import-line">{verified.match ? `저장된 결과가 있는 ${verified.match}곳은 원본과 같습니다. 확인이 필요한 곳은 없습니다.` : '확인이 필요한 곳은 없습니다.'}</p> : null}
            {quiet.length && !noResults ? (
              <details className="lm-import-events">
                <summary>{`저장된 결과가 없어 대조하지 않은 정의 ${quiet.length}곳`}</summary>
                <ul>{quiet.map((check) => <li key={check.id}>{`${check.text || check.name || '식'} — ${check.message}`}</li>)}</ul>
              </details>
            ) : null}
            {report.excel.length ? (
              <ul className="lm-import-list" aria-label="Excel 입력">
                {report.excel.map((entry) => (
                  <li key={`${entry.component}-${entry.cell}`}>
                    <span className="lm-import-text">{`Excel ${entry.component} · ${entry.cell}`}</span>
                    <span className="lm-import-message">{entry.status === 'ok' ? `가져올 때 값: ${entry.recomputed}` : entry.recomputed ?? '계산하지 못함'}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {report.events.length ? (
              <details className="lm-import-events">
                <summary>{`변환 기록 ${report.events.length}건`}</summary>
                <ul>{report.events.map((event, index) => <li key={index}>{event.message}</li>)}</ul>
              </details>
            ) : null}
          </div>
        ) : null}
      </section>
    );
  };

  // ── 계산 표
  const renderTable = (row, rowMenu) => {
    const { block } = row;
    const result = results.get(block.id);
    const { notes, refs } = notesFor(row.key, result);
    if (block.broken) {
      return (
        <div className="lm-row" key={row.key} id={`${uid}-row-${row.key}`}>
          <div className="lm-table" role="group" aria-label="계산 표 (읽지 못함)">
            <div className="lm-fixed">
              <span className="lm-fixed-label">계산 표</span>
              <span className="lm-fixed-text">읽지 못해 계산하지 않고 그대로 둡니다. {block.broken} 문서 탭에서 고칩니다.</span>
            </div>
          </div>
          {rowMenu}
        </div>
      );
    }
    const columns = block.columns;
    const columnResults = result?.columns ?? [];
    const hasData = columns.some((column) => column.formula === null);
    const rowCount = hasData ? block.rows.length : (result?.rows ?? 0);
    const pick = selected?.blockId === block.id ? selected : null;
    const label = columns.map((column) => column.name).filter(Boolean).join(', ');

    const dataRows = hasData
      ? block.rows.map((item, index) => ({ id: item.id, index, cells: item.cells }))
      : Array.from({ length: rowCount }, (_, index) => ({ id: index, index, cells: {} }));
    const go = (rowIndex, columnIndex, caret) => {
      const column = columns[columnIndex];
      if (!column) return false;
      if (rowIndex >= rowCount) return focusNeighbour(row.key, 1, 'end');
      if (rowIndex < 0) requestFocus(headKey(block.id, column.id, column.formula !== null ? 'formula' : 'unit'), caret);
      else requestFocus(cellKey(block.id, dataRows[rowIndex].id, column.id), caret);
      setHistoryVersion((value) => value + 1);
      return true;
    };

    const gridKeyDown = (rowIndex, columnIndex, field) => (event) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      const element = event.currentTarget;
      const text = typeof element.value === 'string' ? element.value : '';
      const atStart = typeof element.selectionStart !== 'number' || (element.selectionStart === 0 && element.selectionEnd === 0);
      const atEnd = typeof element.selectionEnd !== 'number' || (element.selectionStart === text.length && element.selectionEnd === text.length);
      if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
        event.preventDefault();
        const button = element.closest('.lm-row')?.querySelector('[data-row-menu]');
        if (button) setMenu({ key: row.key, anchor: button });
        return;
      }
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        moveRow(row.key, event.key === 'ArrowUp' ? -1 : 1, lastFocus.current?.key ?? row.key);
        return;
      }
      const header = field !== null;
      const headerOrder = columns[columnIndex]?.formula !== null ? ['name', 'unit', 'formula'] : ['name', 'unit'];
      if (event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey)) {
        event.preventDefault();
        if (header) {
          const at = headerOrder.indexOf(field);
          if (at > 0) requestFocus(headKey(block.id, columns[columnIndex].id, headerOrder[at - 1]), 'end');
          else focusNeighbour(row.key, -1, 'end');
          setHistoryVersion((value) => value + 1);
        } else go(rowIndex - 1, columnIndex, 'end');
        return;
      }
      if (event.key === 'ArrowDown' || (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey)) {
        event.preventDefault();
        if (header) {
          const at = headerOrder.indexOf(field);
          if (at < headerOrder.length - 1) {
            requestFocus(headKey(block.id, columns[columnIndex].id, headerOrder[at + 1]), 'end');
            setHistoryVersion((value) => value + 1);
          } else if (rowCount) go(0, columnIndex, 'end');
          else if (hasData) addTableRow(block.id, 0, columns[columnIndex].id);
          else focusNeighbour(row.key, 1, 'end');
          return;
        }
        if (rowIndex + 1 < rowCount) go(rowIndex + 1, columnIndex, 'end');
        else if (event.key === 'Enter' && hasData) addTableRow(block.id, rowCount, columns[columnIndex].id);
        else focusNeighbour(row.key, 1, 'end');
        return;
      }
      if (event.key === 'ArrowLeft' && atStart && !event.shiftKey && columnIndex > 0) {
        event.preventDefault();
        if (header) requestFocus(headKey(block.id, columns[columnIndex - 1].id, 'name'), 'end');
        else go(rowIndex, columnIndex - 1, 'end');
        setHistoryVersion((value) => value + 1);
        return;
      }
      if (event.key === 'ArrowRight' && atEnd && !event.shiftKey && columnIndex < columns.length - 1) {
        event.preventDefault();
        if (header) requestFocus(headKey(block.id, columns[columnIndex + 1].id, 'name'), 'start');
        else go(rowIndex, columnIndex + 1, 'start');
        setHistoryVersion((value) => value + 1);
      }
    };

    const headField = (column, columnIndex, field, placeholder, labelText) => {
      const key = headKey(block.id, column.id, field);
      const apply = (current, text) => setColumn(current, block.id, column.id, field, text);
      return (
        <input
          ref={fieldRef(key)}
          className={`lm-cell-input lm-head-${field}`}
          value={column[field] ?? ''}
          placeholder={placeholder}
          aria-label={labelText}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            commit(apply(draftRef.current, event.target.value), `text:${key}`);
            lastFocus.current = { key, start: event.target.selectionStart, end: event.target.selectionEnd, table: { apply } };
          }}
          onFocus={(event) => { remember(key, row.key, { apply })(event); setSelected({ blockId: block.id, rowId: null, columnId: column.id }); }}
          onSelect={remember(key, row.key, { apply })}
          onKeyDown={gridKeyDown(-1, columnIndex, field)}
        />
      );
    };

    const columnName = (column, columnIndex) => column.name.trim() || `${columnIndex + 1}열`;
    const detail = (() => {
      if (!pick) return null;
      const columnIndex = tableColumnAt(block, pick.columnId);
      const column = columns[columnIndex];
      const columnResult = columnResults[columnIndex];
      if (!column || !columnResult) return null;
      const rowIndex = pick.rowId === null ? -1 : hasData ? tableRowAt(block, pick.rowId) : Number(pick.rowId);
      const cell = rowIndex >= 0 ? columnResult.cells[rowIndex] : null;
      const nameNode = column.name.trim() ? nameTree(column.name.trim()) : { tag: 'mi', children: [columnName(column, columnIndex)] };
      const parts = [];
      if (rowIndex >= 0) {
        const element = { tag: 'msub', children: [nameNode, { tag: 'mrow', children: [mo('['), { tag: 'mn', children: [String(rowIndex + 1)] }, mo(']')] }] };
        const input = column.formula === null ? String(block.rows[rowIndex]?.cells[column.id] ?? '').trim() : null;
        parts.push(
          <span className="lm-detail-item" key="cell">
            <span className="lm-math" aria-hidden="true">{mathElement(math(element, ...(cell?.status === 'ok' ? [mo('='), valueTree(cell.shown)] : [])))}</span>
            <span className="lm-visually-hidden">{`${columnName(column, columnIndex)}의 ${rowIndex + 1}번째 원소${cell?.status === 'ok' ? ` ${resultText(cell.shown)}` : ''}`}</span>
            {input && cell?.formula ? <span className="lm-detail-input">입력 {input}</span> : null}
          </span>,
        );
        if (cell?.status === 'error') parts.push(<span className="lm-error" key="error">{cell.message}</span>);
      }
      if (column.formula !== null) {
        const tree = formulaTree(column.formula);
        if (tree) {
          parts.push(
            <span className="lm-detail-item" key="formula">
              <span className="lm-detail-label">수식</span>
              <span className="lm-math">{mathElement(math(nameNode, mo('='), tree))}</span>
            </span>,
          );
        }
      }
      if (columnResult.status === 'pending') parts.push(<span className="lm-detail-label" key="pending">{`${columnName(column, columnIndex)}: ${columnResult.message}`}</span>);
      if (columnResult.status === 'ok' && columnResult.shown) {
        parts.push(
          <span className="lm-detail-item lm-detail-vector" key="vector">
            <span className="lm-math" aria-hidden="true">{mathElement(math(nameNode, mo('='), valueTree(columnResult.shown)))}</span>
            <span className="lm-visually-hidden">{`${columnName(column, columnIndex)} = ${resultText(columnResult.shown)}`}</span>
          </span>,
        );
      }
      return parts.length ? <div className="lm-table-detail" aria-live="polite">{parts}</div> : null;
    })();

    return (
      <div className="lm-row" key={row.key} id={`${uid}-row-${row.key}`}>
        <div className="lm-table" role="group" aria-label={label ? `계산 표: ${label}` : '계산 표'}>
          <div className="lm-table-scroll">
            <table className="lm-grid">
              <thead>
                <tr>
                  <th className="lm-grid-index" scope="col"><span className="lm-visually-hidden">행 번호</span></th>
                  {columns.map((column, columnIndex) => {
                    const columnResult = columnResults[columnIndex];
                    const invalid = columnResult?.status === 'error';
                    const errorId = `${uid}-col-${column.id}`;
                    const name = columnName(column, columnIndex);
                    return (
                      <th scope="col" key={column.id} className="lm-grid-head" data-formula={column.formula !== null ? 'true' : undefined} aria-invalid={invalid ? true : undefined}>
                        <div className="lm-head-fields">
                          {headField(column, columnIndex, 'name', '이름', `${columnIndex + 1}열 이름`)}
                          {headField(column, columnIndex, 'unit', '단위', `${name} 열 단위`)}
                          {column.formula !== null ? headField(column, columnIndex, 'formula', '수식 (예: 거리 / t)', `${name} 열 수식`) : null}
                        </div>
                        {invalid ? <p className="lm-cell-error" id={errorId}>{columnResult.message}</p> : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {dataRows.map((item) => (
                  <tr key={item.id}>
                    <th scope="row" className="lm-grid-index">{item.index + 1}</th>
                    {columns.map((column, columnIndex) => {
                      const key = cellKey(block.id, item.id, column.id);
                      const cell = columnResults[columnIndex]?.cells[item.index];
                      const chosen = pick && pick.rowId === item.id && pick.columnId === column.id;
                      const name = columnName(column, columnIndex);
                      if (column.formula !== null) {
                        return (
                          <td key={column.id} className="lm-grid-cell" data-kind="formula" data-selected={chosen ? 'true' : undefined}>
                            <div
                              ref={fieldRef(key)}
                              className="lm-cell-output"
                              tabIndex={0}
                              role="textbox"
                              aria-readonly="true"
                              aria-label={`${name} ${item.index + 1}행 (수식 결과)`}
                              aria-invalid={cell?.status === 'error' ? true : undefined}
                              data-tone={cell?.shown && 'bool' in cell.shown ? String(cell.shown.bool) : undefined}
                              title={cell?.status === 'error' ? cell.message : undefined}
                              onFocus={() => { setSelected({ blockId: block.id, rowId: item.id, columnId: column.id }); if (active !== row.key) setActive(row.key); }}
                              onKeyDown={gridKeyDown(item.index, columnIndex, null)}
                            >
                              {cell?.status === 'ok' ? resultText(cell.shown) : cell?.status === 'error' ? '오류' : ''}
                            </div>
                          </td>
                        );
                      }
                      const raw = String(item.cells[column.id] ?? '');
                      // 고른 칸이라도 본문의 다른 줄로 초점이 옮겨 갔으면(active가 이 표가 아니면) 계산한 값을 보인다.
                      const computed = cell?.status === 'ok' && cell.formula && !(chosen && active === row.key);
                      const apply = (current, text) => setCell(current, block.id, item.id, column.id, text);
                      return (
                        <td key={column.id} className="lm-grid-cell" data-kind={raw.trim().startsWith('=') ? 'expr' : undefined} data-selected={chosen ? 'true' : undefined}>
                          <input
                            ref={fieldRef(key)}
                            className="lm-cell-input"
                            value={computed ? resultText(cell.shown) : raw}
                            aria-label={`${name} ${item.index + 1}행`}
                            aria-invalid={cell?.status === 'error' ? true : undefined}
                            title={cell?.status === 'error' ? cell.message : raw.trim().startsWith('=') ? raw : undefined}
                            spellCheck={false}
                            autoComplete="off"
                            onChange={(event) => {
                              commit(apply(draftRef.current, event.target.value), `text:${key}`);
                              lastFocus.current = { key, start: event.target.selectionStart, end: event.target.selectionEnd, table: { apply } };
                            }}
                            onFocus={(event) => { remember(key, row.key, { apply })(event); setSelected({ blockId: block.id, rowId: item.id, columnId: column.id }); }}
                            onSelect={remember(key, row.key, { apply })}
                            onKeyDown={gridKeyDown(item.index, columnIndex, null)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lm-table-foot">
            {hasData ? <ui.Button variant="ghost" size="sm" onClick={() => addTableRow(block.id, block.rows.length, pick?.columnId)}>행 추가</ui.Button> : null}
            <ui.Button variant="ghost" size="sm" onClick={() => addTableColumn(block.id, columns.length)}>값 열 추가</ui.Button>
            <ui.Button variant="ghost" size="sm" onClick={() => addTableColumn(block.id, columns.length, '')}>수식 열 추가</ui.Button>
          </div>
          {detail}
          <Notes ui={ui} notes={notes} refs={refs} onJump={jumpTo} />
          {importNotes(row.key)}
        </div>
        {rowMenu}
      </div>
    );
  };

  // ── 본문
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
          if (reason === 'escape' && row.kind !== 'fixed') setTimeout(() => (fields.current.get(lastFocus.current?.key) ?? fields.current.get(row.key))?.focus(), 0);
        }}
        actions={menuOpen ? menuActions(row) : []}
      />
    );
    if (row.kind === 'table') return renderTable(row, rowMenu);
    if (row.kind === 'figure') {
      const { block } = row;
      return (
        <div className="lm-row" key={row.key} id={`${uid}-row-${row.key}`}>
          <figure className="lm-figure" aria-label="가져온 그림 (저장하면 문서 그림이 됨)">
            <img src={`data:${block.image.mime};base64,${block.image.base64}`} alt={block.alt || '가져온 그림'} />
            <figcaption className="lm-fixed-label">그림 · 저장하면 문서 그림으로 넣습니다</figcaption>
          </figure>
          {rowMenu}
        </div>
      );
    }
    if (row.kind === 'fixed') {
      const { block } = row;
      return (
        <div className="lm-row" key={row.key} id={`${uid}-row-${row.key}`}>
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
      onFocus: remember(row.key, row.key),
      onSelect: remember(row.key, row.key),
      spellCheck: false,
    };
    if (row.kind === 'heading') {
      const isFolded = folded.has(row.key);
      const summary = visible.hidden.get(row.key);
      const title = row.block.text.trim() || '제목 없는 절';
      return (
        <div className="lm-row lm-row-heading" key={row.key} id={`${uid}-row-${row.key}`} data-level={row.block.level}>
          <div className="lm-heading">
            <ui.Button variant="ghost" size="icon" aria-expanded={!isFolded} aria-label={`‘${title}’ ${isFolded ? '펼치기' : '접기'}`} title={isFolded ? '펼치기' : '접기'} onClick={() => toggleFold(row.key)}>
              <Icon name={isFolded ? 'right' : 'down'} />
            </ui.Button>
            <input {...common} className="lm-field lm-field-heading" data-level={row.block.level} value={row.block.text} placeholder="소제목" aria-label="소제목" />
            {isFolded && summary ? (
              <span className="lm-fold-summary">
                {`${summary.rows}줄 접힘`}
                {summary.errors ? <span className="lm-fold-errors">{` · 오류 ${summary.errors}`}</span> : null}
              </span>
            ) : null}
          </div>
          {rowMenu}
        </div>
      );
    }
    if (row.kind === 'paragraph') {
      return (
        <div className="lm-row" key={row.key} id={`${uid}-row-${row.key}`}>
          <textarea {...common} spellCheck className="lm-field lm-field-paragraph" rows={1} value={row.block.text} placeholder="설명" aria-label="설명" />
          {rowMenu}
        </div>
      );
    }
    const result = results.get(row.key);
    const errorId = `${uid}-error-${index}`;
    const invalid = result?.status === 'error';
    const { notes, refs } = notesFor(row.key, result);
    return (
      <div className="lm-row" key={row.key} id={`${uid}-row-${row.key}`}>
        <div className="lm-calc-wrap">
          <div className="lm-calc">
            <input
              {...common}
              className="lm-field lm-field-calc"
              value={row.text}
              placeholder="예: 거리 := 120 m"
              aria-label="계산식"
              aria-invalid={invalid ? true : undefined}
              aria-describedby={invalid ? errorId : undefined}
              autoComplete="off"
              autoCapitalize="off"
            />
            <CalcResult result={result} errorId={errorId} />
          </div>
          <Notes ui={ui} notes={notes} refs={refs} onJump={jumpTo} />
          {importNotes(row.key)}
        </div>
        {rowMenu}
      </div>
    );
  };

  // 목차: 소제목 목록에서 고르면 그 절로 옮겨 간다(접혀 있으면 편다).
  const headings = rowList.filter(isHeadingRow);
  const goToHeading = (row) => {
    setTocAnchor(null);
    reveal(row.key, true);
    if (row.kind === 'heading') requestFocus(row.key, 'end', true);
    else document.getElementById(`${uid}-row-${row.key}`)?.scrollIntoView({ block: 'center' });
    setHistoryVersion((value) => value + 1);
  };
  const minLevel = Math.min(...headings.map((row) => row.block.level));

  const lastKey = rowList.at(-1)?.key ?? null;
  return (
    <ui.ScreenLayout details={draft ? (sheet?.name ?? '새 계산서') : undefined} description={HELP} status={statusArea} actions={actions}>
      <style>{styleText}</style>
      <ui.Notifications items={notifications} />
      <div className="lm-root" onKeyDown={onRootKeyDown}>
        {!draft && busy === 'opening' ? <ui.InPlaceStatus>문서를 여는 중입니다.</ui.InPlaceStatus> : null}
        {!draft && busy === 'importing' ? <ui.InPlaceStatus>MCDX 파일을 읽어 계산서로 옮기는 중입니다.</ui.InPlaceStatus> : null}
        {!draft && busy !== 'opening' && busy !== 'importing' ? (
          <ui.EmptyState
            title="계산서를 새로 만들거나 문서를 여세요"
            description="리치오 문서를 계산서로 열면 설명과 단위가 있는 계산식·계산 표를 한 장에서 고치고 결과를 바로 봅니다. Mathcad Prime 파일(.mcdx)은 가져와 고칠 수 있는 계산서로 옮깁니다. 처음이면 예제로 시작해 값을 바꿔 보세요."
            action={(
              <div className="lm-add">
                <ui.Button variant="default" onClick={() => startNew(BLANK)}>새 계산서</ui.Button>
                <ui.Button onClick={() => startNew(EXAMPLE)}>예제로 시작</ui.Button>
                <ui.Button onClick={pickAndOpen}>문서 열기</ui.Button>
                <ui.Button onClick={pickAndImport}>MCDX 가져오기</ui.Button>
              </div>
            )}
          />
        ) : null}
        {draft ? (
          <>
            <div className="lm-palette" role="toolbar" aria-label="기호 넣기">
              {headings.length ? (
                <>
                  <ui.Button variant="ghost" size="sm" aria-haspopup="dialog" aria-expanded={Boolean(tocAnchor)} onClick={(event) => setTocAnchor(tocAnchor ? null : event.currentTarget)}>
                    <Icon name="list" /> 목차
                  </ui.Button>
                  <ui.Popover anchor={tocAnchor} open={Boolean(tocAnchor)} onOpenChange={(next) => { if (!next) setTocAnchor(null); }} label="목차" side="bottom" align="start" compact>
                    <nav className="lm-toc" aria-label="목차">
                      {headings.map((row) => (
                        <ui.Button key={row.key} variant="ghost" size="sm" onClick={() => goToHeading(row)}>
                          <span className="lm-toc-item" style={{ paddingInlineStart: `${(row.block.level - minLevel) * 1}rem` }}>{(row.block.text || '').trim() || '제목 없는 절'}</span>
                          {visible.hidden.get(row.key)?.errors ? <span className="lm-fold-errors">{` · 오류 ${visible.hidden.get(row.key).errors}`}</span> : null}
                        </ui.Button>
                      ))}
                    </nav>
                  </ui.Popover>
                  <span className="lm-palette-sep" aria-hidden="true" />
                </>
              ) : null}
              <span className="lm-palette-label" aria-hidden="true">넣기</span>
              {PALETTE.map((item) => (
                <ui.Button key={item.name} variant="ghost" size="sm" aria-label={item.name} title={item.name} onMouseDown={(event) => event.preventDefault()} onClick={() => insertSymbol(item)}>
                  {item.label}
                </ui.Button>
              ))}
            </div>
            {renderImport()}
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
                  if (event.key === 'Enter' || event.key === 'ArrowDown') {
                    event.preventDefault();
                    const first = visible.list.find((row) => row.kind !== 'fixed' && row.kind !== 'table' && row.kind !== 'figure');
                    if (first) requestFocus(first.key, 'end');
                    else if (event.key === 'Enter') insertBelow(null, 'calc');
                    setHistoryVersion((value) => value + 1);
                  }
                }}
              />
              {visible.list.map(renderRow)}
              <div className="lm-add">
                <ui.Button size="sm" onClick={() => insertBelow(lastKey, 'calc')}>계산식 넣기</ui.Button>
                <ui.Button size="sm" onClick={() => insertBelow(lastKey, 'table')}>계산 표 넣기</ui.Button>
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
