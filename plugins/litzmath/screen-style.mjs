// 리츠매스 화면의 자체 CSS. 모든 규칙은 .lm-root 아래에만 적용한다.
export default `
.lm-root {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  color: var(--id-color-text);
}

/* 기호 막대는 고정하지 않는다. 고정하면 Host의 화면 제목 줄(이것도 위에 붙는다)과 겹쳐 그 단추를 가린다. */
.lm-palette {
  display: flex;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: thin;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) 0;
  background: var(--id-color-surface);
  border-bottom: var(--border-width, 1px) solid var(--id-color-border-subtle);
}

.lm-palette > * {
  flex: none;
}

.lm-palette-sep {
  width: var(--border-width, 1px);
  align-self: stretch;
  margin: 0 var(--space-1);
  background: var(--id-color-border-subtle);
}

.lm-palette-label {
  font-size: var(--font-size-xs);
  color: var(--id-color-text-muted);
  margin-right: var(--space-1);
}

.lm-sheet {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.lm-title {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin: 0 0 var(--space-2);
  padding: var(--space-1) var(--space-2);
  border: var(--border-width, 1px) solid transparent;
  border-radius: var(--id-radius-sm);
  background: transparent;
  color: var(--id-color-text);
  font: inherit;
  font-size: var(--font-size-xl);
  font-weight: var(--font-weight-semibold);
}

.lm-row {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--space-1);
  min-width: 0;
  border-radius: var(--id-radius-sm);
}

.lm-row:hover,
.lm-row:focus-within {
  background: var(--id-color-surface-subtle);
}

.lm-row-actions {
  display: flex;
  align-items: center;
  padding-top: 2px;
  opacity: 0;
}

.lm-row:hover .lm-row-actions,
.lm-row:focus-within .lm-row-actions,
.lm-row-actions[data-open="true"] {
  opacity: 1;
}

.lm-calc-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.lm-calc {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--space-3);
  min-width: 0;
}

.lm-field {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin: 0;
  padding: var(--space-1) var(--space-2);
  border: var(--border-width, 1px) solid transparent;
  border-radius: var(--id-radius-sm);
  background: transparent;
  color: var(--id-color-text);
  font: inherit;
  font-size: var(--font-size-md);
  line-height: 1.5;
}

.lm-title:hover,
.lm-field:hover {
  border-color: var(--id-color-border-subtle);
}

.lm-title:focus,
.lm-field:focus {
  outline: none;
  border-color: var(--id-color-border-focus);
  background: var(--id-color-surface);
}

.lm-title::placeholder,
.lm-field::placeholder {
  color: var(--id-color-text-subtle);
}

.lm-field-calc {
  font-family: var(--font-family-mono);
  font-size: var(--font-size-sm);
  line-height: 1.75;
}

.lm-field-calc[aria-invalid="true"] {
  border-left-color: var(--id-color-danger);
}

.lm-field-heading {
  font-weight: var(--font-weight-semibold);
  font-size: var(--font-size-lg);
  margin-top: var(--space-3);
}

.lm-field-heading[data-level="1"] {
  font-size: var(--font-size-xl);
  margin-top: var(--space-4);
}

.lm-field-paragraph {
  display: block;
  resize: none;
  overflow: hidden;
  color: var(--id-color-text);
}

.lm-result {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: var(--space-1) 0;
  overflow-wrap: anywhere;
}

.lm-math-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--space-2);
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}

.lm-math math {
  font-family: "Cambria Math", "STIX Two Math", "Latin Modern Math", math;
  font-size: var(--font-size-lg);
  color: var(--id-color-text);
}

.lm-value math {
  color: var(--id-color-accent);
}

.lm-value {
  white-space: nowrap;
}

.lm-error {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--id-color-danger);
}

.lm-fixed {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2);
  margin: var(--space-1) 0;
  padding: var(--space-1) var(--space-2);
  border-left: 2px solid var(--id-color-border);
  color: var(--id-color-text-muted);
  font-size: var(--font-size-sm);
  min-width: 0;
}

.lm-fixed-label {
  flex: none;
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-medium);
  color: var(--id-color-text-muted);
}

.lm-fixed-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.lm-add {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-3) 0 var(--space-6);
}

.lm-menu {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 11rem;
}

.lm-menu > * {
  justify-content: flex-start;
}

.lm-menu-separator {
  height: var(--border-width, 1px);
  margin: var(--space-1) 0;
  background: var(--id-color-border-subtle);
}

.lm-icon {
  width: 16px;
  height: 16px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* 가벼운 안내: 재정의, 단위로 읽은 이름, 다른 절의 정의 */
.lm-notes {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 var(--space-2) var(--space-1);
  min-width: 0;
}

.lm-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
  margin: 0;
  font-size: var(--font-size-xs);
  color: var(--id-color-text-muted);
  overflow-wrap: anywhere;
}

.lm-note[data-kind="redefine"],
.lm-note[data-kind="unit-name"] {
  color: var(--id-color-warning, var(--id-color-text-muted));
}

.lm-note > button {
  min-height: 0;
  height: auto;
  padding: 0 var(--space-1);
  font-size: var(--font-size-xs);
}

/* 소제목과 접기 */
.lm-heading {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
}

.lm-row-heading .lm-field-heading {
  flex: 1;
}

.lm-row-heading[data-level="1"] .lm-heading {
  margin-top: var(--space-4);
}

.lm-row-heading .lm-heading .lm-field-heading {
  margin-top: 0;
}

.lm-row-heading:not([data-level="1"]) .lm-heading {
  margin-top: var(--space-3);
}

.lm-fold-summary {
  flex: none;
  font-size: var(--font-size-xs);
  color: var(--id-color-text-muted);
  padding-right: var(--space-2);
}

.lm-fold-errors {
  color: var(--id-color-danger);
}

.lm-toc {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 14rem;
  max-width: min(28rem, 80vw);
}

.lm-toc > * {
  justify-content: flex-start;
  text-align: start;
}

.lm-toc-item {
  display: inline-block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

/* 계산 표 */
.lm-table {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
  margin: var(--space-1) 0;
  padding: var(--space-1) var(--space-2);
}

.lm-table-scroll {
  max-width: 100%;
  overflow-x: auto;
}

.lm-grid {
  border-collapse: collapse;
  font-size: var(--font-size-sm);
}

.lm-grid th,
.lm-grid td {
  padding: 0;
  border: var(--border-width, 1px) solid var(--id-color-border-subtle);
  vertical-align: top;
  text-align: start;
  font-weight: var(--font-weight-normal, 400);
}

.lm-grid-index {
  min-width: 2rem;
  padding: var(--space-1) var(--space-2) !important;
  color: var(--id-color-text-muted);
  font-size: var(--font-size-xs);
  text-align: end !important;
  font-variant-numeric: tabular-nums;
  background: var(--id-color-surface-subtle);
}

.lm-grid-head {
  background: var(--id-color-surface-subtle);
}

.lm-grid-head[data-formula="true"],
.lm-grid-cell[data-kind="formula"] {
  background: var(--id-color-surface-subtle);
}

.lm-head-fields {
  display: flex;
  flex-direction: column;
}

.lm-cell-input,
.lm-cell-output {
  display: block;
  width: 9rem;
  min-width: 0;
  box-sizing: border-box;
  margin: 0;
  padding: var(--space-1) var(--space-2);
  border: var(--border-width, 1px) solid transparent;
  background: transparent;
  color: var(--id-color-text);
  font: inherit;
  font-family: var(--font-family-mono);
  font-size: var(--font-size-sm);
  line-height: 1.5;
  text-overflow: ellipsis;
}

.lm-cell-output {
  min-height: calc(1.5em + 2 * var(--space-1) + 2px);
  overflow: hidden;
  white-space: nowrap;
}

.lm-head-name {
  font-family: inherit;
  font-weight: var(--font-weight-semibold);
}

.lm-head-unit {
  color: var(--id-color-text-muted);
}

.lm-head-formula {
  width: 12rem;
}

.lm-cell-input::placeholder {
  color: var(--id-color-text-subtle);
  font-weight: var(--font-weight-normal, 400);
}

.lm-cell-input:hover {
  border-color: var(--id-color-border-subtle);
}

.lm-cell-input:focus,
.lm-cell-output:focus {
  outline: none;
  border-color: var(--id-color-border-focus);
  background: var(--id-color-surface);
}

.lm-grid-cell[data-selected="true"] {
  box-shadow: inset 0 0 0 1px var(--id-color-border-focus);
}

.lm-grid-cell[data-kind="expr"] .lm-cell-input {
  color: var(--id-color-accent);
}

.lm-cell-input[aria-invalid="true"],
.lm-cell-output[aria-invalid="true"] {
  border-left-color: var(--id-color-danger);
  color: var(--id-color-danger);
}

.lm-cell-output[data-tone="true"] {
  color: var(--id-color-success, var(--id-color-text));
}

.lm-cell-output[data-tone="false"] {
  color: var(--id-color-danger);
}

.lm-cell-error {
  max-width: 12rem;
  margin: 0;
  padding: 0 var(--space-2) var(--space-1);
  font-size: var(--font-size-xs);
  color: var(--id-color-danger);
  overflow-wrap: anywhere;
}

.lm-table-foot {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}

.lm-table-detail {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-4);
  max-width: 100%;
  overflow-x: auto;
  font-size: var(--font-size-sm);
}

.lm-detail-item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.lm-detail-label,
.lm-detail-input {
  font-size: var(--font-size-xs);
  color: var(--id-color-text-muted);
}

/* 좁은 폭에서는 결과를 식 아래에 둔다. 기본 규칙보다 뒤에 둔다. */
@container (max-width: 44rem) {
  .lm-calc {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
  .lm-result {
    padding-left: var(--space-4);
    padding-bottom: var(--space-1);
  }
}

.lm-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

/* 열벡터·조건식의 행이 서로 닿지 않게 위아래로 조금 띄운다. */
.lm-root math mtd {
  padding-block: 2px;
}

/* 조건식(if)·묶음식은 왼쪽에 맞추고, 값과 조건 칸 사이를 띄운다(브라우저가 columnspacing을 쓰지 않는다). */
.lm-root math mtable[columnalign="left"] > mtr > mtd {
  text-align: left;
}

.lm-root math mtd + mtd {
  padding-inline-start: 1em;
}

/* 수식 도구 모음과 계산 표가 옆으로 더 있을 때 그쪽 가장자리를 흐리게 해 알린다.
   스크롤 위치를 따라가는 애니메이션이라 상태를 두지 않고, 넘치지 않으면 아무 효과가 없다. */
@property --lm-edge-start {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}

@property --lm-edge-end {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}

@keyframes lm-scroll-edge {
  0% { --lm-edge-start: 0px; --lm-edge-end: 1.5rem; }
  4%, 96% { --lm-edge-start: 1.5rem; --lm-edge-end: 1.5rem; }
  100% { --lm-edge-start: 1.5rem; --lm-edge-end: 0px; }
}

@supports (animation-timeline: scroll()) {
  .lm-root .lm-palette,
  .lm-root .lm-table-scroll {
    animation: lm-scroll-edge linear both;
    animation-timeline: scroll(self inline);
    mask-image: linear-gradient(to right, transparent, #000 var(--lm-edge-start), #000 calc(100% - var(--lm-edge-end)), transparent);
  }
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
  margin: 0 0 var(--space-3);
  padding: var(--space-2);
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
  font-family: var(--font-mono, monospace);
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
