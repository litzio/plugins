import { day, localDate } from "./list.mjs";
import { mergeComments } from "./comments.mjs";

export const COMMENT_TEXT = {
  ko: {
    title:"댓글", empty:"아직 댓글이 없습니다", anonymous:"작성자 미상", yesterday:"어제", today:"오늘",
    hint:"댓글을 달면 다른 사람에게 바로 보입니다.", send:"댓글 달기", sending:"보내는 중",
    loading:"댓글을 읽는 중", retry:"다시 읽기", more:"이전 댓글 더 보기",
    missingReplies:n => `답글 ${n}개는 SharePoint에서 볼 수 있습니다`,
    failed:"댓글을 읽지 못했습니다.", timeout:"댓글을 읽는 시간이 초과되었습니다.",
    unavailable:"댓글이 꺼져 있거나 이 항목에서 사용할 수 없습니다.",
    forbidden:"댓글을 읽을 권한이 없습니다.", cannotPost:"댓글을 달 권한이 없습니다.",
    auth:"SharePoint 로그인을 확인하세요.", rejected:"댓글을 보내지 못했습니다.",
    uncertain:"저장 여부를 알 수 없습니다. 다시 보내기 전에 댓글을 다시 읽고 확인하세요.",
    changed:"목록이 바뀌었습니다. 이슈를 다시 여세요.", invalid_page:"이전 댓글 주소를 확인할 수 없습니다.",
  },
  en: {
    title:"Comments", empty:"No comments yet", anonymous:"Unknown author", yesterday:"Yesterday", today:"Today",
    hint:"Others can see your comment as soon as you post it.", send:"Post comment", sending:"Posting",
    loading:"Loading comments", retry:"Reload comments", more:"Show older comments",
    missingReplies:n => `View ${n} more ${n === 1 ? "reply" : "replies"} in SharePoint`,
    failed:"Could not load comments.", timeout:"Loading comments timed out.",
    unavailable:"Comments are off or unavailable for this item.",
    forbidden:"You don't have permission to read comments.", cannotPost:"You don't have permission to post comments.",
    auth:"Check your SharePoint sign-in.", rejected:"Could not post your comment.",
    uncertain:"Your comment may have been saved. Reload comments and check before posting again.",
    changed:"The list changed. Reopen the issue.", invalid_page:"Could not verify the link to older comments.",
  },
};

function Entry({ React, row, t, today }) {
  const date = row.created == null ? null : new Date(row.created);
  const locale = t === COMMENT_TEXT.ko ? "ko" : "en";
  const age = date && day(today) - day(localDate(date));
  const full = date?.toLocaleString(locale);
  return <article className="spi-comment">
    <div className="spg-line">
      <strong>{row.author || t.anonymous}</strong>
      {date && <small><time title={full} dateTime={date.toISOString()}>
        {age === 0 || age === 1
          ? (age ? t.yesterday : t.today) + " " + date.toLocaleTimeString(locale, {hour:"2-digit",minute:"2-digit"})
          : full}
      </time></small>}
    </div>
    <div className="spg-fact">{row.text}</div>
    {row.replies?.map((reply,i) => <Entry key={i} React={React} row={reply} t={t} today={today}/>)}
    {row.missingReplies > 0 && <small>{t.missingReplies(row.missingReplies)}</small>}
  </article>;
}

// Mounted separately per list and item. An old response must never clear another item's draft.
export function Comments({ React, ui, invoke, endpoint, id, t, today, title, section, onCount, markDirty }) {
  const [rows, setRows] = React.useState(null);
  const [cursor, setCursor] = React.useState(null);
  const [draft, setDraft] = React.useState("");
  const [reading, setReading] = React.useState(true);
  const [sending, setSending] = React.useState(false);
  const [readError, setReadError] = React.useState("");
  const [sendError, setSendError] = React.useState("");
  const active = React.useRef(false);
  const posting = React.useRef(false);
  const reveal = React.useRef(false);
  const errorId = React.useId();

  async function read(next) {
    setReading(true);
    setReadError("");
    const result = await invoke("comments", { endpoint, id, ...(next && { cursor:next }) }).catch(() => null);
    if (!active.current) return;
    setReading(false);
    if (!result?.comments) {
      setReadError(result?.error || "failed");
      return;
    }
    const merged = mergeComments(next ? rows : [], result.comments);
    setRows(merged);
    setCursor(result.cursor);
    onCount(merged.length, result.cursor);
    if (!next) setSendError("");
  }

  React.useLayoutEffect(() => {
    active.current = true;
    read();
    return () => { active.current = false; };
  }, []);

  React.useLayoutEffect(() => {
    if (reveal.current) section.current?.scrollIntoView({block:"start"});
    reveal.current = false;
  }, [rows, sendError]);

  function change(value) {
    setDraft(value);
    markDirty(!!value, "comment");
    setSendError("");
  }

  async function send() {
    if (!draft.trim() || posting.current || reading) return;
    posting.current = true;
    setSending(true);
    setSendError("");
    const result = await invoke("add-comment", { endpoint, id, text:draft }).catch(() => null);
    if (!active.current) return;
    posting.current = false;
    setSending(false);
    reveal.current = true;
    if (!result?.comment) {
      setSendError(result?.error === "forbidden" ? "cannotPost" : result?.error || "uncertain");
      return;
    }
    const updated = [result.comment, ...rows];
    setRows(updated);
    onCount(updated.length, cursor, true);
    change("");
  }

  const uncertain = sendError === "uncertain";
  return <section className="spi-section spi-comments" ref={section} tabIndex={-1} aria-label={t.title}>
    <h4>{title}</h4>
    {rows && <div className="spi-compose">
      <ui.Textarea aria-label={t.title} rows={3} value={draft} placeholder={t.hint} disabled={sending}
        aria-describedby={sendError ? errorId : undefined} onChange={e => change(e.target.value)}
        onKeyDown={e => {
          if (e.ctrlKey && e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            send();
          }
        }}/>
      {sendError && <div role="alert" id={errorId} className="spi-error">
        {t[sendError] || t.rejected} {uncertain && readError && (t[readError] || t.failed)}
      </div>}
      <div className="spg-line">
        {uncertain && <ui.Button size="sm" variant="ghost" disabled={reading} onClick={() => read()}>{reading ? t.loading : t.retry}</ui.Button>}
        <small className="spg-push">Ctrl+Enter</small>
        <ui.Button size="sm" variant="default" onClick={send} disabled={reading || sending || !draft.trim()}>
          {sending ? t.sending : t.send}
        </ui.Button>
      </div>
    </div>}
    {rows?.length === 0 && !reading && !readError && !uncertain && <span className="spi-muted">{t.empty}</span>}
    {rows?.map((row,i) => <Entry key={i} React={React} row={row} t={t} today={today}/>)}
    {uncertain ? null : reading ? <ui.Status variant="plain" tone="progress" label={t.loading}/> :
      readError ? <div className="spg-line"><span role="alert" className="spi-error">{t[readError] || t.failed}</span>
        <ui.Button size="sm" variant="ghost" disabled={sending} onClick={() => read(readError === "invalid_page" ? null : cursor)}>{t.retry}</ui.Button>
      </div> : cursor && <ui.Button variant="ghost" disabled={sending} onClick={() => read(cursor)}>{t.more}</ui.Button>}
  </section>;
}
