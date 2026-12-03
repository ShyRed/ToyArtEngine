/**
 * The editor's CSS (M08 §19, E8): one `<style data-toyart-editor>` element. Every selector starts
 * with `[data-toyart-editor]`, so editor rules never reach Game UI. Colours are editor-neutral
 * (dark UI, accent `#FFB020`), not the Game's UI Theme; text is at least 12 px.
 *
 * @module
 */

/** The editor's style sheet text. */
export const EDITOR_CSS = `
[data-toyart-editor] {
  --editor-bg: #1d1f24;
  --editor-panel: #25282e;
  --editor-raised: #2f333a;
  --editor-border: #3b4049;
  --editor-text: #e6e8eb;
  --editor-muted: #9aa1ab;
  --editor-accent: #FFB020;
  --editor-error: #E5484D;
  --editor-warning: #F5A524;
  position: absolute;
  inset: 0;
  pointer-events: none;
  font: 12px/1.4 system-ui, sans-serif;
  color: var(--editor-text);
  z-index: 1;
}
[data-toyart-editor] .tae-toolbar,
[data-toyart-editor] .tae-dock,
[data-toyart-editor] .tae-playbar,
[data-toyart-editor] .tae-modal {
  pointer-events: auto;
}
[data-toyart-editor] .tae-toolbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  padding: 4px 8px;
  background: var(--editor-bg);
  border-bottom: 1px solid var(--editor-border);
}
[data-toyart-editor] .tae-toolbar-group {
  display: flex;
  gap: 2px;
  padding-right: 6px;
  border-right: 1px solid var(--editor-border);
}
[data-toyart-editor] button,
[data-toyart-editor] input,
[data-toyart-editor] select {
  font: inherit;
  font-size: 12px;
  color: var(--editor-text);
  background: var(--editor-raised);
  border: 1px solid var(--editor-border);
  border-radius: 4px;
  padding: 2px 6px;
  min-height: 22px;
}
[data-toyart-editor] button:hover:not(:disabled) { border-color: var(--editor-accent); }
[data-toyart-editor] button:disabled { color: var(--editor-muted); }
[data-toyart-editor] button[aria-pressed="true"] {
  background: var(--editor-accent);
  color: #1d1f24;
}
[data-toyart-editor] :focus-visible {
  outline: 2px solid var(--editor-accent);
  outline-offset: 1px;
}
[data-toyart-editor] .tae-dirty::after { content: " \\2022"; color: var(--editor-accent); }
[data-toyart-editor] .tae-dock {
  position: absolute;
  display: flex;
  flex-direction: column;
  background: var(--editor-panel);
  border: 1px solid var(--editor-border);
  overflow: hidden;
}
[data-toyart-editor] .tae-dock-left { left: 0; top: 34px; bottom: 0; }
[data-toyart-editor] .tae-dock-right { right: 0; top: 34px; bottom: 0; }
[data-toyart-editor] .tae-dock-bottom { left: 0; right: 0; bottom: 0; }
[data-toyart-editor] .tae-dock[data-collapsed="true"] .tae-dock-body { display: none; }
[data-toyart-editor] .tae-dock[data-collapsed="true"] { bottom: auto; }
[data-toyart-editor] .tae-dock-header {
  display: flex;
  gap: 2px;
  align-items: center;
  background: var(--editor-bg);
  border-bottom: 1px solid var(--editor-border);
}
[data-toyart-editor] .tae-dock-body { flex: 1; overflow: auto; padding: 4px; }
[data-toyart-editor] .tae-resize {
  position: absolute;
  background: transparent;
  border: none;
  padding: 0;
  min-height: 0;
}
[data-toyart-editor] .tae-dock-left .tae-resize { right: -3px; top: 0; bottom: 0; width: 6px; cursor: ew-resize; }
[data-toyart-editor] .tae-dock-right .tae-resize { left: -3px; top: 0; bottom: 0; width: 6px; cursor: ew-resize; }
[data-toyart-editor] .tae-dock-bottom .tae-resize { top: -3px; left: 0; right: 0; height: 6px; cursor: ns-resize; }
[data-toyart-editor] .tae-tree { position: relative; overflow: auto; height: 100%; }
[data-toyart-editor] .tae-row {
  position: absolute;
  left: 0;
  right: 0;
  height: 24px;
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  cursor: default;
}
[data-toyart-editor] .tae-row[aria-selected="true"] { background: #4a3a12; }
[data-toyart-editor] .tae-row[data-match="true"] { color: var(--editor-accent); }
[data-toyart-editor] .tae-row[aria-disabled="true"] { color: var(--editor-muted); }
[data-toyart-editor] .tae-row button { min-height: 18px; padding: 0 4px; }
[data-toyart-editor] .tae-section { border-bottom: 1px solid var(--editor-border); padding: 4px 0; }
[data-toyart-editor] .tae-section-title { display: flex; justify-content: space-between; font-weight: 600; }
[data-toyart-editor] .tae-field { display: grid; grid-template-columns: 38% 1fr; gap: 4px; align-items: center; margin: 2px 0; }
[data-toyart-editor] .tae-field label { color: var(--editor-muted); overflow: hidden; text-overflow: ellipsis; }
[data-toyart-editor] .tae-field input[aria-invalid="true"] { border-color: var(--editor-error); }
[data-toyart-editor] .tae-vector { display: flex; gap: 2px; }
[data-toyart-editor] .tae-vector input { width: 0; flex: 1; }
[data-toyart-editor] .tae-nested { padding-left: 8px; border-left: 1px solid var(--editor-border); }
[data-toyart-editor] .tae-gizmos {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}
[data-toyart-editor] .tae-boxselect {
  position: absolute;
  border: 1px dashed var(--editor-accent);
  background: rgba(255, 176, 32, 0.12);
}
[data-toyart-editor] .tae-playbar {
  position: absolute;
  top: 4px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 4px;
  padding: 4px;
  background: var(--editor-bg);
  border: 1px solid var(--editor-border);
  border-radius: 6px;
}
[data-toyart-editor] .tae-modal {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  background: rgba(0, 0, 0, 0.35);
}
[data-toyart-editor] .tae-dialog {
  width: min(520px, 90%);
  background: var(--editor-panel);
  border: 1px solid var(--editor-border);
  border-radius: 6px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
[data-toyart-editor] .tae-palette-list { max-height: 50vh; overflow: auto; margin: 0; padding: 0; list-style: none; }
[data-toyart-editor] .tae-palette-item { display: flex; justify-content: space-between; padding: 3px 6px; border-radius: 4px; }
[data-toyart-editor] .tae-palette-item[aria-selected="true"] { background: var(--editor-raised); }
[data-toyart-editor] .tae-shortcut { color: var(--editor-muted); }
[data-toyart-editor] .tae-mark { color: var(--editor-accent); font-weight: 600; }
[data-toyart-editor] .tae-menu { display: flex; flex-direction: column; gap: 2px; max-height: 240px; overflow: auto; }
[data-toyart-editor] .tae-hidden { display: none; }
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
  gap: 6px;
  padding: 8px;
  background: var(--editor-panel);
  border: 1px solid var(--editor-border);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
[data-toyart-editor] .toyart-editor-dialog-actions { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
[data-toyart-editor] .toyart-editor-conflict-title,
[data-toyart-editor] .toyart-editor-new-level-title { font-weight: 600; margin: 0; }
[data-toyart-editor] .toyart-editor-diff { margin: 0; padding: 0 0 0 16px; max-height: 30vh; overflow: auto; }
[data-toyart-editor] .toyart-editor-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
[data-toyart-editor] .toyart-editor-list li { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
[data-toyart-editor] .toyart-editor-list li[aria-current="true"] { color: var(--editor-accent); }
[data-toyart-editor] .toyart-editor-list li[data-severity="error"] .toyart-editor-code { color: var(--editor-error); }
[data-toyart-editor] .toyart-editor-list li[data-severity="warning"] .toyart-editor-code { color: var(--editor-warning); }
[data-toyart-editor] .toyart-editor-code { font-family: ui-monospace, monospace; }
[data-toyart-editor] .toyart-editor-toolbar-row { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; margin-bottom: 4px; }
[data-toyart-editor] .toyart-editor-badge { padding: 0 4px; border-radius: 3px; background: var(--editor-raised); color: var(--editor-muted); }
[data-toyart-editor] .toyart-editor-active-layer { color: var(--editor-accent); }
[data-toyart-editor] .toyart-editor-thumbnail,
[data-toyart-editor] .toyart-editor-glyph { width: 32px; height: 32px; object-fit: contain; flex: none; }
[data-toyart-editor] .toyart-editor-compare { display: flex; gap: 4px; flex-wrap: wrap; }
[data-toyart-editor] .toyart-editor-compare img { width: 96px; height: auto; }
[data-toyart-editor] .toyart-editor-isolation-bar {
  pointer-events: auto;
  position: absolute;
  top: 36px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 4px 8px;
  background: var(--editor-bg);
  border: 1px solid var(--editor-accent);
  border-radius: 6px;
}
`;

/** Every selector of {@link EDITOR_CSS} (tests check the E8 prefix). */
export function editorCssSelectors(css: string = EDITOR_CSS): string[] {
  const withoutBlocks = css.replace(/\{[^}]*\}/g, "\n");
  return withoutBlocks
    .split(/[,\n]/)
    .map((selector) => selector.trim())
    .filter((selector) => selector !== "");
}
