export const STATES = { ok: ["ok", "가능"], denied: ["warning", "권한 없음"], missing: ["warning", "없음"], login: ["warning", "로그인 필요"],
  failed: ["error", "실패"], skipped: ["neutral", "건너뜀"], running: ["progress", "확인 중"], waiting: ["neutral", "확인 전"] };
const cell = value => String(value ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ");

/** 응답 원문과 경로는 옮기지 않는다. 임시 자료는 이번 진단에서 만든 이름만 쓴다. */
export function report({ results, run, version, leftovers }) {
  const rows = results.filter(r => r.state !== "waiting" && r.state !== "running");
  const ok = rows.filter(r => r.state === "ok").length, skipped = rows.filter(r => r.state === "skipped").length;
  const blocked = rows.filter(r => r.state !== "ok" && r.state !== "skipped");
  const start = new Date(run.startedAt), two = n => String(n).padStart(2, "0");
  const when = `${start.getFullYear()}-${two(start.getMonth() + 1)}-${two(start.getDate())} ${two(start.getHours())}:${two(start.getMinutes())}`;
  const code = r => /^(?:-?\d+|(?:-?\d+, *)?[a-z_][\w.-]*)$/i.test(r.code ?? "") ? r.code : "";
  const left = leftovers.flatMap(([place, names]) => names.map(name =>
    `- ${place} · ${name.startsWith("/") ? "폴더" : "목록"} \`${name.split("/").at(-1)}\``));
  const counts = Object.entries(Object.groupBy(rows, r => r.group)).map(([group, items]) => {
    const ok = items.filter(r => r.state === "ok").length, skipped = items.filter(r => r.state === "skipped").length;
    return `- ${group} · 가능 ${ok} · 안 됨 ${items.length - ok - skipped} · 건너뜀 ${skipped}`;
  });
  return [`# SharePoint 진단 · ${when} · 플러그인 ${version}`, "",
    `가능 ${ok} · 안 됨 ${blocked.length} · 건너뜀 ${skipped}`, "", "## 안 되는 기능", "",
    ...blocked.map(r => [`- ${r.group}`, r.title, STATES[r.state][1], r.http && `HTTP ${r.http}`, code(r)].filter(Boolean).join(" · ")),
    ...(!blocked.length ? ["없음"] : []), "", "## 전체 결과", "",
    "| 구분 | 항목 | 결과 | HTTP | 시간(ms) | 오류 코드 |", "| --- | --- | --- | --- | --- | --- |",
    ...rows.map(r => `| ${r.group} | ${cell(r.title)}${r.unlisted ? " *" : ""} | ${STATES[r.state][1]} | ${r.http ?? ""} | ${r.ms ?? ""} | ${code(r)} |`),
    "", "* 공식 문서에서 주소를 확인하지 못한 항목", "", "## 묶음별 개수", "", ...counts,
    ...(left.length ? ["", "## 정리를 확인하지 못한 임시 자료", "", ...left] : [])].join("\n");
}
