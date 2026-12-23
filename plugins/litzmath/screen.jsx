import styleText from './screen-style.mjs';
import typesetStyle from './typeset-style.mjs';
import { evaluateSheet, resultText } from './calc/evaluate.mjs';
import { expressionTree, nameTree, valueTree } from './calc/mathml.mjs';
import { asDefinition, asTyped, blockChoices, literalSpan, repair, scrubbed, suggestions, unitChoices, verdictTone, withResultUnit } from './entry.mjs';
import { treeTex, typeset, typesetSource } from './typeset.mjs';
import { parseExpression } from './calc/parse.mjs';
import { authoringFor, authoringImages, keptOnSave, savedContent } from './document-model.mjs';
import {
  canonicalOf, createDraft, filledCells, findTable, insertAfter, insertTableColumn, insertTableRow, move, moveTableColumn, remove, removeTableColumn,
  removeTableRow, rows, saveBlocks, setCell, setColumn, setColumnFormula, setText, setTitle, sheetItems, tableCode, tableItem, tableProblems,
} from './draft.mjs';
import { BLANK, EXAMPLES, SPECIMEN } from './example.mjs';
import { CHAPTERS, GUIDE, LESSON_SHEET, STEPS, lessonBase, lessonReady, lessonState } from './lesson.mjs';
import { headerText } from './calc/table.mjs';

// 화면의 JSX는 Screen이 받은 React로 그린다.
let React;

const HISTORY_LIMIT = 200;
const COALESCE_MS = 1500;
const TITLE_KEY = 'title';

const HELP = '처음이면 파일의 튜토리얼을, 쓰는 글자가 궁금하면 쓰는 법을 여세요. 수식을 누르면 그 자리에서 고칩니다. ‘거리 = 120 m’처럼 쓰면 정의가 되고, ‘속력 = 거리 / 시간’처럼 쓰면 결과가 바로 붙습니다. '
  + '결과를 누르면 단위를 바꾸고, 입력한 수를 좌우로 끌면 값이 바뀌며 아래 결과가 따라옵니다. 빈 줄에서 /를 누르면 설명·표·소제목을 넣습니다. '
  + 'Enter 다음 줄, Tab 자동 완성, Alt+↑/↓ 옮기기, Shift+F10 줄 동작, Ctrl+Z 되돌리기, Ctrl+S 저장.';

const ICONS = {
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  open: 'M14 3h7v7M10 14 21 3M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  cross: 'm7 7 10 10M17 7 7 17',
  wide: 'M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3',
};

function Icon({ name }) {
  return <svg className="lm-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={ICONS[name]} /></svg>;
}

// 조판한 수식. 화면 읽기 프로그램에는 옆의 입력칸과 결과 글자가 대신 읽힌다.
function Tex({ tex, className }) {
  return <span className={className ? `lm-tex ${className}` : 'lm-tex'} aria-hidden="true" dangerouslySetInnerHTML={{ __html: typeset(tex) }} />;
}

// 한 줄을 왼쪽(이름)·오른쪽(식)으로 나눈다. 이어진 줄은 등호를 맞춰 세운다.
function linePieces(parsed) {
  if (!parsed) return null;
  if (parsed.kind === 'def') return { left: treeTex(nameTree(parsed.name)), right: treeTex(expressionTree(parsed.expr)) };
  if (parsed.kind === 'fn') return { left: `${treeTex(nameTree(parsed.name))}(${parsed.params.map((param) => treeTex(nameTree(param))).join(',\\,')})`, right: treeTex(expressionTree(parsed.expr)) };
  if (parsed.kind !== 'eval') return null;
  const whole = treeTex(expressionTree(parsed.expr));
  return parsed.expr.t === 'name' ? { left: whole, right: null } : { left: null, right: whole };
}

const shownOf = (result) => (result?.status === 'ok' ? result.shown ?? result.implied ?? null : null);

// 판정이나 글자로 나온 결과
function Verdict({ shown }) {
  const tone = verdictTone(shown);
  return (
    <span className="lm-verdict" data-tone={tone ?? undefined}>
      {tone ? <Icon name={tone === 'ok' ? 'check' : 'cross'} /> : null}
      {resultText(shown)}
    </span>
  );
}

const isWord = (shown) => 'text' in shown || 'bool' in shown;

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

// 표 머리의 이름: 아래첨자를 살려 본문 글꼴로 쓴다.
function headTitle(name) {
  const at = name.indexOf('_');
  return at > 0 && at < name.length - 1 ? <>{name.slice(0, at)}<sub>{name.slice(at + 1)}</sub></> : name;
}

const unitLabel = (unit) => unit.trim().replace(/\^(-?\d+)/gu, (_, digits) => [...digits].map((digit) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[digit] ?? '⁻').join('')).replace(/\*/gu, '·').replace(/ohm/giu, 'Ω').replace(/(^|[·/(])u(?=\p{L})/gu, '$1μ');

// 표 머리에는 식을 한눈에 볼 만큼만 쓴다. 글자로 답하는 판정 식은 갈림 대신 기준만 보인다.
function formulaTex(text) {
  try {
    const parsed = parseExpression(text.replace(/^\s*=(?!=)/u, ''));
    if (parsed.t === 'call' && parsed.fn === 'if' && parsed.args.length === 3 && parsed.args.slice(1).every((arg) => arg.t === 'str')) return treeTex(expressionTree(parsed.args[0]), 'line');
    return `= ${treeTex(expressionTree(parsed), 'line')}`;
  } catch {
    return null;
  }
}

// 안내 글: `치는 글자`, [[누르는 키]], **화면의 이름**
function rich(text) {
  return text.split(/(`[^`]+`|\[\[[^\]]+\]\]|\*\*[^*]+\*\*)/u).map((part, at) => {
    if (part.startsWith('`')) return <code key={at}>{part.slice(1, -1)}</code>;
    if (part.startsWith('[[')) return <kbd key={at}>{part.slice(2, -2)}</kbd>;
    if (part.startsWith('**')) return <strong key={at}>{part.slice(2, -2)}</strong>;
    return part;
  });
}

// ‘쓰는 법’의 한 줄이 본문에서 그려지는 모습
function guideTex(text) {
  const [{ parsed }] = evaluateSheet([asDefinition(text)]);
  const pieces = linePieces(parsed);
  return pieces?.left && pieces.right ? `${pieces.left} = ${pieces.right}` : null;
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

// 목록이 열릴 때 한 번만 보이는 자리로 옮긴다.
const showWhole = (element) => element?.scrollIntoView({ block: 'nearest' });

function RowMenu({ ui, row, open, anchor, onOpen, onClose, actions }) {
  return (
    <div className="lm-row-actions" data-open={open ? 'true' : undefined}>
      <ui.Button
        variant="ghost"
        size="icon"
        data-row-menu=""
        tabIndex={-1}
        aria-label={row.kind === 'table' ? '표 동작' : '줄 동작'}
        title={row.kind === 'table' ? '표 동작' : '줄 동작'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => (open ? onClose() : onOpen(row.key, event.currentTarget))}
      >
        <Icon name="more" />
      </ui.Button>
      {open ? <ui.Popover anchor={anchor} open onOpenChange={(next, reason) => { if (!next) onClose(reason); }} label={row.kind === 'table' ? '표 동작' : '줄 동작'} side="bottom" align="start" compact>
        <div className="lm-menu" role="group" aria-label={row.kind === 'table' ? '표 동작' : '줄 동작'}>
          {actions.map((action) => (action.separator
            ? <div key={action.id} className="lm-menu-separator" role="separator" />
            : (
              <ui.Button key={action.id} variant="ghost" size="sm" disabled={action.disabled} onClick={action.run}>
                {action.label}
              </ui.Button>
            )))}
        </div>
      </ui.Popover> : null}
    </div>
  );
}

export default function Screen(props) {
  React = props.React;
  const { ui, invoke, pickPath, saveDocument, openDocument, confirm, setCurrentFile, setUnsaved, fileOpen, currentFileRevision, storage } = props;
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
  const [tocOpen, setTocOpen] = useState(false); // 좁은 폭에서 펼친 목차
  const [fileMenu, setFileMenu] = useState(null); // ‘파일’ 단추(목록을 열었을 때)
  const [unitMenu, setUnitMenu] = useState(null); // { key, anchor } 결과의 단위를 고르는 중
  const [typing, setTyping] = useState(null); // { key, caret, pick } 치고 있는 자리(자동 완성)
  const [specimen, setSpecimen] = useState(SPECIMEN); // 진입 화면의 견본
  const [imported, setImported] = useState(null); // MCDX 가져오기: { name, report, signature, keys }
  const [reportOpen, setReportOpen] = useState(true);
  const [lesson, setLesson] = useState(null); // 튜토리얼: { at, base }
  const [guide, setGuide] = useState(false); // ‘쓰는 법’을 열었는지. 열면 본문에 친 글자도 보인다

  const [wide, setWide] = useState(false); // 종이를 화면 너비에 맞춰 넓게 볼지. 이 PC의 보기 설정이고 문서에는 남기지 않는다

  useEffect(() => {
    let live = true;
    storage?.get('wide').then((value) => { if (live && value === true) setWide(true); }, () => {});
    return () => { live = false; };
  }, []);
  const toggleWide = () => {
    setWide(!wide);
    storage?.set('wide', !wide).catch(() => {}); // 기억하지 못해도 지금 보기는 바뀐다
  };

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
  // 고치고 있는 줄의 ‘이름 = 식’은 정의로 미리 읽는다. 줄을 떠나거나 저장할 때 글자도 := 로 바꾼다.
  const items = useMemo(() => (draft ? sheetItems(draft).map((item) => (
    item.kind === 'calc' && item.key === active ? { ...item, text: asDefinition(item.text) } : item)) : []), [draft, active]);
  // 고치는 줄의 식이 아직 덜 써졌으면(구문 오류, 치다 만 이름) 아래 계산은 그 줄의 마지막 온전한 식으로 두고 옅게 보인다.
  // 줄을 떠나면 쓴 그대로 계산한다. held: 그렇게 붙잡은 줄 아래의 key
  const goodText = useRef(new Map());
  const { results, held, unfinished } = useMemo(() => {
    const run = (list) => evaluateSheet(list.map((item) => (item.kind === 'calc' ? item.text : tableItem(item.block))));
    const evaluated = run(items);
    const at = items.findIndex((item) => item.kind === 'calc' && item.key === active);
    const waiting = new Set();
    let typingKey = null;
    if (at >= 0) {
      const { key, text } = items[at];
      const own = evaluated[at];
      const partial = own.status !== 'ok' && (!linePieces(own.parsed) || /^정의되지 않은 이름/u.test(own.message ?? ''));
      if (partial) typingKey = key;
      if (!partial) goodText.current.set(key, text);
      else if (goodText.current.has(key)) {
        const kept = run(items.map((item, index) => (index === at ? { ...item, text: goodText.current.get(key) } : item)));
        for (let index = at + 1; index < items.length; index += 1) {
          if (JSON.stringify(kept[index]) === JSON.stringify(evaluated[index])) continue;
          evaluated[index] = kept[index];
          waiting.add(items[index].key);
        }
      }
    }
    return { results: new Map(items.map((item, index) => [item.key, evaluated[index]])), held: waiting, unfinished: typingKey };
  }, [items, active]);
  const errorOf = (result) => (result?.status === 'error' ? 1 : result?.status === 'table' ? result.errors : 0);
  // 아직 덜 친 줄은 오류로 세지 않는다. 줄을 떠나면 센다.
  const errorCount = useMemo(() => [...results].reduce((sum, [key, result]) => sum + (key === unfinished ? 0 : errorOf(result)), 0), [results, unfinished]);

  // 앞서 보인 결과와 달라진 자리는 잠깐 강조한다. 차례가 바뀔 때마다 표시를 새로 그려 한 번만 번쩍인다.
  const seen = useRef(new Map());
  const changes = useMemo(() => {
    const next = new Map();
    const note = (key, text) => {
      const last = seen.current.get(key);
      next.set(key, { text, stamp: last ? last.stamp + (last.text === text ? 0 : 1) : 0 });
    };
    for (const [key, result] of results) {
      if (result?.status === 'table') {
        result.columns.forEach((column, at) => column.cells.forEach((cell, index) => { if (cell?.formula !== undefined || cell?.shown) note(`${key}|${at}|${index}`, cell.shown ? resultText(cell.shown) : ''); }));
      } else if (shownOf(result)) note(key, resultText(shownOf(result)));
    }
    seen.current = next;
    return next;
  }, [results]);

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

  const sitting = useRef(0); // 지금 연 계산서의 번호. 늦게 온 저장 응답이 다른 계산서에 묶이지 않게 견준다
  const resetDraft = useCallback((next) => {
    sitting.current += 1;
    history.current = { past: [], future: [], last: null };
    setHistoryVersion((value) => value + 1);
    draftRef.current = next;
    setDraftState(next);
    setFolded(new Set());
    setSelected(null);
    setActive(null);
    setTyping(null);
    seen.current = new Map();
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

  // 줄을 떠난 뒤에도 초점은 계산서에 둔다. 밖으로 빠지면 Ctrl+Z·Ctrl+S가 이 화면에 오지 않는다.
  const rootElement = useRef(null);
  const rest = useCallback(() => rootElement.current?.focus({ preventScroll: true }), []);
  // 브라우저의 되돌리기는 마지막에 친 입력칸만 몰래 바꾼다. 어디서 눌러도 계산서의 되돌리기로 바꾼다.
  useEffect(() => {
    const root = rootElement.current;
    if (!root) return undefined;
    const onBeforeInput = (event) => {
      if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return;
      event.preventDefault();
      if (event.inputType === 'historyUndo') undo();
      else redo();
    };
    root.addEventListener('beforeinput', onBeforeInput, true);
    return () => root.removeEventListener('beforeinput', onBeforeInput, true);
  }, [undo, redo]);

  const revealRef = useRef(null); // 접힌 절을 펴는 함수(아래에서 정한다). 저장 전 확인이 쓴다.
  const fromMenu = useRef(false);
  const startEditRef = useRef(null);
  const requestFocus = useCallback((key, caret = 'end', scroll = false) => {
    if (key) focusRequest.current = { key, caret, scroll };
  }, []);

  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    const element = fields.current.get(request.key);
    if (!element) return;
    focusRequest.current = null;
    // 목록 창은 닫히면서 초점을 앞자리로 돌려놓는다. 목록에서 고른 일의 초점은 그 뒤에 한 번 더 옮긴다.
    if (fromMenu.current) {
      fromMenu.current = false;
      setTimeout(() => { if (element.isConnected && document.activeElement !== element) startEditRef.current?.(request.key, request.caret); }, 60);
    }
    element.focus();
    if (request.scroll) element.scrollIntoView?.({ block: 'center' });
    if (typeof element.value !== 'string') return;
    if (Array.isArray(request.caret)) {
      element.setSelectionRange?.(...request.caret);
      return;
    }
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
    setLesson(null);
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

  // 저장하거나 여는 동안에는 다른 계산서로 넘어가지 않는다.
  const startNew = useCallback(async (template) => {
    if (busyRef.current || !(await askDiscard('지금 계산서의 저장하지 않은 변경이 사라집니다.')) || busyRef.current) return;
    setLesson(template === LESSON_SHEET ? { at: 0, base: null } : null);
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
    requestFocus(template === BLANK || template === LESSON_SHEET ? rows(next)[0]?.key : TITLE_KEY, 'end');
  }, [askDiscard, resetDraft, setCurrentFile, requestFocus]);

  // 진입 화면으로 돌아간다.
  const goHome = useCallback(async () => {
    if (busyRef.current || !(await askDiscard('지금 계산서의 저장하지 않은 변경이 사라집니다.')) || busyRef.current) return;
    known.current = new Set();
    handled.current = null;
    sourceBlocks.current = new Map();
    setSheet(null);
    resetDraft(null);
    setBaseline(null);
    setExternal(null);
    setFailed(false);
    setImported(null);
    setLesson(null);
    setGuide(false);
    setCurrentFile?.(null);
  }, [askDiscard, resetDraft, setCurrentFile]);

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
      setLesson(null);
      resetDraft(next);
      setBaseline(savedContent({ title: next.title, blocks: saveBlocks(next) }));
      setExternal(null);
      setFailed(false);
      setCurrentFile?.(null);
      // 다르거나 옮기지 못한 것이 있을 때만 펼친다. 대조하지 못한 수는 접은 채로도 보인다.
      const problems = result.report.checks.some((check) => check.status === 'mismatch' || check.status === 'unsupported');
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
    const opened = sitting.current;
    // 보낸 초안 뒤의 입력은 되돌리기 한 번에 저장 전 입력과 묶지 않는다(저장한 값을 건너뛰어 되돌리지 않게).
    history.current.last = null;
    setBusy('saving');
    try {
      const { name } = await invoke('name', { folder: folder.path, title: sent.title });
      const blocks = saveBlocks(sent);
      const receipt = await saveDocument({ name, authoring: authoringFor({ title: sent.title, blocks }), images: authoringImages(blocks), folder: folder.path, open: false });
      const saved = await invoke('open', { path: receipt.path });
      if (sitting.current !== opened) return true; // 저장은 되었고, 그사이 다른 계산서를 열었다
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

  // 줄의 ‘이름 = 식’을 계산식의 정의(:=)로 바꿔 적는다. 앞선 입력과 한 번에 되돌린다.
  // 누르기만 하고 글자를 바꾸지 않은 줄은 문서에 쓰인 그대로 둔다.
  const entered = useRef(null); // { key, text } 들어간 줄과 그때의 글자
  const settle = useCallback((key) => {
    const row = key && draftRef.current ? rows(draftRef.current).find((item) => item.key === key && item.kind === 'calc') : null;
    const kept = row && entered.current?.key === key && entered.current.text === row.text;
    const text = row && !kept ? asDefinition(row.text) : row?.text;
    if (row && text !== row.text) commit(setText(draftRef.current, key, text), `text:${key}`);
  }, [commit]);
  const activeRef = useRef(null);
  activeRef.current = active;

  const save = useCallback(async () => {
    settle(activeRef.current);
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
    const opened = sitting.current;
    history.current.last = null; // 저장 경계 밖 입력을 저장 전 입력과 한 번에 되돌리지 않는다.
    setBusy('saving');
    try {
      const saved = await invoke('save', { path: current.path, revision: current.revision, title: sent.title, blocks: saveBlocks(sent) });
      if (sitting.current !== opened) return true; // 저장은 되었고, 그사이 다른 계산서를 열었다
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
  }, [createNew, invoke, adoptSaved, notify, requestFocus, settle]);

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
    return result.focus;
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

  const fieldRef = (key) => (element) => {
    if (element) fields.current.set(key, element);
    else fields.current.delete(key);
  };

  const remember = (key, rowKey, table = null) => (event) => {
    const element = event.currentTarget;
    lastFocus.current = { key, start: element.selectionStart, end: element.selectionEnd, table };
    if (event.type !== 'focus') return;
    if (entered.current?.key !== rowKey) entered.current = { key: rowKey, text: rows(draftRef.current).find((item) => item.key === rowKey)?.text };
    if (active !== rowKey) setActive(rowKey);
  };

  // 줄을 떠나면 그 줄은 완성된 수식으로 돌아간다. 창이 뒤로 가기만 했으면 그대로 둔다.
  // Enter로 생긴 빈 줄·빈 행을 쓰지 않고 떠나면 거둔다. 되돌리기에는 남기지 않는다.
  const leaveRow = (row) => (event) => {
    if (event.currentTarget.contains(event.relatedTarget) || document.activeElement === event.target) return;
    settle(row.key);
    entered.current = null;
    const current = draftRef.current;
    const list = rows(current);
    let next = current;
    if (row.kind === 'table') {
      const table = findTable(current, row.key);
      const last = table?.rows?.at(-1);
      if (last && table.rows.length > 1 && fresh.current.has(last.id) && Object.values(last.cells).every((text) => !String(text).trim())) next = removeTableRow(current, row.key, last.id);
    } else if (fresh.current.has(row.key) && list.at(-1)?.key !== row.key && list.find((item) => item.key === row.key)?.text === '') next = remove(current, row.key).draft;
    if (next !== current) {
      draftRef.current = next;
      setDraftState(next);
    }
    setActive((current) => (current === row.key ? null : current));
    setTyping(null);
  };

  const startEdit = (key, caret = 'end') => {
    const element = fields.current.get(key);
    if (!element) return;
    element.focus({ preventScroll: true });
    if (Array.isArray(caret)) element.setSelectionRange(...caret);
    else {
      const at = caret === 'start' ? 0 : typeof caret === 'number' ? caret : element.value.length;
      element.setSelectionRange(at, at);
    }
  };
  startEditRef.current = startEdit;

  // 입력한 수를 좌우로 끌어 바꾼다. 끌지 않고 누르기만 하면 그 수를 골라 고친다.
  const fresh = useRef(new Set()); // Enter로 생긴 줄과 행
  const lastGood = useRef(new Map()); // 줄마다 마지막으로 그린 수식
  const drag = useRef(null);
  const lessonNext = useRef(null); // 튜토리얼의 이 단계를 마쳤으면 다음으로 가는 함수
  const scrub = (row, span) => ({
    onPointerDown: (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, text: row.text, span, moved: false, depth: history.current.past.length };
    },
    onPointerMove: (event) => {
      const from = drag.current;
      if (!from) return;
      const distance = event.clientX - from.x;
      if (!from.moved && Math.abs(distance) < 8) return; // 누르다 조금 움직인 것은 끌기가 아니다
      from.moved = true;
      const steps = Math.trunc(distance / 6) * (event.shiftKey ? 10 : 1);
      // 제자리에서는 쓴 글자를 그대로 되돌린다.
      const text = steps ? from.text.slice(0, from.span.start) + scrubbed(from.span.raw, steps) + from.text.slice(from.span.end) : from.text;
      commit(setText(draftRef.current, row.key, text), `scrub:${row.key}`);
      from.last = text;
    },
    onPointerUp: () => {
      const from = drag.current;
      drag.current = null;
      if (from && !from.moved) startEdit(row.key, [from.span.start, from.span.end]);
      else if (from) {
        const log = history.current;
        if (from.last === from.text && log.past.length === from.depth + 1) {
          // 바뀐 것이 없으니 되돌리기 기록도 남기지 않는다.
          log.past.pop();
          log.last = null;
          setHistoryVersion((value) => value + 1);
        }
        rest();
      }
    },
    onPointerCancel: () => { drag.current = null; },
  });

  // ── 자동 완성과 ‘/’ 넣기 목록
  const variablesAbove = (key) => {
    const found = new Map();
    for (const item of items) {
      if (item.key === key) break;
      const result = results.get(item.key);
      if (item.kind === 'table') {
        for (const column of result?.columns ?? []) if (column.name) found.set(column.name, column.shown ? resultText(column.shown) : '표의 열');
      } else if (result?.parsed?.name) {
        const value = result.status === 'ok' && result.value ? result.shown ?? result.implied ?? result.own : null;
        found.set(result.parsed.name, result.parsed.kind === 'fn' ? `함수 (${result.parsed.params.join(', ')})` : value ? resultText(value) : '오류');
      }
    }
    return [...found].map(([name, hint]) => ({ name, hint })).reverse();
  };
  const completionFor = (row, text) => {
    if (!typing || typing.key !== row.key || active !== row.key) return null;
    const blocks = blockChoices(text);
    if (blocks) return { kind: 'block', items: blocks, pick: Math.min(Math.max(typing.pick, 0), blocks.length - 1) };
    if (row.kind !== 'calc') return null;
    const found = suggestions(text, typing.caret, variablesAbove(row.key));
    return found ? { kind: 'word', ...found, pick: Math.min(typing.pick, found.items.length - 1) } : null;
  };

  const applyCompletion = (row, completion, item) => {
    setTyping(null);
    if (completion.kind === 'word') {
      const element = fields.current.get(row.key);
      const caret = typing?.caret ?? element.value.length;
      const text = row.text.slice(0, completion.from) + item.insert + (item.after ?? '') + row.text.slice(caret);
      commit(setText(draftRef.current, row.key, text), `text:${row.key}`);
      requestFocus(row.key, completion.from + item.insert.length);
      return;
    }
    const current = draftRef.current;
    if (item.kind === 'calc' && row.kind === 'calc') {
      commit(setText(current, row.key, item.text));
      requestFocus(row.key, item.select ?? 'end');
      return;
    }
    const added = insertAfter(current, row.key, item.kind);
    let next = remove(added.draft, row.key).draft;
    if (item.kind === 'calc') next = setText(next, added.focus, item.text);
    commit(next);
    requestFocus(focusKeyFor(next, added.focus), item.select ?? 'start');
  };

  const onFieldKeyDown = (row) => (event) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const element = event.currentTarget;
    const { key } = row;
    const text = row.kind === 'calc' ? row.text : row.block.text;
    const completion = completionFor(row, text);
    if (completion && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const { length } = completion.items;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setTyping({ ...typing, pick: completion.pick < 0 ? (step > 0 ? 0 : length - 1) : (completion.pick + step + length) % length });
        return;
      }
      if ((event.key === 'Tab' && !event.shiftKey) || (event.key === 'Enter' && !event.shiftKey && completion.pick >= 0)) {
        event.preventDefault();
        applyCompletion(row, completion, completion.items[Math.max(completion.pick, 0)]);
        return;
      }
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (completion) setTyping(null);
      else rest();
      return;
    }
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
      settle(key);
      // 바로 아래에 빈 계산식 줄이 있으면 새로 만들지 않고 그 줄로 간다.
      const list = rows(draftRef.current);
      const below = list[list.findIndex((item) => item.key === key) + 1];
      if (text.trim() && below?.kind === 'calc' && !below.text.trim()) {
        requestFocus(below.key, 'start');
        setHistoryVersion((value) => value + 1);
      } else fresh.current.add(insertBelow(key, 'calc'));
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
    if (event.key === 'Enter' && lessonNext.current) {
      event.preventDefault();
      event.stopPropagation();
      lessonNext.current();
    } else if (letter === 's') {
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
    const { value, selectionStart, selectionEnd } = event.target;
    // 빈 계산식 줄에 ‘# ’를 치면 소제목이 된다.
    if (/^#{1,3} $/u.test(value) && rows(draftRef.current).some((row) => row.key === key && row.kind === 'calc')) {
      const added = insertAfter(draftRef.current, key, 'heading');
      commit(remove(added.draft, key).draft);
      requestFocus(added.focus, 'start');
      return;
    }
    commit(setText(draftRef.current, key, value), `text:${key}`);
    lastFocus.current = { key, start: selectionStart, end: selectionEnd };
    setTyping({ key, caret: selectionStart, pick: -1 });
  };

  // ── 계산 표 동작
  const tableRowAt = (block, rowId) => block.rows.findIndex((row) => row.id === rowId);
  const tableColumnAt = (block, columnId) => block.columns.findIndex((column) => column.id === columnId);

  const addTableRow = useCallback((blockId, at, columnId) => {
    const result = insertTableRow(draftRef.current, blockId, at);
    if (!result.rowId) return null;
    commit(result.draft);
    const block = findTable(result.draft, blockId);
    const column = block.columns.find((item) => item.id === columnId && item.formula === null) ?? block.columns.find((item) => item.formula === null);
    if (column) requestFocus(cellKey(blockId, result.rowId, column.id), 'start');
    setMenu(null);
    return result.rowId;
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
      requestFocus(headKey(blockId, columnId, column.name.trim() ? 'formula' : 'name'), 'end');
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
  const openInTab = async () => {
    try {
      const opened = await openDocument({ path: sheet.path });
      if (opened?.status === 'refused') notify('tab', opened.message || '문서 탭에서 열지 못했습니다.');
    } catch (error) {
      notify('tab', error?.message || '문서 탭에서 열지 못했습니다.');
    }
  };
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
  // ── 진입 화면: 끌면 바로 계산되는 견본과 예제
  const nudge = (index, span, base, steps) => setSpecimen((lines) => lines.map((line, at) => (
    at === index ? base.slice(0, span.start) + scrubbed(span.raw, steps) + base.slice(span.end) : line)));
  const renderSpecimen = () => evaluateSheet(specimen).map((result, index) => {
    const line = specimen[index];
    const shown = shownOf(result);
    const span = literalSpan(line, result.parsed);
    const { left, right } = linePieces(result.parsed);
    const { name } = result.parsed;
    return (
      <div className="lm-start-line" key={name}>
        <Tex tex={left} />
        <span className="lm-right">
          {span ? (
            <>
              <Tex tex="{}={}" />
              <span
                className="lm-literal"
                role="slider"
                tabIndex={0}
                aria-label={`${name} 값`}
                aria-valuenow={Number(span.raw)}
                aria-valuetext={line.split(':=')[1].trim()}
                title="좌우로 끌어 보세요"
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = { x: event.clientX, text: line, span };
                }}
                onPointerMove={(event) => { if (drag.current) nudge(index, drag.current.span, drag.current.text, Math.trunc((event.clientX - drag.current.x) / 8)); }}
                onPointerUp={() => { drag.current = null; }}
                onPointerCancel={() => { drag.current = null; }}
                onKeyDown={(event) => {
                  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
                  if (!step) return;
                  event.preventDefault();
                  nudge(index, span, line, step);
                }}
              ><Tex tex={right} /></span>
            </>
          ) : <Tex tex={isWord(shown) ? formulaTex(line.split(':=')[1]) : `{}=${right}`} />}
          {span ? null : isWord(shown) ? <Verdict shown={shown} /> : (
            <>
              <Tex tex="{}={}" />
              <span className="lm-value"><Tex tex={treeTex(valueTree(shown))} /></span>
            </>
          )}
        </span>
      </div>
    );
  });
  const renderStart = () => (
    <div className="lm-start">
      <div className="lm-start-hero">
        <div className="lm-start-text">
          <h2 className="lm-start-title">문서처럼 쓰는 계산서</h2>
          <p>단위가 있는 수식을 쓰면 결과와 판정이 바로 붙습니다. 저장하면 리치오 문서(.md)로 남습니다.</p>
          <div className="lm-start-actions">
            <ui.Button variant="default" onClick={() => startNew(BLANK)}>새 계산서</ui.Button>
            <ui.Button onClick={pickAndOpen}>문서 열기</ui.Button>
            <ui.Button variant="ghost" title="Mathcad Prime 파일을 고칠 수 있는 계산서로 옮깁니다" onClick={pickAndImport}>MCDX 가져오기</ui.Button>
          </div>
        </div>
        <figure className="lm-start-sheet" aria-label="끌어서 바꿔 보는 견본">
          {renderSpecimen()}
          <figcaption>밑줄 친 값을 좌우로 끌어 보세요</figcaption>
        </figure>
      </div>
      <h3 className="lm-start-section">처음이라면</h3>
      <button type="button" className="lm-start-card lm-start-lesson" onClick={() => startNew(LESSON_SHEET)}>
        <span className="lm-start-formula" aria-hidden="true">
          <code>t = R * C * ln(V_1 / V_2)</code>
          <Icon name="right" />
          <Tex tex="t = R \cdot C \cdot \ln\left(\dfrac{V_1}{V_2}\right)" />
        </span>
        <span className="lm-start-lesson-text">
          <span className="lm-start-name">튜토리얼: 한 줄씩 써 보기</span>
          <span className="lm-start-note">{`부품 공차까지 넣은 최악 조건 검토를 처음부터 써 봅니다. ${STEPS.length}단계, 5~10분이면 됩니다.`}</span>
        </span>
      </button>
      <h3 className="lm-start-section">예제로 시작</h3>
      <div className="lm-start-cards">
        {EXAMPLES.map(({ id, sheet: sample, note, tex }) => (
          <button type="button" className="lm-start-card" key={id} onClick={() => startNew(sample)}>
            <span className="lm-start-formula" aria-hidden="true"><Tex tex={tex} /></span>
            <span className="lm-start-name">{sample.title}</span>
            <span className="lm-start-note">{note}</span>
          </button>
        ))}
      </div>
    </div>
  );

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
      <ui.Button variant={wide ? 'outline' : 'ghost'} size="icon" aria-label="넓게 보기" aria-pressed={wide} title={wide ? '원래 너비로 보기' : '넓게 보기: 종이를 화면 너비에 맞춥니다'} onClick={toggleWide}><Icon name="wide" /></ui.Button>
      <ui.Button variant={guide ? 'outline' : 'ghost'} aria-pressed={guide} title="치는 글자와 그려지는 모습을 나란히 봅니다" onClick={() => setGuide((open) => !open)}>쓰는 법</ui.Button>
      {external === 'changed' && sheet?.path ? <ui.Button onClick={reload}>다시 읽기</ui.Button> : null}
      <ui.Button variant="ghost" aria-haspopup="dialog" aria-expanded={Boolean(fileMenu)} onClick={(event) => setFileMenu(fileMenu ? null : event.currentTarget)}>
        파일 <Icon name="down" />
      </ui.Button>
      <ui.Popover anchor={fileMenu} open={Boolean(fileMenu)} onOpenChange={(next) => { if (!next) setFileMenu(null); }} label="파일" side="bottom" align="end" compact>
        <div className="lm-menu" role="group" aria-label="파일">
          {sheet?.path ? <ui.Button variant="ghost" size="sm" onClick={() => { setFileMenu(null); return openInTab(); }}>문서 탭에서 열기</ui.Button> : null}
          {sheet?.path ? <div className="lm-menu-separator" role="separator" /> : null}
          <ui.Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => { setFileMenu(null); return startNew(BLANK); }}>새 계산서</ui.Button>
          <ui.Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => { setFileMenu(null); return pickAndOpen(); }}>문서 열기</ui.Button>
          <ui.Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => { setFileMenu(null); return pickAndImport(); }}>MCDX 가져오기</ui.Button>
          <div className="lm-menu-separator" role="separator" />
          <ui.Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => { setFileMenu(null); return startNew(LESSON_SHEET); }}>튜토리얼</ui.Button>
          <ui.Button variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => { setFileMenu(null); return goHome(); }}>처음 화면</ui.Button>
        </div>
      </ui.Popover>
      <ui.Button variant="default" onClick={save} disabled={Boolean(busy) || (sheet?.path !== null && !dirty)}>저장</ui.Button>
    </>
  ) : null;

  // ── 튜토리얼과 쓰는 법: 계산서 옆에 붙는 창
  const lessonNow = { rows: rowList, results, active, path: sheet?.path ?? null, base: lesson?.base ?? null };
  const lessonStep = lesson && draft ? STEPS[lesson.at] ?? null : null; // 끝까지 마치면 null
  const lessonChecks = lessonStep ? lessonStep.tasks.map((task) => task.check(lessonNow)) : [];
  const lessonDone = lessonChecks.every((check) => check.done);
  // 지금 단계가 가리키는 곳: 줄, 결과, 적어 넣은 수, 표의 둘째 머리, 수식 열 단추
  const pointed = (row) => {
    const point = lessonStep?.point;
    if (!point || guide || lessonChecks[0].done) return undefined;
    if (!point.name) return row.kind === 'table' ? point.part : undefined;
    return row.kind === 'calc' && results.get(row.key)?.parsed?.name === point.name ? point.part : undefined;
  };
  // 단계를 옮긴다. 하지 않고 앞으로 가면, 뒤 단계에 필요한 줄을 먼저 채워 막히지 않게 한다.
  const goStep = (at) => {
    let current = draftRef.current;
    if (at > lesson.at && STEPS[at]) {
      const ready = lessonReady(current, at);
      if (ready !== current) {
        rest();
        setActive(null);
        setTyping(null);
        commit(ready);
        current = ready;
      }
    }
    setLesson({ at, base: lessonBase(lessonState(current)) });
    if (STEPS[at]?.line) {
      // 이어서 칠 빈 줄에 커서를 둔다.
      const last = rows(current).at(-1);
      if (last?.kind === 'calc' && !last.text.trim()) requestFocus(last.key, 'end');
      else insertBelow(last?.key ?? null, 'calc');
    } else setTimeout(() => rootElement.current?.querySelector?.('[data-point]')?.scrollIntoView({ block: 'nearest' }), 0);
  };
  const fillStep = () => {
    rest();
    setActive(null);
    setTyping(null);
    commit(lessonStep.fill(draftRef.current, lesson.base));
  };
  // 할 일마다의 안내가 없을 때: 틀린 줄이 있거나 커서를 잃었으면 어디를 누를지 알린다.
  const lessonHint = () => {
    const own = lessonChecks.find((check) => !check.done && check.hint)?.hint;
    if (own || !lessonStep.line || active) return own;
    if (rowList.some((row) => row.kind === 'calc' && results.get(row.key)?.status === 'error')) return '왼쪽에 붉은 선이 있는 줄을 눌러 고쳐 보세요.';
    return '이어서 쓰려면 본문 맨 아래의 빈 곳을 누르세요.';
  };
  const lessonHead = (
    <>
      <div className="lm-aside-head">
        <span className="lm-aside-label">튜토리얼</span>
        {lessonStep ? <span className="lm-aside-count">{`${lesson.at + 1} / ${STEPS.length}`}</span> : null}
        <ui.Button variant="ghost" size="icon" aria-label="튜토리얼 닫기" title="튜토리얼 닫기 (계산서는 그대로 둡니다)" onClick={() => setLesson(null)}><Icon name="cross" /></ui.Button>
      </div>
      <div className="lm-chapters" role="group" aria-label="장 고르기">
        {CHAPTERS.map((chapter) => {
          const from = STEPS.findIndex((step) => step.chapter === chapter.id);
          const { length } = STEPS.filter((step) => step.chapter === chapter.id);
          const passed = lesson ? Math.min(Math.max(lesson.at + (lessonStep && lessonDone ? 1 : 0) - from, 0), length) : 0;
          const here = lessonStep?.chapter === chapter.id;
          return (
            <button type="button" key={chapter.id} aria-current={here ? 'step' : undefined} title={`${chapter.title}부터 하기 (앞 내용은 대신 채웁니다)`} onClick={() => goStep(from)}>
              <span>{chapter.title}</span>
              <i aria-hidden="true"><b style={{ width: `${(passed / length) * 100}%` }} /></i>
            </button>
          );
        })}
      </div>
    </>
  );
  const renderLessonEnd = () => (
    <aside className="lm-aside" aria-label="튜토리얼" key="lesson">
      {lessonHead}
      <div className="lm-aside-body">
        <h3 className="lm-aside-title">끝까지 해 봤습니다</h3>
        <p>{rich('값과 식, 최악 조건, 판정, 표까지 써 봤습니다. 함수, 그리스 글자, 공차 묶기, 표의 값 꺼내 쓰기는 위의 **쓰는 법**에 있습니다. 예제를 열고 **쓰는 법**을 켜면 예제의 식을 어떻게 쳤는지도 볼 수 있습니다. 갖고 있는 Mathcad Prime 파일은 **파일**의 **MCDX 가져오기**로 엽니다.')}</p>
        <div className="lm-aside-next">
          <ui.Button variant="default" size="sm" disabled={Boolean(busy)} onClick={() => startNew(BLANK)}>새 계산서 쓰기</ui.Button>
          <ui.Button size="sm" disabled={Boolean(busy)} onClick={goHome}>예제 보러 가기</ui.Button>
          <ui.Button variant="ghost" size="sm" onClick={() => setLesson(null)}>이 계산서 계속 쓰기</ui.Button>
        </div>
      </div>
    </aside>
  );
  const renderLesson = () => {
    const last = lesson.at === STEPS.length - 1;
    const hint = lessonDone ? null : lessonHint();
    const skippable = lessonStep.tasks.every((task) => task.optional);
    return (
      <aside className="lm-aside" aria-label="튜토리얼" key="lesson">
        {lessonHead}
        <div className="lm-aside-body" key={lessonStep.id}>
          <h3 className="lm-aside-title">{lessonStep.title}</h3>
          <p>{rich(lessonStep.body)}</p>
          <ol className="lm-tasks">
            {lessonStep.tasks.map((task, at) => {
              const tex = task.preview ? guideTex(task.code) : null;
              return (
                <li key={task.code ?? task.label} data-done={lessonChecks[at].done ? 'true' : undefined}>
                  <span className="lm-task-mark">{lessonChecks[at].done ? <Icon name="check" /> : null}</span>
                  <div className="lm-task-text">
                    {task.code ? <><code className="lm-task-code">{task.code}</code>{task.keys || lesson.at > 1 ? null : <kbd>Enter</kbd>}</> : rich(task.label)}
                    {task.keys ? <div className="lm-task-keys">{rich(task.keys)}</div> : null}
                    {tex ? <div className="lm-task-view"><Tex tex={tex} /></div> : null}
                    {lessonChecks[at].done ? <span className="lm-visually-hidden"> 완료</span> : null}
                  </div>
                </li>
              );
            })}
          </ol>
          <div aria-live="polite">
            {lessonDone ? <p className="lm-aside-after">{rich(lessonStep.after)}</p> : hint ? <p className="lm-aside-hint">{rich(hint)}</p> : null}
          </div>
        </div>
        {/* 누르는 동안 줄이 초점을 잃으면 안내가 바뀌며 단추가 밀려 클릭이 빗나간다 */}
        <div className="lm-aside-foot" onMouseDown={(event) => event.preventDefault()}>
          <ui.Button variant="ghost" size="sm" disabled={lesson.at === 0} onClick={() => goStep(lesson.at - 1)}>이전</ui.Button>
          {lessonStep.fill && !lessonDone ? <ui.Button variant="ghost" size="sm" onClick={fillStep}>대신 입력</ui.Button> : null}
          <ui.Button variant={lessonDone || skippable ? 'default' : 'outline'} size="sm" title={lessonDone ? '다음 단계 (Ctrl+Enter)' : '뒤에 필요한 줄은 대신 채우고 넘어갑니다'} onClick={() => goStep(lesson.at + 1)}>
            {last ? '마치기' : lessonDone ? <>다음 <kbd>Ctrl+Enter</kbd></> : '건너뛰기'}
          </ui.Button>
        </div>
      </aside>
    );
  };
  lessonNext.current = lessonStep && lessonDone ? () => goStep(lesson.at + 1) : null;
  const renderGuide = () => (
    <aside className="lm-aside" aria-label="쓰는 법" key="guide">
      <div className="lm-aside-head">
        <span className="lm-aside-label">쓰는 법</span>
        <ui.Button variant="ghost" size="icon" aria-label="쓰는 법 닫기" title="닫기" onClick={() => setGuide(false)}><Icon name="cross" /></ui.Button>
      </div>
      <div className="lm-aside-body">
        <p>본문의 식 아래에 치는 글자를 함께 보입니다. 식을 누르면 그 자리에서 고칩니다. 고칠 때 보이는 <code>:=</code>는 <code>=</code>로 쳐도 됩니다.</p>
        {GUIDE.map((group) => (
          <section key={group.title}>
            <h3 className="lm-guide-title">{group.title}</h3>
            <dl className="lm-guide">
              {group.rows.map(({ text, note }) => {
                const tex = group.plain ? null : guideTex(text);
                return (
                  <div key={text}>
                    <dt><code>{text}</code></dt>
                    <dd>{tex ? <Tex tex={tex} /> : null}<span>{note}</span></dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>
      {lesson ? null : <div className="lm-aside-foot"><ui.Button size="sm" disabled={Boolean(busy)} onClick={() => { setGuide(false); return startNew(LESSON_SHEET); }}>튜토리얼로 배우기</ui.Button></div>}
    </aside>
  );
  const aside = !draft ? null : guide ? renderGuide() : !lesson ? null : lessonStep ? renderLesson() : renderLessonEnd();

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
      <div className="lm-notes" data-quiet={list.every(({ check }) => check.status === 'match') ? 'true' : undefined}>
        {list.map(({ check, cause }) => (
          <p className="lm-note lm-import-note" data-kind="import" data-status={check.status} key={check.id}>
            {check.status === 'match'
              ? <span className="lm-import-match" title={CHECK_LABEL.match}><Icon name="check" /><span className="lm-visually-hidden">{CHECK_LABEL.match}</span></span>
              : <span className="lm-import-tag" data-tone={CHECK_TONE[check.status]}>{CHECK_LABEL[check.status]}</span>}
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
    // 수가 든 열은 자릿수가 맞게 오른쪽에 맞춘다.
    const numeric = columns.map((_, at) => (columnResults[at]?.cells ?? []).some((cell) => cell?.shown && 'value' in cell.shown));
    // 단위가 머리에 있으면 칸에는 수만 쓴다.
    const cellText = (shown, column) => (column.unit.trim() && 'value' in shown ? resultText({ ...shown, factors: [] }) : resultText(shown));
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
        else if (event.key === 'Enter' && hasData) fresh.current.add(addTableRow(block.id, rowCount, columns[columnIndex].id));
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
        <label className="lm-head-field">
          <span>{{ name: '이름', unit: '단위', formula: '수식' }[field]}</span>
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
        </label>
      );
    };

    const columnName = (column, columnIndex) => column.name.trim() || `${columnIndex + 1}열`;
    const detail = (() => {
      if (!pick || active !== row.key) return null;
      const columnIndex = tableColumnAt(block, pick.columnId);
      const column = columns[columnIndex];
      const columnResult = columnResults[columnIndex];
      if (!column || !columnResult) return null;
      const rowIndex = pick.rowId === null ? -1 : hasData ? tableRowAt(block, pick.rowId) : Number(pick.rowId);
      const cell = rowIndex >= 0 ? columnResult.cells[rowIndex] : null;
      const nameTex = column.name.trim() ? treeTex(nameTree(column.name.trim())) : `\\text{${columnIndex + 1}열}`;
      const parts = [];
      if (rowIndex >= 0) {
        const input = column.formula === null ? String(block.rows[rowIndex]?.cells[column.id] ?? '').trim() : null;
        const words = cell?.status === 'ok' && isWord(cell.shown);
        parts.push(
          <span className="lm-detail-item" key="cell">
            <Tex tex={`{${nameTex}}_{[${rowIndex + 1}]}${cell?.status === 'ok' && !words ? `= ${treeTex(valueTree(cell.shown))}` : ''}`} />
            {words ? <Verdict shown={cell.shown} /> : null}
            <span className="lm-visually-hidden">{`${columnName(column, columnIndex)}의 ${rowIndex + 1}번째 원소${cell?.status === 'ok' ? ` ${resultText(cell.shown)}` : ''}`}</span>
            {input && cell?.formula ? <span className="lm-detail-input">입력 {input}</span> : null}
          </span>,
        );
        if (cell?.status === 'error') parts.push(<span className="lm-error" key="error">{cell.message}</span>);
      }
      if (columnResult.status === 'pending') parts.push(<span className="lm-detail-label" key="pending">{`${columnName(column, columnIndex)}: ${columnResult.message}`}</span>);
      return parts.length ? <div className="lm-table-detail" aria-live="polite">{parts}</div> : null;
    })();

    return (
      <div className="lm-row lm-row-table" key={row.key} id={`${uid}-row-${row.key}`} data-editing={active === row.key ? 'true' : undefined} data-held={held.has(row.key) ? 'true' : undefined} data-point={pointed(row)} onBlur={leaveRow(row)}>
        <div className="lm-table" role="group" aria-label={label ? `계산 표: ${label}` : '계산 표'}>
          <div className="lm-table-scroll">
            <table className="lm-grid" style={columns.length < 4 ? { width: 'auto', minWidth: `min(100%, ${columns.length * 11.5}rem)` } : undefined}>
              <thead>
                <tr>
                  <th className="lm-grid-index" scope="col"><span className="lm-visually-hidden">행 번호</span></th>
                  {columns.map((column, columnIndex) => {
                    const columnResult = columnResults[columnIndex];
                    const invalid = columnResult?.status === 'error';
                    const errorId = `${uid}-col-${column.id}`;
                    const name = columnName(column, columnIndex);
                    const editingHead = active === row.key && pick?.columnId === column.id && pick.rowId === null;
                    const formula = column.formula === null ? null : formulaTex(column.formula);
                    return (
                      <th
                        scope="col"
                        key={column.id}
                        className="lm-grid-head"
                        data-editing={editingHead ? 'true' : undefined}
                        data-numeric={numeric[columnIndex] ? 'true' : undefined}
                        data-formula={column.formula !== null ? 'true' : undefined}
                        aria-invalid={invalid ? true : undefined}
                        onMouseDown={(event) => {
                          if (event.target.closest?.('input')) return;
                          event.preventDefault();
                          startEdit(headKey(block.id, column.id, event.target.closest?.('.lm-head-formula-view') ? 'formula' : 'name'));
                        }}
                      >
                        <div className="lm-head-view" aria-hidden="true">
                          <span className="lm-head-title">
                            {column.name.trim() ? <span>{headTitle(column.name.trim())}</span> : <span className="lm-placeholder">이름 없음</span>}
                            {column.unit.trim() ? <span className="lm-head-unit-view">{unitLabel(column.unit)}</span> : null}
                          </span>
                          {column.formula !== null ? (
                            <span className="lm-head-formula-view">{formula ? <Tex tex={formula} /> : <span className="lm-placeholder">= {column.formula || '수식'}</span>}</span>
                          ) : null}
                        </div>
                        <div className="lm-head-fields">
                          {headField(column, columnIndex, 'name', '예: 시간', `${columnIndex + 1}열 이름`)}
                          {headField(column, columnIndex, 'unit', '예: s', `${name} 열 단위`)}
                          {column.formula !== null ? headField(column, columnIndex, 'formula', '예: 거리 / t', `${name} 열 수식`) : (
                            <button type="button" className="lm-link lm-head-toggle" tabIndex={-1} onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }} onClick={() => toggleFormula(block.id, column.id)}>수식 열로 바꾸기</button>
                          )}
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
                      const change = changes.get(`${block.id}|${columnIndex}|${item.index}`);
                      if (column.formula !== null) {
                        return (
                          <td key={column.id} className="lm-grid-cell" data-kind="formula" data-numeric={numeric[columnIndex] ? 'true' : undefined} data-selected={chosen && active === row.key ? 'true' : undefined}>
                            <div
                              ref={fieldRef(key)}
                              className="lm-cell-output"
                              tabIndex={0}
                              role="textbox"
                              aria-readonly="true"
                              aria-label={`${name} ${item.index + 1}행 (수식 결과)`}
                              aria-invalid={cell?.status === 'error' ? true : undefined}
                              title={cell?.status === 'error' ? cell.message : undefined}
                              onFocus={() => { setSelected({ blockId: block.id, rowId: item.id, columnId: column.id }); if (active !== row.key) setActive(row.key); }}
                              onKeyDown={gridKeyDown(item.index, columnIndex, null)}
                            >
                              {cell?.status === 'ok' ? (
                                <span key={change?.stamp ?? 0} className="lm-cell-value" data-changed={change?.stamp ? 'true' : undefined}>
                                  {isWord(cell.shown) ? <Verdict shown={cell.shown} /> : cellText(cell.shown, column)}
                                </span>
                              ) : cell?.status === 'error' ? '오류' : ''}
                            </div>
                          </td>
                        );
                      }
                      const raw = String(item.cells[column.id] ?? '');
                      // 고른 칸이라도 본문의 다른 줄로 초점이 옮겨 갔으면(active가 이 표가 아니면) 계산한 값을 보인다.
                      const computed = cell?.status === 'ok' && cell.formula && !(chosen && active === row.key);
                      const apply = (current, text) => setCell(current, block.id, item.id, column.id, text);
                      return (
                        <td key={column.id} className="lm-grid-cell" data-kind={raw.trim().startsWith('=') ? 'expr' : undefined} data-numeric={numeric[columnIndex] ? 'true' : undefined} data-selected={chosen && active === row.key ? 'true' : undefined}>
                          <input
                            ref={fieldRef(key)}
                            className="lm-cell-input"
                            value={computed ? cellText(cell.shown, column) : raw}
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
          {guide ? <div className="lm-source">{columns.filter((column) => column.formula !== null).map((column) => <code key={column.id}>{headerText(column)}</code>)}</div> : null}
          <div className="lm-table-foot">
            <span className="lm-table-tools">
              {hasData ? <ui.Button variant="ghost" size="sm" onClick={() => addTableRow(block.id, block.rows.length, pick?.columnId)}><Icon name="plus" />행<span className="lm-visually-hidden"> 추가</span></ui.Button> : null}
              <ui.Button variant="ghost" size="sm" onClick={() => addTableColumn(block.id, columns.length)}><Icon name="plus" />값 열<span className="lm-visually-hidden"> 추가</span></ui.Button>
              <ui.Button variant="ghost" size="sm" onClick={() => addTableColumn(block.id, columns.length, '')}><Icon name="plus" />수식 열<span className="lm-visually-hidden"> 추가</span></ui.Button>
            </span>
            {detail}
          </div>
          <Notes ui={ui} notes={notes} refs={refs} onJump={jumpTo} />
          {importNotes(row.key)}
        </div>
        {rowMenu}
      </div>
    );
  };

  // ── 본문
  // 흔한 실수를 권한 꼴로 고친다. 조합 중인 글자가 뒤늦게 붙지 않게 먼저 초점을 뗀다.
  const applyRepair = (key) => {
    rest();
    setTimeout(() => {
      const row = rows(draftRef.current).find((item) => item.key === key);
      const fix = row ? repair(row.text) : null;
      if (!fix) return;
      let next = setText(draftRef.current, key, asDefinition(fix.lines[0]));
      let last = key;
      for (const line of fix.lines.slice(1)) {
        const added = insertAfter(next, last, 'calc');
        next = setText(added.draft, added.focus, asDefinition(line));
        last = added.focus;
      }
      commit(next);
      // 이어서 칠 빈 줄이 있으면 그 줄로, 없으면 고친 줄 끝으로
      const list = rows(next);
      const below = list[list.findIndex((item) => item.key === last) + 1];
      requestFocus(below?.kind === 'calc' && !below.text.trim() ? below.key : last, 'end');
    }, 0);
  };
  const toParagraph = (row) => {
    const added = insertAfter(draftRef.current, row.key, 'paragraph');
    commit(remove(setText(added.draft, added.focus, row.text.trim()), row.key).draft);
    requestFocus(added.focus, 'end');
  };

  const renderCompletion = (row, completion) => {
    if (!completion) return null;
    return (
      <div className="lm-complete" ref={showWhole} role="listbox" aria-label={completion.kind === 'block' ? '넣기' : '자동 완성'}>
        {completion.items.map((item, at) => (
          <div
            key={item.id ?? `${item.kind}-${item.label}`}
            className="lm-complete-item"
            role="option"
            aria-selected={at === completion.pick}
            onMouseDown={(event) => { event.preventDefault(); applyCompletion(row, completion, item); }}
          >
            <span className="lm-complete-label">{item.label}</span>
            <span className="lm-complete-hint">{item.hint}</span>
          </div>
        ))}
        <div className="lm-complete-foot">{completion.kind === 'block' ? 'Enter 넣기' : 'Tab 완성'} · ↑↓ 고르기</div>
      </div>
    );
  };

  // 이 화면에서 고치지 않는 블록은 문서에서 보이는 모습대로 보인다.
  const inline = (content) => (content ?? []).map((item, at) => {
    if (item.kind === 'math') return <span key={at} dangerouslySetInnerHTML={{ __html: typeset(item.value) }} />;
    if (item.kind === 'break') return <br key={at} />;
    const inner = item.children ? inline(item.children) : item.text ?? item.value ?? item.label ?? '';
    if (item.kind === 'strong') return <strong key={at}>{inner}</strong>;
    if (item.kind === 'emphasis') return <em key={at}>{inner}</em>;
    if (item.kind === 'code') return <code key={at}>{inner}</code>;
    return <span key={at}>{inner}</span>;
  });
  const listView = ({ ordered, start, items }) => {
    const List = ordered ? 'ol' : 'ul';
    return <List className="lm-fixed-list" start={ordered && start ? start : undefined}>{items.map((item, at) => <li key={at}>{inline(item.content)}{item.list ? listView(item.list) : null}</li>)}</List>;
  };
  const fixedView = (block) => {
    const view = block.view;
    if (view?.type === 'equation') return <div className="lm-fixed-equation" dangerouslySetInnerHTML={{ __html: typesetSource(view.latex) }} />;
    if (view?.type === 'figure' && view.src) return <figure className="lm-fixed-figure"><img src={view.src} alt={view.alt} />{view.caption?.length ? <figcaption>{inline(view.caption)}</figcaption> : null}</figure>;
    if (view?.type === 'paragraph') return <p className="lm-fixed-paragraph">{inline(view.content)}</p>;
    if (view?.type === 'heading') return <p className="lm-fixed-heading" data-level={block.level}>{block.text}</p>;
    if (view?.type === 'list') return listView(view);
    if (view?.type === 'table') {
      return (
        <figure className="lm-fixed-table">
          {view.caption?.length ? <figcaption>{inline(view.caption)}</figcaption> : null}
          <div className="lm-table-scroll"><table><tbody>
            {view.rows.map((cells, at) => <tr key={at}>{cells.map((cell, index) => (cell.header ? <th key={index}>{inline(cell.content)}</th> : <td key={index}>{inline(cell.content)}</td>))}</tr>)}
          </tbody></table></div>
        </figure>
      );
    }
    if (view?.type === 'quote') return <blockquote className="lm-fixed-quote">{inline(view.content)}</blockquote>;
    if (view?.type === 'code') return <pre className="lm-fixed-code">{view.code}</pre>;
    if (view?.type === 'divider') return <hr className="lm-fixed-divider" />;
    return (
      <p className="lm-fixed-note">
        <span className="lm-fixed-label">{block.label}</span>
        {block.text ? <span className="lm-fixed-text">{block.text}</span> : null}
      </p>
    );
  };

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
        actions={menuOpen ? menuActions(row).map((action) => (action.run ? { ...action, run: () => { fromMenu.current = true; return action.run(); } } : action)) : []}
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
          <div className="lm-fixed" role="group" aria-label={`${block.label} (이 화면에서는 고치지 않음)`} title={`${block.label} · 문서 탭에서 고칩니다`}>
            {fixedView(block)}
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
      onCompositionEnd: (event) => setTyping({ key: row.key, caret: event.currentTarget.selectionStart, pick: -1 }),
      spellCheck: false,
    };
    if (row.kind === 'heading') {
      const isFolded = folded.has(row.key);
      const summary = visible.hidden.get(row.key);
      const title = row.block.text.trim() || '제목 없는 절';
      return (
        <div className="lm-row lm-row-heading" key={row.key} id={`${uid}-row-${row.key}`} data-level={row.block.level} onBlur={leaveRow(row)}>
          <div className="lm-heading">
            <span className="lm-fold" data-folded={isFolded ? 'true' : undefined}>
            <ui.Button variant="ghost" size="icon" aria-expanded={!isFolded} aria-label={`‘${title}’ ${isFolded ? '펼치기' : '접기'}`} title={isFolded ? '펼치기' : '접기'} onClick={() => toggleFold(row.key)}>
              <Icon name={isFolded ? 'right' : 'down'} />
            </ui.Button>
            </span>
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
        <div className="lm-row lm-row-paragraph" key={row.key} id={`${uid}-row-${row.key}`} data-editing={active === row.key ? 'true' : undefined} onBlur={leaveRow(row)}>
          <textarea {...common} spellCheck className="lm-field lm-field-paragraph" rows={1} value={row.block.text} placeholder="설명을 씁니다. /를 누르면 계산식·표를 넣습니다" aria-label="설명" />
          {renderCompletion(row, completionFor(row, row.block.text))}
          {rowMenu}
        </div>
      );
    }
    const result = results.get(row.key);
    const errorId = `${uid}-error-${index}`;
    const invalid = result?.status === 'error';
    const editing = active === row.key;
    const shown = shownOf(result);
    const change = changes.get(row.key);
    const empty = !row.text.trim() || (editing && row.text.startsWith('/')); // ‘/’는 넣기 목록을 여는 글자다
    // 고치는 도중 식이 잠깐 덜 써졌으면 앞의 수식을 옅게 남겨 화면이 흔들리지 않게 한다.
    let pieces = invalid && !linePieces(result.parsed) ? null : linePieces(result?.parsed);
    const stale = !pieces && editing && !empty ? lastGood.current.get(row.key)?.pieces ?? null : null;
    const { notes, refs } = stale ? lastGood.current.get(row.key) : notesFor(row.key, result);
    if (pieces) lastGood.current.set(row.key, { pieces, notes, refs });
    pieces ??= stale;
    const span = pieces && !stale ? literalSpan(row.text, result.parsed) : null;
    const fix = invalid && !empty ? repair(row.text) : null;
    const sentence = invalid && !pieces && /\p{L}{2,} +\p{L}/u.test(row.text) && !/[:=*/^+⟪]/u.test(row.text);
    return (
      <div className="lm-row lm-row-calc" key={row.key} id={`${uid}-row-${row.key}`} data-editing={editing ? 'true' : undefined} data-invalid={invalid && !editing ? 'true' : undefined} data-held={held.has(row.key) ? 'true' : undefined} data-point={pointed(row)} onBlur={leaveRow(row)}>
        <div
          className="lm-eq"
          data-stale={stale ? 'true' : undefined}
          onMouseDown={(event) => {
            if (event.button !== 0 || event.target.closest?.('button')) return;
            event.preventDefault();
            startEdit(row.key);
          }}
        >
          {pieces?.left ? <Tex className="lm-left" tex={pieces.left} /> : null}
          <span className={pieces?.left ? 'lm-right' : 'lm-right lm-whole'}>
            {pieces?.right && !span ? <Tex tex={pieces.left ? `{}=\\nobreak ${pieces.right}` : pieces.right} /> : null}
            {span ? (
              <>
                <Tex tex="{}={}" />
                <span className="lm-literal" title="끌어서 값을 바꿉니다 (Shift: 10배). 누르면 고칩니다" {...scrub(row, span)}><Tex tex={pieces.right} /></span>
              </>
            ) : null}
            {!pieces && !empty ? <span className="lm-raw">{row.text}</span> : null}
            {empty ? <span className="lm-raw lm-placeholder">{editing ? '새 계산식' : '빈 계산식'}</span> : null}
            {shown ? (
              <span className="lm-result">
                <Tex tex="{}={}" />
                <button
                  type="button"
                  className="lm-value"
                  tabIndex={-1}
                  title={isWord(shown) ? undefined : '눌러서 단위 바꾸기'}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    if (isWord(shown) || !unitChoices(result.value).length) startEdit(row.key);
                    else setUnitMenu(unitMenu?.key === row.key ? null : { key: row.key, anchor: event.currentTarget });
                  }}
                >
                  <span key={change?.stamp ?? 0} className="lm-value-text" data-changed={change?.stamp ? 'true' : undefined}>
                    {isWord(shown) ? <Verdict shown={shown} /> : <Tex tex={treeTex(valueTree(shown))} />}
                  </span>
                  <span className="lm-visually-hidden">결과 {resultText(shown)}</span>
                </button>
              </span>
            ) : null}
          </span>
        </div>
        {guide && !editing && row.text.trim() ? <div className="lm-source"><code>{asTyped(row.text)}</code></div> : null}
        <div className="lm-editor">
          <input
            {...common}
            className="lm-field lm-field-calc"
            value={row.text}
            placeholder="식을 씁니다. / 를 누르면 설명·표를 넣습니다"
            aria-label="계산식"
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? errorId : undefined}
            autoComplete="off"
            autoCapitalize="off"
          />
          {renderCompletion(row, completionFor(row, row.text))}
        </div>
        {editing && (!invalid || empty) ? <p className="lm-hint" aria-hidden="true">{empty ? '예: 거리 = 120 m' : 'Enter 다음 줄 · Esc 마침'}</p> : null}
        {invalid && !(editing && empty) ? (
          <p className="lm-error" id={errorId}>
            {fix ? fix.why : result.message}
            {fix ? <button type="button" className="lm-link" onMouseDown={(event) => event.preventDefault()} onClick={() => applyRepair(row.key)}>{fix.lines.length > 1 ? '줄 나누기' : `‘${fix.lines[0]}’로 고치기`}</button> : null}
            {sentence && !fix ? <button type="button" className="lm-link" onMouseDown={(event) => event.preventDefault()} onClick={() => toParagraph(row)}>설명으로 바꾸기</button> : null}
          </p>
        ) : null}
        <Notes ui={ui} notes={notes} refs={refs} onJump={jumpTo} />
        {importNotes(row.key)}
        {rowMenu}
      </div>
    );
  };

  // 이어진 계산식은 한 묶음으로 그려 등호를 맞춘다.
  const renderRows = () => {
    const out = [];
    let group = [];
    let count = 0;
    const flush = () => {
      if (group.length) out.push(<div className="lm-eqs" key={`eqs-${count}`}>{group}</div>);
      if (group.length) count += 1;
      group = [];
    };
    visible.list.forEach((row, index) => {
      if (row.kind === 'calc') group.push(renderRow(row, index));
      else {
        flush();
        out.push(renderRow(row, index));
      }
    });
    flush();
    return out;
  };

  // 결과의 단위 고르기: 단위 이름만이 아니라 그 단위로 본 값을 보고 고른다.
  const renderUnitMenu = () => {
    const row = unitMenu ? rowList.find((item) => item.key === unitMenu.key) : null;
    const result = row ? results.get(row.key) : null;
    const shown = shownOf(result);
    const now = shown ? resultText(shown) : '';
    return (
      <ui.Popover anchor={row ? unitMenu.anchor : null} open={Boolean(row && shown)} onOpenChange={(next) => { if (!next) setUnitMenu(null); }} label="결과 단위" side="bottom" align="start" compact>
        <div className="lm-menu lm-unit-menu" role="group" aria-label="결과 단위">
          {(row && shown ? unitChoices(result.value) : []).map((choice) => (
            <ui.Button key={choice.unit} variant="ghost" size="sm" aria-pressed={choice.text === now} onClick={() => {
              commit(setText(draftRef.current, row.key, withResultUnit(asDefinition(row.text), choice.unit)));
              setUnitMenu(null);
              rest();
            }}>
              <span className="lm-unit-value">{choice.text}</span>
              {choice.text === now ? <Icon name="check" /> : null}
            </ui.Button>
          ))}
        </div>
      </ui.Popover>
    );
  };

  // 목차: 소제목 목록에서 고르면 그 절로 옮겨 간다(접혀 있으면 편다).
  const headings = rowList.filter(isHeadingRow);
  const goToHeading = (row) => {
    setTocOpen(false);
    reveal(row.key, true);
    if (row.kind === 'heading') requestFocus(row.key, 'end', true);
    else document.getElementById(`${uid}-row-${row.key}`)?.scrollIntoView({ block: 'center' });
    setHistoryVersion((value) => value + 1);
  };
  const minLevel = Math.min(...headings.map((row) => row.block.level));
  // 절마다 오류와 기준을 벗어난 판정이 있는지
  const marks = new Map();
  for (const row of rowList) {
    const section = layout.sectionOf.get(row.key);
    if (!section) continue;
    const mark = marks.get(section.key) ?? { errors: 0, bad: 0, ok: 0, unsure: 0 };
    const result = results.get(row.key);
    mark.errors += row.key === unfinished ? 0 : errorOf(result);
    // 계산으로 나온 글자만 판정으로 본다. 적어 넣은 글자(재질, 품번)는 판정이 아니다.
    const shownList = result?.status === 'table'
      ? result.columns.flatMap((column, at) => column.cells.map((cell) => ({ shown: cell?.shown, computed: row.block.columns[at]?.formula != null })))
      : [{ shown: shownOf(result), computed: result?.parsed?.expr?.t !== 'str' }];
    for (const { shown, computed } of shownList) {
      const tone = verdictTone(shown);
      if (tone) mark[tone] += 1;
      else if (computed && typeof shown?.text === 'string') mark.unsure += 1;
    }
    marks.set(section.key, mark);
  }
  const markLabel = ({ errors, bad, ok, unsure } = {}) => (errors ? { tone: 'error', text: `오류 ${errors}` } : bad ? { tone: 'bad', text: `벗어남 ${bad}` } : ok && !unsure ? { tone: 'ok', text: '모두 통과' } : null);

  const lastKey = rowList.at(-1)?.key ?? null;
  return (
    <ui.ScreenLayout details={draft ? (sheet?.name ?? '새 계산서') : undefined} description={HELP} status={statusArea} actions={actions}>
      <style>{typesetStyle}</style>
      <style>{styleText}</style>
      <ui.Notifications items={notifications} />
      <div className="lm-root" ref={rootElement} tabIndex={-1} onKeyDown={onRootKeyDown} data-wide={wide && draft ? 'true' : undefined} data-rail={draft && !aside && headings.length > 1 ? 'true' : undefined}>
        {!draft && busy === 'opening' ? <ui.InPlaceStatus>문서를 여는 중입니다.</ui.InPlaceStatus> : null}
        {!draft && busy === 'importing' ? <ui.InPlaceStatus>MCDX 파일을 읽어 계산서로 옮기는 중입니다.</ui.InPlaceStatus> : null}
        {!draft && busy !== 'opening' && busy !== 'importing' ? renderStart() : null}
        {draft ? (
          <div className="lm-layout" data-aside={aside ? 'true' : undefined}>
            {headings.length > 1 && !aside ? (
              <aside className="lm-rail" data-open={tocOpen ? 'true' : undefined}>
                <button type="button" className="lm-rail-title" aria-expanded={tocOpen} onClick={() => setTocOpen((open) => !open)}><Icon name="list" />목차</button>
                <nav className="lm-toc" aria-label="목차">
                  {headings.map((row) => {
                    const mark = markLabel(marks.get(row.key));
                    return (
                      <ui.Button key={row.key} variant="ghost" size="sm" onClick={() => goToHeading(row)}>
                        <span className="lm-toc-item" style={{ paddingInlineStart: `${(row.block.level - minLevel) * 0.875}rem` }}>{(row.block.text || '').trim() || '제목 없는 절'}</span>
                        {mark ? <i className="lm-toc-mark" data-tone={mark.tone} title={mark.text} aria-label={mark.text} /> : null}
                      </ui.Button>
                    );
                  })}
                </nav>
              </aside>
            ) : null}
            <div className="lm-sheet" ref={sheetElement}>
              {renderImport()}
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
              {renderRows()}
              <div
                className="lm-tail"
                onMouseDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  event.preventDefault();
                  const last = rowList.at(-1);
                  if (last?.kind === 'calc' && !last.text.trim()) startEdit(last.key);
                  else insertBelow(lastKey, 'calc');
                }}
              >
                <span className="lm-insert" role="group" aria-label="이어서 넣기">
                  {[['calc', '계산식'], ['table', '계산 표'], ['paragraph', '설명'], ['heading', '소제목']].map(([kind, label]) => (
                    <ui.Button key={kind} variant="ghost" size="sm" onClick={() => insertBelow(lastKey, kind)}><Icon name="plus" />{label}<span className="lm-visually-hidden"> 넣기</span></ui.Button>
                  ))}
                </span>
              </div>
              {renderUnitMenu()}
            </div>
            {aside}
          </div>
        ) : null}
      </div>
    </ui.ScreenLayout>
  );
}
