export default `
.req-root {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  gap: var(--space-3, 12px);
  font-variant-numeric: tabular-nums;
}

.req-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3, 12px);
  padding-bottom: var(--space-3, 12px);
  border-bottom: 1px solid var(--id-color-border-subtle);
  flex-shrink: 0;
}

.req-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2, 8px);
  min-width: 0;
}

.req-counts {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2, 8px);
  font-size: var(--font-size-sm, 14px);
  color: var(--id-color-text);
  white-space: nowrap;
}

.req-count-sep {
  color: var(--id-color-text-subtle, var(--id-color-text-muted));
}

.req-count-num {
  font-weight: var(--font-weight-semibold, 600);
}

.req-count-rem {
  color: var(--id-color-accent);
  font-weight: var(--font-weight-semibold, 600);
}

.req-count-done {
  color: var(--id-color-success);
  font-weight: var(--font-weight-semibold, 600);
}

.req-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2, 8px);
}

.req-filters {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  background: var(--id-color-surface-subtle);
  border: 1px solid var(--id-color-border-subtle);
  border-radius: var(--id-radius-md, 6px);
}

.req-filter-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1, 4px);
  height: var(--size-control-compact, 28px);
  padding: 0 var(--space-3, 12px);
  border: 0;
  border-radius: var(--id-radius-sm, 4px);
  background: transparent;
  color: var(--id-color-text-muted);
  font-family: var(--font-family-sans);
  font-size: var(--font-size-sm, 14px);
  font-weight: var(--font-weight-medium, 500);
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background var(--duration-fast, 120ms) var(--ease-motion, ease), color var(--duration-fast, 120ms) var(--ease-motion, ease);
}

.req-filter-btn:hover {
  color: var(--id-color-text);
  background: var(--id-color-surface-hover, var(--id-color-surface-muted));
}

.req-filter-btn[aria-pressed="true"] {
  background: var(--id-color-surface);
  color: var(--id-color-text);
  font-weight: var(--font-weight-semibold, 600);
  box-shadow: var(--shadow-segment, 0 1px 2px rgba(0, 0, 0, 0.06));
}

.req-filter-btn:focus-visible {
  outline: 2px solid var(--id-color-border-focus, var(--id-color-accent));
  outline-offset: 1px;
}

.req-filter-count {
  font-size: var(--font-size-xs, 12px);
  font-weight: var(--font-weight-normal, 400);
  color: var(--id-color-text-muted);
}

.req-filter-btn[aria-pressed="true"] .req-filter-count {
  color: var(--id-color-accent);
  font-weight: var(--font-weight-semibold, 600);
}

.req-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--space-4, 16px);
  flex: 1;
  min-height: 0;
  min-width: 0;
}

.req-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  gap: var(--space-2, 8px);
}

.req-pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2, 8px);
  min-height: 24px;
  flex-shrink: 0;
}

.req-pane-title {
  font-size: var(--font-size-xs, 12px);
  font-weight: var(--font-weight-semibold, 600);
  color: var(--id-color-text-muted);
  white-space: nowrap;
}

.req-pane-meta {
  font-size: var(--font-size-xs, 12px);
  color: var(--id-color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.req-doc-wrap {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.req-list-wrap {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  border: 1px solid var(--id-color-border-subtle);
  border-radius: var(--id-radius-md, 8px);
  background: var(--id-color-surface);
}

.req-list-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  padding: var(--space-6, 24px);
}

.req-empty-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: var(--space-2, 8px);
}

.req-group {
  border-bottom: 1px solid var(--id-color-border-subtle);
}

.req-group:last-child {
  border-bottom: 0;
}

.req-group-head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2, 8px);
  padding: var(--space-2, 8px) var(--space-4, 16px);
  background: var(--id-color-surface-subtle);
  border-bottom: 1px solid var(--id-color-border-subtle);
}

.req-group-title {
  margin: 0;
  font-size: var(--font-size-xs, 12px);
  font-weight: var(--font-weight-semibold, 600);
  color: var(--id-color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.req-group-count {
  font-size: var(--font-size-xs, 12px);
  color: var(--id-color-text-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.req-row {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2, 8px);
  padding: var(--space-3, 12px) var(--space-4, 16px);
  border-bottom: 1px solid var(--id-color-border-subtle);
  background: transparent;
  cursor: pointer;
  transition: background var(--duration-fast, 120ms) var(--ease-motion, ease);
}

.req-row:last-child {
  border-bottom: 0;
}

.req-row:hover {
  background: var(--id-color-surface-hover, var(--id-color-surface-subtle));
}

.req-row[aria-selected="true"] {
  background: var(--id-color-surface-selected, var(--id-color-surface-subtle));
  box-shadow: inset 3px 0 0 var(--id-color-accent);
}

.req-row:focus-visible {
  outline: 2px solid var(--id-color-border-focus, var(--id-color-accent));
  outline-offset: -2px;
}

.req-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2, 8px);
  flex-wrap: wrap;
}

.req-row-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2, 8px);
  min-width: 0;
}

.req-id {
  font-family: var(--font-family-mono, monospace);
  font-size: var(--font-size-xs, 12px);
  font-weight: var(--font-weight-semibold, 600);
  color: var(--id-color-text-muted);
  white-space: nowrap;
}

.req-conf {
  font-size: var(--font-size-xs, 12px);
  white-space: nowrap;
}

.req-conf-high {
  color: var(--id-color-text-muted);
  font-weight: var(--font-weight-normal, 400);
}

.req-conf-low {
  color: var(--id-color-warning);
  font-weight: var(--font-weight-medium, 500);
}

.req-row-actions {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1, 4px);
  flex-shrink: 0;
  margin-left: auto;
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--duration-fast, 120ms) var(--ease-motion, ease);
}

.req-row:hover .req-row-actions,
.req-row[aria-selected="true"] .req-row-actions,
.req-row:focus-within .req-row-actions,
.req-row[data-active-edit="true"] .req-row-actions {
  opacity: 1;
  pointer-events: auto;
}

.req-row-actions button {
  white-space: nowrap;
}

.req-action-slot {
  display: inline-flex;
}

.req-text {
  margin: 0;
  font-size: var(--font-size-sm, 14px);
  font-weight: var(--font-weight-normal, 400);
  color: var(--id-color-text);
  line-height: 1.55;
  word-break: keep-all;
  overflow-wrap: break-word;
  white-space: pre-wrap;
}

.req-quote {
  margin: 0;
  padding-left: var(--space-2, 8px);
  border-left: 2px solid var(--id-color-border);
  font-size: var(--font-size-xs, 12px);
  color: var(--id-color-text-muted);
  line-height: 1.5;
  word-break: keep-all;
  overflow-wrap: break-word;
  white-space: pre-wrap;
}

.req-quote-only {
  font-size: var(--font-size-sm, 14px);
}

.req-row-issue {
  margin: 0;
  font-size: var(--font-size-xs, 12px);
  color: var(--id-color-danger);
  line-height: 1.45;
  word-break: keep-all;
}

.req-row-warn {
  color: var(--id-color-warning);
}

.req-reason-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1, 4px);
  padding-top: var(--space-2, 8px);
  border-top: 1px solid var(--id-color-border-subtle);
}

.req-reason-label {
  font-size: var(--font-size-xs, 12px);
  color: var(--id-color-text-muted);
  margin-right: var(--space-1, 4px);
  white-space: nowrap;
}

.req-edit-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2, 8px);
}

.req-textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 76px;
  padding: var(--space-2, 8px) var(--space-3, 12px);
  border: 1px solid var(--id-color-border-control, var(--id-color-border));
  border-radius: var(--id-radius-md, 6px);
  background: var(--id-color-surface);
  color: var(--id-color-text);
  font-family: var(--font-family-sans);
  font-size: var(--font-size-sm, 14px);
  line-height: 1.5;
  resize: vertical;
}

.req-textarea[aria-invalid="true"] {
  border-color: var(--id-color-danger);
}

.req-textarea:focus-visible {
  outline: 2px solid var(--id-color-border-focus, var(--id-color-accent));
  outline-offset: 1px;
}

.req-edit-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2, 8px);
}

@media (prefers-reduced-motion: reduce) {
  .req-row,
  .req-row-actions,
  .req-filter-btn {
    transition: none;
  }
}

@media (max-width: 900px) {
  .req-split {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(220px, 1fr) minmax(260px, 1.15fr);
  }
}
`;
