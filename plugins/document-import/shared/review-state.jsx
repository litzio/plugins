import { reviewReleaseNotice } from "./review-navigation.mjs";

export function useReview(React, invoke, id, generation, revision, enabled) {
  const [saved, setSaved] = React.useState(null);
  const [error, setError] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const saving = React.useRef(false);
  const key = enabled && id ? JSON.stringify([id, generation]) : null;
  const active = React.useRef(null);
  const loaded = saved?.ticket === active.current && active.current?.key === key;
  React.useEffect(() => {
    if (!key) return;
    const ticket = { key };
    active.current = ticket;
    setError("");
    setNotice("");
    invoke("review-progress", { id }).then(
      data => { if (active.current === ticket) setSaved({ ticket, data }); },
      () => { if (active.current === ticket) setError("검수 진행을 읽지 못했습니다."); },
    );
    return () => { active.current = null; };
  }, [key]);

  async function save(pages, checks) {
    if (!loaded || saving.current) return false;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      const data = await invoke("review-progress", { id, update: { token: saved.data.token, revision, pages, checks } });
      if (active.current !== saved.ticket) return false;
      setSaved({ ticket: saved.ticket, data });
      if (data.conflict) {
        setError("검수 진행이나 문서가 바뀌었습니다. 최신 표시를 확인한 뒤 다시 시도해 주세요.");
        return false;
      }
      setNotice("");
      return true;
    } catch {
      if (active.current === saved.ticket) setError("검수 진행을 저장하지 못했습니다.");
      return false;
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  function afterEdit(change) {
    setNotice(reviewReleaseNotice(change?.removedPages));
    if (!change) return;
    if (change.error) setError(change.error);
    if (change.data && active.current) setSaved({ ticket: active.current, data: change.data });
  }
  return { data: loaded ? saved.data : null, pending, error, notice, save, afterEdit };
}
