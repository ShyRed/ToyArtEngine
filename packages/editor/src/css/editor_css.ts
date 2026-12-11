/**
 * The editor's CSS (M08 §19, E8; M22 §6.2): one `<style>` element after the Studio Theme CSS.
 * Every selector starts with `[data-toyart-editor]`, so editor rules never reach Game UI. Colours,
 * spacing, type and radii come only from the semantic and component Design Tokens the Studio
 * Theme defines on `[data-toyart-studio]` (the editor root carries both attributes); no literal
 * colour appears here (the literal colour lint checks it). Text is at least 12 px. The shared
 * Studio components (icon buttons, tooltips, tabs) get their look from the Studio CSS; this file
 * adds the editor's layout around them.
 *
 * @module
 */

import { EDITOR_PANELS_CSS } from "./editor_panels_css.ts";

/** The shell: root, toolbars, docks, groups, splitters, status bar, drop preview. */
const EDITOR_SHELL_CSS = `
[data-toyart-editor] {
  position: absolute;
  inset: 0;
  pointer-events: none;
  font: 12px/1.4 var(--toy-font-ui);
  color: var(--toy-color-text);
  z-index: 1;
}
[data-toyart-editor] .tae-toolbar,
[data-toyart-editor] .tae-viewport-toolbar,
[data-toyart-editor] .tae-dock,
[data-toyart-editor] .tae-status-bar,
[data-toyart-editor] .tae-playbar,
[data-toyart-editor] .tae-modal {
  pointer-events: auto;
}
[data-toyart-editor] .tae-toolbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 34px;
  box-sizing: border-box;
  display: flex;
  gap: var(--toy-space-1);
  align-items: center;
  padding: 0 var(--toy-space-2);
  background: var(--toy-panel-bg);
  border-bottom: 1px solid var(--toy-panel-border);
}
[data-toyart-editor] .tae-toolbar-group {
  display: flex;
  gap: 2px;
  align-items: center;
  padding-right: var(--toy-space-1);
  border-right: 1px solid var(--toy-panel-border);
}
[data-toyart-editor] .tae-toolbar-spacer { flex: 1; }
[data-toyart-editor] .tae-toolbar-separator {
  width: 1px;
  align-self: stretch;
  margin: 2px var(--toy-space-1);
  background: var(--toy-panel-border);
}
[data-toyart-editor] .tae-problem-counts { display: flex; gap: var(--toy-space-1); align-items: center; }
[data-toyart-editor] .tae-viewport-toolbar {
  position: absolute;
  top: 42px;
  left: calc(var(--tae-dock-left, 0px) + 8px);
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  align-items: center;
  max-width: calc(100% - var(--tae-dock-left, 0px) - var(--tae-dock-right, 0px) - 16px);
  padding: 2px;
  background: var(--toy-panel-bg);
  border: 1px solid var(--toy-panel-border);
  border-radius: var(--toy-radius-m);
}
[data-toyart-editor] .tae-icon-button {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  min-height: 28px;
  padding: 0;
}
[data-toyart-editor] .tae-icon-button .tae-tooltip {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  pointer-events: none;
  z-index: 3;
}
[data-toyart-editor] .tae-icon { flex: none; }
[data-toyart-editor] .tae-dirty::after {
  content: "";
  position: absolute;
  top: 3px;
  right: 3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--toy-color-accent);
}
[data-toyart-editor] .tae-dock {
  position: absolute;
  display: flex;
  flex-direction: column;
  background: var(--toy-panel-bg);
  color: var(--toy-panel-fg);
  border: 1px solid var(--toy-panel-border);
  overflow: hidden;
}
[data-toyart-editor] .tae-dock-left { left: 0; top: 34px; bottom: 24px; }
[data-toyart-editor] .tae-dock-right { right: 0; top: 34px; bottom: 24px; }
[data-toyart-editor] .tae-dock-bottom {
  left: var(--tae-dock-left, 0px);
  right: var(--tae-dock-right, 0px);
  bottom: 24px;
}
[data-toyart-editor] .tae-dock[data-collapsed="true"] { bottom: auto; }
[data-toyart-editor] .tae-dock-bottom[data-collapsed="true"] { bottom: 24px; }
[data-toyart-editor] .tae-dock[data-collapsed="true"] .tae-dock-body { display: none; }
[data-toyart-editor] .tae-dock-header {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
}
[data-toyart-editor] .tae-dock-groups { flex: 1; min-height: 0; display: flex; flex-direction: column; }
[data-toyart-editor] .tae-dock-groups-row { flex-direction: row; }
[data-toyart-editor] .tae-group { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
[data-toyart-editor] .tae-tabs {
  display: flex;
  gap: 2px;
  align-items: center;
  min-height: 28px;
  padding-right: 32px;
  background: var(--toy-color-surface-sunken);
  border-bottom: 1px solid var(--toy-panel-border);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
[data-toyart-editor] .tae-tab {
  display: inline-flex;
  flex: 0 1 auto;
  gap: var(--toy-space-1);
  align-items: center;
  white-space: nowrap;
  min-width: 0;
  min-height: 28px;
}
[data-toyart-editor] .tae-tab[aria-selected="true"] { flex-shrink: 0; }
[data-toyart-editor] .tae-tab > svg,
[data-toyart-editor] .tae-tabs > :not(.tae-tab) { flex: none; }
[data-toyart-editor] .tae-tab > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
[data-toyart-editor] .tae-dock-body { flex: 1; min-height: 0; overflow: auto; padding: var(--toy-space-1); }
[data-toyart-editor] .tae-tab-menu { position: absolute; z-index: 2; }
[data-toyart-editor] .tae-splitter {
  flex: none;
  background: var(--toy-panel-border);
}
[data-toyart-editor] .tae-dock-groups > .tae-splitter { height: 4px; cursor: ns-resize; }
[data-toyart-editor] .tae-dock-groups-row > .tae-splitter { width: 4px; height: auto; cursor: ew-resize; }
[data-toyart-editor] .tae-resize { position: absolute; background: transparent; }
/* Inside the dock's edge: the dock clips its content, so a handle half outside lost half its grip. */
[data-toyart-editor] .tae-dock-left .tae-resize { right: 0; top: 0; bottom: 0; width: 6px; cursor: ew-resize; }
[data-toyart-editor] .tae-dock-right .tae-resize { left: 0; top: 0; bottom: 0; width: 6px; cursor: ew-resize; }
[data-toyart-editor] .tae-dock-bottom .tae-resize { top: 0; left: 0; right: 0; height: 6px; cursor: ns-resize; }
[data-toyart-editor] .tae-status-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 24px;
  box-sizing: border-box;
  display: flex;
  gap: var(--toy-space-4);
  align-items: center;
  padding: 0 var(--toy-space-2);
  background: var(--toy-panel-bg);
  color: var(--toy-color-text-muted);
  border-top: 1px solid var(--toy-panel-border);
  white-space: nowrap;
  overflow: hidden;
}
[data-toyart-editor] .tae-status-bar [data-dirty="true"] { color: var(--toy-color-accent); }
[data-toyart-editor] .tae-status-bar [data-status="fps"] { min-width: 7ch; font-variant-numeric: tabular-nums; }
[data-toyart-editor] .tae-status-bar [data-status="connection"] { min-width: calc(16ch + 1.5em); font-variant-numeric: tabular-nums; }
[data-toyart-editor] .tae-drop-preview {
  position: fixed;
  pointer-events: none;
  box-sizing: border-box;
  border: 2px solid var(--toy-color-accent);
  border-radius: var(--toy-radius-s);
  z-index: 4;
}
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
  border: 1px dashed var(--toy-color-accent);
  background: var(--toy-color-selection);
  opacity: 0.4;
}
[data-toyart-editor] .tae-playbar {
  position: absolute;
  top: 4px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: var(--toy-space-1);
  align-items: center;
  padding: var(--toy-space-1);
  background: var(--toy-panel-bg);
  border: 1px solid var(--toy-panel-border);
  border-radius: var(--toy-radius-m);
}
[data-toyart-editor] .tae-modal {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  background: var(--toy-color-backdrop);
}
[data-toyart-editor] .tae-dialog {
  width: min(520px, 90%);
  background: var(--toy-panel-bg);
  border: 1px solid var(--toy-panel-border);
  border-radius: var(--toy-radius-m);
  padding: var(--toy-space-2);
  display: flex;
  flex-direction: column;
  gap: var(--toy-space-1);
}
[data-toyart-editor] .tae-palette-list { max-height: 50vh; overflow: auto; margin: 0; padding: 0; list-style: none; }
[data-toyart-editor] .tae-palette-item { display: flex; justify-content: space-between; padding: 3px 6px; border-radius: var(--toy-radius-s); }
[data-toyart-editor] .tae-palette-item[aria-selected="true"] { background: var(--toy-color-selection); }
[data-toyart-editor] .tae-shortcut { color: var(--toy-color-text-muted); }
[data-toyart-editor] .tae-mark { color: var(--toy-color-accent); font-weight: 600; }
[data-toyart-editor] .tae-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 240px;
  overflow: auto;
  padding: var(--toy-space-1);
  background: var(--toy-color-surface-raised);
  border: 1px solid var(--toy-panel-border);
  border-radius: var(--toy-radius-s);
}
[data-toyart-editor] .tae-hidden { display: none; }
`;

/** The editor's style sheet text. */
export const EDITOR_CSS: string = EDITOR_SHELL_CSS + EDITOR_PANELS_CSS;

/** Every selector of {@link EDITOR_CSS} (tests check the E8 prefix). */
export function editorCssSelectors(css: string = EDITOR_CSS): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "\n");
  const withoutBlocks = withoutComments.replace(/\{[^}]*\}/g, "\n");
  return withoutBlocks
    .split(/[,\n]/)
    .map((selector) => selector.trim())
    .filter((selector) => selector !== "");
}
