// 리츠매스 화면의 자체 CSS. 모든 규칙은 .lm-root 아래에만 적용한다.
export default `
.lm-root {
  --lm-gutter: 3.25rem;
  --lm-measure: 46rem;
  --lm-indent: 1.75rem;
  --lm-text: var(--font-size-document, 1.0625rem);
  --lm-leading: var(--line-height-document, 1.7);
  container-type: inline-size;
  position: relative;
  isolation: isolate; /* 고치는 줄을 앞에 세워도 본체의 고정된 머리를 덮지 않게 한다 */
  min-width: 0;
  color: var(--id-color-text);
  font-size: var(--lm-text);
}

.lm-root:focus { outline: none; }

.lm-sheet {
  box-sizing: border-box;
  width: 100%;
  max-width: calc(var(--lm-measure) + 2 * var(--lm-gutter));
  min-width: 0;
  margin: 0 auto;
  padding: 1.75rem var(--lm-gutter) 0;
}

/* ── 글: 입력칸이지만 글로 보인다 */
.lm-title,
.lm-field {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
}

.lm-title:focus,
.lm-field:focus {
  outline: none;
}

.lm-title::placeholder,
.lm-field::placeholder,
.lm-placeholder {
  color: var(--id-color-text-subtle);
  font-weight: 400;
  opacity: 0.75;
}

.lm-title {
  margin-bottom: 0.75rem;
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.018em;
}

.lm-field-heading {
  font-size: 1.375rem;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: -0.012em;
}

.lm-row-heading:not([data-level="1"]) .lm-field-heading {
  font-size: 1.125rem;
  letter-spacing: -0.006em;
}

.lm-field-paragraph {
  resize: none;
  overflow: hidden;
  line-height: var(--lm-leading);
}

/* ── 줄 */
.lm-row {
  position: relative;
  min-width: 0;
}

.lm-row-heading {
  margin-top: 2.5rem;
  margin-bottom: 0.625rem;
}

.lm-row-heading:not([data-level="1"]) {
  margin-top: 1.75rem;
  margin-bottom: 0.375rem;
}

.lm-title + .lm-row-heading {
  margin-top: 1.75rem;
}

.lm-row-paragraph {
  margin: 0.5rem 0;
}

.lm-heading {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  min-width: 0;
}

/* 왼쪽 여백의 단추: 다가가거나 고칠 때만 보인다 */
.lm-row-actions,
.lm-fold {
  position: absolute;
  top: 0;
  display: flex;
  opacity: 0;
  transition: opacity 120ms ease;
}

.lm-row-actions { left: -3rem; }
.lm-fold { left: -1.625rem; }

.lm-row > .lm-row-actions button,
.lm-fold button {
  width: 1.375rem;
  min-width: 0;
  height: 1.75rem;
  min-height: 0;
  padding: 0;
  background: transparent;
  color: var(--id-color-text-muted);
}

.lm-row > .lm-row-actions button:hover,
.lm-fold button:hover { background: var(--id-color-surface-hover); }

.lm-row:hover > .lm-row-actions,
.lm-row:focus-within > .lm-row-actions,
.lm-row-actions[data-open="true"],
.lm-row:hover .lm-fold,
.lm-row:focus-within .lm-fold,
.lm-fold[data-folded="true"] {
  opacity: 1;
}

.lm-row:not(.lm-row-heading) > .lm-row-actions { left: -1.75rem; }
.lm-row-heading > .lm-row-actions,
.lm-row-heading .lm-fold { top: 0.0625rem; }

.lm-fold-summary {
  flex: none;
  font-size: var(--font-size-xs);
  color: var(--id-color-text-muted);
}

.lm-fold-errors { color: var(--id-color-danger); }

/* ── 수식 묶음: 이어진 줄의 등호를 맞춘다 */
.lm-eqs {
  position: relative;
  contain: layout style; /* 긴 계산서에서 한 줄을 고칠 때 다른 묶음까지 다시 배치하지 않는다 */
  display: grid;
  grid-template-columns: fit-content(45%) minmax(0, 1fr);
  margin: 0.875rem 0 1.125rem;
}

.lm-eqs:focus-within { z-index: 3; }

.lm-row-calc {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: baseline;
  border-radius: var(--id-radius-sm, 6px);
}

.lm-eq {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: baseline;
  box-sizing: border-box;
  min-height: 2.125rem;
  padding: 0.1875rem 0.75rem 0.1875rem var(--lm-indent);
  border-radius: inherit;
  cursor: text;
  transition: background-color 120ms ease;
}

.lm-row-calc:not([data-editing]):hover > .lm-eq {
  background: var(--id-color-surface-subtle);
}

/* 분수나 갈림처럼 높은 식은 위아래 식과 붙지 않게 숨을 준다 */
.lm-eq:has(.mfrac, .mtable, .sqrt) { padding-block: 0.4375rem; }

.lm-left {
  min-width: 0;
  padding-right: 0.3125rem;
  white-space: nowrap;
}

.lm-right {
  display: block;
  grid-column: 2;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  padding-block: 0.125rem;
  /* 긴 식은 연산자 뒤에서 줄을 바꾸고 결과는 통째로 다음 줄에 둔다. 그래도 넘치면 가로로 밀어 보고, 잘린 쪽을 흐리게 해 알린다 */
  animation: lm-clipped linear both;
  animation-timeline: scroll(self inline);
}

@keyframes lm-clipped {
  from { mask-image: linear-gradient(to left, transparent, #000 3rem); }
  to { mask-image: none; }
}

.lm-result { display: inline-block; white-space: nowrap; }
.lm-right > .lm-tex + .lm-result { margin-block: 0.125rem; }

.lm-whole { grid-column: 1 / -1; }

.lm-root .katex {
  font-size: 1.1em;
  line-height: 1.25;
  color: inherit;
}

.lm-root .katex .hangul_fallback,
.lm-root .katex .cjk_fallback,
.lm-root .katex .text {
  font-family: KaTeX_Main, var(--font-family-sans, system-ui), sans-serif;
}

.lm-root .katex .hangul_fallback,
.lm-root .katex .cjk_fallback {
  font-family: var(--font-family-sans, system-ui), sans-serif;
  font-size: 0.9em;
  letter-spacing: -0.01em;
}

.lm-eq[data-stale="true"] { opacity: 0.4; }

.lm-raw {
  color: var(--id-color-text-muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* 입력한 수: 끌어서 바꾼다 */
.lm-literal {
  display: inline-block;
  margin: 0 -0.25rem;
  padding: 0 0.25rem;
  border-radius: 4px;
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
  box-shadow: inset 0 -1px 0 transparent;
}

.lm-row-calc:hover .lm-literal {
  box-shadow: inset 0 -1.5px 0 var(--id-color-border-strong);
}

.lm-literal:hover,
.lm-literal:active {
  background: var(--id-color-surface-selected);
  box-shadow: inset 0 -1.5px 0 var(--id-color-accent);
}

/* 계산한 값 */
.lm-value {
  display: inline-block;
  margin: -0.0625rem 0;
  padding: 0.0625rem 0.4375rem;
  border: 0;
  border-radius: 5px;
  background: var(--id-color-surface-selected);
  color: var(--id-color-accent-hover, var(--id-color-accent));
  font: inherit;
  cursor: pointer;
}

.lm-value:hover {
  background: var(--id-color-surface-selected-hover, var(--id-color-surface-selected));
}

.lm-value:has(.lm-verdict) {
  padding: 0;
  background: transparent;
}

/* 단추 전체가 번쩍이도록 글자 상자에 그림자를 준다 */
.lm-value-text { display: inline-block; border-radius: 4px; }

@keyframes lm-changed {
  0% { box-shadow: 0 0 0 3px color-mix(in srgb, var(--id-color-accent) 38%, transparent); }
  100% { box-shadow: 0 0 0 3px transparent; }
}

.lm-value-text[data-changed="true"],
.lm-cell-value[data-changed="true"] {
  animation: lm-changed 900ms ease-out;
}

@media (prefers-reduced-motion: reduce) {
  .lm-value-text[data-changed="true"],
  .lm-cell-value[data-changed="true"] { animation: none; }
}

/* 판정 */
.lm-verdict {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.125rem 0.5625rem 0.125rem 0.4375rem;
  border-radius: 999px;
  background: var(--id-color-surface-muted);
  color: var(--id-color-text);
  font-family: var(--font-family-sans);
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.375rem;
  white-space: nowrap;
}

.lm-verdict:not([data-tone]) { padding-inline: 0.5625rem; }
.lm-verdict[data-tone="ok"] { background: var(--id-color-surface-success); color: var(--id-color-success); }
.lm-verdict[data-tone="bad"] { background: var(--id-color-surface-danger); color: var(--id-color-danger); }
.lm-verdict .lm-icon { width: 0.875rem; height: 0.875rem; stroke-width: 2.75; }

/* ── 고치는 줄: 조판한 수식은 제자리에 있고 입력칸이 그 아래에 열린다 */
.lm-editor {
  position: relative;
  grid-column: 1 / -1;
  min-width: 0;
}

.lm-row-calc:not([data-editing]) > .lm-editor {
  position: absolute;
  inset: 0 auto auto 0;
  width: 1px;
  height: 1px;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
}

.lm-row-calc[data-editing] {
  z-index: 2;
  background: var(--id-color-surface);
  box-shadow: 0 0 0 1px var(--id-color-border), 0 4px 16px rgb(0 0 0 / 7%);
}

.lm-row-calc[data-editing]:has(> .lm-editor > .lm-complete) { z-index: 3; }

.lm-row-calc[data-editing] > .lm-editor > .lm-field-calc {
  padding: 0.4375rem 0.75rem 0.4375rem var(--lm-indent);
  background: var(--id-color-surface-subtle);
  box-shadow: inset 2px 0 0 var(--id-color-accent);
  font-size: 1rem;
  line-height: 1.5rem;
  letter-spacing: 0.01em;
  caret-color: var(--id-color-accent);
}

.lm-row-calc[data-editing] > .lm-hint,
.lm-row-calc[data-editing] > .lm-error {
  grid-column: 1 / -1;
  min-height: 1.25rem;
  margin: 0;
  padding: 0.25rem 0.75rem 0.3125rem var(--lm-indent);
  color: var(--id-color-text-muted);
  font-size: var(--font-size-xs, 0.75rem);
  line-height: 1.25rem;
}

.lm-row[data-held] .lm-value,
.lm-row[data-held] .lm-grid-cell[data-kind="formula"] { opacity: 0.45; }

/* 자동 완성과 넣기 목록 */
.lm-complete {
  position: absolute;
  z-index: 4;
  top: calc(100% + 0.25rem);
  left: var(--lm-indent);
  min-width: 17rem;
  max-width: min(26rem, 100%);
  padding: 0.25rem;
  border: 1px solid var(--id-color-border);
  border-radius: 8px;
  background: var(--id-color-surface);
  box-shadow: 0 8px 28px rgb(0 0 0 / 14%);
  font-size: var(--font-size-sm, 0.875rem);
}

.lm-row-paragraph > .lm-complete { left: 0; }

.lm-complete-item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1.5rem;
  padding: 0.3125rem 0.5rem;
  border-radius: 5px;
  cursor: pointer;
}

.lm-complete-item:hover { background: var(--id-color-surface-hover); }
.lm-complete-item[aria-selected="true"] { background: var(--id-color-surface-selected); color: var(--id-color-accent-hover, var(--id-color-accent)); }
.lm-complete-label { font-weight: 550; white-space: nowrap; }

.lm-complete-hint {
  overflow: hidden;
  color: var(--id-color-text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lm-complete-foot {
  margin-top: 0.25rem;
  padding: 0.3125rem 0.5rem 0.125rem;
  border-top: 1px solid var(--id-color-border-subtle);
  color: var(--id-color-text-subtle);
  font-size: var(--font-size-xs, 0.75rem);
}

/* 오류와 안내 */
.lm-error {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--id-color-danger);
  font-size: var(--font-size-sm, 0.875rem);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.lm-row-calc > .lm-error { padding: 0 0.75rem 0.375rem var(--lm-indent); }

.lm-row-calc[data-invalid] > .lm-eq,
.lm-row-calc[data-invalid] > .lm-error { box-shadow: inset 2px 0 0 var(--id-color-danger); border-radius: 0; }

.lm-link {
  margin-left: 0.5rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--id-color-accent);
  font: inherit;
  font-weight: 550;
  cursor: pointer;
}

.lm-notes {
  display: flex;
  flex-direction: column;
  grid-column: 1 / -1;
  gap: 0.125rem;
  min-width: 0;
  padding: 0 0.75rem 0.375rem 0;
}

.lm-row-calc > .lm-notes { padding-left: var(--lm-indent); }

.lm-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
  margin: 0;
  color: var(--id-color-text-muted);
  font-size: var(--font-size-xs, 0.75rem);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.lm-note > button {
  min-height: 0;
  height: auto;
  padding: 0 0.25rem;
  font-size: inherit;
}

/* 원본과 일치한다는 표시는 식을 덮지 않게 종이의 오른쪽 여백에 둔다 */
.lm-notes[data-quiet] {
  position: absolute;
  top: 0.5rem;
  right: -1.5rem;
  padding: 0;
}
.lm-import-match { color: var(--id-color-success); }
.lm-import-match > .lm-icon { display: block; width: 0.9375rem; height: 0.9375rem; }

.lm-row-table > .lm-table .lm-notes[data-quiet],
.lm-row-table > .lm-notes[data-quiet] { top: auto; bottom: 0.375rem; }

/* ── 계산 표: 기술 문서의 표처럼 가로줄만 둔다 */
.lm-row-table { margin: 1.125rem 0 0; }
.lm-row-table + .lm-row-heading { margin-top: 1rem; }
.lm-table { min-width: 0; }

.lm-table-scroll {
  position: relative; /* 칸 속의 숨긴 글자가 표 밖으로 넘치지 않게 한다 */
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: thin;
}

.lm-grid {
  width: 100%;
  border-collapse: collapse;
  border-top: 1.5px solid var(--id-color-text);
  border-bottom: 1.5px solid var(--id-color-text);
  font-size: var(--font-size-document-table, 0.9375rem);
  line-height: 1.375rem;
}

.lm-grid th,
.lm-grid td {
  padding: 0;
  border: 0;
  font-weight: 400;
  text-align: start;
  vertical-align: middle;
}

.lm-grid thead th {
  border-bottom: 1px solid var(--id-color-border-strong);
  vertical-align: top;
}

.lm-grid tbody tr + tr > * { border-top: 1px solid var(--id-color-border-subtle); }
.lm-grid tbody tr:hover { background: var(--id-color-surface-subtle); }

.lm-grid-index {
  width: 1.75rem;
  padding: 0 0.25rem !important;
  color: var(--id-color-text-subtle);
  font-size: var(--font-size-xs, 0.75rem);
  font-variant-numeric: tabular-nums;
  text-align: center !important;
}

.lm-grid-head { cursor: text; }

.lm-head-view {
  display: flex;
  flex-direction: column;
  gap: 0.0625rem;
  padding: 0.5rem 0.75rem;
  white-space: nowrap;
}

.lm-grid-head[data-numeric] .lm-head-view { align-items: flex-end; }
.lm-head-title { font-weight: 650; }
.lm-head-title sub { font-size: 0.75em; line-height: 0; }

.lm-head-unit-view {
  margin-left: 0.3125rem;
  color: var(--id-color-text-muted);
  font-size: 0.875em;
  font-weight: 400;
}

.lm-head-unit-view::before { content: "("; }
.lm-head-unit-view::after { content: ")"; }

.lm-head-formula-view {
  max-width: 18rem;
  overflow: hidden;
  color: var(--id-color-text-muted);
  font-size: 0.8125rem;
  text-overflow: ellipsis;
}


.lm-grid-head:not([data-editing]) > .lm-head-fields {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
}

.lm-grid-head[data-editing] > .lm-head-view { display: none; }

.lm-head-fields {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 11rem;
  padding: 0.375rem;
  background: var(--id-color-surface-subtle);
}

.lm-head-field {
  display: grid;
  grid-template-columns: 2.25rem minmax(0, 1fr);
  align-items: center;
  color: var(--id-color-text-muted);
  font-size: var(--font-size-xs, 0.75rem);
}

.lm-cell-input,
.lm-cell-output {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-width: 4.5rem;
  field-sizing: content;
  min-height: 2.25rem;
  margin: 0;
  padding: 0.4375rem 0.75rem;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--id-color-text);
  font: inherit;
  font-variant-numeric: tabular-nums;
  text-align: inherit;
  text-overflow: ellipsis;
}

.lm-cell-output { overflow: hidden; white-space: nowrap; }

.lm-head-field .lm-cell-input {
  min-height: 1.75rem;
  padding: 0.125rem 0.4375rem;
  border-radius: 4px;
  background: var(--id-color-surface);
  box-shadow: inset 0 0 0 1px var(--id-color-border);
  font-size: var(--font-size-sm, 0.875rem);
  text-align: start;
}

.lm-cell-input::placeholder { color: var(--id-color-text-subtle); opacity: 0.7; }
.lm-cell-input:focus,
.lm-cell-output:focus { outline: none; }
.lm-head-field .lm-cell-input:focus { box-shadow: inset 0 0 0 1.5px var(--id-color-border-focus); }

.lm-grid-cell[data-numeric] > * { text-align: end; }
.lm-grid-cell[data-kind="formula"] { color: var(--id-color-accent-hover, var(--id-color-accent)); }
.lm-grid-cell[data-kind="formula"] .lm-cell-output { color: inherit; cursor: default; }
.lm-grid-cell[data-selected] { box-shadow: inset 0 0 0 1.5px var(--id-color-border-focus); background: var(--id-color-surface); }
.lm-cell-value { display: inline-block; border-radius: 4px; }
.lm-cell-output .lm-verdict { margin: -0.125rem 0; }

.lm-cell-input[aria-invalid="true"],
.lm-cell-output[aria-invalid="true"] { color: var(--id-color-danger); }

.lm-cell-error {
  max-width: 14rem;
  margin: 0;
  padding: 0 0.75rem 0.375rem;
  color: var(--id-color-danger);
  font-size: var(--font-size-xs, 0.75rem);
  white-space: normal;
}

.lm-table-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 1rem;
  min-height: 2rem;
  padding-top: 0.125rem;
}

.lm-table-tools {
  display: inline-flex;
  opacity: 0;
  transition: opacity 120ms ease;
}

.lm-row-table:hover .lm-table-tools,
.lm-row-table:focus-within .lm-table-tools { opacity: 1; }

.lm-table-tools button,
.lm-insert button {
  gap: 0.1875rem;
  color: var(--id-color-text-muted);
  font-weight: 400;
}

.lm-table-tools .lm-icon,
.lm-insert .lm-icon { width: 0.8125rem; height: 0.8125rem; }

.lm-table-detail,
.lm-detail-item {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  font-size: var(--font-size-sm, 0.875rem);
}

.lm-detail-label,
.lm-detail-input { color: var(--id-color-text-muted); font-size: var(--font-size-xs, 0.75rem); }

/* ── 고치지 않는 문서 블록: 문서에서 보이는 모습 */
.lm-fixed { min-width: 0; margin: 0.75rem 0; }
.lm-fixed p { margin: 0; line-height: var(--lm-leading); }
.lm-fixed-equation { overflow-x: auto; overflow-y: hidden; }
.lm-fixed-equation .katex-display { margin: 0.5rem 0; }
.lm-fixed-heading { font-size: 1.125rem; font-weight: 700; }
.lm-fixed-heading[data-level="1"] { font-size: 1.375rem; }
ul.lm-fixed-list { list-style: disc; }
ul.lm-fixed-list ul { list-style: circle; }
ol.lm-fixed-list { list-style: decimal; }
.lm-fixed-list { margin: 0; padding-left: 1.5rem; line-height: var(--lm-leading); }
.lm-fixed-figure,
.lm-fixed-table { margin: 1rem 0; }
.lm-fixed-figure { text-align: center; }
.lm-fixed-figure img { display: block; margin: 0 auto; max-width: 100%; height: auto; border-radius: 4px; }

.lm-fixed figcaption {
  margin: 0.5rem 0;
  color: var(--id-color-text-muted);
  font-size: var(--font-size-document-caption, 0.875rem);
  text-align: center;
}

.lm-fixed-table table {
  width: 100%;
  border-collapse: collapse;
  border-block: 1.5px solid var(--id-color-text);
  font-size: var(--font-size-document-table, 0.9375rem);
  line-height: 1.375rem;
}

.lm-fixed-table th,
.lm-fixed-table td { padding: 0.4375rem 0.75rem; border-top: 1px solid var(--id-color-border-subtle); text-align: start; }
.lm-fixed-table th { font-weight: 650; }

.lm-fixed-code {
  margin: 0;
  padding: 0.75rem 1rem;
  overflow-x: auto;
  border-radius: 6px;
  background: var(--id-color-surface-subtle);
  font-family: var(--font-family-mono);
  font-size: 0.875rem;
  line-height: 1.5;
}

.lm-fixed-quote { margin: 0; padding-left: 1rem; border-left: 3px solid var(--id-color-border-strong); color: var(--id-color-text-muted); line-height: var(--lm-leading); }
.lm-fixed code { padding: 0.0625rem 0.3125rem; border-radius: 4px; background: var(--id-color-surface-muted); font-family: var(--font-family-mono); font-size: 0.875em; }
.lm-fixed-divider { border: 0; border-top: 1px solid var(--id-color-border); }

.lm-fixed-note {
  display: flex;
  gap: 0.5rem;
  color: var(--id-color-text-muted);
  font-size: var(--font-size-sm, 0.875rem);
}

.lm-fixed-label { flex: none; font-weight: 600; }
.lm-fixed-text { min-width: 0; overflow-wrap: anywhere; }

/* ── 목차 */
.lm-rail { display: none; }

.lm-rail-title {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem 0.5rem;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--id-color-text-muted);
  font: inherit;
  font-size: var(--font-size-xs, 0.75rem);
  font-weight: 600;
}

.lm-rail-title .lm-icon { width: 0.875rem; height: 0.875rem; }
.lm-toc { display: flex; flex-direction: column; align-items: stretch; min-width: 0; }

.lm-toc > * {
  justify-content: space-between;
  gap: 0.5rem;
  min-width: 0;
  height: auto;
  padding: 0.3125rem 0.5rem;
  color: var(--id-color-text-muted);
  font-weight: 400;
  text-align: start;
}

.lm-toc-item { min-width: 0; overflow: hidden; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
.lm-toc-mark { flex: none; width: 0.4375rem; height: 0.4375rem; border-radius: 50%; background: var(--id-color-success); }
.lm-toc-mark[data-tone="bad"] { background: var(--id-color-warning); }
.lm-toc-mark[data-tone="error"] { background: var(--id-color-danger); }

@container (min-width: 64rem) {
  .lm-rail {
    display: block;
    position: absolute;
    inset: 0 0 0 auto;
    width: 12.5rem;
  }
  .lm-rail-title { pointer-events: none; }
  .lm-rail > .lm-rail-title { position: sticky; top: 5.5rem; margin-top: 2.25rem; }
  .lm-rail > .lm-toc { position: sticky; top: 7.5rem; max-height: calc(100vh - 12rem); overflow-y: auto; scrollbar-width: thin; }
  .lm-sheet { margin-inline: auto; }
}

@container (min-width: 82rem) {
  .lm-rail { inset-inline: calc(50% + var(--lm-measure) / 2 + var(--lm-gutter)) auto; }
}

@container (min-width: 64rem) and (max-width: 82rem) {
  .lm-rail + .lm-sheet { margin-inline: max(0px, calc((100% - 13rem - var(--lm-measure) - 2 * var(--lm-gutter)) / 2)) auto; max-width: min(calc(var(--lm-measure) + 2 * var(--lm-gutter)), calc(100% - 13rem)); }
}

/* 넓게 보기: 본문이 창 너비를 다 쓴다. 옆에 자리가 없는 목차는 좁은 창처럼 위에 접어 둔다 */
.lm-root[data-wide] .lm-sheet,
.lm-root[data-wide] .lm-rail + .lm-sheet { max-width: none; margin-inline: 0; }
.lm-root[data-wide] .lm-rail { display: block; position: static; box-sizing: border-box; width: auto; max-width: none; margin: 0; padding: 0.75rem var(--lm-gutter) 0; }
.lm-root[data-wide] .lm-rail > .lm-rail-title { position: static; margin: 0 0 0 -0.5rem; cursor: pointer; pointer-events: auto; }
.lm-root[data-wide] .lm-rail > .lm-toc { position: static; max-width: 22rem; max-height: none; }
.lm-root[data-wide] .lm-rail:not([data-open]) > .lm-toc { display: none; }
.lm-root[data-wide] .lm-rail + .lm-sheet { padding-top: 0.75rem; }

@container (max-width: 63.99rem) {
  .lm-rail { display: block; box-sizing: border-box; max-width: calc(var(--lm-measure) + 2 * var(--lm-gutter)); margin: 0 auto; padding: 0.75rem var(--lm-gutter) 0; }
  .lm-rail-title { margin-left: -0.5rem; cursor: pointer; }
  .lm-rail-title:hover { background: var(--id-color-surface-hover); }
  .lm-rail:not([data-open]) > .lm-toc { display: none; }
  .lm-rail > .lm-toc { max-width: 22rem; }
  .lm-rail + .lm-sheet { padding-top: 0.75rem; }
}

/* ── 끝 */
.lm-tail { min-height: 9rem; padding-top: 0.75rem; cursor: text; }
.lm-insert { display: inline-flex; flex-wrap: wrap; margin-left: -0.5rem; opacity: 0.7; transition: opacity 120ms ease; }
.lm-tail:hover .lm-insert,
.lm-insert:focus-within { opacity: 1; }

/* ── 목록 창 */
.lm-menu { display: flex; flex-direction: column; align-items: stretch; min-width: 11rem; }
.lm-menu > * { justify-content: flex-start; }
.lm-menu-separator { height: 1px; margin: 0.25rem 0; background: var(--id-color-border-subtle); }
.lm-unit-menu { min-width: 9.5rem; max-height: 20rem; overflow-y: auto; }
.lm-unit-menu > * { justify-content: space-between; font-variant-numeric: tabular-nums; }

.lm-icon {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lm-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

/* ── 진입 화면 */
.lm-start {
  box-sizing: border-box;
  max-width: 60rem;
  margin: 0 auto;
  padding: clamp(1.25rem, 4vh, 3.5rem) 1.5rem 3rem;
}

.lm-start-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  align-items: center;
  gap: 3.5rem;
}

/* 본체의 제목 규칙보다 앞서게 뿌리 이름을 함께 쓴다 */
.lm-start p,
.lm-start-sheet { margin: 0; }

.lm-root .lm-start .lm-start-title { margin: 0; font-size: 2.25rem; font-weight: 700; line-height: 1.3; letter-spacing: -0.02em; }

.lm-start-text p {
  max-width: 26rem;
  margin-top: 0.875rem;
  color: var(--id-color-text-muted);
  line-height: var(--lm-leading);
  word-break: keep-all;
}

.lm-start-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 1.75rem; }

.lm-start-sheet {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  padding: 1.5rem 1.75rem 1.125rem;
  border: 1px solid var(--id-color-border-subtle);
  border-radius: 12px;
  background: var(--id-color-surface);
  box-shadow: 0 1px 2px rgb(0 0 0 / 5%), 0 12px 32px rgb(0 0 0 / 8%);
}

.lm-start-line {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  column-gap: 0.375rem;
  align-items: baseline;
  min-height: 2.375rem;
}

.lm-start-line:has(.mfrac) { min-height: 3.375rem; }
.lm-start-line .lm-value { cursor: default; }
.lm-start-line .lm-verdict { margin-left: 0.625rem; }
.lm-start-line .lm-literal { box-shadow: inset 0 -1.5px 0 var(--id-color-accent); }
.lm-start-line .lm-literal:focus-visible { outline: 2px solid var(--id-color-border-focus); }

.lm-start-sheet figcaption {
  grid-column: 1 / -1;
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--id-color-border-subtle);
  color: var(--id-color-text-muted);
  font-size: var(--font-size-xs, 0.75rem);
}

.lm-root .lm-start .lm-start-section { margin: 2.25rem 0 0; font-size: 1rem; font-weight: 650; }

.lm-start-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 0.875rem;
}

.lm-start-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0 0 1rem;
  overflow: hidden;
  border: 1px solid var(--id-color-border-subtle);
  border-radius: 10px;
  background: var(--id-color-surface);
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}

.lm-start-card:hover { border-color: var(--id-color-accent); box-shadow: 0 6px 20px rgb(0 0 0 / 8%); }
.lm-start-card:focus-visible { outline: 2px solid var(--id-color-border-focus); outline-offset: 2px; }

.lm-start-formula {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 6.5rem;
  margin-bottom: 0.875rem;
  background: var(--id-color-surface-subtle);
  pointer-events: none;
}

.lm-start-lesson { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); align-items: center; width: 100%; margin-top: 0.875rem; padding: 0; }
.lm-start-lesson > .lm-start-formula { gap: 0.875rem; height: 6rem; margin: 0; }
.lm-root .lm-start-lesson code { padding: 0.25rem 0.625rem; border: 1px solid var(--id-color-border); background: var(--id-color-surface); font-size: 0.9375rem; white-space: nowrap; }
.lm-start-lesson .lm-icon { color: var(--id-color-text-muted); }
.lm-start-lesson-text { display: flex; flex-direction: column; padding: 0.75rem 0.5rem; }

.lm-start-name,
.lm-start-note { padding: 0 1rem; word-break: keep-all; }
.lm-start-name { font-size: 0.9375rem; font-weight: 650; }
.lm-start-note { margin-top: 0.25rem; color: var(--id-color-text-muted); font-size: var(--font-size-sm, 0.875rem); line-height: 1.5; }

/* ── 튜토리얼과 쓰는 법: 넓으면 오른쪽, 좁으면 아래에 붙는다 */
.lm-aside {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  position: sticky;
  bottom: 0;
  z-index: 4;
  max-height: 46vh;
  min-width: 0;
  border: 1px solid var(--id-color-border);
  border-radius: 12px;
  background: var(--id-color-surface);
  box-shadow: 0 1px 2px rgb(0 0 0 / 5%), 0 8px 28px rgb(0 0 0 / 10%);
  font-size: var(--font-size-sm, 0.875rem);
  line-height: 1.65;
  word-break: keep-all;
}

@container (max-width: 63.99rem) {
  .lm-aside { box-shadow: 0 1.5rem 0 var(--id-color-surface), 0 -4px 20px rgb(0 0 0 / 10%); }
  /* 아래에 붙은 창이 고치는 줄을 가리지 않게 한다 */
  .lm-layout[data-aside] .lm-field,
  .lm-layout[data-aside] .lm-cell-input,
  .lm-layout[data-aside] .lm-complete { scroll-margin-bottom: 50vh; }
}

@container (min-width: 64rem) {
  .lm-layout[data-aside] { display: grid; grid-template-columns: minmax(0, 1fr) 21.5rem; align-items: start; }
  .lm-aside { top: 5.5rem; bottom: auto; max-height: calc(100vh - 9rem); margin-top: 1.5rem; }
}

.lm-aside-head { display: flex; flex: none; align-items: center; gap: 0.5rem; padding: 0.5rem 0.5rem 0.25rem 1.125rem; }
.lm-aside-head > :last-child { margin-left: auto; }
.lm-aside-label { color: var(--id-color-text-muted); font-size: var(--font-size-xs, 0.75rem); font-weight: 650; }
.lm-aside-count { color: var(--id-color-text-muted); font-size: var(--font-size-xs, 0.75rem); font-variant-numeric: tabular-nums; }
.lm-chapters { display: flex; flex: none; gap: 0.25rem; padding: 0 1.125rem; }
.lm-chapters > button {
  flex: 1;
  min-width: 0;
  padding: 0.125rem 0 0.25rem;
  border: 0;
  border-radius: 4px;
  background: none;
  color: var(--id-color-text-muted);
  font: inherit;
  font-size: var(--font-size-xs, 0.75rem);
  text-align: start;
  white-space: nowrap;
  cursor: pointer;
}
.lm-chapters > button:hover,
.lm-chapters > button[aria-current] { color: var(--id-color-text); }
.lm-chapters > button[aria-current] { font-weight: 650; }
.lm-chapters > button:focus-visible { outline: 2px solid var(--id-color-border-focus); outline-offset: 1px; }
.lm-chapters i { display: block; height: 3px; margin-top: 0.25rem; overflow: hidden; border-radius: 2px; background: var(--id-color-border); }
.lm-chapters b { display: block; height: 100%; border-radius: inherit; background: var(--id-color-accent); transition: width 160ms ease; }
.lm-aside-body { min-height: 0; padding: 0.875rem 1.125rem 1rem; overflow-y: auto; scrollbar-width: thin; }
.lm-aside-body p { margin: 0; color: var(--id-color-text-muted); }
.lm-root .lm-aside .lm-aside-title { margin: 0 0 0.375rem; font-size: 1.125rem; font-weight: 700; line-height: 1.4; letter-spacing: -0.01em; }

.lm-aside code,
.lm-source > code,
.lm-start-lesson code {
  padding: 0.0625rem 0.3125rem;
  border: 0;
  border-radius: 4px;
  background: var(--id-color-surface-subtle);
  color: var(--id-color-text);
  font-family: inherit;
  font-size: 0.9375em;
  overflow-wrap: anywhere;
}

.lm-tasks code { display: inline-block; max-width: 100%; box-sizing: border-box; }

.lm-aside kbd {
  display: inline-block;
  vertical-align: 0.0625em;
  padding: 0 0.3125rem;
  border: 1px solid var(--id-color-border);
  border-bottom-width: 2px;
  border-radius: 4px;
  background: var(--id-color-surface);
  color: var(--id-color-text);
  font-family: inherit;
  font-size: 0.8125em;
  line-height: 1.5;
}

.lm-aside strong { color: var(--id-color-text); font-weight: 650; }
.lm-tasks { display: flex; flex-direction: column; gap: 0.625rem; margin: 1rem 0; padding: 0; list-style: none; }
.lm-tasks > li { display: grid; grid-template-columns: 1.125rem minmax(0, 1fr); gap: 0.625rem; align-items: start; }
.lm-task-mark { display: grid; place-items: center; box-sizing: border-box; width: 1.125rem; height: 1.125rem; margin-top: 0.1875rem; border: 1.5px solid var(--id-color-border-strong); border-radius: 50%; }
.lm-tasks > li[data-done] > .lm-task-mark { border-color: var(--id-color-success); background: var(--id-color-success); color: var(--id-color-surface); }
.lm-task-mark > .lm-icon { width: 0.75rem; height: 0.75rem; stroke-width: 3; }
.lm-aside .lm-task-code { margin-right: 0.375rem; padding: 0.1875rem 0.5rem; font-size: 0.9375rem; }
.lm-task-keys { margin-top: 0.375rem; color: var(--id-color-text-muted); }
.lm-task-view { margin-top: 0.375rem; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; padding-block: 0.1875rem; font-size: 0.9375rem; }
.lm-aside-next { display: flex; flex-direction: column; align-items: stretch; gap: 0.5rem; margin-top: 1rem; }
.lm-aside-foot kbd { margin-left: 0.25rem; border: 0; background: none; color: inherit; font-size: 0.6875rem; opacity: 0.75; }
.lm-aside-body .lm-aside-after,
.lm-aside-body .lm-aside-hint { padding: 0.5rem 0.75rem; border-radius: 6px; background: var(--id-color-surface-subtle); color: var(--id-color-text); }
.lm-aside .lm-aside-after code,
.lm-aside .lm-aside-hint code { background: var(--id-color-surface); }
.lm-aside-foot { display: flex; flex: none; align-items: center; gap: 0.25rem; padding: 0.625rem 0.75rem; border-top: 1px solid var(--id-color-border-subtle); }
.lm-aside-foot > :last-child { margin-left: auto; }

.lm-root .lm-aside .lm-guide-title { margin: 1.25rem 0 0.375rem; font-size: var(--font-size-sm, 0.875rem); font-weight: 650; }
.lm-guide { margin: 0; }
.lm-guide > div { padding: 0.5rem 0; border-top: 1px solid var(--id-color-border-subtle); }
.lm-guide dt { font-weight: 400; }
.lm-guide dd { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.125rem 0.75rem; margin: 0.25rem 0 0; }
.lm-guide dd > .lm-tex { max-width: 100%; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; padding-block: 0.1875rem; font-size: 0.9375rem; }
.lm-guide dd > span:last-child { color: var(--id-color-text-muted); font-size: var(--font-size-xs, 0.75rem); }

/* 본문에 함께 보이는, 실제로 친 글자 */
.lm-source { display: flex; flex-wrap: wrap; gap: 0.25rem 0.375rem; grid-column: 1 / -1; font-size: 0.8125rem; line-height: 1.6; }
.lm-source > code { color: var(--id-color-text-muted); }
.lm-row-calc > .lm-source { padding: 0 0.75rem 0.5rem var(--lm-indent); }
.lm-table > .lm-source { padding-top: 0.625rem; }

/* 튜토리얼이 가리키는 곳 */
.lm-row[data-point] { scroll-margin-block: 8rem; }
.lm-row[data-point="add"] .lm-table-tools { opacity: 1; visibility: visible; }
.lm-row[data-point="row"]:not([data-editing]) > .lm-eq,
.lm-row[data-point="add"] .lm-table-tools > :last-child,
.lm-row[data-point="value"] .lm-value,
.lm-row[data-point="head"] .lm-grid-head:nth-child(3):not([data-editing]) {
  outline: 2px solid var(--id-color-accent);
  outline-offset: 2px;
  animation: lm-point 1.4s ease-in-out infinite alternate;
}
.lm-row[data-point="head"] .lm-grid-head:nth-child(3):not([data-editing]) { outline-offset: -3px; }
.lm-row[data-point="literal"] .lm-literal { background: var(--id-color-surface-selected); box-shadow: inset 0 -2px 0 var(--id-color-accent); animation: lm-point-literal 1.2s ease-in-out infinite alternate; }
@keyframes lm-point-literal { to { box-shadow: inset 0 -2px 0 var(--id-color-border); } }
@keyframes lm-point { to { outline-color: transparent; } }
@media (prefers-reduced-motion: reduce) { .lm-row[data-point] * { animation: none !important; } }

.lm-head-toggle { justify-self: start; margin: 0.125rem 0 0; text-align: start; font-size: var(--font-size-xs, 0.75rem); }

/* ── 좁은 폭 */
@container (max-width: 44rem) {
  .lm-sheet { padding-inline: 0; }
  .lm-rail { padding-inline: 0; }
  .lm-sheet { --lm-indent: 0.75rem; }
  .lm-root .lm-row > .lm-row-actions { top: 0.25rem; right: 0; left: auto; z-index: 1; border-radius: 4px; background: var(--id-color-surface); }
  .lm-fold { position: static; opacity: 1; align-self: center; margin-left: -0.25rem; }
  .lm-complete { min-width: 14rem; }
  .lm-head-view,
  .lm-grid-cell > .lm-cell-input,
  .lm-grid-cell > .lm-cell-output { padding-inline: 0.5rem; }
  .lm-grid-cell > .lm-cell-input,
  .lm-grid-cell > .lm-cell-output { min-width: 3.5rem; }
  .lm-title { font-size: 1.625rem; }
  .lm-start { padding: 1.5rem 0 2rem; }
  .lm-root .lm-start .lm-start-title { font-size: 1.75rem; }
  .lm-root .lm-start .lm-start-section { margin-top: 2rem; }
  .lm-start-lesson { grid-template-columns: minmax(0, 1fr); }
  .lm-start-lesson > .lm-start-formula { height: 5rem; }
  .lm-start-formula { height: 5rem; }
  .lm-start-hero { grid-template-columns: minmax(0, 1fr); gap: 2rem; }
  .lm-start-cards { grid-template-columns: minmax(0, 1fr); }
}

/* MCDX 가져오기: 그림과 결과 */
.lm-figure {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
  margin: var(--space-1) 0;
  padding: var(--space-1) var(--space-2);
  border-left: 2px solid var(--id-color-border);
  min-width: 0;
}

.lm-figure img {
  max-width: 100%;
  height: auto;
  image-rendering: auto;
}

.lm-import {
  margin: 0 0 2rem;
  padding: 0.75rem;
  border: var(--border-width, 1px) solid var(--id-color-border-subtle);
  border-radius: var(--radius-md, 6px);
  font-size: var(--font-size-sm);
  min-width: 0;
}

.lm-import-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.lm-import-head > button[aria-expanded] { width: 1.5rem; min-width: 0; height: 1.5rem; min-height: 0; padding: 0; background: transparent; }

.lm-import-title {
  font-weight: var(--font-weight-medium);
  overflow-wrap: anywhere;
  min-width: 0;
}

.lm-import-counts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  flex: 1 1 auto;
}

.lm-import-tag {
  flex: none;
  padding: 0 var(--space-1);
  border-radius: var(--radius-sm, 4px);
  border: var(--border-width, 1px) solid currentColor;
  font-size: var(--font-size-xs);
  line-height: 1.5;
  color: var(--id-color-text-muted);
}

.lm-import-tag[data-tone="ok"] { color: var(--id-color-success, var(--id-color-text)); }
.lm-import-tag[data-tone="error"] { color: var(--id-color-danger); }
.lm-import-tag[data-tone="warning"] { color: var(--id-color-warning, var(--id-color-text-muted)); }

.lm-import-stale {
  margin: var(--space-1) 0 0;
  color: var(--id-color-warning, var(--id-color-text-muted));
  font-size: var(--font-size-xs);
}

.lm-import-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-2);
  min-width: 0;
}

.lm-import-line {
  margin: 0;
  color: var(--id-color-text-muted);
  overflow-wrap: anywhere;
}

.lm-import-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  min-width: 0;
}

.lm-import-list > li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-2);
  min-width: 0;
}

.lm-import-text {
  font-family: var(--font-family-mono, monospace);
  font-size: var(--font-size-xs);
  overflow-wrap: anywhere;
  min-width: 0;
}

.lm-import-message {
  color: var(--id-color-text-muted);
  font-size: var(--font-size-xs);
  overflow-wrap: anywhere;
  min-width: 0;
  flex: 1 1 14rem;
}

.lm-import-list button,
.lm-import-note > button {
  min-height: 0;
  height: auto;
  padding: 0 var(--space-1);
  font-size: var(--font-size-xs);
}

.lm-import-events {
  color: var(--id-color-text-muted);
  font-size: var(--font-size-xs);
}

.lm-import-events ul {
  margin: var(--space-1) 0 0;
  padding-inline-start: var(--space-4);
}

.lm-import-events li { overflow-wrap: anywhere; }
`;
