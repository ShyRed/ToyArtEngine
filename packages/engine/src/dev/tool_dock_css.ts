/**
 * The Tool Dock's own layout CSS (M22 §12.3), after the Studio Theme CSS in the dock's style
 * element. Colours come only from component and semantic tokens (M22 invariant 1); the tab strip,
 * tabs, icon buttons and tooltips are the shared Studio classes (`tae-tabs`, `tae-tab`,
 * `tae-icon-button`, `tae-tooltip`).
 *
 * While the dock shows, the `dev` layer stretches to the full height of the Overlay's right edge,
 * so the dock is a right-hand column with `pointer-events: auto` on itself only.
 *
 * Internal module (dev and automation builds).
 *
 * @module
 */

/** The dock's CSS, every selector scoped under `[data-toyart-tool-dock]` or the dev layer. */
export const TOOL_DOCK_CSS = `
[data-toy-layer="dev"]:has(> [data-toyart-tool-dock]:not([hidden])) {
  inset: 0 0 0 auto;
  max-height: none;
  overflow: visible;
}
[data-toyart-tool-dock] {
  position: relative;
  box-sizing: border-box;
  flex: 1 1 auto;
  min-height: 0;
  width: min(var(--tae-tool-dock-width, 360px), 90vw);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  pointer-events: auto;
  background: var(--toy-panel-bg);
  color: var(--toy-panel-fg);
  border-left: 1px solid var(--toy-panel-border);
  font-family: var(--toy-font-ui);
  font-size: 12px;
}
[data-toyart-tool-dock][hidden] { display: none; }
[data-toyart-tool-dock] .tae-tool-dock__edge {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -3px;
  width: 6px;
  cursor: ew-resize;
  touch-action: none;
}
[data-toyart-tool-dock] .tae-tool-dock__edge:focus-visible {
  outline: 2px solid var(--toy-focus-ring-color);
  outline-offset: -2px;
}
[data-toyart-tool-dock] .tae-tool-dock__tabs {
  display: flex;
  align-items: stretch;
  min-height: 28px;
  overflow-x: auto;
  border-bottom: 1px solid var(--toy-panel-border);
}
[data-toyart-tool-dock] .tae-tool-dock__tab {
  position: relative;
  display: flex;
  align-items: center;
}
[data-toyart-tool-dock] .tae-tool-dock__tab .tae-tooltip {
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 1;
  white-space: nowrap;
}
[data-toyart-tool-dock] .tae-tool-dock__body {
  min-height: 0;
  overflow: auto;
}
[data-toyart-tool-dock] .tae-tool-dock__body > * { height: 100%; }
`;
