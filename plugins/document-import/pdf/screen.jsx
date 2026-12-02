import { checkSaveSize } from "./save-size.mjs";
import { statusLabel, statusAction } from './document-status.mjs';
import { imageKeys, imageReceipt } from "./output.mjs";
import * as pdfjs from "pdfjs-dist/build/pdf.mjs";
import PagePicker from "./page-picker.jsx";
import {blockActions, keepAction, keptNote} from "./block-actions.mjs";
import { selectionKind } from "../shared/block-kind.mjs";
import Flow, { FlowToggle } from "../shared/flow.jsx";
import Compare from "../shared/compare.jsx";
import { useReview } from "../shared/review-state.jsx";
import { remainingChecks } from "../shared/review-navigation.mjs";
import { togglePageRange, readPageTitles, applyPageSuggestion } from "./page-selection.mjs";
import { authoring } from "./authoring.mjs";
import { lineFragments, pageFragments } from "./source-cells.mjs";
import { useContentEdit } from "../shared/content-edit.mjs";
import { useFileHandoff } from "../shared/file-handoff.mjs";
import { applyTracker } from "../shared/document-apply.mjs";
const legend = ["heading", "paragraph", "list", "table", "figure", "footnote", "margin"];
const none = [];
function exclusionSummary(pages) {
  const ranges = [];
  for (const p of [...pages].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && p === last[1] + 1) last[1] = p;
    else ranges.push([p, p]);
  }
  return ranges.length > 5
    ? pages.size + "쪽 제외"
    : ranges.map(([a, b]) => (a === b ? a : a + "–" + b)).join(", ") +
        "쪽 제외";
}
function createPdfFrame() {
  let frame;
  try {
    frame = document.createElement("iframe");
    frame.hidden = true;
    frame.setAttribute("aria-hidden", "true");
    document.body.append(frame);
    const renderDocument = frame.contentDocument;
    if (renderDocument?.fonts) return { frame, renderDocument };
  } catch {
    // A host that restricts iframes can still draw through the app document.
  }
  frame?.remove();
  return {};
}

function disposePdf(session) {
  if (!session) return;
  session.active = false;
  const { loadingTask, frame } = session;
  session.loadingTask = session.frame = null;
  void loadingTask?.destroy().catch(() => {});
  // Detaching the frame can leave its old FontFaceSet alive until PDF.js finishes.
  frame?.contentDocument?.fonts.clear();
  frame?.remove();
}

function Screen({
  React,
  ui,
  invoke,
  pickPath,
  saveDocument,
  openDocument,
  confirm,
  request,
  recordFolder,
  folderNotice,
  handoff,
  onHome,
}) {
  const { useState, useRef, useEffect, useMemo } = React;
  const [seen, setSeen] = useState(new Set());
  const markSeen = React.useCallback(id => setSeen(old => old.has(id) ? old : new Set([...old, id])), []);
  const [expanded,setExpanded] = useState(false);
  const flowId = React.useId();
  const compare = useRef(null);
  const [selection, setSelection] = useState([]), [splitting, setSplitting] = useState(false),
    [undoCount, setUndoCount] = useState(0), [reloadKey, setReloadKey] = useState(0),
    [actionHelp, setActionHelp] = useState(null), [note, setNote] = useState(""),
    [fragments, setFragments] = useState({});
  const historyId = useRef(crypto.randomUUID()), editing = useRef(false), selectionAnchor = useRef(null);
  const [documentStatus,setDocumentStatus]=useState(undefined);
  const [status, setStatus] = useState("PDF 읽는 중"),
    [conversion, setConversion] = useState(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [file, setFile] = useState(null),
    [pdf, setPdf] = useState(null),
    [result, setResult] = useState(null),
    [mapping, setMapping] = useState(null),
    [stale, setStale] = useState(false),
    [hasDocument, setHasDocument] = useState(false),
    [missingMapping, setMissingMapping] = useState(false);
  useEffect(() => { load(request.path, request.cachedOnly); }, []);
  const [pageTitles, setPageTitles] = useState([]);
  const replacementApproved = useRef(false), pickerSession = useRef(null);
  const [pickerHelp, setPickerHelp] = useState(false);
  useEffect(() => () => {
    forgetHistory();
    historyId.current = null;
    disposePdf(pickerSession.current);
    pickerSession.current = null;
  }, []);
  function forgetHistory(document = pickerSession.current?.document, id = historyId.current) {
    if (document && id) void invoke("forget", { document, historyId: id }).catch(() => {});
  }
  const [picking, setPicking] = useState(false),
    [excludedPages, setExcludedPages] = useState(new Set());
  const anchor = useRef(null),
    metrics = useRef({});
  // The change a correction makes shows in the document view before its write (SDK 0.18.0).
  const [apply, setApply] = useState(undefined);
  const applying = useRef(null);
  if (!applying.current) applying.current = applyTracker(setApply);
  const onApplyStateChange = React.useCallback(s => applying.current.onState(s), []);
  const mappingRef = useRef(null), staleRef = useRef(false);
  mappingRef.current = mapping; staleRef.current = stale;
  const [equation, setEquation] = useState(null), [equationPreview, setEquationPreview] = useState(null);
  const equationField = useRef(null), equationHelp = React.useId();
  // Content edits in the document view. The view saves them itself; the handler then checks the
  // saved file and moves the correspondence. The same check follows the file changed elsewhere.
  const content = useContentEdit(React, {
    revision: mapping?.revision,
    enabled: !!mapping && !stale && !missingMapping && !picking,
    paused: () => editing.current || !!equation,
    follow: (revision, trigger, saved) => invoke('follow', {document:file.document, revision, historyId:historyId.current, saved}),
    apply(outcome, r, trigger) {
      if (outcome.kind === 'error') { setError(outcome.message); return; }
      if (outcome.kind === 'stale') {
        setStale(true); setStatus('문서가 바뀜');
        return;
      }
      mappingRef.current = r.mapping;
      review.afterEdit(r.reviewChange);
      setMapping(r.mapping); setUndoCount(r.undoCount); setDocumentStatus(r.status);
      if (outcome.reload) { setReloadKey(k=>k+1); compare.current?.keepPlace(); }
      setStatus(trigger === 'save' ? '저장됨' : '밖에서 고친 내용을 반영함');
    },
  });
  useFileHandoff(React, handoff, busy || !!equation, content);
  const equationBlock = equation?.block;
  useEffect(() => {
    if (!equationBlock) return;
    const frame = requestAnimationFrame(() => equationField.current?.focus({preventScroll:true}));
    return () => cancelAnimationFrame(frame);
  }, [equationBlock]);
  useEffect(() => {
    if (!equation?.value.trim() || equation.composing || stale) return;
    let gone = false;
    const timer = setTimeout(async () => {
      try {
        await content.settled();
        const b = equation.block;
        let sourceNumber;
        if (b.formula && !b.formulaNumber) {
          // Older sidecars stored the bounds but omitted the detected number.
          const box = b.boxes[0], page = await pdf.getPage(box.page + 1);
          const items = lineFragments(pageFragments((await page.getTextContent()).items,page.view),box);
          sourceNumber = items.at(-1)?.text.trim().match(/^\(((?:[A-Z]\.)?\d+)\)$/)?.[1];
        }
        const input = {document:file.document,revision:mappingRef.current.revision,ids:[b.id],action:'equation',latex:equation.value,sourceNumber};
        if (gone) return;
        const r = await invoke('correct',{...input,previewOnly:true});
        if (gone) return;
        if (r.stale) { setStale(true); throw Error(r.message); }
        const step = applying.current.show(r.change,input.revision);
        if (await applying.current.shown(step) !== 'pending') throw Error('수식 미리보기를 표시하지 못했습니다.');
        if (!gone) {
          performance.measure('pdf-import-equation-preview',{start:equation.started,end:step.shownAt});
          setEquationPreview({step,input});
        }
      } catch (e) {
        if (!gone) { applying.current.discard(); setEquationPreview({message:e.message}); }
      }
    },250);
    return () => { gone = true; clearTimeout(timer); };
  },[equation,stale]);
  function editEquation(value, composing = false) {
    applying.current.discard(); setEquationPreview(null);
    setEquation(old=>({...old,value,composing,started:performance.now()}));
  }
  function closeEquation() {
    applying.current.discard(); setEquation(null); setEquationPreview(null);
    compare.current?.show(equationBlock,true);
  }
  const warnings = mapping?.blocks.filter(b=>b.warning) || [];
  const checks = useMemo(() => warnings.map(b => ({flowId: b.id, blockId: b.id, reason: b.warning.reason})), [mapping]);
  const review = useReview(React, invoke, file?.id, mapping?.convertedAt, mapping?.revision, !!mapping && !picking);
  const reviewBlocks = useMemo(() => new Map((mapping?.blocks ?? []).map(b => [b.id, b])), [mapping]);
  const remaining = review.data ? remainingChecks(checks, reviewBlocks, new Set(review.data.pages), new Set(review.data.checks)).length : checks.length;
  const unreviewed = review.data ? review.data.total - review.data.pages.length : 0;
  const [completedWithUnread, setCompletedWithUnread] = useState(false);
  const chosen = mapping?.blocks.filter(b => selection.includes(b.id)) || [];
  const canEdit = !!mapping && !stale;
  // Text fragments of the chosen blocks' pages: lists and tables split source lines by their columns.
  const chosenPages = [...new Set(chosen.flatMap(b => (b.lines || []).map(l => l.page)))].join(",");
  useEffect(() => {
    if (!pdf || !chosenPages) return;
    let gone = false;
    for (const p of chosenPages.split(",").map(Number)) {
      if (fragments[p]) continue;
      pdf.getPage(p + 1).then(page => page.getTextContent().then(t => pageFragments(t.items, page.view)))
        .catch(() => []).then(list => { if (!gone) setFragments(old => old[p] ? old : {...old, [p]: list}); });
    }
    return () => { gone = true; };
  }, [pdf, chosenPages]);
  function item(a,blocks,focusSource) {
    return {...a,icon:null,
      disabled:a.disabled||busy||stale||content.held,
      disabledReason:content.held?content.reason:a.action==='merge'&&a.disabled
        ? a.disabledReason+' 원본 상자 하나를 누른 뒤 Shift를 누른 채 다른 상자를 눌러 범위를 고르세요. 키보드로는 Enter나 Space로 첫 상자를 고르고, 다른 상자에 초점을 옮겨 Shift+Enter 또는 Shift+Space를 누르세요.'
        : a.disabledReason,
      run:()=>{
        if(a.action==='split') {setSelection(blocks.map(b=>b.id));compare.current?.pick(blocks[0]);setSplitting(true);}
        else if(a.action==='equation') {
          const block = blocks[0];
          setError(''); setNote(''); setSplitting(false); setSelection([block.id]);
          compare.current?.show(block);
          setEquation({block,value:'',started:performance.now()});
        }
        // Keeping the chosen blocks removes the rest of their page in one action; the choice stays.
        else if(a.action==='keep') return correct('remove',{},mapping.blocks.filter(b=>a.extra.ids.includes(b.id)),focusSource,{note:keptNote(a.extra.kept)});
        else return correct(a.action,a.extra,blocks,focusSource);
      }};
  }
  function actionItems(blocks,focusSource=false) {
    return blockActions(blocks,mapping?.blocks||[],mapping?.snapshotNodes||[],{fragments,limits:file?.limits,tables:mapping?.tables})
      .map(a=>item(a,blocks,focusSource));
  }
  // Compare can scroll and render on its own. Share its menu work until this screen's
  // selection, fragments, or document state is rendered again.
  const sourceMenus = new Map();
  function sourceMenu(block) {
    if (!canEdit || !['paragraph','heading','list','admonition','table','figure'].includes(block.documentKind)) return null;
    const selected = selection.includes(block.id);
    const key = selected ? chosen : block;
    if (!sourceMenus.has(key)) sourceMenus.set(key, actionItems(selected ? chosen : [block], true));
    return sourceMenus.get(key);
  }
  // The toolbar keeps its width: merging and splitting are buttons, the other structure changes join
  // the kind select. The context menu lists every group in full.
  const tools=actionItems(chosen),kindTools=tools.filter(a=>a.visible&&(a.group==='kind'||['list','table','table-note','footnote'].includes(a.id)));
  const kindDisabled=kindTools.every(a=>a.disabled);
  const kindNames={title:'문서 제목',list:'목록',table:'표','table-note':'표 주석',footnote:'미주'};
  const kindHelp=kindDisabled?kindTools[0]?.disabledReason
    :kindTools.filter(a=>a.disabled&&kindNames[a.id]).map(a=>kindNames[a.id]+': '+a.disabledReason).join(' ')||null;
  const actionTipStyle={position:'absolute',top:'100%',left:0,zIndex:3,background:'var(--id-color-surface)',padding:'var(--space-2)',width:240};
  function toolButton(a) {
    return <span key={a.id} tabIndex={a.disabled?0:undefined} style={{position:'relative'}}
      onMouseEnter={()=>setActionHelp(a.id)} onMouseLeave={()=>setActionHelp(null)} onFocus={()=>setActionHelp(a.id)} onBlur={()=>setActionHelp(null)}>
      <ui.Button disabled={a.disabled} onClick={a.run}>{a.label}</ui.Button>
      {(a.disabled||a.help)&&actionHelp===a.id&&<span role="tooltip" className="type-helper"
        style={a.action==='merge'?{...actionTipStyle,width:420,maxWidth:'65vw'}:actionTipStyle}>{a.disabled?a.disabledReason:a.help}</span>}
    </span>;
  }
  async function changeDocumentStatus() {
    if(editing.current||busy||stale||content.held)return;
    const id = historyId.current;
    editing.current=true;setBusy(true);setError('');setStatus('검토 상태 바꾸는 중');
    try {
      await content.settled();
      if (historyId.current !== id) return;
      if(staleRef.current) {setStatus('문서가 바뀜');return;}
      const r=await invoke('correct',{document:file.document,revision:mappingRef.current.revision,action:'status',status:statusAction(documentStatus).value,historyId:id});
      if(r.stale){setStale(true);setError(r.message);setStatus('문서가 바뀜');return;}
      setMapping(r.mapping);setDocumentStatus(r.status);setReloadKey(k=>k+1);setStatus('변환 완료 · 확인할 곳 '+r.mapping.blocks.filter(b=>b.warning).length);
      setCompletedWithUnread(r.status === "approved" && unreviewed > 0);
    } catch(e){setError(e.message);setStatus('검토 상태 변경 실패');} finally{editing.current=false;setBusy(false);}
  }
  // show(change): the change the correction makes, before its write. The write starts once the
  // screen has it.
  async function runCorrection(input, show) {
    const {jobId} = await invoke('correct',{...input,background:true});
    let write = false;
    for (;;) {
      const response = await invoke('correctionResult',{jobId,write});
      write = false;
      if (response.change) { if (applying.current.usable()) show(response.change); write = true; continue; }
      if (!response.pending) return response.result;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
  }
  // Joining tables asks first when a later table's caption goes, a reference breaks or undo cannot
  // give back the saved document exactly.
  function joinMessage(r) {
    return [r.captions.length?'뒤 표의 캡션 “'+r.captions.join('”, “')+'”은 남지 않고 첫 표의 캡션과 번호를 씁니다.':'',
      r.moved?'뒤 표를 가리키던 참조 '+r.moved+'개는 첫 표를 가리킵니다.':'',
      r.broken?'뒤 표를 가리키던 참조 '+r.broken+'개는 첫 표로 옮길 수 없어 끊깁니다.':'',
      r.irreversible?'이 표 잇기는 되돌릴 수 없습니다.':'','표를 이을까요?'].filter(Boolean).join(' ');
  }
  // keep: {note} when the chosen blocks stay chosen and the rest of their page went.
  async function correct(action, extra = {}, blocks = chosen, focusSource = false, keep = null, previewStep = null) {
    if (editing.current || (content.held && !previewStep)) return;
    const id = historyId.current;
    editing.current=true;
    // A check of the saved file still in flight goes first; the correction starts from its mapping.
    await content.settled();
    if (historyId.current !== id || staleRef.current) {editing.current=false;return;}
    const before=mappingRef.current, oldSelection=selection, oldSelected=compare.current?.selected();
    compare.current?.stopFollow();
    setBusy(true); setError(''); setNote(''); setStatus('고치는 중'); setSplitting(false);
    let started=performance.now(), step=previewStep;
    // The document view shows the change while it is written, then takes over the written file.
    const show=change=>{
      step=applying.current.show(change,before.revision);
      applying.current.shown(step).then(state=>{if(state==='pending')setStatus('저장 중');});
    };
    const kept=async()=>!!step&&await applying.current.shown(step)==='pending';
    try {
      const input={document:file.document,revision:before.revision,ids:blocks.map(b=>b.id),action,
        historyId:id,...extra};
      // Lists and tables take the columns of the source lines from the fragments of their pages.
      if(action==='list'||action==='table') input.fragments=Object.fromEntries(blocks.flatMap(b=>(b.lines||[]).map(l=>[l.page,fragments[l.page]])));
      let r=previewStep ? await invoke('correct',input) : await runCorrection(input,show);
      if(r.requiresConfirm&&action==='remove') {
        if(!await confirm({title:'문서에서 빼기',message:'각주 호출이 들어 있어 이 동작은 되돌릴 수 없습니다. 문서에서 뺄까요?',confirmLabel:'문서에서 빼기'})) {
          setStatus('취소됨');return;
        }
        if (historyId.current !== id) return;
        started=performance.now();r=await runCorrection({...input,confirmed:true},show);
      }
      if(r.requiresConfirm&&action==='merge') {
        if(!await confirm({title:'표 잇기',message:joinMessage(r),confirmLabel:'표 잇기'})) {setStatus('취소됨');return;}
        if (historyId.current !== id) return;
        started=performance.now();r=await runCorrection({...input,confirmed:true},show);
      }
      if(r.requiresConfirm&&action==='title') {
        if(!await confirm({title:'문서 제목 바꾸기',message:'이 문서에는 이미 제목 “'+r.title+'”이 있습니다. 고른 블록의 글자로 바꿀까요? 이전 제목은 본문으로 돌아오지 않습니다.',confirmLabel:'제목 바꾸기'})) {
          setStatus('취소됨');return;
        }
        if (historyId.current !== id) return;
        started=performance.now();r=await runCorrection({...input,confirmed:true},show);
      }
      if (historyId.current !== id) return;
      const shown=await kept();
      if(r.stale) {
        // A write refused because the file changed elsewhere wrote nothing; the view goes back.
        if(shown) applying.current.finish(step,r.written?{saved:r.written}:{failed:'밖에서 문서가 바뀌어 저장하지 않았습니다.'});
        setMapping(before);setStale(true);setError(r.message);setStatus('문서가 바뀜');return;
      }
      setMapping(r.mapping);setUndoCount(r.undoCount);setStale(r.mapping.stale);
      review.afterEdit(r.reviewChange);
      if (previewStep) { setEquation(null); setEquationPreview(null); }
      // A view that did not show the change (CLI corrections, a refusal) reads the saved file again.
      if(shown) applying.current.finish(step,{saved:r.mapping.revision}); else setReloadKey(k=>k+1);
      if(keep) {
        setSelection(oldSelection);setNote(keep.note);
        if(oldSelected?.documentTitle) compare.current?.pick(oldSelected);
        else compare.current?.show(r.mapping.blocks.find(b=>b.id===oldSelected?.id)||r.mapping.blocks.find(b=>oldSelection.includes(b.id)),focusSource);
      } else {
        const b=r.mapping.blocks.find(b=>b.id===r.targetId);
        setSelection(b?[b.id]:[]);compare.current?.show(b,focusSource);
      }
      setError(r.message || '');
      if(shown) {
        const end=await applying.current.settled(step);
        if(end.state!=='saved') setReloadKey(k=>k+1);
        performance.measure('pdf-import-correction',{start:started,detail:{...r.timings,action,applied:end.state,
          ...(previewStep ? {} : {visibleMs:step.shownAt-started}),savedMs:performance.now()-started}});
      } else metrics.current.correction={started,timings:r.timings,action};
      const notice=r.endnoteNotice || (r.brokenLinks ? '이 제목을 가리키는 링크 '+r.brokenLinks+'개가 끊깁니다.' : '');
      setStatus(r.mapping.stale?'문서가 바뀜':['저장됨',notice].filter(Boolean).join(' · '));
    } catch(e) {
      // The view shows why the write failed and goes back to the saved file.
      const shown=await kept();
      if(shown) applying.current.finish(step,{failed:e.message});
      setMapping(before);setSelection(oldSelection);compare.current?.pick(oldSelected);
      if (previewStep) { setEquationPreview({message:e.message}); equationField.current?.focus(); }
      setError(shown?'':e.message);setStatus(shown?'저장 실패':'고치기 실패');
    } finally {
      if (historyId.current !== id) forgetHistory(file.document, id);
      editing.current=false;setBusy(false);
    }
  }
  const frontPages = new Set([...excludedPages].map((p) => p - 1));
  async function choose() {
    const id = historyId.current;
    try {
      const f = await pickPath({ kind: "pdf" });
      if (f && historyId.current === id) await load(f.path);
    } catch (e) {
      if (e?.name === "AbortError") return;
      setError("PDF를 고를 수 없습니다. 열린 폴더가 없다면 왼쪽 탐색기의 ‘폴더 열기’에서 PDF가 든 폴더를 먼저 여세요. 이미 열었다면 폴더에 접근할 수 있는지 확인하고 다시 시도하세요.");
    }
  }
  function resetDocument() {
    forgetHistory();
    setEquation(null); setEquationPreview(null);
    setConversion(null);
    disposePdf(pickerSession.current);
    pickerSession.current = null;
    selectionAnchor.current = null;
    replacementApproved.current=false;
    setPickerHelp(false);
    setPageTitles([]);
    setSelection([]); setSplitting(false); setUndoCount(0); historyId.current=crypto.randomUUID(); setFragments({});
    anchor.current = null;
    setExcludedPages(new Set());
    setPicking(false);

    setError("");
    setMapping(null);
    setResult(null);
    setStale(false);
    setHasDocument(false);
    setMissingMapping(false);
    setExpanded(false);
    setSeen(new Set());
    setCompletedWithUnread(false);
    setFile(null);
    setPdf(null);
    setDocumentStatus(undefined);
  }
  async function load(path, cachedOnly = false) {
    resetDocument();
    const session = {active:true,touched:new Set()};
    pickerSession.current = session;
    setBusy(true);
    setStatus("PDF 읽는 중");
    metrics.current = { start: performance.now() };
    const loadingMetrics=metrics.current;
    let f;
    try {
      f = await invoke("load", { path, cachedOnly });
      if (pickerSession.current !== session) return;
      session.document = f.document;
      loadingMetrics.loadMs=performance.now()-loadingMetrics.start;
      const suggestStarted=performance.now();
      const suggestionPromise=f.cached||f.missingMapping?null:invoke("suggest",{id:f.id}).then(
        value=>({value,ms:performance.now()-suggestStarted}),error=>({error}));
      const pdfStarted=performance.now();
      void recordFolder(f.folder);
      setFile(f);
      const binary=atob(f.base64), bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
      // Register embedded fonts outside the document that lays out the comparison.
      const { frame, renderDocument } = createPdfFrame();
      session.frame = frame;
      const loadingTask = session.loadingTask = pdfjs.getDocument({
        data: bytes,
        ownerDocument: renderDocument,
        verbosity: 0,
        enableScripting: false,
      });
      const doc = await loadingTask.promise;
      doc.renderDocument = renderDocument;
      doc.pageSizes = await Promise.all(
        Array.from({ length: doc.numPages }, async (_, i) => {
          const p = await doc.getPage(i + 1),
            v = p.getViewport({ scale: 1 });
          return { width: v.width, height: v.height };
        }),
      );
      if (pickerSession.current !== session) return;
      loadingMetrics.pdfMs=performance.now()-pdfStarted;
      const titlesStarted=performance.now();
      const titles = await readPageTitles(doc);
      if (pickerSession.current !== session) return;
      loadingMetrics.bookmarksMs=performance.now()-titlesStarted;
      setPageTitles(titles);

      loadingMetrics.readMs = performance.now() - loadingMetrics.start;
      setDocumentStatus(f.documentStatus);
      setHasDocument(f.hasDocument);
      if (f.cached) {
        setExcludedPages(
          new Set(
            f.cached.excludedPages,
          ),
        );
        setPdf(doc);
        if(cachedOnly) setMapping(f.cached);
        else {setPicking(true);setStatus("뺄 쪽을 고른 뒤 변환하세요.");}
        setStale(f.cached.stale);
        if(cachedOnly) setStatus(
          "변환 완료 · 확인할 곳 " +
            f.cached.blocks.filter((b) => b.warning).length,
        );
      } else if (f.missingMapping) {
        setPdf(doc);
        setMissingMapping(true);
        setStatus("저장된 문서에 원본 연결이 없습니다.");
      } else {
        setPdf(doc);
        setPicking(true);
        setStatus("뺄 쪽 제안 확인 중");
        performance.measure("pdf-import-page-picker", {start:loadingMetrics.start,detail:{...loadingMetrics}});
        suggestionPromise.then(suggested=>{
          if(!session.active || pickerSession.current!==session) return;
          if(suggested.error) {
            setError("뺄 쪽 제안을 확인하지 못했습니다. 지금 고른 쪽으로 변환할 수 있습니다.");
            setStatus("뺄 쪽을 고른 뒤 변환하세요.");
            return;
          }
          loadingMetrics.suggestMs=suggested.ms;
          setExcludedPages(current=>applyPageSuggestion(current,suggested.value.excludedPages,session.touched));
          setStatus("뺄 쪽을 고른 뒤 변환하세요.");
          performance.measure("pdf-import-suggestion",{start:loadingMetrics.start,detail:{...loadingMetrics}});
        });
      }
    } catch (e) {
      if (pickerSession.current !== session) return;
      disposePdf(session);
      const message = e.message || "PDF 파일과 저장 위치를 확인해 주세요.";
      if (!f) { onHome(message); return; }
      setError(message);
      setStatus("PDF를 읽지 못했습니다.");
    } finally {
      if (pickerSession.current === session) setBusy(false);
    }
  }
  async function run(f, doc, stage, replacing) {
    stage("구조 분석 중", "PDF 구조를 분석하지 못했습니다.");
    let at = performance.now();
    const r = await invoke("convert", {
      id: f.id,
      excludedPages: [...excludedPages],
    });
    setResult(r);
    metrics.current.analysisMs = performance.now() - at;
    metrics.current.node = r.timings;
    const keys = imageKeys(r.blocks);
    const images = [],
      objects = r.blocks.filter((b) => ["table", "figure"].includes(b.kind) && !b.table);
    at = performance.now();
    for (let i = 0; i < objects.length; i++) {
      stage("그림 만드는 중 " + (i + 1) + " / " + objects.length, "그림을 만들지 못했습니다.", {value:(i + 1) / objects.length,label:"그림 " + (i + 1) + " / " + objects.length});
      const b = objects[i],
        box = b.boxes[0],
        p = await doc.getPage(box.page + 1),
        v = p.getViewport({ scale: 2.5 }),
        canvas = (doc.renderDocument ?? document).createElement("canvas");
      canvas.width = Math.ceil((box.x1 - box.x0) * 2.5);
      canvas.height = Math.ceil((box.bottom - box.top) * 2.5);
      await p.render({
        canvasContext: canvas.getContext("2d"),
        viewport: v,
        transform: [1, 0, 0, 1, -box.x0 * 2.5, -box.top * 2.5],
      }).promise;
      const base64 = canvas.toDataURL("image/png").split(",")[1];
      images.push({ key: keys.get(b.id), mime: "image/png", base64 });
      canvas.width = canvas.height = 0;
      await new Promise(requestAnimationFrame);
    }
    metrics.current.imageMs = performance.now() - at;
    metrics.current.imageCount = images.length;
    metrics.current.imageBytes = images.reduce(
      (n, i) => n + Math.floor((i.base64.length * 3) / 4),
      0,
    );
    const plan = authoring(r, file.limits, file.sourceEndnotes);
    const request = {
      name: f.name.replace(/\.pdf$/i, ".md"),
      folder: f.outputFolder,
      authoring: {...plan.authoring,status:"draft"},
      images,
    };
    checkSaveSize(request);
    if (replacing) {
      stage("이전 문서 옮기는 중", "이전 문서를 옮기지 못했습니다.");
      await invoke("backup", { id: f.id });
      setHasDocument(false);
      setMissingMapping(false);
    }
    stage("문서 저장 중", "문서를 저장하지 못했습니다.");
    at = performance.now();
    const saved = await saveDocument(request);
    metrics.current.saveMs = performance.now() - at;
    setHasDocument(true);
    setMissingMapping(true);
    stage("원본 연결 만드는 중", "문서는 저장됐지만 원본 연결을 만들지 못했습니다.");
    at = performance.now();
    const m = await invoke("mapping", {
      id: f.id,
      units: plan.units,
      revision: saved.revision,
      images: await Promise.all(images.map(imageReceipt)),
    });
    metrics.current.mappingMs = performance.now() - at;
    metrics.current.documentBytes = m.documentBytes;
    metrics.current.blocks = plan.units.length;
    metrics.current.totalMs = performance.now() - metrics.current.start;
    metrics.current.savedAt = performance.now();
    performance.measure("pdf-import-conversion", {
      start: metrics.current.start,
      detail: { ...metrics.current },
    });
    setMapping(m);
    setDocumentStatus(m.documentStatus);
    setMissingMapping(false);
    if (m.cleanupError) setError(m.cleanupError);
    setStatus(
      "변환 완료 · 확인할 곳 " + m.blocks.filter((b) => b.warning).length,
    );
  }
  async function rewrite() {
    const id = historyId.current;
    if(!await confirm({title:"다시 변환",message:"새로 변환한 문서는 검수 기록이 없는 초안이 됩니다. 새 변환이 끝나면 이전 문서와 쓰지 않는 그림을 정리합니다. 실패하면 복구용 사본을 남깁니다.",confirmLabel:"뺄 쪽 고르기"})) return;
    if (historyId.current !== id) return;
    replacementApproved.current=true;
    setExpanded(false);
    setSeen(new Set());
    setConversion(null);
    setError("");
    forgetHistory();
    setUndoCount(0);historyId.current=crypto.randomUUID();
    setSelection([]);setSplitting(false);
    anchor.current = null;
    setPicking(true);
    setMapping(null);
    setResult(null);
    selectionAnchor.current = null;
    setStatus("뺄 쪽을 고른 뒤 변환하세요.");
  }
  async function convertSelected() {
    if(pickerSession.current) pickerSession.current.active=false;
    setPickerHelp(false);
    const replacing = hasDocument;
    let failure = "PDF 구조를 분석하지 못했습니다.";
    let phase;
    function stage(label, failureLabel, progress) {
      failure = failureLabel;
      setStatus(label);
      const key = label.startsWith("이전 문서") ? "이전 문서 정리" : label.startsWith("구조") ? "구조 분석" : label.startsWith("그림") ? "그림 만들기" : label.startsWith("문서") ? "문서 저장" : "원본 연결";
      phase = key;
      setConversion({replacing, key, progress});
    }
    try {
      if (
        replacing && !replacementApproved.current &&
        !(await confirm({
          title: "다시 변환",
          message:
            "새로 변환한 문서는 검수 기록이 없는 초안이 됩니다. 새 변환이 끝나면 이전 문서와 쓰지 않는 그림을 정리합니다. 실패하면 복구용 사본을 남깁니다.",
          confirmLabel: "변환",
        }))
      )
        return;
      setBusy(true);
      setError("");
      setPicking(false);
      metrics.current = { start: performance.now() };
      setStale(false);
      await run(file, pdf, stage, replacing);
      setConversion(null);
    } catch (e) {
      setError(e.message || "변환에 실패했습니다.");
      setStatus(failure);
      if (phase === "구조 분석") {
        setConversion(null);
        setPicking(true);
      }
    } finally {
      setBusy(false);
    }
  }
  function togglePage(page, shift) {
    if (busy || !picking) return;
    const from=anchor.current;
    const first=shift && from!==null ? from : page;
    for(let p=Math.min(first,page);p<=Math.max(first,page);p++) pickerSession.current?.touched.add(p);
    setExcludedPages(current=>togglePageRange(current,from,page,shift));
    anchor.current = page;
  }
  function returnHome() {
    if (busy || editing.current) return;
    content.afterSave(() => onHome());
  }

  // Selecting in the comparison: Shift extends the range from the last single selection.
  function selectBlock(b, shift) {
    setSplitting(false); setNote('');
    if (b.documentTitle) {setSelection([b.id]);selectionAnchor.current=null;return;}
    // The error box has no close button; the next successful action clears it.
    setError("");
    if (shift && selectionAnchor.current) {
      const z = mapping.blocks.findIndex(x=>x.id===b.id);
      const anchor = mapping.blocks.findIndex(x=>x.id===selectionAnchor.current);
      const a = anchor < 0 ? z : anchor;
      setSelection(mapping.blocks.slice(Math.min(a,z),Math.max(a,z)+1).map(x=>x.id));
    } else {selectionAnchor.current=b.id;setSelection([b.id]);}
  }
  const clearSelection = () => {setSplitting(false);setNote('');setSelection([]);selectionAnchor.current=null;};
  // A dragged rectangle: its blocks, or those added to the current choice with Shift.
  function selectMany(ids, add) {
    setSplitting(false); setError(''); setNote('');
    const next = mapping.blocks.map(b=>b.id).filter(id=>ids.includes(id) || (add && selection.includes(id)));
    setSelection(next);
    if (!add || !selectionAnchor.current) selectionAnchor.current = ids[0];
  }
  const viewState = React.useCallback(
    (s) => {
      if(s.state === 'ready' && metrics.current.correction) {
        performance.measure('pdf-import-correction',{start:metrics.current.correction.started,
          detail:{...metrics.current.correction.timings,action:metrics.current.correction.action,
            visibleMs:performance.now()-metrics.current.correction.started}});
        metrics.current.correction=null;
      }
      if (
        s.state === "ready" &&
        metrics.current.savedAt &&
        !metrics.current.readyMs
      ) {
        metrics.current.readyMs = performance.now() - metrics.current.savedAt;
        performance.measure("pdf-import-ready", {
          start: metrics.current.savedAt,
          detail: metrics.current.readyMs,
        });
      }
      // Another revision than the mapping's is checked: content changed in place keeps the mapping.
      // While the view shows a correction before its write, its reports carry the revision before it.
      if (!applying.current.holding()) {
        if (s.revision && mapping && s.revision !== mapping.revision && !content.onRead(s))
          setStale(true);
        if (s.state === "stale-target" && !(s.revision && content.onRead(s))) setStale(true);
      }
      if (s.state === "error") setError("변환된 문서를 표시하지 못했습니다.");
    },
    [mapping, content.onRead],
  );
  const conversionSteps = ["구조 분석", "그림 만들기",
    ...(conversion?.replacing ? ["이전 문서 정리"] : []), "문서 저장", "원본 연결"];
  const flow = {kind:"pdf", profile:mapping?.profile ?? result?.profile, phase:conversion?.key,
    failed:!!conversion && !!error, approved:documentStatus === "approved",
    viewed:seen.size > 0 || (review.data?.pages.length ?? 0) > 0, remaining, progressInToolbar:true};
  if (!file && !busy) return null;
  const applyEquation = () => {
    if (!equationPreview?.step || busy || stale || equation.composing) return;
    const {step,input:{latex,sourceNumber}} = equationPreview;
    void correct('equation',{latex,sourceNumber},[equationBlock],true,null,step);
  };
  return (
    <ui.ScreenLayout
      fillHeight={Boolean(pdf && !picking && !missingMapping && !conversion)}
      back={file && !picking ? { label: "변환한 문서", onBack: returnHome, disabled: busy || !!equation } : undefined}
      description="PDF에서 옮길 쪽을 고르고 변환한 문서를 원본과 대조합니다."
      details={
        file
          ? file.name +
            (pdf && !picking ? " · " + pdf.numPages + "쪽" + (conversion && excludedPages.size ? " 중 " + (pdf.numPages - excludedPages.size) + "쪽" : "") : "") +
            (picking && pdf ? " · " + pdf.numPages + "쪽 중 " + excludedPages.size + "쪽 제외" : "") +
            (excludedPages.size && !conversion ? " · " + (picking ? exclusionSummary(excludedPages).replace(/ 제외$/, "") : exclusionSummary(excludedPages)) : "")
          : undefined
      }
      status={
        <span className="pdf-picker-status" tabIndex={picking?0:undefined}
          onMouseEnter={()=>setPickerHelp(true)} onMouseLeave={()=>setPickerHelp(false)}
          onFocus={()=>setPickerHelp(true)} onBlur={()=>setPickerHelp(false)}
          aria-describedby={picking&&pickerHelp?'pdf-picker-status-help':undefined} style={{position:'relative',display:'inline-flex',gap:'var(--space-2)',alignItems:'center'}}>
          {mapping&&!picking&&!error&&!equation&&content.status
            ? <ui.Status tone={content.status.tone} label={content.status.label}/>
            : <ui.Status tone={error||status==="저장 실패"?"error":busy||(picking&&status==="뺄 쪽 제안 확인 중")?"progress":missingMapping&&!picking?"warning":mapping?"ok":"neutral"} label={mapping && review.data && !busy && !error && !stale && !status.startsWith("저장됨 · ") ? `검수 ${review.data.pages.length} / ${review.data.total}쪽` : status}/>}
          {mapping&&!picking&&statusLabel(documentStatus)&&<ui.Status tone={documentStatus==='approved'?'ok':'neutral'} label={statusLabel(documentStatus)}/>}
          {picking&&pickerHelp&&<span id="pdf-picker-status-help" role="tooltip" className="type-helper" style={{position:'absolute',left:'50%',transform:'translateX(-50%)',top:'100%',width:300,maxWidth:'80vw',padding:'var(--space-2)',background:'var(--id-color-surface)',color:'var(--id-color-text)',border:'1px solid var(--id-color-border)',boxShadow:'var(--shadow-overlay)',zIndex:2}}>누르면 포함·제외가 바뀝니다. Shift와 함께 누르면 범위를 고릅니다.</span>}
        </span>
      }
      actions={
        <>
          {mapping && !picking && !conversion && <FlowToggle React={React} ui={ui} state={flow} open={expanded} controls={flowId} toggle={()=>setExpanded(!expanded)} />}
          {!picking && <ui.Button
            variant={file ? "outline" : "default"}
            disabled={busy || !!equation}
            onClick={() => content.afterSave(choose)}
          >
            PDF 고르기
          </ui.Button>}
          {picking && (
            <>
              <ui.Button disabled={busy} onClick={returnHome}>취소</ui.Button>
              <ui.Button
                variant="default"
                disabled={busy}
                onClick={convertSelected}
              >
                변환
              </ui.Button>
            </>
          )}
          {hasDocument && !picking && (
            <ui.Button variant="destructive" disabled={busy || !!equation} onClick={() => content.afterSave(rewrite)}>
              다시 변환
            </ui.Button>
          )}
          {mapping && !picking && toolButton({id:'document-status',label:statusAction(documentStatus).label,
            disabled:busy||stale||content.held||!!equation,disabledReason:content.held?content.reason:stale?'문서가 바뀌어 대응을 표시할 수 없음':'문서를 고치는 중입니다.',
            help:documentStatus !== "approved" && unreviewed > 0 ? `안 본 쪽이 ${unreviewed}쪽 남아 있습니다.` : null,run:changeDocumentStatus})}
          {(mapping || missingMapping) && !picking && (
            <ui.Button
              disabled={busy || !!equation}
              onClick={async () => {
                try {
                  const r = await openDocument({ path: file.document });
                  setError(r.status === "opened" ? "" : "문서를 열지 못했습니다.");
                } catch {
                  setError("문서를 열지 못했습니다.");
                }
              }}
            >
              문서 열기
            </ui.Button>
          )}
        </>
      }
    >
      <style>{`
.pdf-picker-status:focus-visible{outline:2px solid var(--id-color-border-focus);outline-offset:2px}
@media(max-width:800px){.pdf-picker-status [role=tooltip]{left:0!important;transform:none!important}}
`}</style>
      {(conversion || (mapping && !picking)) && <Flow key={conversion ? "run" : "compare"} React={React} ui={ui}
        mode={conversion ? "run" : "compare"} {...flow} controls={flowId} expanded={conversion ? undefined : expanded} />}
      {folderNotice}
      {!conversion && error && <ui.Notice tone="error">{error}</ui.Notice>}
      {conversion && <div style={{width:'min(100%, 560px)',margin:'var(--space-8) auto',display:'flex',flexDirection:'column',gap:'var(--space-4)'}}>
        <ui.Steps steps={conversionSteps} current={conversionSteps.indexOf(conversion.key)}/>
        {error ? <ui.Notice tone="error">{status} {error}</ui.Notice> : <ui.Progress value={conversion.progress?.value} label={conversion.progress?.label || conversion.key}/>}
      </div>}
      {!picking && stale && (
        <ui.Notice tone="warning">
          문서가 바뀌어 대응을 표시할 수 없음
        </ui.Notice>
      )}
      {pdf && picking && <PagePicker React={React} ui={ui} pdf={pdf} titles={pageTitles} excluded={excludedPages} toggle={togglePage} busy={busy}/> }
      {pdf && mapping && !picking && !missingMapping && !conversion && (
        <Compare onCheckViewed={markSeen} React={React} ui={ui} pdf={pdf} handle={compare}
          headingNodes={mapping.snapshotNodes}
          review={review}
          pages={mapping.pages || result?.pages || pdf.pageSizes} blocks={mapping.blocks}
          excluded={mapping.excluded || result?.excluded || none} excludedPages={frontPages}
          document={file.document} revision={mapping.revision} reloadKey={reloadKey}
          checks={checks} legend={mapping.blocks.some(b=>b.kind==='equation') ? [...legend,'equation'] : legend} sourceLabel="원본 PDF" busy={busy || !!equation} stale={stale}
          guide={splitting ? "새 문단이 시작될 줄을 고르세요." : note || (completedWithUnread && documentStatus === "approved" && unreviewed > 0 ? `안 본 쪽 ${unreviewed}쪽이 남아 있습니다.` : undefined)}
          onViewState={viewState} contentEdit={content} apply={apply} onApplyStateChange={onApplyStateChange}
          onEditorLayoutChange={equation && !busy ? ()=>editEquation(equation.value,equation.composing) : undefined}
          editor={equation && <form onSubmit={e=>{e.preventDefault();applyEquation();}}
            onKeyDown={e=>{
              if (e.nativeEvent.isComposing || e.keyCode === 229 || busy) return;
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEquation(); }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); applyEquation(); }
            }}
            style={{display:'flex',alignItems:'flex-end',gap:'var(--space-2)',paddingBottom:'var(--space-2)'}}>
            <div style={{display:'grid',gap:'var(--space-1)',flex:1,minWidth:0}}>
              <label style={{display:'grid',gap:'var(--space-1)'}}>
                <span>LaTeX</span>
                <textarea ref={equationField} rows={2} disabled={busy} value={equation.value}
                  style={{resize:'vertical',font:'inherit',color:'var(--id-color-text)',background:'var(--id-color-surface)',border:'1px solid var(--id-color-border)',padding:'var(--space-2)'}}
                  aria-describedby={equationHelp} aria-invalid={!!equationPreview?.message}
                  onChange={e=>editEquation(e.target.value,equation.composing)}
                  onCompositionStart={e=>editEquation(e.currentTarget.value,true)}
                  onCompositionEnd={e=>editEquation(e.currentTarget.value)} />
              </label>
              <span id={equationHelp} className="type-helper" role={equationPreview?.message ? 'alert' : 'status'}>{equationPreview?.message ||
                (equationPreview?.step ? '오른쪽 수식 미리보기를 확인하세요.' : equation.value.trim() ? '미리보기 준비 중' : '원본을 보고 수식을 입력하세요.')}</span>
            </div>
            <ui.Button type="button" disabled={busy} onClick={closeEquation}>취소</ui.Button>
            <ui.Button type="submit" variant="default" disabled={busy || stale || !equationPreview?.step}>적용</ui.Button>
          </form>}
          edit={{
            selection, editing, onSelect: selectBlock, onSelectMany: selectMany, onClear: clearSelection,
            menu: sourceMenu,
            // The document title's box keeps its page's other blocks out in one action.
            titleMenu: e => canEdit ? [item(keepAction(e.page,[],mapping.blocks),[],true)] : null,
            onDelete: () => { const a=actionItems(chosen,true).find(a=>a.action==='remove'); if(!a.disabled) a.run(); },
            splitLines: splitting && chosen.length===1 ? chosen[0].lines : null,
            onSplit: line => correct('split',{line}),
            tools: canEdit && selection.length>0 ? <>
                <span>{selection.length}개 선택</span>
                <span className="type-helper">{chosen.length ? selectionKind(chosen) : '문서 제목'}</span>
                {tools.filter(a=>['merge','split'].includes(a.id)&&a.visible).map(a=>toolButton(a))}
                {kindTools.length>0&&<span tabIndex={kindDisabled?0:undefined} style={{position:'relative'}}
                  onFocus={()=>setActionHelp('kind')} onBlur={()=>setActionHelp(null)} onMouseEnter={()=>setActionHelp('kind')} onMouseLeave={()=>setActionHelp(null)}>
                  <ui.Select label="종류" hideLabel placeholder="종류" disabled={kindDisabled || !!equation} value={chosen.length===1&&['paragraph','heading','admonition'].includes(chosen[0].documentKind)&&chosen[0].kind!=='heading_unnumbered'?(chosen[0].documentKind==='heading'?'h'+chosen[0].level:chosen[0].documentKind==='admonition'?'note':'paragraph'):''}
                    options={kindTools.map(a=>({value:a.id,label:{paragraph:'본문',title:'문서 제목',note:'참고',list:'목록',table:'표','table-note':'표 주석',footnote:'미주',equation:'수식'}[a.id]||'제목 '+a.extra.level}))}
                    onValueChange={v=>{const a=kindTools.find(a=>a.id===v);if(a?.disabled)setError(a.disabledReason);else if(a)a.run();}}/>
                  {kindHelp&&actionHelp==='kind'&&<span role="tooltip" className="type-helper" style={actionTipStyle}>{kindHelp}</span>}
                </span>}
                {toolButton(tools.find(a=>a.action==='remove'))}
              </> : null,
            extraTools: undoCount>0&&toolButton({id:'undo',label:'되돌리기',disabled:busy||content.held||!!equation,
              disabledReason:content.held?content.reason:'문서를 고치는 중입니다.',run:()=>correct('undo')}),
          }} />
      )}
    </ui.ScreenLayout>
  );
}
export { Screen as default };
