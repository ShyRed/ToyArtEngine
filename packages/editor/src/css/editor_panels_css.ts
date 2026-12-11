/**
 * The editor's panel CSS (M22 §6.2): controls, the hierarchy, Inspector v2 (axis bars, swatches,
 * mixed values), the History panel, the asset grid, tool panels and the dialogs. Tokens only, like
 * {@link "./editor_css.ts"}.
 *
 * @module
 */

/** Panel rules, appended to the shell rules in `EDITOR_CSS`. */
export const EDITOR_PANELS_CSS = `
[data-toyart-editor] button,
[data-toyart-editor] select,
[data-toyart-editor] input,
[data-toyart-editor] textarea {
  font: inherit;
  min-height: 24px;
  box-sizing: border-box;
  background: var(--toy-field-bg);
  color: var(--toy-field-fg);
  border: 1px solid var(--toy-field-border);
  border-radius: var(--toy-radius-s);
}
[data-toyart-editor] button { cursor: pointer; padding: 0 var(--toy-space-2); }
[data-toyart-editor] button[aria-pressed="true"] {
  background: var(--toy-color-accent);
  color: var(--toy-color-on-accent);
}
[data-toyart-editor] button:disabled { opacity: 0.5; cursor: default; }
[data-toyart-editor] :focus-visible {
  outline: var(--toy-focus-ring-width) solid var(--toy-focus-ring-color);
  outline-offset: var(--toy-focus-ring-offset);
}
[data-toyart-editor] .tae-tooltip {
  padding: 2px var(--toy-space-2);
  background: var(--toy-tooltip-bg);
  color: var(--toy-tooltip-fg);
  border-radius: var(--toy-radius-s);
}
[data-toyart-editor] .tae-tab[aria-selected="true"] {
  color: var(--toy-tab-active-fg);
  box-shadow: inset 0 -2px 0 var(--toy-tab-active-bar);
}
[data-toyart-editor] .tae-tab[aria-selected="false"] { color: var(--toy-tab-fg); }
[data-toyart-editor] .tae-layout-switcher { display: flex; gap: 2px; align-items: center; }
[data-toyart-editor] .tae-tree { position: relative; overflow: auto; height: 100%; }
[data-toyart-editor] .tae-row {
  position: absolute;
  left: 0;
  right: 0;
  height: 24px;
  display: flex;
  align-items: center;
  gap: var(--toy-space-1);
  white-space: nowrap;
  cursor: default;
}
[data-toyart-editor] .tae-row[aria-selected="true"] { background: var(--toy-color-selection); }
[data-toyart-editor] .tae-row[data-match="true"] { color: var(--toy-color-accent); }
[data-toyart-editor] .tae-row[aria-disabled="true"] { color: var(--toy-color-text-muted); }
[data-toyart-editor] .tae-row button { min-height: 18px; padding: 0 var(--toy-space-1); }
[data-toyart-editor] .tae-inspector { display: flex; flex-direction: column; gap: var(--toy-space-1); }
[data-toyart-editor] .tae-inspector-search { width: 100%; }
[data-toyart-editor] .tae-section { border-bottom: 1px solid var(--toy-panel-border); padding: var(--toy-space-1) 0; }
[data-toyart-editor] .tae-section-title {
  display: flex;
  gap: var(--toy-space-1);
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
}
[data-toyart-editor] .tae-section-header {
  flex: 1;
  display: flex;
  gap: var(--toy-space-1);
  align-items: center;
  background: transparent;
  border: none;
  font-weight: 600;
  text-align: left;
}
[data-toyart-editor] .tae-field {
  display: grid;
  grid-template-columns: 38% 1fr auto;
  gap: var(--toy-space-1);
  align-items: center;
  margin: 2px 0;
}
[data-toyart-editor] .tae-field label { color: var(--toy-color-text-muted); overflow: hidden; text-overflow: ellipsis; }
[data-toyart-editor] .tae-field label[data-scrub="true"] { cursor: ew-resize; }
[data-toyart-editor] .tae-field input[aria-invalid="true"] { border-color: var(--toy-color-danger); }
[data-toyart-editor] [data-mixed="true"] { font-style: italic; color: var(--toy-color-text-muted); }
[data-toyart-editor] .tae-field-value { min-width: 0; }
[data-toyart-editor] .tae-reset { visibility: hidden; }
[data-toyart-editor] .tae-field:hover .tae-reset,
[data-toyart-editor] .tae-reset:focus-visible { visibility: visible; }
[data-toyart-editor] .tae-vector { display: flex; gap: 2px; }
[data-toyart-editor] .tae-vector input { width: 0; flex: 1; }
[data-toyart-editor] .tae-axis {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: stretch;
  border-left: 3px solid var(--toy-color-text-muted);
  border-radius: var(--toy-radius-s);
}
[data-toyart-editor] .tae-axis[data-axis="x"] { border-left-color: var(--toy-color-axis-x); }
[data-toyart-editor] .tae-axis[data-axis="y"] { border-left-color: var(--toy-color-axis-y); }
[data-toyart-editor] .tae-axis[data-axis="z"] { border-left-color: var(--toy-color-axis-z); }
[data-toyart-editor] .tae-axis input { width: 0; flex: 1; }
[data-toyart-editor] .tae-nested { padding-left: var(--toy-space-2); border-left: 1px solid var(--toy-panel-border); }
[data-toyart-editor] .tae-color-field { position: relative; display: flex; gap: var(--toy-space-1); align-items: center; }
[data-toyart-editor] .tae-swatch {
  width: 24px;
  min-width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--toy-field-border);
  border-radius: var(--toy-radius-s);
}
[data-toyart-editor] .tae-popover {
  position: absolute;
  top: calc(100% + 2px);
  left: 0;
  z-index: 3;
  padding: var(--toy-space-1);
  background: var(--toy-color-surface-raised);
  border: 1px solid var(--toy-panel-border);
  border-radius: var(--toy-radius-s);
}
[data-toyart-editor] .tae-slot-list { display: grid; grid-template-columns: repeat(6, 24px); gap: 2px; }
[data-toyart-editor] .tae-slot-list [aria-selected="true"] { outline: 2px solid var(--toy-color-accent); }
[data-toyart-editor] .tae-history { margin: 0; padding: 0; list-style: none; }
[data-toyart-editor] .tae-history-row { padding: 2px var(--toy-space-1); border-radius: var(--toy-radius-s); cursor: pointer; }
[data-toyart-editor] .tae-history-row[aria-current="true"] { background: var(--toy-color-selection); }
[data-toyart-editor] .tae-history-row[data-redo="true"] { color: var(--toy-color-text-muted); opacity: 0.6; }
[data-toyart-editor] .tae-tool-panel { height: 100%; overflow: auto; }
[data-toyart-editor] .tae-asset-filters { display: flex; flex-wrap: wrap; gap: var(--toy-space-1); align-items: center; }
[data-toyart-editor] .tae-asset-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--tae-tile, 96px), 1fr));
  gap: var(--toy-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
[data-toyart-editor] .tae-asset-list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
[data-toyart-editor] .tae-asset-tile { display: flex; flex-direction: column; align-items: center; gap: 2px; overflow: hidden; }
[data-toyart-editor] .tae-asset-tile img { width: 100%; aspect-ratio: 1; object-fit: contain; }
[data-toyart-editor] .tae-asset-list .tae-asset-tile { flex-direction: row; }
[data-toyart-editor] .tae-asset-list .tae-asset-tile img { width: 32px; }
[data-toyart-editor] .toyart-editor-dialog {
  pointer-events: auto;
  position: absolute;
  top: 12vh;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2;
  width: min(560px, 90%);
  max-height: 76vh;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: var(--toy-space-1);
  padding: var(--toy-space-2);
  background: var(--toy-panel-bg);
  border: 1px solid var(--toy-panel-border);
  border-radius: var(--toy-radius-m);
}
[data-toyart-editor] .toyart-editor-dialog-actions { display: flex; gap: var(--toy-space-1); justify-content: flex-end; flex-wrap: wrap; }
[data-toyart-editor] .toyart-editor-conflict-title,
[data-toyart-editor] .toyart-editor-new-level-title { font-weight: 600; margin: 0; }
[data-toyart-editor] .toyart-editor-diff { margin: 0; padding: 0 0 0 16px; max-height: 30vh; overflow: auto; }
[data-toyart-editor] .toyart-editor-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
[data-toyart-editor] .toyart-editor-list li { display: flex; gap: var(--toy-space-1); align-items: center; flex-wrap: wrap; }
[data-toyart-editor] .toyart-editor-list li[aria-current="true"] { color: var(--toy-color-accent); }
[data-toyart-editor] .toyart-editor-list li[data-severity="error"] .toyart-editor-code { color: var(--toy-color-danger); }
[data-toyart-editor] .toyart-editor-list li[data-severity="warning"] .toyart-editor-code { color: var(--toy-color-warning); }
[data-toyart-editor] .toyart-editor-code { font-family: var(--toy-font-mono); }
[data-toyart-editor] .toyart-editor-toolbar-row { display: flex; gap: var(--toy-space-1); align-items: center; flex-wrap: wrap; margin-bottom: var(--toy-space-1); }
[data-toyart-editor] .toyart-editor-badge {
  padding: 0 var(--toy-space-1);
  border-radius: var(--toy-radius-s);
  background: var(--toy-color-surface-raised);
  color: var(--toy-color-text-muted);
}
[data-toyart-editor] .toyart-editor-active-layer { color: var(--toy-color-accent); }
[data-toyart-editor] .toyart-editor-thumbnail,
[data-toyart-editor] .toyart-editor-glyph { width: 32px; height: 32px; object-fit: contain; flex: none; }
[data-toyart-editor] .toyart-editor-compare { display: flex; gap: var(--toy-space-1); flex-wrap: wrap; }
[data-toyart-editor] .toyart-editor-compare img { width: 96px; height: auto; }
[data-toyart-editor] .toyart-editor-isolation-bar {
  pointer-events: auto;
  position: absolute;
  top: 36px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: var(--toy-space-1);
  align-items: center;
  padding: var(--toy-space-1) var(--toy-space-2);
  background: var(--toy-panel-bg);
  border: 1px solid var(--toy-color-accent);
  border-radius: var(--toy-radius-m);
}
`;
