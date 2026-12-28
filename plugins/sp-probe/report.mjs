export const STATES = { ok: ["ok", "가능"], denied: ["warning", "권한 없음"], missing: ["warning", "없음"], login: ["warning", "로그인 필요"],
  failed: ["error", "실패"], skipped: ["neutral", "건너뜀"], running: ["progress", "확인 중"], waiting: ["neutral", "확인 전"] };
const cell = value => String(value ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ");

/** 이름, 파일명, 주소는 빼고 되는지와 응답 번호만 옮긴다. */
export function report(results) {
  const rows = results.filter(result => result.state !== "waiting");
  const counts = Object.entries(Object.groupBy(rows, r => r.group)).map(([group, items]) => {
    const ok = items.filter(r => r.state === "ok").length, skipped = items.filter(r => r.state === "skipped").length;
    return `- ${group} · 가능 ${ok} · 안 됨 ${items.length - ok - skipped} · 건너뜀 ${skipped}`;
  });
  return [...counts, "", "| 구분 | 항목 | 결과 | HTTP | 시간(ms) | 오류 코드 |", "| --- | --- | --- | --- | --- | --- |",
    ...rows.map(r => `| ${r.group} | ${cell(r.title)}${r.unlisted ? " *" : ""} | ${STATES[r.state][1]} | ${r.http ?? ""} | ${r.ms ?? ""} | ${cell(r.code)} |`),
    "", "* 공식 문서에서 주소를 확인하지 못한 항목"].join("\n");
}
