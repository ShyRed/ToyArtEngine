/**
 * The shared Studio component CSS (EDT-27, M22 contract §6.1, §6.2): the class names every engine
 * tool builds on (the editor's panels, the Tool Dock, the profiler, the console). Every selector is
 * scoped under `[data-toyart-studio]`, and every value reads semantic or component tokens, so the
 * rules follow the Studio variant. Part of `studioThemeCss()`.
 *
 * Shared classes (prefix `tae-`, "ToyArt editor"):
 *
 * | Class                                   | What                                                                 |
 * | --------------------------------------- | -------------------------------------------------------------------- |
 * | `tae-panel`                             | a panel surface: panel background, text colour, 1 px border          |
 * | `tae-surface-raised` / `-sunken`        | a raised card or row / a sunken well                                 |
 * | `tae-icon`                              | an inline icon (`<svg>` or `<toy-icon>`), 16 px, `currentColor`      |
 * | `tae-icon-button` (+ `--small`)         | a 28 px (24 px) square icon button; `aria-pressed="true"` = on       |
 * | `tae-button` (+ `--primary`)            | a text button, 24 px high; the primary one is the accent             |
 * | `tae-toolbar`, `tae-separator`          | a 32 px row of icon buttons; a 1 px divider inside it                |
 * | `tae-tooltip`, `tae-kbd`                | the tooltip bubble (label + shortcut, §8.3); a shortcut key chip     |
 * | `tae-tabs`, `tae-tab`                   | a 28 px tab strip; `aria-selected="true"` marks the active tab       |
 * | `tae-field` (+ `--mono`, `--mixed`)     | input, select or textarea; mono for numbers; the mixed state (§9)    |
 * | `tae-row` (+ `__label`, `__value`)      | a 24 px list or property row; `aria-selected="true"` = selected      |
 * | `tae-section` (+ `__header`, `__body`)  | a collapsible group with a small uppercase header                    |
 * | `tae-muted`, `tae-mono`                 | secondary text; JetBrains Mono numbers and code                      |
 *
 * Scrollbars are thin with `--toy-scrollbar-thumb`. The one focus ring (2 px accent, 1 px offset)
 * shows on `:focus-visible` and on every focused element while `data-toy-input` is `keyboard` or
 * `gamepad` (on the Studio root or an ancestor).
 *
 * @module
 */

/** The scope every Studio rule starts with. */
export const STUDIO_SCOPE = "[data-toyart-studio]";

const S = STUDIO_SCOPE;

// One template literal (no call at module level), so a bundle without the Studio Theme drops it.
const FOCUS_TARGETS = `${S} :focus-visible, ${S}[data-toy-input="keyboard"] :focus, ` +
  `${S}[data-toy-input="gamepad"] :focus, [data-toy-input="keyboard"] ${S} :focus, ` +
  `[data-toy-input="gamepad"] ${S} :focus`;

const BASE = `${S} {
  font-family: var(--toy-font-ui); font-size: var(--toy-text-s); line-height: 1.4;
  color: var(--toy-color-text); letter-spacing: normal;
  scrollbar-color: var(--toy-scrollbar-thumb) transparent; scrollbar-width: thin;
}
${S} *::-webkit-scrollbar { width: 8px; height: 8px; }
${S} *::-webkit-scrollbar-thumb { background: var(--toy-scrollbar-thumb); border-radius: 4px; }
${S} *::-webkit-scrollbar-track { background: transparent; }
${FOCUS_TARGETS} {
  outline: var(--toy-focus-ring-width) solid var(--toy-focus-ring-color);
  outline-offset: var(--toy-focus-ring-offset);
}
[data-toy-reduce-motion="true"] ${S}, ${S}[data-toy-reduce-motion="true"] {
  --toy-p-motion-fast: 0ms; --toy-p-motion-base: 0ms; --toy-p-motion-slow: 0ms;
}
${S} .tae-panel {
  background: var(--toy-panel-bg); color: var(--toy-panel-fg);
  border: var(--toy-border-width) solid var(--toy-panel-border);
}
${S} .tae-surface-raised { background: var(--toy-color-surface-raised); }
${S} .tae-surface-sunken { background: var(--toy-color-surface-sunken); }
${S} .tae-muted { color: var(--toy-color-text-muted); }
${S} .tae-mono { font-family: var(--toy-font-mono); font-variant-numeric: tabular-nums; }
${S} .tae-icon, ${S} toy-icon { display: inline-block; width: 16px; height: 16px; flex: none; color: inherit; }
${S} toy-icon > svg, ${S} .tae-icon > svg { display: block; width: 100%; height: 100%; }
`;

const BUTTONS = `${S} .tae-icon-button {
  box-sizing: border-box; display: inline-grid; place-items: center; width: 28px; height: 28px;
  padding: 0; border: 0; border-radius: var(--toy-radius-m); background: transparent;
  color: var(--toy-color-text-muted); cursor: pointer;
}
${S} .tae-icon-button--small { width: 24px; height: 24px; }
${S} .tae-icon-button:hover { background: var(--toy-color-surface-raised); color: var(--toy-color-text); }
${S} .tae-icon-button[aria-pressed="true"] { background: var(--toy-color-selection); color: var(--toy-color-accent); }
${S} .tae-icon-button:disabled, ${S} .tae-button:disabled { opacity: 0.45; cursor: default; }
${S} .tae-button {
  box-sizing: border-box; height: 24px; padding: 0 var(--toy-space-2);
  font: inherit; color: var(--toy-button-fg); cursor: pointer;
  background: var(--toy-color-surface-raised); border: var(--toy-border-width) solid var(--toy-button-border);
  border-radius: var(--toy-radius-m);
}
${S} .tae-button--primary {
  background: var(--toy-color-accent); color: var(--toy-color-on-accent); border-color: var(--toy-color-accent);
  font-weight: 600;
}
${S} .tae-toolbar { display: flex; align-items: center; gap: 2px; min-height: 32px; padding: 0 var(--toy-space-1); }
${S} .tae-separator { align-self: stretch; width: 1px; margin: var(--toy-space-1); background: var(--toy-color-border); }
`;

const TOOLTIPS_TABS = `${S} .tae-tooltip {
  position: fixed; z-index: 1000; max-width: 280px; padding: var(--toy-space-1) var(--toy-space-2);
  border-radius: var(--toy-radius-m); background: var(--toy-tooltip-bg); color: var(--toy-tooltip-fg);
  font-size: var(--toy-text-s); pointer-events: none; box-shadow: var(--toy-shadow-soft);
}
${S} .tae-kbd {
  display: inline-block; margin-left: var(--toy-space-2); padding: 0 4px; border-radius: var(--toy-radius-s);
  border: 1px solid currentColor; font-family: var(--toy-font-mono); font-size: var(--toy-text-xs); opacity: 0.85;
}
${S} .tae-tabs {
  display: flex; align-items: stretch; min-height: 28px; gap: 0; overflow-x: auto;
  border-bottom: var(--toy-border-width) solid var(--toy-color-border);
}
${S} .tae-tab {
  display: inline-flex; align-items: center; gap: var(--toy-space-1); padding: 0 var(--toy-space-3);
  border: 0; border-bottom: 2px solid transparent; background: transparent; font: inherit;
  color: var(--toy-tab-fg); cursor: pointer; white-space: nowrap;
}
${S} .tae-tab:hover { color: var(--toy-tab-active-fg); }
${S} .tae-tab[aria-selected="true"] { color: var(--toy-tab-active-fg); border-bottom-color: var(--toy-tab-active-bar); }
`;

const FIELDS_ROWS = `${S} .tae-field {
  box-sizing: border-box; min-width: 0; height: 24px; padding: 0 var(--toy-space-2);
  font: inherit; color: var(--toy-field-fg); background: var(--toy-field-bg);
  border: var(--toy-border-width) solid var(--toy-field-border); border-radius: var(--toy-radius-s);
}
${S} textarea.tae-field { height: auto; padding: var(--toy-space-1) var(--toy-space-2); }
${S} .tae-field--mono { font-family: var(--toy-font-mono); font-variant-numeric: tabular-nums; }
${S} .tae-field--mixed, ${S} .tae-field::placeholder { color: var(--toy-color-text-muted); font-style: italic; }
${S} .tae-row {
  display: flex; align-items: center; gap: var(--toy-space-2); min-height: 24px; padding: 0 var(--toy-space-2);
  color: var(--toy-color-text);
}
${S} .tae-row:hover { background: var(--toy-color-surface-raised); }
${S} .tae-row[aria-selected="true"] { background: var(--toy-color-selection); }
${S} .tae-row__label { flex: 0 0 40%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--toy-color-text-muted); font-size: var(--toy-text-xs); }
${S} .tae-row__value { flex: 1; min-width: 0; display: flex; gap: var(--toy-space-1); }
${S} .tae-section { border-bottom: var(--toy-border-width) solid var(--toy-color-border); }
${S} .tae-section__header {
  display: flex; align-items: center; gap: var(--toy-space-1); width: 100%; min-height: 24px;
  padding: 0 var(--toy-space-2); border: 0; background: transparent; font: inherit; cursor: pointer;
  font-size: var(--toy-text-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;
  color: var(--toy-color-text-muted);
}
${S} .tae-section__body { padding: var(--toy-space-1) 0; }
`;

/** Every shared Studio component rule. */
export const STUDIO_COMPONENTS_CSS: string = BASE + BUTTONS + TOOLTIPS_TABS + FIELDS_ROWS;
