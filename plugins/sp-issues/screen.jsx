const TEXT = {
  ko: {
    description: "SharePoint 목록을 REST API로 읽어 이슈 현황을 보여 줍니다. 인증 값은 플러그인 설정의 비밀 값에 넣습니다.",
    refresh: "새로 고침", probe: "연결 진단", signin: "Microsoft 로그인", signout: "로그아웃",
    loading: "SharePoint에서 읽는 중", ready: "연결됨", failed: "읽기 실패", idle: "준비", auth: "인증 필요", signing: "로그인 중",
    total: "전체", open: "진행 중", closed: "완료", recent: "최근 7일 신규", stale: "14일 이상 미수정",
    groupBy: "묶음 기준", statusFilter: "상태", search: "검색", searchHint: "제목·담당자 등",
    all: "전체", onlyOpen: "진행 중만", onlyClosed: "완료만",
    byGroup: "묶음별 건수", weekly: "주별 신규 이슈", table: "이슈 목록", none: "(비어 있음)",
    detail: "이슈 상세", openInSp: "SharePoint에서 열기", close: "닫기",
    diag: "스파이크 진단", endpoint: "엔드포인트", authMode: "인증 방식", http: "마지막 HTTP", requests: "요청 수·페이지",
    timing: "서버 응답 합계 / 전체", fetched: "읽은 시각", fields: "필드", truncated: "최대 항목 수에 도달해 일부만 읽었습니다.",
    probeResult: "진단 결과", noData: "아직 읽은 이슈가 없습니다", noMatch: "조건에 맞는 이슈가 없습니다",
    cookieSteps: [
      "브라우저(Edge/Chrome)에서 SharePoint 목록 페이지를 엽니다.",
      "F12 → 네트워크 탭 → 페이지를 새로 고친 뒤 sharepoint.com 요청 하나를 고릅니다.",
      "요청 헤더의 Cookie 값 전체(FedAuth=…; rtFa=… 포함)를 복사합니다. FedAuth는 HttpOnly라 document.cookie로는 보이지 않습니다.",
      "리치오 설정 → 플러그인 → SharePoint 이슈 → ‘SharePoint 쿠키’ 비밀 값에 붙여 넣고 새로 고침을 누릅니다.",
    ],
    tokenSteps: ["플러그인 설정의 ‘Bearer 토큰’ 비밀 값에 SharePoint 리소스용 액세스 토큰을 넣고 새로 고침을 누릅니다."],
    oauthSteps: ["플러그인 설정에 Entra 앱 클라이언트 ID와 테넌트를 입력합니다.", "헤더의 Microsoft 로그인을 누르고 브라우저에서 로그인합니다."],
    modes: { browser: "Windows 계정 자동 로그인", cookie: "브라우저 쿠키", token: "Bearer 토큰", oauth: "Entra 앱 로그인" },
    browserSignin: "SharePoint 로그인", browserWaiting: "Edge 창에서 회사 계정으로 로그인하세요. 로그인이 끝나면 창이 자동으로 닫힙니다.",
    signedOut: "로그아웃했습니다. 새로 고침을 누르면 다시 자동 로그인합니다.", signedInAt: at => `로그인 ${at}`,
    browserSteps: [
      "‘SharePoint 로그인’을 누르면 Edge 창이 열립니다.",
      "조직 계정으로 로그인합니다.",
      "로그인이 끝나면 창이 저절로 닫히고 이슈를 불러옵니다.",
    ],
    missing: { cookie: "SharePoint 쿠키 비밀 값이 없습니다.", token: "Bearer 토큰 비밀 값이 없습니다.", oauth: "Entra 앱 로그인이 필요합니다." },
    edit: "수정", save: "저장", cancel: "취소", saving: "저장 중", saveFailed: "저장하지 못했습니다.",
    emptyChoice: "(선택 안 함)", nobody: "(없음)", clear: "비우기", personHint: "이름 또는 이메일", searching: "찾는 중…", noPeople: "찾은 사람이 없습니다.",
    richTextNote: "서식 있는 글은 저장 시 일반 텍스트로 바뀝니다.", noEtag: "이 이슈는 버전 정보가 없어 수정할 수 없습니다. 새로 고침하세요.",
    changedCount: n => `${n}개 항목 변경됨`, required: f => `'${f}'은(는) 비울 수 없습니다.`, notNumber: f => `'${f}'에는 숫자를 넣으세요.`,
    discardTitle: "수정 내용을 버릴까요?", discardMessage: "저장하지 않은 변경 내용이 사라집니다.", discard: "버리기",
    first: "SharePoint 목록 주소를 붙여 넣으세요. 사이트 주소를 넣으면 그 안에서 목록을 고를 수 있습니다.",
    needSite: "전체 검색을 하려면 어느 조직에서 찾을지 알아야 합니다. 먼저 목록이나 사이트 주소를 추가하세요.",
    list: "목록", manage: "목록 관리", manageHint: "볼 목록을 등록하고 고릅니다.", registered: "등록된 목록", noRegistered: "아직 등록한 목록이 없습니다.",
    viewing: "보는 중", view: "보기", remove: "빼기", addByUrl: "주소로 추가", urlHint: "목록 주소(…/Lists/<목록>/AllItems.aspx) 또는 사이트 주소(…/sites/<사이트>)", add: "추가", added: "추가됨",
    discover: "접근 가능한 목록 찾기", discoverHint: "SharePoint 검색으로 내가 볼 수 있는 목록을 찾습니다. 검색에 없는 목록은 사이트 주소를 ‘주소로 추가’에 붙여 넣으면 그 사이트의 목록이 나옵니다.",
    find: "찾기", findAgain: "다시 찾기", searchAll: "전체 검색", foundCount: n => `${n}개 찾음`, filterHint: "이름·사이트로 거르기",
    secretState: (c, t) => `쿠키 ${c ? "입력됨" : "없음"} · 토큰 ${t ? "입력됨" : "없음"}`,
    count: n => `${n}건`,
  },
  en: {
    description: "Reads a SharePoint list through the REST API and shows issue status. Put credentials in the plugin secret settings.",
    refresh: "Refresh", probe: "Diagnose", signin: "Microsoft sign-in", signout: "Sign out",
    loading: "Reading SharePoint", ready: "Connected", failed: "Read failed", idle: "Ready", auth: "Sign-in needed", signing: "Signing in",
    total: "Total", open: "Open", closed: "Closed", recent: "New in 7 days", stale: "Untouched 14+ days",
    groupBy: "Group by", statusFilter: "Status", search: "Search", searchHint: "Title, assignee…",
    all: "All", onlyOpen: "Open only", onlyClosed: "Closed only",
    byGroup: "Count by group", weekly: "New issues per week", table: "Issues", none: "(empty)",
    detail: "Issue details", openInSp: "Open in SharePoint", close: "Close",
    diag: "Spike diagnostics", endpoint: "Endpoint", authMode: "Authentication", http: "Last HTTP", requests: "Requests · pages",
    timing: "Server total / overall", fetched: "Read at", fields: "Fields", truncated: "Reached the item limit; only part of the list was read.",
    probeResult: "Diagnosis", noData: "No issues read yet", noMatch: "No issues match",
    cookieSteps: [
      "Open the SharePoint list page in Edge or Chrome.",
      "F12 → Network → reload and pick a sharepoint.com request.",
      "Copy the whole Cookie request header (including FedAuth=…; rtFa=…). FedAuth is HttpOnly and not visible in document.cookie.",
      "Paste it into Litzio Settings → Plugins → SharePoint Issues → ‘SharePoint cookie’ secret, then refresh.",
    ],
    tokenSteps: ["Put a SharePoint access token into the ‘Bearer token’ secret and refresh."],
    oauthSteps: ["Enter the Entra app client ID and tenant in the plugin settings.", "Press Microsoft sign-in and sign in in the browser."],
    modes: { browser: "Windows account sign-in", cookie: "Browser cookie", token: "Bearer token", oauth: "Entra app sign-in" },
    browserSignin: "SharePoint sign-in", browserWaiting: "Sign in with your work account in the Edge window. It closes by itself when done.",
    signedOut: "Signed out. Refresh to sign in automatically again.", signedInAt: at => `Signed in ${at}`,
    browserSteps: [
      "Press ‘SharePoint sign-in’ to open an Edge window.",
      "Sign in with your work account as usual.",
      "The window closes by itself and the issues load.",
    ],
    missing: { cookie: "The SharePoint cookie secret is not set.", token: "The bearer token secret is not set.", oauth: "Entra app sign-in is required." },
    edit: "Edit", save: "Save", cancel: "Cancel", saving: "Saving", saveFailed: "Could not save.",
    emptyChoice: "(none)", nobody: "(nobody)", clear: "Clear", personHint: "Name or email", searching: "Searching…", noPeople: "No people found.",
    richTextNote: "Formatted text becomes plain text when saved.", noEtag: "This issue has no version information and cannot be edited. Refresh.",
    changedCount: n => `${n} changed`, required: f => `'${f}' cannot be empty.`, notNumber: f => `Enter a number for '${f}'.`,
    discardTitle: "Discard your changes?", discardMessage: "Unsaved changes will be lost.", discard: "Discard",
    first: "Paste a SharePoint list address, or enter a site address to choose a list from that site.",
    needSite: "Add a list or site address first so SharePoint knows which organization to search.",
    list: "List", manage: "Manage lists", manageHint: "Register and choose the lists to view.", registered: "Registered lists", noRegistered: "No lists registered yet.",
    viewing: "Viewing", view: "View", remove: "Remove", addByUrl: "Add by address", urlHint: "List address (…/Lists/<list>/AllItems.aspx) or site address (…/sites/<site>)", add: "Add", added: "Added",
    discover: "Find lists I can access", discoverHint: "Uses SharePoint search to find lists you can see. For lists not in search, paste the site address under ‘Add by address’ to see that site's lists.",
    find: "Find", findAgain: "Find again", searchAll: "Search all", foundCount: n => `${n} found`, filterHint: "Filter by name or site",
    secretState: (c, t) => `Cookie ${c ? "set" : "missing"} · token ${t ? "set" : "missing"}`,
    count: n => `${n}`,
  },
};

const CLOSED = /(close|done|resolved|complete|cancel|reject|duplicate|won't fix|by design|완료|종료|해결|닫힘|취소|반려|복제|정상 동작|수정 안 함)/i;
const STYLE = `
.spi-root { display:flex; flex-direction:column; gap:var(--space-3); min-width:0; }
.spi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:var(--space-4, 24px); }
.spi-panel { border:var(--border-width) solid var(--id-color-border-subtle); border-radius:var(--id-radius-md); padding:var(--space-3); background:var(--id-color-surface); min-width:0; }
.spi-split { display:grid; grid-template-columns:minmax(0,1fr); gap:var(--space-3); }
.spi-split.spi-has-detail { grid-template-columns:minmax(0,2fr) minmax(260px,1fr); }
.spi-detail { display:flex; flex-direction:column; gap:var(--space-2); align-self:start; position:sticky; top:0; }
.spi-detail-head { display:flex; justify-content:space-between; align-items:center; gap:var(--space-2); }
.spi-detail-head strong { overflow:hidden; text-overflow:ellipsis; }
.spi-fields { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:var(--space-1) var(--space-3); margin:0; font-size:var(--font-size-sm); }
.spi-fields dt { color:var(--id-color-text-muted); }
.spi-fields dd { margin:0; color:var(--id-color-text); overflow-wrap:anywhere; white-space:pre-wrap; }
.spi-steps { margin:var(--space-2) 0 0; padding-left:1.4em; text-align:left; list-style:decimal; }
.spi-steps li { margin:2px 0; }
.spi-muted { color:var(--id-color-text-muted); font-size:var(--font-size-sm); }
.spi-action { margin-top:var(--space-3); }
.spi-link { color:var(--id-color-accent); }
.spi-detail-tools { display:flex; gap:var(--space-1); flex-shrink:0; }
.spi-edit { display:flex; flex-direction:column; gap:var(--space-3); }
.spi-edit-field { display:flex; flex-direction:column; gap:var(--space-1); font-size:var(--font-size-sm); color:var(--id-color-text); }
.spi-person { display:flex; align-items:center; gap:var(--space-2); min-height:28px; }
.spi-person-search { display:flex; gap:var(--space-2); align-items:center; }
.spi-person-search > :first-child { flex:1; min-width:0; }
.spi-people { display:flex; flex-direction:column; align-items:flex-start; border:var(--border-width) solid var(--id-color-border-subtle); border-radius:var(--id-radius-md); padding:var(--space-1); }
.spi-edit-actions { display:flex; align-items:center; gap:var(--space-2); flex-wrap:wrap; }
.spi-root .spi-first { max-width:48rem; }
.spi-manager { display:flex; flex-direction:column; gap:var(--space-4, 24px); }
.spi-rows { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; }
.spi-row { display:flex; align-items:center; gap:var(--space-2); padding:var(--space-2) 0; border-bottom:var(--border-width) solid var(--id-color-border-subtle); }
.spi-row:last-child { border-bottom:none; }
.spi-row-text { flex:1; min-width:0; display:flex; flex-direction:column; }
.spi-row-text > * { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.spi-found { max-height:320px; overflow:auto; margin-top:var(--space-2); }
.spi-inline { display:flex; align-items:center; gap:var(--space-2); flex-wrap:wrap; }
.spi-inline > input, .spi-inline > div:first-child { flex:1; min-width:200px; }
.spi-error { color:var(--id-color-danger); font-size:var(--font-size-sm); }
@media (max-width: 820px) { .spi-split.spi-has-detail { grid-template-columns:minmax(0,1fr); } .spi-detail { position:static; } }
.spg-legend i {width:var(--space-2);height:var(--space-2);border-radius:50%;margin-right:var(--space-1)}
.spg-legend { display:inline-flex; align-items:center; }
.spg-chart { display:flex; gap:6px; margin-top:14px; }
.spg-axis { display:flex; flex-direction:column; justify-content:space-between; padding:16px 0 20px; color:var(--id-color-text-muted); font-size:var(--font-size-xs); }
.spg-bars { display:flex; flex:1; overflow-x:auto; gap:6px; background:repeating-linear-gradient(to bottom,var(--id-color-border-subtle) 0 1px,transparent 1px 32px); background-position:0 16px; }
.spg-col { flex:1; min-width:28px; text-align:center; display:flex; flex-direction:column; }
.spg-total { height:16px; line-height:16px; font-size:var(--font-size-xs); color:var(--id-color-text-muted); }
.spg-col small { display:block; height:20px; line-height:20px; font-size:var(--font-size-xs); white-space:nowrap; }
.spg-col small.spg-now { color:var(--id-color-text); font-weight:600; }
.spg-stack { height:140px; display:flex; align-items:center; justify-content:flex-start; flex-direction:column-reverse; }
.spg-stack button { width:100%; max-width:56px; padding:0; min-width:0; min-height:3px; border:0; border-radius:1px; cursor:pointer; }
.spg-stack button:hover, .spg-stack button:focus-visible { outline:2px solid var(--id-color-text); outline-offset:-1px; }

.spg-pop-search { display:flex; flex-direction:column; gap:4px; font-size:var(--font-size-sm); }
.spg-pop-list { display:grid; gap:8px; max-height:40vh; max-width:min(390px,70vw); overflow:auto; }
.spg-fact { white-space:pre-wrap; overflow-wrap:anywhere; }

.spi-fill,.spg-root,.spg-main,.spg-scroll { flex:1; min-height:0; min-width:0; }
.spi-fill {container-type:inline-size}
.spg-root { display:flex; gap:var(--space-4); font-size:var(--font-size-sm); font-variant-numeric:tabular-nums; }
.spg-main { display:flex; flex-direction:column; container-type:inline-size; gap:var(--space-2); overflow:auto; }
.spg-root small { font-size:var(--font-size-xs); color:var(--id-color-text-muted); }
.spg-line,.spg-rate,.spg-date,.spg-owner,.spg-badge,.spg-thead small { display:flex; align-items:center; gap:var(--space-2); }
.spg-line { flex-wrap:wrap; }
.spg-push { margin-left:auto; }
.spg-clip,.spg-wrap { display:block; min-width:0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.spg-wrap { white-space:normal; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow-wrap:anywhere; }
.spg-views button[aria-pressed=true],.spg-active,.spg-tags button { background:var(--id-color-surface-selected); color:var(--id-color-accent); }
.spg-views button[aria-pressed=true] { font-weight:650; }
.spg-rate,.spg-date { color:var(--id-color-text-muted); }
.spg-date { margin-left:var(--space-2); border-left:var(--border-width) solid var(--id-color-border); padding-left:var(--space-4); }
.spg-rate i,.spg-rate em { display:block; border-radius:var(--id-radius-sm); height:var(--space-2); }
.spg-rate i { width:7rem; background:var(--id-color-surface-muted); }
.spg-rate em { background:var(--id-color-success); }
.spg-tabs { border-bottom:var(--border-width) solid var(--id-color-border); }
.spg-tabs button { position:relative; height:calc(var(--size-control) + var(--space-2)); color:var(--id-color-text-muted); border-radius:0; }
.spg-tabs b { font-size:var(--font-size-xs); min-width:1.25rem; padding:0 var(--space-1); border-radius:var(--id-radius-sm); background:var(--id-color-surface-muted); }
.spg-tabs button:nth-child(2) {color:var(--id-color-danger)}
.spg-tabs button:nth-child(2) b {background:var(--id-color-surface-danger)}
.spg-tabs button[aria-pressed=true] { color:var(--id-color-accent); font-weight:650; box-shadow:inset 0 -0.15rem var(--id-color-accent); }
.spg-tabs button[aria-pressed=true] b {background:var(--id-color-surface-selected)}
.spg-tools,.spg-dhead,.spg-dhead .spg-line { gap:var(--space-1); }
.spg-tools { padding-block:var(--space-1); }
.spg-search { position:relative; width:clamp(13rem,22cqw,21rem); margin-right:var(--space-1); }
.spg-search svg { position:absolute; left:var(--space-2); top:50%; transform:translateY(-50%); color:var(--id-color-text-muted); }
.spg-search input {padding-left:var(--size-control-compact); width:100%}
.spg-tags:empty {display:none}
.spg-tags {max-height:5rem; overflow:auto}
.spg-tags button {max-width:20rem}
.spg-period,.spi-more { display:grid; gap:var(--space-2); }
.spi-more { gap:var(--space-1); min-width:11rem; }
.spi-more button,.spg-related button { justify-content:flex-start; }
.spg-period input { background:var(--id-color-surface); color:var(--id-color-text); padding:var(--space-1); border:var(--border-width) solid var(--id-color-border-control); border-radius:var(--id-radius-md); }
.spg-pop-list { overflow-wrap:anywhere; }
.spg-scroll { overflow:auto; scroll-padding-top:3rem; min-height:10rem; scrollbar-width:thin; }
.spg-ledger,.spg-dates-table { width:100%; table-layout:fixed; border-spacing:0; border-collapse:separate; text-align:left; }
.spg-ledger td,.spg-ledger th,.spg-dates-table td,.spg-dates-table th { padding:var(--space-2); border-bottom:var(--border-width) solid var(--id-color-border-subtle); }
.spg-ledger th,.spg-thead,.spg-dates-table thead { background:var(--id-color-surface-subtle); color:var(--id-color-text-muted); font-weight:570; }
.spg-ledger th,.spg-thead { position:sticky; top:0; z-index:1; border-block:var(--border-width) solid var(--id-color-border); }
.spg-ledger th:first-child {width:6.8rem}
.spg-ledger th:nth-child(2) {width:4.2rem}
.spg-ledger th:nth-child(3) {width:18%}
.spg-ledger th:nth-child(4) {width:7.4rem}
.spg-ledger th:nth-child(5) {width:14%}
.spg-ledger th:nth-child(6) {width:12%}
.spg-ledger th:nth-child(7),.spg-ledger th:nth-child(8) {width:9rem}
.spg-ledger td {height:calc(var(--size-control) + var(--space-4)); padding-block:var(--space-1)}
.spg-ledger td:nth-child(9),.spg-ledger td:nth-child(6) {color:var(--id-color-text-muted)}
.spg-ledger strong {font-weight:610}
.spg-subkpi {display:none}
.spg-dates {white-space:nowrap}
.spg-ledger tbody tr,.spg-time {cursor:pointer}
.spg-ledger tbody tr:hover,.spg-time:hover {background:var(--id-color-surface-hover)}
.spg-root [data-selected=true] {background:var(--id-color-surface-selected); box-shadow:inset .2rem 0 var(--id-color-accent)}
.spg-root [data-selected]:focus-visible { outline:2px solid var(--id-color-accent); outline-offset:-2px; }
.spg-owner { min-width:0; max-width:100%; }
.spg-avatar,.spg-badge { background:color-mix(in srgb,var(--tone) 11%,var(--id-color-surface)); color:var(--tone); font-weight:600; }
.spg-avatar {display:grid;place-items:center;flex:none;width:1.6rem;height:1.6rem;border-radius:50%;font-size:var(--font-size-xs)}
.spg-badge {padding:0 var(--space-2); min-height:1.6rem; gap:var(--space-1); width:max-content; font-size:var(--font-size-xs); border-radius:var(--id-radius-sm); }
.spg-footer {color:var(--id-color-text-muted);padding-bottom:var(--space-2);gap:var(--space-4)}
.spg-detail { width:clamp(21rem,31%,27rem);min-width:0;display:flex;flex-direction:column;gap:var(--space-3);overflow:auto;outline:none;border-left:var(--border-width) solid var(--id-color-border);padding:0 var(--space-1) var(--space-4) var(--space-4); overflow-wrap:anywhere; }
.spg-detail>* {flex:none}
.spg-dhead {position:sticky;top:0;z-index:2;background:var(--id-color-surface);padding-bottom:var(--space-2);border-bottom:var(--border-width) solid var(--id-color-border-subtle)}
.spg-dhead strong {font-size:var(--font-size-md)}
.spg-dhead button {padding-inline:var(--space-1)}
.spg-title {font-size:var(--font-size-lg);font-weight:680;line-height:1.4}
.spg-dates-table {border:var(--border-width) solid var(--id-color-border-subtle);border-radius:var(--id-radius-md)}
.spg-dates-table th {font-weight:550;color:var(--id-color-text-muted)}
.spg-dates-table th:first-child {width:21%}
.spg-dates-table tr:last-child td,.spg-dates-table tbody tr:last-child th { border-bottom:0; }
.spg-related,.spg-detail dl {border-top:var(--border-width) solid var(--id-color-border-subtle);padding-top:var(--space-3)}
.spg-related button {width:100%;margin-top:var(--space-1)}
.spg-related small {flex-shrink:0;max-width:26%}
.spg-detail .spi-edit-actions {position:sticky;bottom:0;background:var(--id-color-surface);padding-block:var(--space-2);border-top:var(--border-width) solid var(--id-color-border)}
.spg-detail {scroll-padding-block:3rem 4rem}
.spg-detail .spi-edit {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--space-2) var(--space-3)}
.spg-detail .spi-edit>* {grid-column:1/-1;min-width:0}
.spg-detail .spi-edit-field:has(input[type=date]) {grid-column:auto}
.spg-detail .spi-edit-field input {width:100%;min-width:0}
.spg-detail .spi-edit-field textarea {min-height:4rem;height:5rem}
.spg-detail .spi-edit-actions {z-index:1}
.spg-detail .spi-edit-actions [role=alert] {flex-basis:100%;overflow-wrap:anywhere}
.spg-timeline {--fixed:clamp(29rem,36cqw,37rem)}
.spg-thead,.spg-time {display:grid;grid-template-columns:var(--fixed) minmax(0,1fr);border-bottom:var(--border-width) solid var(--id-color-border-subtle)}
.spg-thead {min-height:2.5rem}
.spg-thead .spg-line {padding-right:var(--space-2)}
.spg-thead small { gap:var(--space-1); }
.spg-thead i,.spg-track i {height:var(--space-2);border-radius:var(--id-radius-sm)}
.spg-thead i {width:1.25rem}
.spg-ruler {display:flex;container-type:inline-size}
.spg-ruler b {font-weight:550}
.spg-ruler small {display:none}
@container (max-width:32rem) {
 .spg-ruler b {display:none}
 .spg-ruler small {display:grid;color:inherit;text-align:center;line-height:1.3}
 .spg-ruler small em {font-style:normal;color:var(--id-color-text-muted);font-size:var(--font-size-xs)}
}
.spg-ruler span {flex:1;min-width:0;display:grid;place-items:center;font-size:var(--font-size-xs);border-left:var(--border-width) solid var(--id-color-border)}
.spg-timeline .spg-group {display:flex;width:100%;border-radius:0;justify-content:flex-start;background:var(--id-color-surface-subtle);height:2.25rem;border-bottom:var(--border-width) solid var(--id-color-border-subtle)}
.spg-group strong,.spg-group small {max-width:42%}
.spg-info {display:grid;align-items:center;grid-template-columns:1fr 6rem 7.6rem;gap:var(--space-2);padding:var(--space-2) var(--space-3) var(--space-2) var(--space-5);min-height:2.7rem}
.spg-info .spg-badge {justify-self:end}
.spg-track {position:relative;background-image:linear-gradient(to right,var(--id-color-border-subtle) var(--border-width),transparent var(--border-width),transparent 71.43%,color-mix(in srgb,var(--id-color-surface-muted) 45%,transparent) 71.43%);background-size:calc(100% / var(--weeks)) 100%}
.spg-track i {position:absolute}
.spg-plan {top:calc(50% - .65rem);background:var(--id-color-surface-pressed); border:var(--border-width) solid var(--id-color-border-control)}
.spg-actual {top:calc(50% + .15rem);background:var(--id-color-accent-blue)}
.spg-lag {top:calc(50% + .15rem);background:repeating-linear-gradient(-45deg,var(--tone,var(--id-color-danger)) 0 .18rem,var(--id-color-surface) .18rem .31rem);outline:var(--border-width) solid var(--tone,var(--id-color-danger));outline-offset:-1px}
.spg-track em {position:absolute;top:0;bottom:0;border-left:var(--border-width) solid var(--id-color-accent)}
@container (max-width:86rem) {
 .spg-ledger :is(td,th):nth-child(6) {display:none}
 .spg-subkpi {display:inline}
 .spg-ledger th:nth-child(5) {width:17%}
 .spg-ledger th:nth-child(4) {width:6.5rem}
 .spg-ledger th:nth-child(7),.spg-ledger th:nth-child(8) {width:8rem}
 .spg-ledger th {font-size:var(--font-size-xs)}
 .spg-tabs {gap:var(--space-1)}
}
@container (max-width:69rem) {
 .spg-ledger :is(td,th):nth-child(9) {display:none}
 .spg-ledger th:nth-child(3) {width:auto}
 .spg-ledger th:nth-child(5) {width:20%}
 .spg-tools button,.spg-tabs button {padding-inline:var(--space-1)}
 .spg-tabs button svg {display:none}
}
@container (max-width:60rem) {
 .spg-ledger :is(td,th):nth-child(8) {display:none}
 .spg-rate i {display:none}
 .spg-timeline {--fixed:24rem}
 .spg-info {grid-template-columns:1fr 4rem 7.4rem;padding-inline:var(--space-2)}
 .spg-info .spg-avatar,.spg-thead small i {display:none}
 .spg-thead small {gap:0}
 .spg-ruler span {white-space:nowrap}
}
@container (max-width:48rem) {
 .spg-ledger :is(td,th):nth-child(5),.spg-date {display:none}
 .spg-ledger th:nth-child(2) {width:3.7rem}
 .spg-timeline {--fixed:20rem}
 .spg-info {grid-template-columns:1fr 3rem 6rem}
 .spg-info .spg-badge svg {display:none}
 .spg-thead .spg-line {gap:var(--space-1)}
 .spg-thead .spg-line small {gap:var(--space-1)}
 .spg-thead .spg-line small i {display:inline-block;width:var(--space-2)}
 .spg-thead .spg-line button {padding-inline:var(--space-1)}
 .spg-tools {gap:0}
 .spg-search {width:11rem}
 .spg-ruler span {overflow:hidden}
}
@container (max-width:56rem) {
 .spg-root:has(.spg-detail) .spg-main {display:none}
 .spg-root .spg-detail {width:100%;border:none;padding-inline:0}
}
`;

function pick(fields, types, pattern, exclude = []) {
  const candidates = fields.filter(f => types.includes(f.type) && !exclude.includes(f.key));
  return candidates.find(f => pattern.test(f.title) || pattern.test(f.key)) || null;
}

function detect(fields) {
  const status = pick(fields, ["Choice", "Text", "Lookup"], /status|state|상태|진행/i)
    || fields.find(f => f.type === "Choice") || null;
  const assignee = pick(fields, ["User", "UserMulti", "Text"], /assign|owner|담당|처리자|책임/i)
    || fields.find(f => /^User/.test(f.type) && !["Author", "Editor"].includes(f.key)) || null;
  const priority = pick(fields, ["Choice", "Text", "Number"], /priority|severity|우선|중요|심각|등급/i, [status?.key]);
  const title = fields.find(f => f.key === "Title") || fields.find(f => f.type === "Text") || null;
  return { status, assignee, priority, title };
}

function dateText(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function weekStart(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

const pad = n => String(n).padStart(2, "0");

function draftValue(field, row) {
  const value = row[field.key];
  if (field.type === "User") return { id: row._users?.[field.key] ?? null, name: value ?? "", key: null };
  if (field.type === "Boolean") return Boolean(value);
  if (field.type === "DateTime") {
    if (!value) return "";
    const d = new Date(value);
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return field.dateOnly ? day : `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return value === null || value === undefined ? "" : String(value);
}

function sameDraft(field, a, b) {
  if (field.type === "User") return (a?.key ?? a?.id ?? null) === (b?.key ?? b?.id ?? null);
  return a === b;
}

function outgoing(field, value) {
  if (field.type === "User") return value.key ? value.key : value.id ?? null;
  if (field.type === "Boolean") return value;
  if (value === "") return null;
  if (field.type === "DateTime") return new Date(field.dateOnly ? `${value}T00:00:00` : value).toISOString();
  if (field.type === "Number" || field.type === "Currency") return Number(value);
  return value;
}


async function saveItem(invoke, row, values, alive, progress, t) {
  if (!row._etag) throw new Error(t.noEtag);
  let job = await invoke("update-item", { id: row._id, etag: row._etag, values });
  const id = job.id;
  while (alive.current && (job.state === "queued" || job.state === "running")) {
    await new Promise(resolve => setTimeout(resolve, 700));
    if (!alive.current) return null;
    job = await invoke("update-status", { id });
    if (job.message && alive.current && job.state === "running") progress(job.message);
  }
  if (job.state !== "succeeded") throw new Error(job.message || t.saveFailed);
  return job;
}

function IssueEditor({ React, ui, t, row, fields, invoke, onSaved, onCancel, onDirty, lock }) {
  const editable = fields.filter(f => f.editable);
  const initial = React.useMemo(() => Object.fromEntries(editable.map(f => [f.key, draftValue(f, row)])), [row]);
  const [draft, setDraft] = React.useState(initial);
  const [saving, setSaving] = React.useState("");
  const [error, setError] = React.useState("");
  const [search, setSearch] = React.useState({});
  const errorId = React.useId();
  const alive = React.useRef(true);
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const changed = editable.filter(f => !sameDraft(f, draft[f.key], initial[f.key]));
  React.useEffect(() => { onDirty(changed.length > 0); }, [changed.length]);
  const set = (key, value) => { setDraft(d => ({ ...d, [key]: value })); setError(""); };

  async function findPeople(field) {
    const query = (search[field.key]?.query || "").trim();
    if (query.length < 2) return;
    setSearch(s => ({ ...s, [field.key]: { ...s[field.key], busy: true, results: [] } }));
    try {
      const { people } = await invoke("search-people", { query });
      if (alive.current) setSearch(s => ({ ...s, [field.key]: { ...s[field.key], busy: false, results: people } }));
    } catch (err) {
      if (alive.current) { setSearch(s => ({ ...s, [field.key]: { ...s[field.key], busy: false } })); setError(err.message); }
    }
  }

  async function save() {
    for (const f of editable) {
      if (f.required && (draft[f.key] === "" || (f.type === "User" && !draft[f.key]?.key && !draft[f.key]?.id))) {
        setError(t.required(f.title)); return;
      }
      if ((f.type === "Number" || f.type === "Currency") && draft[f.key] !== "" && !Number.isFinite(Number(draft[f.key]))) {
        setError(t.notNumber(f.title)); return;
      }
    }
    const values = Object.fromEntries(changed.map(f => [f.key, outgoing(f, draft[f.key])]));
    lock(true);
    setSaving(t.saving);
    setError("");
    try {
      const job = await saveItem(invoke, row, values, alive, setSaving, t);
      if (alive.current && job) onSaved(job.result?.item || null, job.message);
    } catch (err) {
      if (alive.current) setError(err.message || t.saveFailed);
    } finally {
      if (alive.current) { setSaving(""); lock(false); }
    }
  }

  function control(f) {
    const value = draft[f.key];
    const id = `spi-edit-${f.key}`;
    const label = <span>{f.title}{f.required ? " *" : ""}</span>;
    if (f.type === "Choice" && f.choices?.length) {
      const options = [...(f.required ? [] : [{ value: "", label: t.emptyChoice }]),
        ...f.choices.map(c => ({ value: c, label: c })),
        ...(value && !f.choices.includes(value) ? [{ value, label: value }] : [])];
      return <ui.Select key={f.key} label={f.title + (f.required ? " *" : "")} value={value} onValueChange={v => set(f.key, v)}
        options={options} placeholder={t.emptyChoice} disabled={Boolean(saving)} />;
    }
    if (f.type === "Boolean") {
      return <ui.Checkbox key={f.key} label={f.title} checked={value} onCheckedChange={v => set(f.key, v)} disabled={Boolean(saving)} />;
    }
    if (f.type === "Note") {
      return <label key={f.key} className="spi-edit-field" htmlFor={id}>{label}
        <ui.Textarea id={id} rows={5} value={value} onChange={e => set(f.key, e.target.value)} disabled={Boolean(saving)} />
        {f.richText && <span className="spi-muted">{t.richTextNote}</span>}
      </label>;
    }
    if (f.type === "User") {
      const s = search[f.key] || {};
      return <div key={f.key} className="spi-edit-field">
        {label}
        <div className="spi-person">
          <span className={value?.name ? "" : "spi-muted"}>{value?.name || t.nobody}</span>
          {(value?.id || value?.key) && !f.required && <ui.Button size="sm" variant="ghost" disabled={Boolean(saving)}
            onClick={() => set(f.key, { id: null, key: null, name: "" })}>{t.clear}</ui.Button>}
        </div>
        <div className="spi-person-search">
          <ui.Input compact value={s.query || ""} placeholder={t.personHint} aria-label={`${f.title} ${t.search}`} disabled={Boolean(saving)}
            onChange={e => setSearch(x => ({ ...x, [f.key]: { ...x[f.key], query: e.target.value } }))}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); findPeople(f); } }} />
          <ui.Button variant="ghost" size="sm" onClick={() => findPeople(f)} disabled={Boolean(saving) || s.busy || (s.query || "").trim().length < 2}>{t.search}</ui.Button>
        </div>
        {s.busy && <span className="spi-muted">{t.searching}</span>}
        {s.results && !s.busy && (s.results.length
          ? <div className="spi-people" role="list">{s.results.map(p => <ui.Button key={p.key} size="sm" variant="ghost" role="listitem"
              onClick={() => { set(f.key, { id: null, key: p.key, name: p.name }); setSearch(x => ({ ...x, [f.key]: {} })); }}>
              {p.name}{p.department ? ` · ${p.department}` : ""}</ui.Button>)}</div>
          : <span className="spi-muted">{t.noPeople}</span>)}
      </div>;
    }
    const type = f.type === "DateTime" ? (f.dateOnly ? "date" : "datetime-local") : f.type === "Number" || f.type === "Currency" ? "number" : "text";
    return <label key={f.key} className="spi-edit-field" htmlFor={id}>{label}
      <ui.Input id={id} type={type} value={value} maxLength={f.type === "Text" ? 255 : undefined}
        onChange={e => set(f.key, e.target.value)} disabled={Boolean(saving)} />
    </label>;
  }

  return <div className="spi-edit">
    {editable.map(control)}
    <div className="spi-edit-actions">
      <ui.Button variant="default" onClick={save} disabled={!changed.length || Boolean(saving) || !row._etag}
        aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}>{t.save}</ui.Button>
      <ui.Button variant="ghost" onClick={onCancel} disabled={Boolean(saving)}>{t.cancel}</ui.Button>
      {saving && <ui.Status variant="plain" tone="progress" label={saving} />}
      {!saving && changed.length > 0 && <span className="spi-muted">{t.changedCount(changed.length)}</span>}
    </div>
    <ui.FieldError id={errorId}>{error || null}</ui.FieldError>
    {!row._etag && <span className="spi-muted">{t.noEtag}</span>}
  </div>;
}

// Action schedule status is based on planned and actual dates.

const ACTION_TEXT = {
  ko: {
    listView: "조치 목록", timeline: "일정 보기", action: "조치", detail: "조치 상세", missing: "미지정", untitled: "상세 미기재",
    group: "구분", kpi: "KPI", task: "과제", owner: "담당자", status: "상태", memo: "비고", delay: "지연", pending: "미완료", rate: "완료율",
    plan: "계획", actual: "실제", start: "시작", end: "종료", range: "시작 · 종료", dates: "계획 종료일",
    from: "계획 종료일 하한", to: "계획 종료일 상한", overdue: "기한 초과", late: "지연만", invalid: "시작일이 종료일보다 늦습니다.",
    reset: "전체 초기화", hint: "조치, 과제, 담당자 검색", clear: "선택 해제", sort: "정렬", prev: "이전", next: "다음",
    sorts: { late: "지연 우선", end: "종료일 빠른 순", desc: "종료일 늦은 순", owner: "담당자순", status: "상태순" },
    labels: { Delay_End: "마감 지남", Delay_Start: "시작 늦음", OnTrack_Start: "진행", OnTrack_Wait: "예정", OnTrack_Comp: "완료", Delay_Expect: "지연 예상", "No Plan": "계획 없음" },
    check: "데이터 확인", noWarnings: "확인할 항목이 없습니다.", noPlan: "계획 날짜 없음", noGroup: "구분 미지정", today: "오늘", week: "주", thisWeek: "이번 주", weekly: "종료 주차",
    more: "더 보기", none: "조건에 맞는 조치가 없습니다.", empty: "등록된 조치가 없습니다.", outside: "현재 조건 밖의 조치", days: "일", other: "같은 과제의 조치",
    modified: "수정 시각", editor: "수정자", begin: "시작 처리", finish: "완료 처리", undo: "되돌리기", previous: "이전 조치", following: "다음 조치",
    summary: (n, k) => "조치 " + n + "건 · 과제 " + k + "개", period: "일정", info: "목록 정보", periodHint: "계획 종료일과 지연 조건", fold: "과제 모두 접기 또는 펼치기",
  },
  en: {
    listView: "Actions", timeline: "Schedule", action: "Action", detail: "Action details", missing: "Unassigned", untitled: "Untitled",
    group: "Group", kpi: "KPI", task: "Task", owner: "Owner", status: "Status", memo: "Notes", delay: "Delayed", pending: "Open", rate: "Completion",
    plan: "Plan", actual: "Actual", start: "Start", end: "End", range: "start · end", dates: "Due date",
    from: "Due from", to: "Due through", overdue: "Past due", late: "Delayed only", invalid: "The start date is after the end date.",
    reset: "Reset all", hint: "Search actions", clear: "Clear selection", sort: "Sort", prev: "Previous", next: "Next",
    sorts: { late: "Delays first", end: "Due first", desc: "Due last", owner: "Owner", status: "Status" },
    labels: { Delay_End: "Past due", Delay_Start: "Late start", OnTrack_Start: "Active", OnTrack_Wait: "Planned", OnTrack_Comp: "Done", Delay_Expect: "At risk", "No Plan": "No plan" },
    check: "Check data", noWarnings: "No issues found.", noPlan: "Missing dates", noGroup: "Missing group", today: "Today", week: "w", thisWeek: "This week", weekly: "Due week",
    more: "More", none: "No actions match.", empty: "No actions yet.", outside: "Outside current filters", days: "d", other: "Other actions in this task",
    modified: "Modified", editor: "Modified by", begin: "Start", finish: "Complete", undo: "Undo", previous: "Previous action", following: "Next action",
    summary: (n, k) => "Actions " + n + " · Tasks " + k, period: "Schedule", info: "List information", periodHint: "Due date and delay filters", fold: "Collapse or expand tasks",
  },
};
const ACTION_COLORS = { OnTrack_Comp: "success", OnTrack_Start: "accent-blue", Delay_Start: "warning", Delay_End: "danger",
  OnTrack_Wait: "text-muted", Delay_Expect: "accent", "No Plan": "text-muted" };
const actionColor = s => "var(--id-color-" + ACTION_COLORS[s] + ")";
const ACTION_KEYS = ["group", "kpi", "task", "owner", "status"];
const ACTION_INITIAL = { group: [], kpi: [], task: [], owner: [], status: [], from: "", to: "", query: "", late: false, overdue: false, pending: false, segment: null };
const actionWeekText = (w, g) => w === null ? g.missing : w === 0 ? g.thisWeek : (w > 0 ? "+" : "") + w + g.week;
const actionLate = r => r.status === "Delay_Start" || r.status === "Delay_End";
const actionDay = d => d ? Date.parse(d) / 86400000 : null;
const actionShort = d => d ? d.slice(5).replace("-", ".") : "—";
const actionGroup = r => JSON.stringify([r.group, r.kpi, r.task]);

const actionToggle = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
const actionIncludes = (f, k, r) => !f[k].length || f[k].includes(r[k]);

function actionRoles(fields) {
  const by = (re, types, not) => fields.find(f => (!types || types.includes(f.type)) &&
    (re.test(f.title) || re.test(f.key)) && !(not && (not.test(f.title) || not.test(f.key))));
  const planStart = by(/^시작일$|계획 ?시작|plan ?start|start ?date/i, ["DateTime"], /실제|actual/i);
  const planEnd = by(/종료 ?예정일|계획 ?종료|plan ?end|due ?date|마감일/i, ["DateTime"], /실제|actual/i);
  const actualStart = by(/실제 ?시작|actual ?start/i, ["DateTime"]);
  const actualEnd = by(/실제 ?종료|actual ?end/i, ["DateTime"]);
  if (!planStart || !planEnd || !actualStart || !actualEnd) return null;
  return {
    planStart, planEnd, actualStart, actualEnd,
    group: by(/^구분$|^group$/i, ["Choice", "Text"]),
    kpi: by(/kpi/i, ["Text", "Choice"]),
    task: by(/^과제$|^tasks?$/i, ["Text", "Choice", "Lookup"]),
    owner: by(/^담당자$|^owner$/i, ["Text", "User"]) || by(/assign|할당|담당/i, ["User"]),
    note: by(/비고|misc|설명|description/i, ["Note"]),
    rowId: by(/row ?id/i, ["Text"]),
  };
}

function localDate(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function actionWeek(end, today) {
  if (!end) return null;
  const sunday = s => { const [y, m, d] = s.split("-").map(Number); const x = new Date(y, m - 1, d); x.setDate(x.getDate() - x.getDay()); return x.getTime(); };
  return Math.round((sunday(end) - sunday(today)) / 604800000);
}

function actionStatus(r, today) {
  if (r.actualEnd) return "OnTrack_Comp";
  if (!r.start || !r.end) return "No Plan";
  if (r.end > "2028-12-31") return "Delay_Expect";
  if (!r.actualStart) return r.start < today ? "Delay_Start" : "OnTrack_Wait";
  return r.end < today ? "Delay_End" : "OnTrack_Start";
}

function actionChoices(rows, f, k) {
  return [...new Set(rows.filter(r => (k === "group" || actionIncludes(f, "group", r)) && (k !== "task" || actionIncludes(f, "kpi", r))).map(r => r[k]))]
    .sort((a, b) => String(a).localeCompare(String(b), "ko"));
}

function ActionFilter({ React, ui, title, values, selected, change, display, t, g }) {
  const [anchor, setAnchor] = React.useState(null);
  const [q, setQ] = React.useState("");
  return <>
    <ui.Button variant="ghost" size="sm" aria-expanded={!!anchor} className={selected.length ? "spg-active" : ""} onClick={e => { setQ(""); setAnchor(e.currentTarget); }}>{title}{selected.length ? ` · ${selected.length}` : ""} ▾</ui.Button>
    <ui.Popover label={title} anchor={anchor} open={!!anchor} onOpenChange={open => { if (!open) setAnchor(null); }}>
      <label className="spg-pop-search">{title} · {t.search} <ui.Input compact value={q} onChange={e => setQ(e.target.value)} /></label>
      <ui.Button variant="ghost" size="sm" onClick={() => change([])}>{g.clear}</ui.Button>
      <div className="spg-pop-list">
        {values.filter(v => display(v).toLowerCase().includes(q.toLowerCase())).map(v =>
          <ui.Checkbox key={v} label={display(v)} checked={selected.includes(v)} onCheckedChange={() => change(actionToggle(selected, v))} />)}
      </div>
    </ui.Popover>
  </>;
}

function ActionChart({ ui, t, g, bars, segment, change }) {
  const totals = bars.map(([, c]) => [...c.values()].reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  const statuses = [...new Set(bars.flatMap(([, counts]) => [...counts.keys()]))];
  return <section>
    <div className="spg-line"><strong>{g.weekly}</strong>
      {statuses.map(s => <span key={s} className="spg-legend"><i style={{ background: actionColor(s) }} />{g.labels[s]}</span>)}
    </div>
    {!bars.length ? <ui.InPlaceStatus>{g.none}</ui.InPlaceStatus> :
      <div className="spg-chart">
        <div className="spg-axis"><span>{max}</span><span>0</span></div>
        <div className="spg-bars">
          {bars.map(([week, counts], i) => <div className="spg-col" key={String(week)}>
            <span className="spg-total">{totals[i]}</span>
            <div className="spg-stack">
              {statuses.filter(s => counts.has(s)).map(s => {
                const active = segment?.week === week && (segment.status === s || segment.status === null);
                const title = `${actionWeekText(week, g)} · ${g.labels[s]} ${t.count(counts.get(s))}`;
                return <ui.Button variant="ghost" key={s} title={title} aria-label={title} aria-pressed={active}
                  onClick={() => change(active ? null : { week, status: s })}
                  style={{ height: `${counts.get(s) / max * 100}%`, background: actionColor(s), opacity: segment && !active ? 0.32 : 1 }} />;
              })}
            </div>
            <small className={week === 0 ? "spg-now" : ""}>{actionWeekText(week, g)}</small>
          </div>)}
        </div>
      </div>}
  </section>;
}


function Glyph({ name }) {
  const paths = {
    list: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
    timeline: "M3 4h10v2H3zM8 11h10v2H8zM13 18h8v2h-8z",
    close: "M6 6l12 12M6 18L18 6", left: "M15 6l-6 6 6 6", right: "M9 6l6 6-6 6", down: "M6 9l6 6 6-6",
    refresh: "M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-14-3M4 14a8 8 0 0 0 14 3",
    more: "M5 12a1 1 0 1 0 .01 0M12 12a1 1 0 1 0 .01 0M19 12a1 1 0 1 0 .01 0",
    search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5",
    cal: "M3 6h18v15H3ZM3 10h18M7 3v4M17 3v4M8 15l3 3 5-5",
    Delay_End: "M12 7v6m0 3v.2", Delay_Start: "M12 7v5l3 2", OnTrack_Comp: "M8 12l3 3 5-6",
    OnTrack_Start: "M12 7a5 5 0 0 1 0 10Z",
  };
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ACTION_COLORS[name] && <circle cx="12" cy="12" r="9" />}{paths[name] && <path d={paths[name]} />}
  </svg>;
}

function Owner({ r, g }) {
  const tones = ["accent", "warning", "accent-blue", "success", "danger"];
  return <span className="spg-owner" title={r.owner}>{r.owner !== g.missing &&
    <span aria-hidden="true" className="spg-avatar" style={{ "--tone": "var(--id-color-" + tones[r.owner.charCodeAt(0) % tones.length] + ")" }}>{Array.from(r.owner)[0]}</span>}
    <span className="spg-clip">{r.owner}</span></span>;
}

function Badge({ r, g, days }) {
  return <span className="spg-badge" style={{ "--tone": actionColor(r.status) }}>
    <Glyph name={r.status} />{g.labels[r.status]}{days && r.delay > 0 && <b>{r.delay}{g.days}</b>}
  </span>;
}

function Dates({ start, end }) {
  return start || end ? <span className="spg-dates" title={`${start || "—"} ~ ${end || "—"}`}>
    {actionShort(start)} <span className="spi-muted">~</span> {end && actionShort(end)}</span> : <span className="spi-muted">—</span>;
}

function Ledger({ g, chunk, rowProps }) {
  return <table className="spg-ledger">
    <thead><tr>{[g.status,g===ACTION_TEXT.en ? "Delay" : g.delay,g.action,g.owner,g.task,g.kpi,g.plan+" "+g.range,g.actual+" "+g.range,g.memo].map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{chunk.map(r => <tr key={r.key} {...rowProps(r)}>
      <td><Badge r={r} g={g}/></td><td style={{ color:actionColor(r.status) }}>{r.delay ? <b>{r.delay}{g.days}</b> : "—"}</td>
      <td><strong className="spg-wrap" title={r.action}>{r.action}</strong></td><td><Owner r={r} g={g}/></td>
      <td><span className="spg-clip" title={r.task}>{r.task}</span><small className="spg-clip" title={r.group + " · " + r.kpi}>{r.group}<span className="spg-subkpi"> · {r.kpi}</span></small></td>
      <td><span className="spg-wrap" title={r.kpi}>{r.kpi}</span></td>
      <td><Dates start={r.start} end={r.end}/></td><td><Dates start={r.actualStart} end={r.actualEnd}/></td>
      <td><span className="spg-wrap" title={r.note}>{r.note || "—"}</span></td>
    </tr>)}</tbody>
  </table>;
}

function Timeline({ React, ui, g, chunk, rowProps, today, weeks, shift, folded, setFolded }) {
  const now = actionDay(today);
  const monday = now - (new Date(today).getUTCDay() + 6) % 7;
  const first = monday + (shift - Math.round(weeks * .6)) * 7;
  const span = weeks * 7;
  const pct = d => (d - first) / span * 100 + "%";
  const groups = new Map();
  for (const r of chunk) {
    const id = actionGroup(r);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  function bar(a, b, cls, title) {
    if (a == null || b == null || b < first || a >= first + span || b < a) return null;
    return <i className={cls} title={title} style={{ left: pct(Math.max(a,first)), right: Math.max(0,(first+span-b-1)/span*100)+"%" }}/>;
  }
  return <div className="spg-timeline" style={{ "--weeks": weeks }}>
    <div className="spg-thead">
      <div className="spg-line">
        <ui.Button size="sm" title={g.fold} variant="ghost" onClick={() => setFolded(folded.length ? [] : [...groups.keys()])}><Glyph name={folded.length ? "right" : "down"}/>{g.task} · {g.action}</ui.Button>
        <small className="spg-push"><i className="spg-plan"/>{g.plan}</small><small><i className="spg-actual"/>{g.actual}</small><small><i className="spg-lag"/>{g.delay}</small>
      </div>
      <div className="spg-ruler">{Array.from({length: weeks}, (_, i) => {
        const d = first + i*7;
        const iso = new Date(d*86400000).toISOString().slice(0,10);
        const month = new Date(d*86400000).toLocaleDateString(g===ACTION_TEXT.en ? "en" : "ko",{month:"short",timeZone:"UTC"});
        return <span key={i} title={iso} className={now >= d && now < d+7 ? "spg-active" : ""}><b>{actionShort(iso)}</b><small><em>{!i || Number(iso.slice(8))<=7 ? month : " "}</em>{iso.slice(8)}</small></span>;
      })}</div>
    </div>
    {[...groups].map(([id, list]) => <React.Fragment key={id}>
      <ui.Button variant="ghost" className="spg-group" aria-expanded={!folded.includes(id)} onClick={() => setFolded(actionToggle(folded,id))}>
        <Glyph name={folded.includes(id) ? "right" : "down"}/><strong className="spg-clip" title={list[0].task}>{list[0].task}</strong> {list.length}
        <small className="spg-clip" title={list[0].kpi}>{list[0].group} · {list[0].kpi}</small>
      </ui.Button>
      {!folded.includes(id) && list.map(r => <div role="button" key={r.key} {...rowProps(r)} className="spg-time">
        <div className="spg-info"><span className="spg-wrap" title={r.action}>{r.action}</span><Owner r={r} g={g}/><Badge r={r} g={g} days/></div>
        <div className="spg-track" style={{ "--tone":actionColor(r.status) }}>
          {bar(actionDay(r.start),actionDay(r.end),"spg-plan",g.plan+" "+r.start+" ~ "+r.end)}
          {bar(actionDay(r.actualStart),r.actualEnd ? actionDay(r.actualEnd) : now,"spg-actual",g.actual+" "+r.actualStart+" ~ "+(r.actualEnd || today))}
          {r.delay > 0 && bar(now-r.delay+1,now,"spg-lag",g.labels[r.status]+" "+r.delay+g.days)}
          {now >= first && now < first+span && <em style={{ left:pct(now) }}/>}
        </div>
      </div>)}
    </React.Fragment>)}
  </div>;
}

function ActionView({ React, ui, t, g, roles, snap, invoke, onSaved, markDirty, discardOk, review, setReview, storage, lock, locked, reset, muted }) {
  const [timeline, setTimeline] = React.useState(false);
  const [folded, setFolded] = React.useState([]);
  const [weeks, setWeeks] = React.useState(9);
  const [shift, setShift] = React.useState(0);
  const [period, setPeriod] = React.useState(null);
  const [weekly, setWeekly] = React.useState(false);
  const [saving, setSaving] = React.useState("");
  const [problem, setProblem] = React.useState("");
  const [undo, setUndo] = React.useState({});
  const alive = React.useRef(true);
  const touched = React.useRef(false);
  const scroll = React.useRef(null);
  const opener = React.useRef(null);
  const panel = React.useRef(null);
  React.useEffect(() => {
    alive.current = true;
    storage?.get("actionView").then(v => {
      if (alive.current && !touched.current && v === "schedule") {
        setTimeline(true); setF({ ...ACTION_INITIAL, pending:true });
      }
    }).catch(() => {});
    return () => { alive.current = false; };
  }, []);
  React.useEffect(() => { setOpenKey(null); setEditing(false); setProblem(""); setUndo({}); }, [reset]);
  const [f, setF] = React.useState(ACTION_INITIAL);
  const [sort, setSort] = React.useState("late");
  const [page, setPage] = React.useState(0);
  const [openKey, setOpenKey] = React.useState(null);
  const [editing, setEditing] = React.useState(false);
  const [today, setToday] = React.useState(() => localDate(new Date()));
  React.useEffect(() => {
    const timer = setInterval(() => setToday(localDate(new Date())), 60000);
    return () => clearInterval(timer);
  }, []);

  const text = (row, field) => field ? String(row[field.key] ?? "").trim() : "";
  const rows = React.useMemo(() => snap.items.map(row => {
    const r = {
      key: row._id, raw: row,
      group: text(row, roles.group) || g.missing, kpi: text(row, roles.kpi) || g.missing, task: text(row, roles.task) || g.missing,
      action: String(row.Title ?? "").trim() || g.untitled, owner: text(row, roles.owner) || g.missing, note: text(row, roles.note),
      start: localDate(row[roles.planStart.key]), end: localDate(row[roles.planEnd.key]),
      actualStart: localDate(row[roles.actualStart.key]), actualEnd: localDate(row[roles.actualEnd.key]),
      rowId: text(row, roles.rowId), modified: row.Modified, editor: row.Editor,
    };
    r.status = actionStatus(r, today);
    r.week = actionWeek(r.end, today);
    r.delay = actionLate(r) ? actionDay(today) - actionDay(r.status === "Delay_Start" ? r.start : r.end) : 0;
    return r;
  }), [snap.items, roles, today, g]);


  const warnings = rows.filter(r => !r.start || !r.end || r.group === g.missing);
  const jump = p => { setPage(p); setFolded([]); if (scroll.current) scroll.current.scrollTop = 0; };
  const update = patch => {
    touched.current = true;
    const next = { ...f, segment: null, ...patch };
    if ("group" in patch || "kpi" in patch) {
      for (const k of ACTION_KEYS) {
        const choices = new Set(actionChoices(rows, next, k));
        next[k] = next[k].filter(v => choices.has(v));
      }
    }
    setF(next); jump(0);
  };
  const switchView = next => {
    if (next === timeline) return;
    setTimeline(next);
    storage?.set("actionView", next ? "schedule" : "list").catch(() => {});
    update({ pending: next && !f.status.length && !f.late, segment: f.segment });
  };
  const { bars, visible, scope } = React.useMemo(() => {
    const q = f.query.trim().toLowerCase();
    const scope = rows.filter(r => ACTION_KEYS.every(k => k === "status" || actionIncludes(f, k, r)) &&
      (!f.from || (r.end && r.end >= f.from)) && (!f.to || (r.end && r.end <= f.to)) &&
      (!f.overdue || (r.end && r.end < today && !r.actualEnd)) &&
      (!q || [r.action, r.note, r.rowId, r.task, r.owner, r.kpi, r.group].some(s => s.toLowerCase().includes(q))));
    const base = scope.filter(r => actionIncludes(f, "status", r) && (!f.late || actionLate(r)) && (!f.pending || r.status !== "OnTrack_Comp"));
    const weeks = new Map();
    for (const r of base) {
      if (!weeks.has(r.week)) weeks.set(r.week, new Map());
      const counts = weeks.get(r.week);
      counts.set(r.status, (counts.get(r.status) || 0) + 1);
    }
    const sortedBars = [...weeks].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity));
    const seg = f.segment;
    return { scope, bars: sortedBars, visible: seg ? base.filter(r => r.week === seg.week && (seg.status === null || r.status === seg.status)) : base };
  }, [rows, f, today]);


  const sorted = React.useMemo(() => {
    const ranks = Object.keys(g.labels);
    const ordered = [...visible].sort((a,b) => {
      const first = sort === "late" ? ranks.indexOf(a.status) - ranks.indexOf(b.status) || b.delay - a.delay
        : sort === "owner" ? a.owner.localeCompare(b.owner) : sort === "status" ? g.labels[a.status].localeCompare(g.labels[b.status]) : 0;
      return first || (sort === "desc" ? -1 : 1) * (a.end || "9999").localeCompare(b.end || "9999");
    });
    if (!timeline) return ordered;
    const grouped = new Map();
    for (const r of ordered) {
      const key = actionGroup(r);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(r);
    }
    return [...grouped.values()].flat();
  }, [visible, sort, timeline, g]);
  const size = 30, n = sorted.length, pages = Math.ceil(n / size);
  const at = Math.max(0, Math.min(page,pages-1));
  const chunk = sorted.slice(at * size, (at + 1) * size);
  const index = sorted.findIndex(r => r.key === openKey);
  const current = sorted[index] || rows.find(r => r.key === openKey);
  const active = f.late ? "late" : f.pending ? "pending" : f.status.length === 1 ? f.status[0] : f.status.length ? "" : "total";
  const count = s => scope.filter(r => r.status === s).length;
  const done = count("OnTrack_Comp");
  const rate = scope.length ? done / scope.length * 100 : 0;
  const tabs = [["total", t.total, scope.length], ["late",g.delay,scope.filter(actionLate).length], ["pending",g.pending,scope.length-done],
    ...Object.entries(g.labels).filter(([k]) => !["No Plan","Delay_Expect"].includes(k) || count(k)).map(([k,label]) => [k,label,count(k)])];
  const resetFilters = () => { update(ACTION_INITIAL); setSort("late"); };
  const stage = current && !current.actualEnd ? current.actualStart ? roles.actualEnd : roles.actualStart : null;
  const history = undo[openKey];
  const last = history?.etag === current?.raw._etag ? history?.steps : null;
  const blocked = locked || muted;
  async function changeDate(back) {
    if (!current || blocked || !current.raw._etag) return;
    const prior = last || [];
    const field = back ? last?.[last.length-1]?.field : stage;
    if (!field?.editable) return;
    const value = back ? last[last.length-1].value : field.dateOnly ? outgoing(field, localDate(new Date())) : new Date().toISOString();
    lock(true); setSaving(t.saving); setProblem("");
    try {
      const job = await saveItem(invoke, current.raw, { [field.key]: value }, alive, setSaving, t);
      if (!alive.current || !job) return;
      const item = job.result?.item;
      if (item?._etag && item._id === current.key) {
        const steps = back ? prior.slice(0,-1) : [...prior, {field, value: current.raw[field.key] ?? null}];
        setUndo(old => ({ ...old, [current.key]: { etag:item._etag, steps } }));
      }
      onSaved(item, job.message);
    } catch (err) {
      if (alive.current) setProblem(err.message || t.saveFailed);
    } finally {
      if (alive.current) { lock(false); setSaving(""); }
    }
  }
  async function open(r, node) {
    if (locked || !(await discardOk())) return;
    if (node) opener.current = node;
    setProblem(""); setEditing(false); setOpenKey(r?.key ?? null);
    if (r) {
      const pos = sorted.indexOf(r);
      if (pos >= 0 && Math.floor(pos / size) !== at) jump(Math.floor(pos / size));
      setFolded(old => old.filter(key => key !== actionGroup(r)));
    } else opener.current?.focus();
  }
  React.useEffect(() => {
    if (!current) return;
    panel.current?.focus();
    if (panel.current) panel.current.scrollTop = 0;
    scroll.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block:"nearest" });
  }, [openKey, editing]);
  const rowProps = r => ({
    tabIndex:0, "data-selected":r.key === openKey, onClick:e => open(r,e.currentTarget),
    onKeyDown:e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(r,e.currentTarget); } },
  });
  const nav = (name, label, onClick, disabled) => <ui.Button size="sm" variant="ghost" aria-label={label} title={label} onClick={onClick} disabled={disabled}><Glyph name={name}/></ui.Button>;
  const when = f.from || f.to || f.overdue;
  const filtered = ACTION_KEYS.some(k => f[k].length) || when || f.late || f.segment || f.query || f.pending;
  const siblings = current && current.task !== g.missing ? rows.filter(r => r.key !== openKey && actionGroup(r) === actionGroup(current)) : [];

  return <div className="spg-root" onKeyDown={e => {
    if (current && e.key === "Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing && !period && !review) {
      e.stopPropagation(); open(null);
    }
  }}>
    <div className="spg-main">
      <div className="spg-line spg-views">
        <ui.Button variant="ghost" aria-pressed={!timeline} onClick={() => switchView(false)}><Glyph name="list"/>{g.listView}</ui.Button>
        <ui.Button variant="ghost" aria-pressed={timeline} onClick={() => switchView(true)}><Glyph name="timeline"/>{g.timeline}</ui.Button>
        <span className="spg-date"><Glyph name="cal"/>{today.replaceAll("-", ". ")}</span>
        <div className="spg-push spg-line">
          {timeline ? <>
            {nav("left",g.prev,() => setShift(shift-1))}
            <ui.Button variant="ghost" size="sm" onClick={() => setShift(0)}>{g.today}</ui.Button>
            {nav("right",g.next,() => setShift(shift+1))}
            <ui.Select compact hideLabel label={g.period} value={String(weeks)} options={[5,7,9,13].map(w => ({ value:String(w),label:w+g.week }))} onValueChange={v => { setWeeks(Number(v)); setShift(0); }}/>
          </> : <span className="spg-rate">{g.rate} <b>{scope.length ? Number(rate.toFixed(1))+"%" : "—"}</b><i><em style={{ width:rate+"%" }}/></i></span>}
        </div>
      </div>
      <div className="spg-line spg-tabs">{tabs.map(([k,label,num]) =>
        <ui.Button key={k} variant="ghost" size="sm" aria-pressed={active === k} onClick={() => {
          update({ status:g.labels[k] ? [k] : [], pending:k==="pending", late:k==="late" });
          if (timeline && (k==="OnTrack_Comp" || k==="total")) { setWeeks(13); setShift(0); }
        }}>{g.labels[k] && <Glyph name={k}/>}{label}<b>{num}</b></ui.Button>)}
      </div>
      <div className="spg-line spg-tools">
        <label className="spg-search" title={[g.action,g.task,g.owner,g.kpi,g.memo,"Row ID"].join(" · ")}><Glyph name="search"/><ui.Input compact aria-label={g.hint} placeholder={g.hint} value={f.query} onChange={e => update({query:e.target.value})}/></label>
        {ACTION_KEYS.map(k => <ActionFilter key={k} React={React} ui={ui} t={t} g={g} title={g[k]} values={actionChoices(rows, f, k)}
          selected={f[k]} display={k === "status" ? s => g.labels[s] : v => v}
          change={v => update(k==="status" ? { status:v, late:false, pending:false } : { [k]: v })}/>)}
        <ui.Button variant="ghost" size="sm" title={g.periodHint} className={when ? "spg-active" : ""} onClick={e => setPeriod(e.currentTarget)}>{g.dates} ▾</ui.Button>
        <ui.Popover label={g.periodHint} anchor={period} open={!!period} onOpenChange={o => { if (!o) setPeriod(null); }}>
          <div className="spg-period">
            <strong>{g.dates}</strong>
            <div className="spg-line"><input type="date" aria-label={g.from} value={f.from} onChange={e => update({ from:e.target.value })}/> ~
              <input type="date" aria-label={g.to} value={f.to} onChange={e => update({ to:e.target.value })}/></div>
            <ui.Checkbox label={g.late} checked={f.late} onCheckedChange={late => update({ late })}/>
            <ui.Checkbox label={g.overdue+" · "+today} checked={f.overdue} onCheckedChange={overdue => update({overdue})}/>
            <ui.Button variant="ghost" size="sm" onClick={() => update({from:"",to:"",overdue:false,late:false})}>{g.clear}</ui.Button>
          </div>
        </ui.Popover>
        <ui.Button variant="ghost" size="sm" aria-expanded={weekly} onClick={() => setWeekly(!weekly)}>{g.weekly}<Glyph name={weekly ? "close" : "down"}/></ui.Button>
        {filtered && <ui.Button variant="ghost" size="sm" onClick={resetFilters}>{g.reset}</ui.Button>}
      </div>
      {f.from && f.to && f.from>f.to && <span className="spi-error" role="alert">{g.invalid}</span>}
      <div className="spg-line spg-tags">
        {ACTION_KEYS.flatMap(k => f[k].map(v => <ui.Button variant="ghost" key={k+v} size="sm" onClick={() => update({[k]:actionToggle(f[k],v)})}><span className="spg-clip" title={v}>{g[k]} · {k==="status" ? g.labels[v] : v}</span> ×</ui.Button>))}
        {(f.from || f.to) && <ui.Button variant="ghost" size="sm" onClick={() => update({from:"",to:""})}>{f.from} ~ {f.to} ×</ui.Button>}
        {f.overdue && <ui.Button variant="ghost" size="sm" onClick={() => update({overdue:false})}>{g.overdue} ×</ui.Button>}
        {f.segment && <ui.Button variant="ghost" size="sm" onClick={() => update({segment:null})}>{actionWeekText(f.segment.week,g)} · {g.labels[f.segment.status]} ×</ui.Button>}
      </div>
      {weekly && <ActionChart ui={ui} t={t} g={g} bars={bars} segment={f.segment} change={segment => update({segment})}/>}
      <div className="spg-scroll" ref={scroll}>
        {!n ? <ui.EmptyState title={rows.length ? g.none : g.empty} action={filtered ? <ui.Button variant="ghost" onClick={resetFilters}>{g.reset}</ui.Button> : null}/> :
          timeline ? <Timeline React={React} ui={ui} g={g} chunk={chunk} rowProps={rowProps} today={today} weeks={weeks} shift={shift} folded={folded} setFolded={setFolded}/> :
          <Ledger g={g} chunk={chunk} rowProps={rowProps}/>}
      </div>
      <div className="spg-line spg-footer">
        <span>{g.summary(n,new Set(visible.map(actionGroup)).size)}</span>
        {snap.diagnostics?.fetchedAt && <small>{t.fetched} · {new Date(snap.diagnostics.fetchedAt).toLocaleTimeString(g===ACTION_TEXT.en ? "en" : "ko")}</small>}
        <div className="spg-push spg-line">
          <ui.Select compact hideLabel label={g.sort} value={sort} options={Object.entries(g.sorts).map(([value,label]) => ({value,label}))} onValueChange={v => {setSort(v);jump(0);}}/>
          {nav("left",g.prev,() => jump(at-1),!at)}{n ? at+1 : 0} / {pages}{nav("right",g.next,() => jump(at+1),at+1>=pages)}
        </div>
      </div>
    </div>
    {review && <ui.Dialog open title={g.check} onOpenChange={setReview} actions={<ui.Button variant="ghost" onClick={() => setReview(false)}>{t.close}</ui.Button>}>
      <p>{g.today} · {today} · {t.count(warnings.length)}</p>
      {warnings.length ? warnings.map(r => <p className="spg-fact" key={r.key}>#{r.key} {r.action} · {[(!r.start || !r.end) && g.noPlan,r.group===g.missing && g.noGroup].filter(Boolean).join(" · ")}</p>) : g.noWarnings}
    </ui.Dialog>}
    {current && <aside className="spg-detail" tabIndex={-1} ref={panel} aria-label={g.detail}>
      <div className="spg-line spg-dhead">
        <strong>{editing ? t.edit : g.detail}</strong><small>#{current.key}</small>
        <div className="spg-push spg-line">
          <small>{index>=0 ? (index+1)+" / "+n : g.outside}</small>
          {nav("left",g.previous,() => open(sorted[index-1]),locked || index<=0)}
          {nav("right",g.following,() => open(sorted[index+1]),locked || index<0 || index+1>=n)}
          {nav("close",t.close,() => open(null),locked)}
        </div>
      </div>
      {editing ? <IssueEditor key={current.key+":"+current.raw._etag} React={React} ui={ui} t={t} row={current.raw} fields={snap.fields} invoke={invoke}
        lock={lock} onDirty={markDirty} onCancel={async () => { if(await discardOk()) setEditing(false); }}
        onSaved={(item,message) => { markDirty(false);setEditing(false);onSaved(item,message); }}/> : <>
        <div className="spg-fact spi-muted">{current.group} › {current.kpi} › {current.task}</div>
        <div className="spg-title">{current.action}</div>
        <div className="spg-line"><Badge r={current} g={g} days/><Owner r={current} g={g}/></div>
        <div className="spg-line">
          {stage?.editable && current.raw._etag && <ui.Button variant="default" disabled={blocked} onClick={() => changeDate(false)}>{stage === roles.actualStart ? g.begin : g.finish}</ui.Button>}
          {snap.fields.some(x=>x.editable) && <ui.Button variant="ghost" disabled={blocked} onClick={() => {setProblem("");setEditing(true);}}>{t.edit}</ui.Button>}
          {!!last?.length && <ui.Button variant="ghost" disabled={blocked} onClick={() => changeDate(true)}>{g.undo}</ui.Button>}
        </div>
        {saving && <ui.Status variant="plain" tone="progress" label={saving}/>}
        {!current.raw._etag && <span className="spi-muted">{t.noEtag}</span>}
        {problem && <div role="alert" className="spi-error">{problem}</div>}
        <div className="spg-line"><strong>{g.period}</strong><small>{actionWeekText(current.week,g)}</small></div>
        <table className="spg-dates-table"><thead><tr><th></th><th>{g.plan}</th><th>{g.actual}</th></tr></thead>
          <tbody><tr><th>{g.start}</th><td>{current.start || "—"}</td><td>{current.actualStart || "—"}</td></tr>
          <tr><th>{g.end}</th><td>{current.end || "—"}</td><td>{current.actualEnd || "—"}</td></tr></tbody></table>
        <strong>{g.memo}</strong><div className="spg-fact">{current.note || "—"}</div>
        <dl className="spi-fields">
          <dt>Row ID</dt><dd>{current.rowId || "—"}</dd><dt>{g.editor}</dt><dd>{current.editor || "—"}</dd>
          <dt>{g.modified}</dt><dd>{current.modified ? new Date(current.modified).toLocaleString(g===ACTION_TEXT.en ? "en" : "ko") : "—"}</dd>
        </dl>
        {snap.list.formBase && <a className="spi-link" href={snap.list.formBase + current.key} target="_blank" rel="noreferrer">{t.openInSp} ↗</a>}
        {!!siblings.length && <div className="spg-related"><strong>{g.other} · {siblings.length}</strong>
          {siblings.slice(0,8).map(r => <ui.Button variant="ghost" key={r.key} disabled={locked} onClick={() => open(r)}><Glyph name={r.status}/><span className="spg-clip" title={r.action}>{r.action}</span><small className="spg-push spg-clip">{r.owner}</small></ui.Button>)}
        </div>}
      </>}
    </aside>}
  </div>;
}

function ListManager({ React, ui, t, first, open, onOpenChange, invoke, registry, onRegistry, onSelect }) {
  const [url, setUrl] = React.useState("");
  const [siteUrl, setSiteUrl] = React.useState("");
  const [urlError, setUrlError] = React.useState("");
  const [busy, setBusy] = React.useState("");
  const [disc, setDisc] = React.useState(null);
  const [filter, setFilter] = React.useState("");
  const [note, setNote] = React.useState("");
  const urlErrorId = React.useId();
  const alive = React.useRef(true);
  const timer = React.useRef(null);
  React.useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, []);

  const follow = React.useCallback(async () => {
    clearTimeout(timer.current);
    try {
      const view = await invoke("discover-state", {});
      if (!alive.current) return;
      setDisc(view);
      if (view.state === "running") timer.current = setTimeout(follow, 1000);
    } catch (err) { if (alive.current) setNote(err.message); }
  }, [invoke]);

  React.useEffect(() => { if (open) follow(); else clearTimeout(timer.current); }, [open]);

  async function find(refresh) {
    setNote("");
    try {
      const view = await invoke("discover-lists", first ? { siteUrl, searchAll: true, refresh } : { refresh });
      if (!alive.current) return;
      setDisc(view);
      if (view.state === "running") timer.current = setTimeout(follow, 1000);
    } catch (err) { if (alive.current) setNote(err.message); }
  }

  async function browseSite(siteUrl) {
    setNote("");
    setFilter("");
    try {
      const view = await invoke("discover-lists", { siteUrl, refresh: true });
      if (alive.current) setSiteUrl(siteUrl);
      if (!alive.current) return;
      setDisc(view);
      if (view.state === "running") timer.current = setTimeout(follow, 1000);
    } catch (err) { if (alive.current) setUrlError(err.message); }
  }

  async function add(payload, key) {
    setBusy(key);
    try {
      const view = await invoke("add-list", payload);
      if (!alive.current) return true;
      onRegistry(view);
      setDisc(d => d && { ...d, lists: d.lists.map(l => (l.id === view.added ? { ...l, added: true } : l)) });
      return true;
    } catch (err) {
      if (key === "url" && err?.code === "site_url") {
        await browseSite(payload.url);
        return true;
      }
      if (alive.current) { if (key === "url") setUrlError(err.message); else setNote(err.message); }
      return false;
    } finally { if (alive.current) setBusy(""); }
  }

  async function remove(id) {
    setBusy("remove:" + id);
    try {
      const view = await invoke("remove-list", { id });
      if (!alive.current) return;
      onRegistry(view);
      setDisc(d => d && { ...d, lists: d.lists.map(l => (l.id === id ? { ...l, added: false } : l)) });
    } catch (err) { if (alive.current) setNote(err.message); }
    finally { if (alive.current) setBusy(""); }
  }

  const q = filter.trim().toLowerCase();
  const found = (disc?.lists || []).filter(l => !q || `${l.title} ${l.site}`.toLowerCase().includes(q));
  const lists = registry?.lists || [];

  const content = <div className={first ? "spi-manager spi-first" : "spi-manager"}>
      {!first && <ui.Section title={t.registered}>
        {lists.length
          ? <ul className="spi-rows">{lists.map(l => <li key={l.id} className="spi-row">
              <div className="spi-row-text"><strong>{l.title}</strong><span className="spi-muted">{l.site}</span></div>
              {l.id === registry.current
                ? <ui.Status variant="tinted" tone="ok" label={t.viewing} hideIndicator />
                : <ui.Button variant="ghost" size="sm" onClick={() => { onSelect(l.id); onOpenChange(false); }}>{t.view}</ui.Button>}
              <ui.Button size="sm" variant="ghost" disabled={busy === "remove:" + l.id} onClick={() => remove(l.id)}>{t.remove}</ui.Button>
            </li>)}</ul>
          : <span className="spi-muted">{t.noRegistered}</span>}
      </ui.Section>}
      <ui.Section title={t.addByUrl} description={first ? t.first : undefined}>
        <div className="spi-inline">
          <ui.Input value={url} placeholder={t.urlHint} aria-label={t.addByUrl}
            aria-invalid={urlError ? true : undefined} aria-describedby={urlError ? urlErrorId : undefined}
            onChange={e => { setUrl(e.target.value); setUrlError(""); }}
            onKeyDown={async e => { if (e.key === "Enter" && url.trim()) { e.preventDefault(); if (await add({ url: url.trim() }, "url")) setUrl(""); } }} />
          <ui.Button variant={first ? "default" : "ghost"} disabled={!url.trim() || busy === "url"} onClick={async () => { if (await add({ url: url.trim() }, "url")) setUrl(""); }}>{t.add}</ui.Button>
        </div>
        <ui.FieldError id={urlErrorId}>{urlError || null}</ui.FieldError>
      </ui.Section>
      <ui.Section title={t.discover} description={first && !siteUrl ? t.needSite : t.discoverHint}>
        <div className="spi-inline">
          <ui.Button variant="ghost" disabled={(first && !siteUrl) || disc?.state === "running"}
            onClick={() => find(Boolean(disc?.lists?.length))}>{first || disc?.source === "site" ? t.searchAll : disc?.lists?.length ? t.findAgain : t.find}</ui.Button>
          {disc?.state === "running" && <ui.Status variant="plain" tone="progress" label={disc.message} />}
          {disc?.state === "failed" && <ui.Status variant="plain" tone="error" label={disc.message} />}
          {disc?.state === "succeeded" && <span className="spi-muted">{disc.source === "site" ? disc.message : t.foundCount(disc.lists.length)}</span>}
          {disc?.lists?.length > 0 && <ui.Input compact value={filter} placeholder={t.filterHint} aria-label={t.filterHint} onChange={e => setFilter(e.target.value)} />}
        </div>
        {note && <span className="spi-error">{note}</span>}
        {found.length > 0 && <ul className="spi-rows spi-found">{found.map(l => <li key={l.id} className="spi-row">
          <div className="spi-row-text"><strong>{l.title}</strong>
            <span className="spi-muted">{l.site}{l.modified ? ` · ${dateText(l.modified)}` : ""}</span></div>
          {l.added
            ? <span className="spi-muted">{t.added}</span>
            : <ui.Button variant="ghost" size="sm" disabled={busy === l.id} onClick={() => add({ url: l.itemsUrl, title: l.title, site: l.site, pageUrl: l.pageUrl }, l.id)}>{t.add}</ui.Button>}
        </li>)}</ul>}
        {disc?.state === "succeeded" && q && !found.length && <span className="spi-muted">{t.noMatch}</span>}
      </ui.Section>
    </div>;
  if (first) return content;
  return <ui.Dialog open={open} onOpenChange={onOpenChange} title={t.manage} description={t.manageHint} size="wide"
    actions={<ui.Button variant="ghost" onClick={() => onOpenChange(false)}>{t.close}</ui.Button>}>
    {content}
  </ui.Dialog>;
}

export default function Screen({ React, ui, invoke, storage, language, confirm, setUnsaved }) {
  const t = TEXT[language] || TEXT.en;
  const [editing, setEditing] = React.useState(false);
  const g = ACTION_TEXT[language] || ACTION_TEXT.en;
  const [anchor,setAnchor] = React.useState(null);
  const [review,setReview] = React.useState(false);
  const [diagnosing,setDiagnosing] = React.useState(false);
  const [locked,lock] = React.useState(false);
  const [reset,setReset] = React.useState(0);
  const dirty = React.useRef(false);
  const markDirty = React.useCallback(value => {
    if (dirty.current === value) return;
    dirty.current = value;
    setUnsaved?.(value);
  }, [setUnsaved]);
  const discardOk = async () => {
    if (locked) return false;
    if (!dirty.current) return true;
    try {
      const ok = await confirm({ title: t.discardTitle, message: t.discardMessage, confirmLabel: t.discard });
      if (ok) markDirty(false);
      return ok;
    } catch { return false; }
  };
  const choose = async id => {
    if (!(await discardOk())) return;
    setEditing(false);
    setSelected(id);
  };
  const [managing, setManaging] = React.useState(false);
  const [config, setConfig] = React.useState(null);
  const [snap, setSnap] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [probe, setProbe] = React.useState(null);
  const [busy, setBusy] = React.useState("");
  const [notes, setNotes] = React.useState([]);
  const [groupKey, setGroupKey] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState(null);
  const seq = React.useRef(0);
  const alive = React.useRef(true);
  const timer = React.useRef(null);

  const report = React.useCallback((kind, err) => {
    setNotes([{ id: `${kind}:${++seq.current}`, severity: "error", message: String(err?.message || err) }]);
  }, []);

  const poll = React.useCallback(async (op = "items") => {
    clearTimeout(timer.current);
    try {
      const result = await invoke(op, {});
      if (!alive.current) return;
      setSnap(result);
      setError(result.state === "failed" ? { code: result.code || "load_failed", message: result.message } : null);
      if (result.state === "running") timer.current = setTimeout(() => poll("items"), 900);
      else loadConfig();
    } catch (err) {
      if (!alive.current) return;
      setError({ code: err?.code || "error", message: String(err?.message || err) });
    }
  }, [invoke]);

  const loadConfig = React.useCallback(async () => {
    try {
      const value = await invoke("config", {});
      if (alive.current) setConfig(value);
      return value;
    } catch (err) {
      report("config", err);
      return null;
    }
  }, [invoke, report]);

  React.useEffect(() => {
    alive.current = true;
    loadConfig().then(value => {
      if (!value || (!value.registry?.current && !value.hasSettingsUrl)) return;
      const missing = value.authMode === "cookie" ? !value.hasCookie
        : value.authMode === "token" ? !value.hasToken
          : value.authMode === "oauth" ? !value.oauth?.signedIn : false;
      if (missing) setError({ code: "auth_required", message: t.missing[value.authMode] });
      else poll("items");
    });
    storage?.get("view").then(v => {
      if (!alive.current || !v) return;
      if (typeof v.groupKey === "string") setGroupKey(v.groupKey);
      if (typeof v.statusFilter === "string") setStatusFilter(v.statusFilter);
    }).catch(() => {});
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, []);

  function saveView(next) {
    storage?.set("view", { groupKey, statusFilter, ...next }).catch(() => {});
  }

  async function refresh() {
    if (!(await discardOk())) return;
    setEditing(false);
    setSelected(null);
    setReset(n=>n+1);
    await loadConfig();
    await poll("refresh");
  }

  async function runProbe() {
    setBusy("probe"); setDiagnosing(true); setProbe(null);
    try {
      const value = await invoke("probe", {});
      if (alive.current) setProbe(value);
    } catch (err) { report("probe", err); }
    finally { if (alive.current) setBusy(""); }
  }

  async function signin() {
    setBusy("signin");
    try {
      let state = await invoke("signin", {});
      while (alive.current && state.state === "running") {
        await new Promise(r => setTimeout(r, 1500));
        state = await invoke("oauth-state", {});
      }
      await loadConfig();
      if (state.state === "failed") report("signin", state.message);
      else if (state.signedIn) await poll("refresh");
    } catch (err) { report("signin", err); }
    finally { if (alive.current) setBusy(""); }
  }

  async function signout() {
    try { await invoke("signout", {}); await loadConfig(); } catch (err) { report("signout", err); }
  }

  async function browserSignin() {
    setBusy("signin");
    clearTimeout(timer.current);
    try {
      let state = await invoke("browser-login", {});
      while (alive.current && state.state === "running") {
        await new Promise(r => setTimeout(r, 1500));
        state = await invoke("browser-state", {});
      }
      await loadConfig();
      if (state.signedIn) await poll("refresh");
      else if (state.state === "failed") setError({ code: "login_required", message: state.message });
    } catch (err) { report("signin", err); }
    finally { if (alive.current) setBusy(""); }
  }

  async function browserSignout() {
    try {
      await invoke("browser-signout", {});
      setSnap(null);
      setSelected(null);
      setError({ code: "login_required", message: t.signedOut });
      await loadConfig();
    } catch (err) { report("signout", err); }
  }

  const registry = config?.registry;
  const first = config && !registry?.current && !config.hasSettingsUrl;
  const setRegistry = view => setConfig(c => ({ ...(c || {}), registry: { current: view.current, lists: view.lists } }));

  async function switchList(id) {
    if (!id || id === registry?.current) return;
    if (!(await discardOk())) return;
    clearTimeout(timer.current);
    try {
      setRegistry(await invoke("select-list", { id }));
      setEditing(false);
      setSelected(null);
      setSnap(null);
      setError(null);
      setProbe(null);
      setQuery("");
      await poll("items");
    } catch (err) { report("select", err); }
  }

  const fields = snap?.fields || [];
  const rows = snap?.items || [];
  const roles = React.useMemo(() => detect(fields), [fields]);
  const scheduleRoles = React.useMemo(() => actionRoles(fields), [fields]);
  const groupOptions = fields.filter(f => /^(Choice|MultiChoice|User|UserMulti|Lookup|Boolean|Text)$/.test(f.type) && f.key !== "Title");
  const activeGroup = fields.find(f => f.key === groupKey) || roles.status || roles.assignee || groupOptions[0] || null;
  const isClosed = row => roles.status ? CLOSED.test(String(row[roles.status.key] ?? "")) : false;

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (scheduleRoles) return [];
    return rows.filter(row => {
      if (statusFilter === "open" && isClosed(row)) return false;
      if (statusFilter === "closed" && !isClosed(row)) return false;
      if (!q) return true;
      return fields.some(f => String(row[f.key] ?? "").toLowerCase().includes(q));
    });
  }, [rows, fields, query, statusFilter, roles.status, scheduleRoles]);

  const now = Date.now();
  const day = 86400000;
  const closedCount = scheduleRoles ? 0 : rows.filter(isClosed).length;
  const recent = scheduleRoles ? 0 : rows.filter(r => r.Created && now - new Date(r.Created).getTime() <= 7 * day).length;
  const stale = scheduleRoles ? 0 : rows.filter(r => !isClosed(r) && r.Modified && now - new Date(r.Modified).getTime() > 14 * day).length;

  const groupData = React.useMemo(() => {
    if (!activeGroup) return [];
    const counts = new Map();
    for (const row of filtered) {
      const raw = row[activeGroup.key];
      const values = raw === null || raw === undefined || raw === "" ? [t.none]
        : /Multi/.test(activeGroup.type) ? String(raw).split(", ") : [String(raw)];
      for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([label, count]) => ({ label, count }));
  }, [filtered, activeGroup, t.none]);

  const weekly = React.useMemo(() => {
    const start = weekStart(new Date(now - 11 * 7 * day));
    const buckets = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(start); d.setDate(d.getDate() + i * 7);
      return { week: dateText(d).slice(5), at: d.getTime(), count: 0 };
    });
    for (const row of filtered) {
      if (!row.Created) continue;
      const at = weekStart(new Date(row.Created)).getTime();
      const b = buckets.find(x => x.at === at);
      if (b) b.count += 1;
    }
    return buckets.map(({ week, count }) => ({ week, count }));
  }, [filtered, now]);

  const columns = ["ID", roles.title?.key, roles.status?.key, roles.assignee?.key, roles.priority?.key, "Created", "Modified"]
    .filter((k, i, a) => k && a.indexOf(k) === i && (k === "ID" || fields.some(f => f.key === k)));
  const labels = Object.fromEntries(fields.map(f => [f.key, f.title]));
  const tableRows = filtered.map(row => {
    const out = { _id: row._id };
    for (const k of columns) {
      const f = fields.find(x => x.key === k);
      out[k] = f?.type === "DateTime" ? dateText(row[k]) : row[k] ?? "";
    }
    return out;
  });
  const selectedRow = selected == null ? null : rows.find(r => r._id === selected) || null;

  const mode = config?.authMode || "browser";
  const authProblem = error && /^(auth_|login_|no_permission)/.test(error.code || "");
  const running = snap?.state === "running";
  const status = running ? { tone: "progress", label: snap?.message || t.loading }
    : busy === "signin" ? { tone: "progress", label: t.signing }
      : authProblem ? { tone: "warning", label: t.auth }
        : error ? { tone: "error", label: t.failed }
          : snap?.state === "succeeded" ? { tone: "ok", label: t.ready } : { tone: "neutral", label: t.idle };
  const diag = snap?.diagnostics;
  const steps = mode === "browser" ? t.browserSteps : mode === "cookie" ? t.cookieSteps : mode === "token" ? t.tokenSteps : t.oauthSteps;

  const signedIn = mode === "oauth" ? config?.oauth?.signedIn : config?.browser?.signedIn;
  const canLogin = mode === "oauth" || mode === "browser";
  const showLogin = canLogin && (authProblem || (mode === "oauth" && config && !signedIn));
  const waiting = locked || running || busy === "signin";
  async function leaveFor(action) {
    setAnchor(null);
    if (!(await discardOk())) return;
    setEditing(false); setReset(n => n+1);
    await action();
  }
  const login = <ui.Button variant={showLogin && !rows.length ? "default" : "ghost"} disabled={waiting}
    onClick={() => leaveFor(mode === "browser" ? browserSignin : signin)}>{mode === "browser" ? t.browserSignin : t.signin}</ui.Button>;
  const diagnose = <ui.Button variant="ghost" disabled={busy === "probe"} onClick={() => {setAnchor(null);runProbe();}}>{t.probe}</ui.Button>;
  const actions = <>
    {!!registry?.lists?.length && <ui.Select label={t.list} hideLabel compact value={registry.current || ""}
      onValueChange={switchList} disabled={waiting}
      options={registry.lists.map(l => ({ value:l.id, label:l.title }))} placeholder={t.list}/>}
    {showLogin && login}
    {error && diagnose}
    <ui.Button variant="ghost" onClick={refresh} disabled={waiting}><Glyph name="refresh"/>{t.refresh}</ui.Button>
    <ui.Button variant="ghost" aria-label={g.more} title={g.more} aria-expanded={!!anchor} onClick={e => setAnchor(e.currentTarget)}><Glyph name="more"/></ui.Button>
    <ui.Popover label={g.more} anchor={anchor} open={!!anchor} onOpenChange={o => {if (!o) setAnchor(null);}}>
      <div className="spi-more">
        {canLogin && !signedIn && !showLogin && login}
        {canLogin && signedIn && <ui.Button variant="ghost" disabled={waiting} onClick={() => leaveFor(mode==="browser" ? browserSignout : signout)}>{t.signout}</ui.Button>}
        {!error && diagnose}
        <ui.Button variant="ghost" disabled={waiting} onClick={() => leaveFor(() => setManaging(true))}>{t.manage}</ui.Button>
        {scheduleRoles && <ui.Button variant="ghost" onClick={() => {setAnchor(null);setReview(true);}}>{g.check}</ui.Button>}
        {diag && <ui.Button variant="ghost" onClick={() => {setAnchor(null);setDiagnosing(true);}}>{g.info}</ui.Button>}
      </div>
    </ui.Popover>
  </>;
  const details = snap?.list?.title ? `${snap.list.title} · ${t.count(rows.length)}` : undefined;

  function body() {
    if (!rows.length && running) return <ui.Progress label={snap?.message || t.loading} />;
    if (!rows.length && busy === "signin") return <ui.Progress label={t.browserWaiting} />;
    if (!rows.length && error) {
      return <ui.InPlaceStatus tone={authProblem ? "info" : "error"}>
        <div>
          <div>{error.message}</div>
          {authProblem && <ol className="spi-steps">{steps.map(s => <li key={s}>{s}</li>)}</ol>}
          {config && mode !== "browser" && <div className="spi-muted">{t.modes[mode]} · {t.secretState(config.hasCookie, config.hasToken)}</div>}
        </div>
      </ui.InPlaceStatus>;
    }
    if (!rows.length && !scheduleRoles) return <ui.EmptyState title={t.noData} />;
    if (scheduleRoles) {
      return <ActionView key={registry?.current || "default"} React={React} ui={ui} t={t} roles={scheduleRoles} snap={snap} invoke={invoke}
        storage={storage} g={g} review={review} setReview={setReview} lock={lock} locked={locked} reset={reset} muted={waiting}
        markDirty={markDirty} discardOk={discardOk}
        onSaved={(item, message) => {
          setNotes([{ id: `saved:${++seq.current}`, severity: "info", message }]);
          if (item) setSnap(s => ({ ...s, items: s.items.map(r => (r._id === item._id ? item : r)) }));
          else refresh();
        }} />;
    }
    return <>
      <ui.Toolbar label={t.total}>
        <ui.SummaryCard label={t.total} value={rows.length} />
        {roles.status && <ui.SummaryCard label={t.open} value={rows.length - closedCount} />}
        {roles.status && <ui.SummaryCard label={t.closed} value={closedCount} />}
        <ui.SummaryCard label={t.recent} value={recent} />
        {roles.status && <ui.SummaryCard label={t.stale} value={stale} />}
      </ui.Toolbar>
      <ui.Toolbar label={t.search}>
        {groupOptions.length > 0 && <ui.Select label={t.groupBy} value={activeGroup?.key || ""}
          onValueChange={v => { setGroupKey(v); saveView({ groupKey: v }); }}
          options={groupOptions.map(f => ({ value: f.key, label: f.title }))} />}
        {roles.status && <ui.Select label={t.statusFilter} value={statusFilter}
          onValueChange={v => { setStatusFilter(v); saveView({ statusFilter: v }); }}
          options={[{ value: "all", label: t.all }, { value: "open", label: t.onlyOpen }, { value: "closed", label: t.onlyClosed }]} />}
        <label className="spi-muted">{t.search}
          <ui.Input value={query} placeholder={t.searchHint} onChange={e => setQuery(e.target.value)} />
        </label>
      </ui.Toolbar>
      <div className="spi-grid">
        <div style={{ minWidth: 0 }}>
          <ui.Chart title={activeGroup ? `${t.byGroup} · ${activeGroup.title}` : t.byGroup} data={groupData} xKey="label" yKey="count" kind="bar" baseline={0} emptyMessage={t.noMatch} />
        </div>
        <div style={{ minWidth: 0 }}>
          <ui.Chart title={t.weekly} data={weekly} xKey="week" yKey="count" kind="line" showValues={false} emptyMessage={t.noMatch} />
        </div>
      </div>
      <div className={`spi-split${selectedRow ? " spi-has-detail" : ""}`}>
        <div style={{ minWidth: 0 }}>
          {tableRows.length
            ? <ui.DataTable title={t.table} rows={tableRows} columns={columns} labels={labels} rowKey="_id"
                fields={{ ID: { type: "number" } }} selectedKey={selected ?? undefined} onSelectRow={row => choose(row._id)} />
            : <ui.InPlaceStatus>{t.noMatch}</ui.InPlaceStatus>}
        </div>
        {selectedRow && <aside onKeyDown={e=>{if(e.key==="Escape" && !e.defaultPrevented) choose(null);}} className="spi-panel spi-detail" aria-label={t.detail}>
          <div className="spi-detail-head">
            <strong>#{selectedRow._id} {roles.title ? selectedRow[roles.title.key] ?? "" : ""}</strong>
            <div className="spi-detail-tools">
              {!editing && fields.some(f => f.editable) && <ui.Button variant="ghost" size="sm" disabled={waiting} onClick={() => setEditing(true)}>{t.edit}</ui.Button>}
              <ui.Button size="sm" variant="ghost" onClick={() => choose(null)}>{t.close}</ui.Button>
            </div>
          </div>
          {snap.list.formBase && <a className="spi-link" href={snap.list.formBase + selectedRow._id} target="_blank" rel="noreferrer">{t.openInSp}</a>}
          {editing
            ? <IssueEditor key={`${selectedRow._id}:${selectedRow._etag}`} React={React} ui={ui} t={t} row={selectedRow} fields={fields} invoke={invoke}
                lock={lock} onDirty={markDirty} onCancel={async () => { if (await discardOk()) setEditing(false); }}
                onSaved={(item, message) => {
                  markDirty(false);
                  setEditing(false);
                  setNotes([{ id: `saved:${++seq.current}`, severity: "info", message }]);
                  if (item) setSnap(s => ({ ...s, items: s.items.map(r => (r._id === item._id ? item : r)) }));
                  else refresh();
                }} />
            : <dl className="spi-fields">
              {fields.filter(f => selectedRow[f.key] !== null && selectedRow[f.key] !== undefined && selectedRow[f.key] !== "")
                .map(f => <React.Fragment key={f.key}>
                  <dt>{f.title}</dt>
                  <dd>{f.type === "DateTime" ? (f.dateOnly ? new Date(selectedRow[f.key]).toLocaleDateString() : new Date(selectedRow[f.key]).toLocaleString()) : String(selectedRow[f.key])}</dd>
                </React.Fragment>)}
            </dl>}
        </aside>}
      </div>
    </>;
  }

  return <ui.ScreenLayout title="SharePoint" fillHeight={!!scheduleRoles} details={details} description={first ? undefined : t.description}
    status={<ui.Status tone={status.tone} label={status.label} />} actions={first ? undefined : actions}>
    <style>{STYLE}</style>
    <ui.Notifications items={notes} />
    <div className={scheduleRoles ? "spi-root spi-fill" : "spi-root"}>
    <ListManager key={first ? "first" : "manage"} first={first} React={React} ui={ui} t={t} open={managing} onOpenChange={setManaging} invoke={invoke}
      registry={registry} onRegistry={view => {
        setRegistry(view);
        if (view.current !== registry?.current) {
          setSnap(null); setSelected(null); setProbe(null); setQuery(""); setError(null);
          clearTimeout(timer.current);
          if (view.current || config.hasSettingsUrl) poll("items");
          else { setManaging(false); setNotes([]); }
        }
      }} onSelect={switchList} />
      {error && !!rows.length && <div role="alert" className="spi-error">{error.message}</div>}
      {diag?.truncated && <div className="spi-error">{t.truncated}</div>}
      {!first && body()}
      {diagnosing && <ui.Dialog open title={t.probe} onOpenChange={setDiagnosing} actions={<ui.Button variant="ghost" onClick={() => setDiagnosing(false)}>{t.close}</ui.Button>}>
        {busy==="probe" && <ui.Progress label={t.probe}/>}
        <ui.Section title={g.info}>
        {probe && <ui.Row label={t.probeResult} kind="fact">
          <ui.Status variant="tinted" tone={probe.ok ? "ok" : "warning"} label={probe.message} />
        </ui.Row>}
        <ui.Row label={t.endpoint} kind="fact"><code>{snap?.list?.endpoint || probe?.endpoint || config?.endpoint || "-"}</code></ui.Row>
        <ui.Row label={t.authMode} kind="fact">{t.modes[mode]}{config && (mode === "cookie" || mode === "token") ? ` · ${t.secretState(config.hasCookie, config.hasToken)}` : ""}{mode === "browser" && config?.browser?.signedInAt ? ` · ${t.signedInAt(new Date(config.browser.signedInAt).toLocaleTimeString())}` : ""}{config?.oauth?.account ? ` · ${config.oauth.account}` : ""}</ui.Row>
        <ui.Row label={t.http} kind="fact">{diag?.httpStatus ?? probe?.httpStatus ?? "-"}</ui.Row>
        {diag && <ui.Row label={t.requests} kind="fact">{diag.requests} · {diag.pages}</ui.Row>}
        {(diag || probe) && <ui.Row label={t.timing} kind="fact">{diag ? `${diag.serverMs} ms / ${diag.elapsedMs} ms` : `${probe.elapsedMs} ms`}</ui.Row>}
        {(diag || probe?.fieldCount != null) && <ui.Row label={t.fields} kind="fact">{fields.length || probe?.fieldCount}</ui.Row>}
        {diag && <ui.Row label={t.fetched} kind="fact">{new Date(diag.fetchedAt).toLocaleString()}</ui.Row>}
        {diag?.truncated && <ui.Row label="!" kind="fact">{t.truncated}</ui.Row>}
        {(diag?.warnings || []).map(w => <ui.Row key={w} label="!" kind="fact">{w}</ui.Row>)}
      </ui.Section></ui.Dialog>}
    </div>
  </ui.ScreenLayout>;
}
