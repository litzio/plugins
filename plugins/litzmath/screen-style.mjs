// 리츠매스 화면의 자체 CSS. 모든 규칙은 .lm-root 아래에만 적용한다.
export default `
.lm-root {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  color: var(--id-color-text);
}

.lm-palette {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) 0;
  background: var(--id-color-surface);
  border-bottom: var(--border-width, 1px) solid var(--id-color-border-subtle);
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
  align-items: baseline;
  column-gap: var(--space-2);
  min-width: 0;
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
`;
