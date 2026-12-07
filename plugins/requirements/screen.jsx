import styleText from './review-style.mjs';

const STORAGE_KEY = 'lastSource';
const REASONS = [
  { id: 'informative', label: '정보성' },
  { id: 'duplicate', label: '중복' },
  { id: 'out-of-scope', label: '범위 밖' },
  { id: 'other', label: '기타' },
];
const FILTERS = [
  { id: 'remaining', label: '남은 것', countKey: 'remaining' },
  { id: 'low-confidence', label: '확신 낮은 것', countKey: 'lowConfidence' },
  { id: 'accepted', label: '채택', countKey: 'accepted' },
  { id: 'excluded', label: '제외', countKey: 'excluded' },
];
const LOCATION_LABELS = {
  paragraph: '문단',
  'list-item': '목록',
  'table-cell': '표 칸',
  'table-caption': '표 캡션',
  'table-note': '표 주석',
  'figure-caption': '그림 캡션',
  admonition: '알림 상자',
  endnote: '미주',
};

function matchesFilter(row, filter) {
  const { parsed } = row;
  if (filter === 'remaining') return !parsed.processed;
  if (filter === 'low-confidence') return !parsed.processed && parsed.confidence === 'low';
  if (filter === 'accepted') return parsed.kind === 'accepted';
  if (filter === 'excluded') return parsed.kind === 'excluded';
  return true;
}

function statusBadge(parsed) {
  switch (parsed.kind) {
    case 'accepted':
      return { tone: 'ok', label: '채택', hideIndicator: false };
    case 'excluded':
      return { tone: 'neutral', label: `제외 · ${parsed.reason}`, hideIndicator: true };
    case 'exclude-proposal':
      return { tone: 'warning', label: `제외 제안 · ${parsed.reason}`, hideIndicator: false };
    case 'proposal':
      return { tone: 'neutral', label: '제안', hideIndicator: false };
    default:
      return { tone: 'error', label: '상태 확인 필요', hideIndicator: false };
  }
}

function filterTooltip(entry, data) {
  const count = data.filterCounts[entry.countKey];
  switch (entry.id) {
    case 'remaining':
      return `미처리 요구사항 ${count}행 (원문 후보 ${data.counts.remaining}개에 해당)`;
    case 'low-confidence':
      return `비서 확신 낮음 요구사항 ${count}행`;
    case 'accepted':
      return `채택한 요구사항 ${count}행`;
    case 'excluded':
      return `제외한 요구사항 ${count}행`;
    default:
      return `${entry.label} ${count}행`;
  }
}

function emptyFilterMessage(filter) {
  switch (filter) {
    case 'remaining':
      return { title: '남은 후보가 없습니다', description: '모든 후보를 채택하거나 제외했습니다.' };
    case 'low-confidence':
      return { title: '확신 낮은 제안이 없습니다', description: '남은 것 보기에서 다른 제안을 확인하세요.' };
    case 'accepted':
      return { title: '채택한 요구사항이 아직 없습니다', description: '남은 것 보기에서 제안을 채택하거나 묶어 채택하세요.' };
    case 'excluded':
      return { title: '제외한 항목이 아직 없습니다', description: '요구사항이 아닌 항목은 사유를 골라 제외할 수 있습니다.' };
    default:
      return { title: '표시할 항목이 없습니다', description: '' };
  }
}

export default function Screen({ React, ui, invoke, storage, pickPath, openDocument, fileOpen, setCurrentFile }) {
  const { useState, useEffect, useMemo, useRef, useCallback } = React;

  const [sourcePath, setSourcePath] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState(null); // null | 'saved' | 'sample-saved' | 'conflict' | 'error'
  const [loadError, setLoadError] = useState(null);
  const [filter, setFilter] = useState('remaining');
  const [selectedKey, setSelectedKey] = useState(null);
  const [targetRequest, setTargetRequest] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [docState, setDocState] = useState(null);
  const [docTopOffset, setDocTopOffset] = useState(128);
  const [notifications, setNotifications] = useState([]);
  const [excludingKey, setExcludingKey] = useState(null);
  const [editing, setEditing] = useState(null); // { key, id, mode: 'edit' | 'accept', draft: string, error: string | null }

  const loadSeq = useRef(0);
  const notifySeq = useRef(0);
  const pickingRef = useRef(false);
  const handledFileOpen = useRef(null);
  const preferredIndex = useRef(null);
  const selectionPolicy = useRef('init'); // 'init' | 'advance' | 'preserve-or-clear' | 'idle'
  const docWrapRef = useRef(null);
  const editErrorId = React.useId();

  // 원문 보기 높이에 맞춰 강조 대상 위쪽 여유(표 머리 행이 잘리지 않도록)를 계산한다.
  useEffect(() => {
    const element = docWrapRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const height = element.clientHeight;
      if (height > 0) {
        setDocTopOffset(Math.max(56, Math.min(264, Math.round(height * 0.38))));
      }
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [Boolean(data)]);

  const notify = useCallback((severity, message, idPrefix = 'notice') => {
    const id = `${idPrefix}:${++notifySeq.current}`;
    setNotifications((prev) => [...prev.filter((item) => !item.id.startsWith(`${idPrefix}:`)), { id, message, severity }]);
  }, []);

  const clearNotifications = useCallback((idPrefix) => {
    setNotifications((prev) => prev.filter((item) => !item.id.startsWith(`${idPrefix}:`)));
  }, []);

  const selectItem = useCallback((key, { moveDoc = true } = {}) => {
    setSelectedKey(key);
    if (moveDoc) setTargetRequest((value) => value + 1);
  }, []);

  const loadReview = useCallback(async (targetPath, { bumpDoc = false, silent = false, selection = 'init' } = {}) => {
    if (!targetPath) return null;
    const seq = ++loadSeq.current;
    if (!silent) {
      setLoading(true);
      setLoadError(null);
      setSaveState(null);
    }
    setExcludingKey(null);
    setEditing(null);
    clearNotifications('load');
    let currentFile = null;
    try {
      const result = await invoke('review-state', { source: targetPath });
      if (seq !== loadSeq.current) return null;
      selectionPolicy.current = selection;
      currentFile = result.source.path;
      setSourcePath(currentFile);
      setData(result);
      if (bumpDoc) setReloadKey((value) => value + 1);
      storage?.set(STORAGE_KEY, currentFile).catch(() => {});
      return result;
    } catch (error) {
      if (seq !== loadSeq.current) return null;
      const message = error?.message || '문서를 불러오지 못했습니다.';
      if (!silent) setLoadError(message);
      notify('error', message, 'load');
      return null;
    } finally {
      if (seq === loadSeq.current) {
        if (typeof setCurrentFile === 'function') {
          try {
            setCurrentFile(currentFile);
          } catch {
            // 비서에 원문을 알리지 못해도 검토 화면은 계속 동작한다.
          }
        }
        if (!silent) setLoading(false);
      }
    }
  }, [invoke, storage, clearNotifications, notify, setCurrentFile]);

  // 탐색기 파일 동작으로 열기
  useEffect(() => {
    if (!fileOpen?.path || fileOpen.request === handledFileOpen.current) return;
    handledFileOpen.current = fileOpen.request;
    loadReview(fileOpen.path, { bumpDoc: true, selection: 'init' });
  }, [fileOpen, loadReview]);

  // 마지막으로 본 원문 복원 (파일 동작으로 열린 경우가 아닐 때)
  useEffect(() => {
    if (fileOpen?.path || sourcePath) return;
    let active = true;
    storage?.get(STORAGE_KEY).then((saved) => {
      if (!active || handledFileOpen.current !== null) return;
      if (typeof saved === 'string' && saved.length > 0) {
        loadReview(saved, { selection: 'init' });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [storage, fileOpen, sourcePath, loadReview]);

  const handlePickSource = useCallback(async () => {
    if (loading || saving || pickingRef.current) return;
    pickingRef.current = true;
    clearNotifications('sample');
    try {
      const picked = await pickPath({ kind: 'document' });
      if (!picked?.path) return;
      preferredIndex.current = null;
      await loadReview(picked.path, { bumpDoc: true, selection: 'init' });
    } catch (error) {
      if (error?.name === 'AbortError') return;
      notify('error', error?.message || '원문 문서를 고르지 못했습니다.', 'pick');
    } finally {
      pickingRef.current = false;
    }
  }, [loading, saving, pickPath, loadReview, clearNotifications, notify]);

  const handleSaveSample = useCallback(async () => {
    if (loading || saving || pickingRef.current) return;
    pickingRef.current = true;
    clearNotifications('sample');
    let picked;
    try {
      picked = await pickPath({ kind: 'folder' });
    } catch (error) {
      if (error?.name === 'AbortError') return;
      setSaveState('error');
      notify('error', error?.message || '샘플 문서를 저장할 폴더를 고르지 못했습니다.', 'sample');
      return;
    } finally {
      pickingRef.current = false;
    }
    if (!picked?.path) return;
    setSaving(true);
    setSaveState(null);
    try {
      const saved = await invoke('save-sample', { folder: picked.path });
      setSaving(false);
      preferredIndex.current = null;
      const loaded = await loadReview(saved.path, { bumpDoc: true, selection: 'init' });
      if (loaded) {
        setSaveState('sample-saved');
        notify('info', `샘플 문서를 저장하고 원문으로 열었습니다: ${saved.name}`, 'sample');
      }
    } catch (error) {
      setSaving(false);
      if (error?.name === 'AbortError') return;
      setSaveState('error');
      notify('error', error?.message || '샘플 문서를 저장하지 못했습니다.', 'sample');
    }
  }, [loading, saving, pickPath, invoke, loadReview, clearNotifications, notify]);

  const handleOpenRequirements = useCallback(async () => {
    if (!data?.requirements?.path) return;
    try {
      const opened = await openDocument({ path: data.requirements.path });
      if (opened?.status === 'refused') {
        notify('warning', opened.message || '요구사항 문서를 열 수 없습니다.', 'open');
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
      notify('error', error?.message || '요구사항 문서를 열지 못했습니다.', 'open');
    }
  }, [data, openDocument, notify]);

  const handleReload = useCallback(() => {
    if (!sourcePath) return;
    clearNotifications('write');
    clearNotifications('sample');
    setSaveState(null);
    preferredIndex.current = null;
    loadReview(sourcePath, { bumpDoc: true, selection: 'preserve-or-clear' });
  }, [sourcePath, loadReview, clearNotifications]);

  // 현재 보기에 맞는 조항별 목록
  const visibleSections = useMemo(() => {
    if (!data) return [];
    return data.sections
      .map((section) => ({
        ...section,
        rows: section.rows.filter((row) => matchesFilter(row, filter)),
      }))
      .filter((section) => section.rows.length > 0);
  }, [data, filter]);

  const visibleRowCount = useMemo(
    () => visibleSections.reduce((sum, section) => sum + section.rows.length, 0),
    [visibleSections],
  );

  const showMissing = filter === 'remaining' && (data?.missing?.length ?? 0) > 0;

  const visibleItems = useMemo(() => {
    const items = visibleSections.flatMap((section) => section.rows);
    if (showMissing) {
      data.missing.forEach((candidate, index) => {
        items.push({
          key: `missing:${index}`,
          isMissing: true,
          clause: candidate.clause,
          location: candidate.location,
          quote: candidate.quote,
          targetPath: candidate.path,
        });
      });
    }
    return items;
  }, [visibleSections, showMissing, data]);

  // 선택 유지 규칙:
  // - 다시 읽기(preserve-or-clear): 중복 없는 고유 ID로만 선택을 유지하고, 사라졌으면 선택을 비운다.
  // - 행 처리 후(advance): 같은 자리(다음 행)로 자연스럽게 이동한다.
  // - 초기 진입·보기 전환(init): 현재 선택이 없으면 첫 항목을 고른다.
  useEffect(() => {
    if (!data) return;
    const policy = selectionPolicy.current;
    if (!visibleItems.length) {
      preferredIndex.current = null;
      selectionPolicy.current = 'idle';
      if (selectedKey !== null) setSelectedKey(null);
      return;
    }
    if (policy === 'preserve-or-clear') {
      preferredIndex.current = null;
      selectionPolicy.current = 'idle';
      if (selectedKey && selectedKey.startsWith('id:') && visibleItems.some((item) => item.key === selectedKey)) {
        return;
      }
      if (selectedKey !== null) setSelectedKey(null);
      return;
    }
    if (selectedKey && visibleItems.some((item) => item.key === selectedKey)) {
      preferredIndex.current = null;
      selectionPolicy.current = 'idle';
      return;
    }
    if (policy === 'idle') return;
    const nextIndex = policy === 'advance' && preferredIndex.current !== null
      ? Math.min(preferredIndex.current, visibleItems.length - 1)
      : 0;
    preferredIndex.current = null;
    selectionPolicy.current = 'idle';
    selectItem(visibleItems[nextIndex].key, { moveDoc: true });
  }, [data, visibleItems, selectedKey, selectItem]);

  const selectedItem = useMemo(
    () => visibleItems.find((item) => item.key === selectedKey) ?? null,
    [visibleItems, selectedKey],
  );

  // 왼쪽 DocumentView 강조 대상 (저장본 revision + Core NodePath + 위쪽 여유)
  const docTarget = useMemo(() => {
    if (!data?.source?.revision || !selectedItem?.targetPath) return undefined;
    if (docState?.revision && docState.revision !== data.source.revision) return undefined;
    return {
      revision: data.source.revision,
      path: selectedItem.targetPath,
      highlight: true,
      top: docTopOffset,
      request: targetRequest,
    };
  }, [data, selectedItem, docState, docTopOffset, targetRequest]);

  // 공통 쓰기 실행: revision 확인 → 저장 → 요구사항 문서만 다시 읽기 (원문 DocumentView는 그대로 유지)
  const runWrite = useCallback(async (operation, input, { rowKey = null, successMessage = null } = {}) => {
    if (!data?.requirements?.path || !data.requirements.revision || saving) return false;
    if (rowKey) {
      const idx = visibleItems.findIndex((item) => item.key === rowKey);
      if (idx >= 0) preferredIndex.current = idx;
    }
    setSaving(true);
    setSaveState(null);
    clearNotifications('write');
    try {
      await invoke(operation, {
        requirements: data.requirements.path,
        expectedRevision: data.requirements.revision,
        ...input,
      });
      await loadReview(data.source.path, { bumpDoc: false, silent: true, selection: 'advance' });
      setSaveState('saved');
      if (successMessage) notify('info', successMessage, 'write');
      return true;
    } catch (error) {
      const code = error?.code;
      const message = error?.message || '요구사항 문서를 저장하지 못했습니다.';
      if (code === 'document_changed') {
        setSaveState('conflict');
        notify('warning', message, 'write');
      } else {
        setSaveState('error');
        notify('error', message, 'write');
      }
      return false;
    } finally {
      setSaving(false);
    }
  }, [data, saving, visibleItems, invoke, loadReview, clearNotifications, notify]);

  const handleAcceptRow = useCallback((row) => {
    selectItem(row.key, { moveDoc: true });
    setExcludingKey(null);
    if (!row.requirement.trim()) {
      // 제외 제안처럼 요구사항 문장이 비어 있으면 원문 인용을 초안으로 열어 저장 후 채택한다.
      setEditing({ key: row.key, id: row.id, mode: 'accept', draft: row.quote || '', error: null });
      return;
    }
    setEditing(null);
    runWrite('update-requirement', { id: row.id, action: 'accept' }, { rowKey: row.key });
  }, [selectItem, runWrite]);

  const handleStartEdit = useCallback((row) => {
    selectItem(row.key, { moveDoc: true });
    setExcludingKey(null);
    setEditing({
      key: row.key,
      id: row.id,
      mode: 'edit',
      draft: row.requirement || row.quote || '',
      error: null,
    });
  }, [selectItem]);

  const handleSubmitEdit = useCallback(async () => {
    if (!editing) return;
    const trimmed = editing.draft.trim();
    if (!trimmed) {
      setEditing((prev) => prev ? { ...prev, error: '요구사항 문장을 입력하세요.' } : null);
      return;
    }
    const action = editing.mode === 'accept' ? 'accept' : 'edit';
    const ok = await runWrite(
      'update-requirement',
      { id: editing.id, action, requirement: trimmed },
      { rowKey: editing.key },
    );
    if (ok) setEditing(null);
  }, [editing, runWrite]);

  const handleExcludeRow = useCallback((row, reasonId) => {
    selectItem(row.key, { moveDoc: true });
    setEditing(null);
    setExcludingKey(null);
    runWrite('update-requirement', { id: row.id, action: 'exclude', reason: reasonId }, { rowKey: row.key });
  }, [selectItem, runWrite]);

  const handleBulkAccept = useCallback(async () => {
    if (!data?.requirements?.path || !data.requirements.revision || saving) return;
    setSaving(true);
    setSaveState(null);
    setExcludingKey(null);
    setEditing(null);
    clearNotifications('write');
    try {
      const result = await invoke('accept-high-confidence', {
        requirements: data.requirements.path,
        expectedRevision: data.requirements.revision,
      });
      await loadReview(data.source.path, { bumpDoc: false, silent: true, selection: 'advance' });
      setSaveState('saved');
      notify('info', `확신 높은 제안 ${result.accepted}행을 채택했습니다.`, 'write');
    } catch (error) {
      const code = error?.code;
      const message = error?.message || '묶어 채택을 저장하지 못했습니다.';
      if (code === 'document_changed') {
        setSaveState('conflict');
        notify('warning', message, 'write');
      } else {
        setSaveState('error');
        notify('error', message, 'write');
      }
    } finally {
      setSaving(false);
    }
  }, [data, saving, invoke, loadReview, clearNotifications, notify]);

  const handleRowKeyDown = useCallback((event, key) => {
    if (event.target !== event.currentTarget) return;
    const index = visibleItems.findIndex((item) => item.key === key);
    if (index < 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = visibleItems[Math.min(index + 1, visibleItems.length - 1)];
      if (next) selectItem(next.key, { moveDoc: true });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = visibleItems[Math.max(index - 1, 0)];
      if (prev) selectItem(prev.key, { moveDoc: true });
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectItem(key, { moveDoc: true });
    }
  }, [visibleItems, selectItem]);

  // 머리 상태 표시
  const headerStatus = useMemo(() => {
    if (loading) return <ui.Status variant="plain" tone="progress" label="불러오는 중" />;
    if (saving) return <ui.Status variant="plain" tone="progress" label="저장 중" />;
    if (saveState === 'conflict') return <ui.Status variant="plain" tone="warning" label="문서가 바뀜" />;
    if (saveState === 'error') return <ui.Status variant="plain" tone="error" label="저장 실패" />;
    if (loadError) return <ui.Status variant="plain" tone="error" label="읽기 실패" />;
    if (!data) return <ui.Status variant="plain" tone="neutral" label="원문 선택 대기" />;
    if (saveState === 'sample-saved') return <ui.Status variant="plain" tone="ok" label="샘플 저장함" />;
    if (!data.requirements.exists) return <ui.Status variant="plain" tone="warning" label="제안 없음" />;
    if (data.counts.remaining === 0 && data.counts.candidates > 0) {
      return <ui.Status variant="plain" tone="ok" label="검토 완료" />;
    }
    if (saveState === 'saved') return <ui.Status variant="plain" tone="ok" label="저장함" />;
    return <ui.Status variant="plain" tone="neutral" label="검토 중" />;
  }, [loading, saving, saveState, loadError, data, ui]);

  const highCount = data?.filterCounts?.highConfidenceProposals ?? 0;
  const issueCount = (data?.violations?.length ?? 0) + (data?.unmatchedRows?.length ?? 0);
  const issueTooltip = useMemo(() => {
    if (!data || issueCount === 0) return undefined;
    const parts = [];
    if (data.violations.length) parts.push(`표 규칙 위반 ${data.violations.length}건`);
    if (data.unmatchedRows.length) parts.push(`원문과 맞지 않는 행 ${data.unmatchedRows.length}건`);
    return parts.join(', ');
  }, [data, issueCount]);

  const busy = loading || saving;
  const headerActions = data ? (
    <>
      <ui.Button onClick={handleSaveSample} disabled={busy}>샘플 문서 저장</ui.Button>
      <ui.Button onClick={handlePickSource} disabled={busy}>원문 고르기</ui.Button>
      {data.requirements.exists ? (
        <ui.Button onClick={handleOpenRequirements} disabled={busy}>요구사항 문서 열기</ui.Button>
      ) : null}
      <ui.Button
        variant="default"
        disabled={busy || !data.requirements.exists || highCount === 0}
        title={`비서가 확신 높음으로 제안한 요구사항 ${highCount}행을 한 번에 채택합니다. 제외 제안은 포함하지 않습니다.`}
        onClick={handleBulkAccept}
      >
        확신 높은 제안 묶어 채택{highCount > 0 ? ` (${highCount}행)` : ''}
      </ui.Button>
    </>
  ) : (
    <>
      <ui.Button onClick={handleSaveSample} disabled={busy}>샘플 문서 저장</ui.Button>
      <ui.Button variant="default" onClick={handlePickSource} disabled={busy}>원문 고르기</ui.Button>
    </>
  );

  const selectedSourceHint = selectedItem
    ? [
        selectedItem.clause ? `${selectedItem.clause}절` : '조항 없음',
        selectedItem.location ? LOCATION_LABELS[selectedItem.location] : null,
      ].filter(Boolean).join(' · ')
    : null;

  const listCountLabel = showMissing
    ? `${visibleRowCount}행 · 제안 없음 ${data.missing.length}후보`
    : `${visibleRowCount}행`;

  return (
    <ui.ScreenLayout
      fillHeight={Boolean(data)}
      details={data ? data.source.name : undefined}
      description="원문 사양과 비서의 요구사항 제안을 나란히 보고 채택·고치기·제외를 정합니다."
      status={headerStatus}
      actions={headerActions}
    >
      <style>{styleText}</style>
      <ui.Notifications items={notifications} />

      {!data && !loading && !loadError ? (
        <ui.EmptyState
          title="검토할 원문 문서를 고르세요"
          description="탐색기에서 원문 문서를 우클릭해 '요구사항 검토'로 열거나, 아래에서 원문을 고르거나 샘플 문서를 저장할 수 있습니다."
          action={(
            <div className="req-empty-actions">
              <ui.Button variant="default" onClick={handlePickSource} disabled={busy}>원문 문서 고르기</ui.Button>
              <ui.Button onClick={handleSaveSample} disabled={busy}>샘플 문서 저장</ui.Button>
            </div>
          )}
        />
      ) : null}

      {!data && loading ? (
        <div className="req-list-empty">
          <ui.InPlaceStatus tone="info">원문과 요구사항 문서를 불러오는 중입니다.</ui.InPlaceStatus>
        </div>
      ) : null}

      {!data && !loading && loadError ? (
        <div className="req-list-empty">
          <ui.InPlaceStatus tone="error">
            {loadError}
            <div className="req-empty-actions" style={{ marginTop: 'var(--space-3)' }}>
              <ui.Button onClick={handlePickSource} disabled={busy}>다른 원문 고르기</ui.Button>
              <ui.Button onClick={handleSaveSample} disabled={busy}>샘플 문서 저장</ui.Button>
            </div>
          </ui.InPlaceStatus>
        </div>
      ) : null}

      {data ? (
        <div className="req-root">
          <div className="req-bar">
            <div className="req-summary">
              <div
                className="req-counts"
                title="원문 규범 문장 후보 기준의 누락 점검 수입니다."
                aria-label={`원문 후보 ${data.counts.candidates}, 처리 ${data.counts.processed}, 남음 ${data.counts.remaining}`}
              >
                <span>후보 <span className="req-count-num">{data.counts.candidates}</span></span>
                <span className="req-count-sep" aria-hidden="true">·</span>
                <span>처리 <span className="req-count-num">{data.counts.processed}</span></span>
                <span className="req-count-sep" aria-hidden="true">·</span>
                <span>
                  남음{' '}
                  <span className={data.counts.remaining === 0 ? 'req-count-done' : 'req-count-rem'}>
                    {data.counts.remaining}
                  </span>
                </span>
              </div>
              {data.counts.missing > 0 ? (
                <span title="요구사항 문서에 아직 행이 없는 원문 후보입니다.">
                  <ui.Status variant="pill" tone="warning" label={`제안 없음 ${data.counts.missing}`} />
                </span>
              ) : null}
              {issueCount > 0 ? (
                <span title={issueTooltip}>
                  <ui.Status variant="pill" tone="error" label={`확인 필요 ${issueCount}`} />
                </span>
              ) : null}
            </div>

            <div className="req-controls">
              <div className="req-filters" role="group" aria-label="보기 고르기 (요구사항 행 단위)">
                {FILTERS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="req-filter-btn"
                    aria-pressed={filter === entry.id}
                    aria-label={`${entry.label} ${data.filterCounts[entry.countKey]}행`}
                    title={filterTooltip(entry, data)}
                    onClick={() => {
                      setFilter(entry.id);
                      setExcludingKey(null);
                      setEditing(null);
                      preferredIndex.current = null;
                      selectionPolicy.current = 'init';
                    }}
                  >
                    <span>{entry.label}</span>
                    <span className="req-filter-count">{data.filterCounts[entry.countKey]}</span>
                  </button>
                ))}
              </div>
              <ui.Button size="sm" onClick={handleReload} disabled={busy} title="저장된 원문과 요구사항 문서를 다시 읽습니다.">
                다시 읽기
              </ui.Button>
            </div>
          </div>

          <div className="req-split">
            <section className="req-pane" aria-label="원문 문서 영역">
              <div className="req-pane-head">
                <span className="req-pane-title">원문</span>
                {selectedSourceHint ? <span className="req-pane-meta">{selectedSourceHint}</span> : null}
              </div>
              <div className="req-doc-wrap" ref={docWrapRef}>
                <ui.DocumentView
                  path={data.source.path}
                  target={docTarget}
                  reloadKey={reloadKey}
                  height="fill"
                  label="원문 문서"
                  onStateChange={setDocState}
                />
              </div>
            </section>

            <section className="req-pane" aria-label="조항별 제안 목록 영역">
              <div className="req-pane-head">
                <span className="req-pane-title">조항별 제안</span>
                <span className="req-pane-meta" title="요구사항 문서 표의 행 수입니다.">{listCountLabel}</span>
              </div>
              <div className="req-list-wrap" role="listbox" aria-label="요구사항 행 목록">
                {!data.requirements.exists ? (
                  <div className="req-list-empty">
                    <ui.EmptyState
                      title="요구사항 문서가 아직 없습니다"
                      description={`원문에서 후보 ${data.counts.candidates}건을 찾았습니다. 비서에게 요구사항 제안을 부탁하면 '${data.requirements.name}' 문서가 만들어집니다.`}
                    />
                  </div>
                ) : visibleItems.length === 0 ? (
                  <div className="req-list-empty">
                    <ui.EmptyState {...emptyFilterMessage(filter)} />
                  </div>
                ) : (
                  <>
                    {visibleSections.map((section) => (
                      <div key={section.key} className="req-group">
                        <div className="req-group-head">
                          <h3 className="req-group-title" title={section.heading}>{section.heading}</h3>
                          <span className="req-group-count">{section.rows.length}행</span>
                        </div>
                        {section.rows.map((row) => {
                          const selected = row.key === selectedKey;
                          const badge = statusBadge(row.parsed);
                          const hasReqText = row.requirement.trim().length > 0;
                          const showReasons = excludingKey === row.key;
                          const isEditing = editing?.key === row.key;
                          const proposedReason = row.parsed.kind === 'exclude-proposal' ? row.parsed.reason : null;
                          const hasInvalidId = row.violations.some((v) => v.rule === 'id');
                          const idBlockedReason = row.duplicateId
                            ? '문서에 같은 ID의 행이 여러 개 있어 여기서 바꿀 수 없습니다. 요구사항 문서를 편집기에서 열어 중복 ID를 먼저 바로잡으세요.'
                            : hasInvalidId
                              ? '유효한 ID 형식이 아니어서 여기서 바꿀 수 없습니다. 요구사항 문서를 편집기에서 열어 ID를 바로잡으세요.'
                              : row.plainId === false
                                ? 'ID 칸에 서식이 들어 있어 여기서는 저장할 수 없습니다. 요구사항 문서를 편집기에서 열어 ID 칸의 서식을 지우세요.'
                                : undefined;
                          const statusBlockedReason = idBlockedReason ?? (row.parsed.kind === 'invalid'
                            ? '상태가 요구사항 문서 계약에 맞지 않아 여기서 바꿀 수 없습니다. 요구사항 문서를 편집기에서 열어 상태를 바로잡으세요.'
                            : undefined);
                          const editBlockedReason = idBlockedReason ?? (row.plainRequirement === false
                            ? '요구사항 칸에 서식·링크·수식 등이 들어 있어 여기서 고칠 수 없습니다. 서식을 지키려면 요구사항 문서를 편집기에서 직접 고치세요.'
                            : undefined);
                          return (
                            <div
                              key={row.key}
                              role="option"
                              tabIndex={0}
                              aria-selected={selected}
                              data-active-edit={showReasons || isEditing ? 'true' : undefined}
                              className="req-row"
                              onClick={() => selectItem(row.key, { moveDoc: true })}
                              onKeyDown={(event) => handleRowKeyDown(event, row.key)}
                            >
                              <div className="req-row-head">
                                <div className="req-row-meta">
                                  <code className="req-id">{row.id || 'ID 없음'}</code>
                                  <ui.Status
                                    variant="pill"
                                    tone={badge.tone}
                                    label={badge.label}
                                    hideIndicator={badge.hideIndicator}
                                  />
                                  {row.parsed.confidence === 'high' ? (
                                    <span className="req-conf req-conf-high">확신 높음</span>
                                  ) : row.parsed.confidence === 'low' ? (
                                    <span className="req-conf req-conf-low">확신 낮음</span>
                                  ) : null}
                                </div>
                                <div
                                  className="req-row-actions"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <span className="req-action-slot" title={statusBlockedReason}>
                                    <ui.Button
                                      size="sm"
                                      disabled={busy || Boolean(statusBlockedReason) || row.parsed.kind === 'accepted'}
                                      onClick={() => handleAcceptRow(row)}
                                    >
                                      채택
                                    </ui.Button>
                                  </span>
                                  <span className="req-action-slot" title={editBlockedReason}>
                                    <ui.Button
                                      size="sm"
                                      disabled={busy || Boolean(editBlockedReason)}
                                      onClick={() => handleStartEdit(row)}
                                    >
                                      고치기
                                    </ui.Button>
                                  </span>
                                  <span className="req-action-slot" title={statusBlockedReason}>
                                    <ui.Button
                                      size="sm"
                                      disabled={busy || Boolean(statusBlockedReason)}
                                      onClick={() => {
                                        selectItem(row.key, { moveDoc: true });
                                        setEditing(null);
                                        setExcludingKey(showReasons ? null : row.key);
                                      }}
                                    >
                                      제외
                                    </ui.Button>
                                  </span>
                                </div>
                              </div>

                              {isEditing ? (
                                <div className="req-edit-box" onClick={(event) => event.stopPropagation()}>
                                  <textarea
                                    className="req-textarea"
                                    aria-label={`${row.id} 요구사항 문장`}
                                    aria-invalid={editing.error ? true : undefined}
                                    aria-describedby={editing.error ? editErrorId : undefined}
                                    value={editing.draft}
                                    disabled={busy}
                                    autoFocus
                                    onChange={(event) => setEditing((prev) => prev ? { ...prev, draft: event.target.value, error: null } : null)}
                                    onKeyDown={(event) => {
                                      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                                        event.preventDefault();
                                        handleSubmitEdit();
                                      } else if (event.key === 'Escape') {
                                        event.preventDefault();
                                        setEditing(null);
                                      }
                                    }}
                                  />
                                  <ui.FieldError id={editErrorId}>{editing.error}</ui.FieldError>
                                  <div className="req-edit-actions">
                                    <ui.Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(null)}>
                                      취소
                                    </ui.Button>
                                    <ui.Button size="sm" disabled={busy} onClick={handleSubmitEdit}>
                                      {editing.mode === 'accept' ? '저장 후 채택' : '저장'}
                                    </ui.Button>
                                  </div>
                                </div>
                              ) : hasReqText ? (
                                <p className="req-text">{row.requirement}</p>
                              ) : (
                                <p className="req-quote req-quote-only">{row.quote}</p>
                              )}

                              {!isEditing && selected && hasReqText && row.quote && row.quote.trim() !== row.requirement.trim() ? (
                                <p className="req-quote">{row.quote}</p>
                              ) : null}

                              {row.unmatched ? (
                                <p className="req-row-issue req-row-warn">
                                  원문 후보와 일치하지 않아 원문 위치를 강조할 수 없습니다.
                                </p>
                              ) : null}

                              {row.violations.map((violation, index) => (
                                <p key={index} className="req-row-issue">{violation.message}</p>
                              ))}

                              {showReasons ? (
                                <div
                                  className="req-reason-bar"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <span className="req-reason-label">제외 사유</span>
                                  {REASONS.map((reason) => (
                                    <ui.Button
                                      key={reason.id}
                                      size="sm"
                                      disabled={busy}
                                      onClick={() => handleExcludeRow(row, reason.id)}
                                    >
                                      {proposedReason === reason.label ? `${reason.label} (제안)` : reason.label}
                                    </ui.Button>
                                  ))}
                                  <ui.Button size="sm" variant="ghost" disabled={busy} onClick={() => setExcludingKey(null)}>
                                    취소
                                  </ui.Button>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ))}

                    {showMissing ? (
                      <div className="req-group">
                        <div className="req-group-head">
                          <h3 className="req-group-title">제안 없는 후보</h3>
                          <span className="req-group-count">{data.missing.length}후보</span>
                        </div>
                        {data.missing.map((candidate, index) => {
                          const itemKey = `missing:${index}`;
                          const selected = itemKey === selectedKey;
                          return (
                            <div
                              key={itemKey}
                              role="option"
                              tabIndex={0}
                              aria-selected={selected}
                              className="req-row"
                              onClick={() => selectItem(itemKey, { moveDoc: true })}
                              onKeyDown={(event) => handleRowKeyDown(event, itemKey)}
                            >
                              <div className="req-row-head">
                                <div className="req-row-meta">
                                  <span className="req-id">{candidate.clause ? `${candidate.clause}절` : '조항 없음'}</span>
                                  <ui.Status variant="pill" tone="warning" label="제안 없음" />
                                  {candidate.location ? (
                                    <span className="req-conf req-conf-high">{LOCATION_LABELS[candidate.location]}</span>
                                  ) : null}
                                </div>
                              </div>
                              <p className="req-quote req-quote-only">{candidate.quote}</p>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </ui.ScreenLayout>
  );
}
