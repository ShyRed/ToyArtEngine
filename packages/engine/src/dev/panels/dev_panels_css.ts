/**
 * The layout CSS of the engine tool panels (M22 §12.4): Dev Tools, profiler, Network and console.
 * It adds only what the shared Studio classes (`tae-section`, `tae-row`, `tae-field`,
 * `tae-icon-button`) leave open: panel padding, the console log, the traffic table and the
 * profiler's value column. Colours come only from tokens (M22 invariant 1); every selector is
 * scoped under `[data-toyart-studio]`, which the Tool Dock and the editor root set.
 *
 * Each panel mounts its own copy ({@link devPanelStyle}), so a panel looks the same in the Tool
 * Dock and in the editor's docks.
 *
 * Internal module (dev and automation builds).
 *
 * @module
 */

/** The panels' CSS. */
export const DEV_PANELS_CSS = `
[data-toyart-studio] .toy-dev-panel {
  box-sizing: border-box;
  display: grid;
  align-content: start;
  gap: var(--toy-space-2);
  padding: var(--toy-space-2);
  min-height: 100%;
  font-family: var(--toy-font-ui);
  color: var(--toy-panel-fg);
}
[data-toyart-studio] .toy-dev-panel h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
[data-toyart-studio] .toy-dev-panel .tae-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--toy-space-3);
  min-height: 24px;
}
[data-toyart-studio] .toy-dev-panel__buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--toy-space-1);
}
[data-toyart-studio] .toy-dev-panel input[type="number"] { width: 5rem; }
[data-toyart-studio] .tae-tooltip-anchor {
  position: relative;
  display: inline-flex;
}
[data-toyart-studio] .tae-tooltip-anchor > .tae-tooltip {
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 1;
  white-space: nowrap;
}
[data-toyart-studio] .tae-tooltip[hidden] { display: none; }
[data-toyart-studio] .toy-dev-profiler__value,
[data-toyart-studio] .toy-dev-network__table,
[data-toyart-studio] .toy-dev-console__log {
  font-family: var(--toy-font-mono);
  font-variant-numeric: tabular-nums;
}
[data-toyart-studio] .toy-dev-profiler__label,
[data-toyart-studio] .toy-dev-panel .tae-row > span:first-child {
  color: var(--toy-color-text-muted);
}
[data-toyart-studio] .toy-dev-network__table {
  border-collapse: collapse;
  font-size: 11px;
}
[data-toyart-studio] .toy-dev-network__table th,
[data-toyart-studio] .toy-dev-network__table td {
  padding: 2px var(--toy-space-1);
  text-align: start;
  border-bottom: 1px solid var(--toy-panel-border);
}
[data-toyart-studio] .toy-dev-console {
  grid-template-rows: minmax(0, 1fr) auto;
  height: 100%;
}
[data-toyart-studio] .toy-dev-console__log {
  min-height: 6rem;
  overflow-y: auto;
  white-space: pre-wrap;
  font-size: 12px;
  line-height: 1.4;
  background: var(--toy-field-bg);
  color: var(--toy-field-fg);
  border: 1px solid var(--toy-field-border);
  padding: var(--toy-space-1);
}
`;

/** What {@link devPanelStyle} needs from a document. */
export interface StyleDocument {
  createElement(tag: "style"): HTMLElement;
}

/** A `<style>` element with {@link DEV_PANELS_CSS}, for a panel's root. */
export function devPanelStyle(document: StyleDocument): HTMLElement {
  const style = document.createElement("style");
  style.setAttribute("data-toyart-dev-panels-css", "");
  style.textContent = DEV_PANELS_CSS;
  return style;
}
