/**
 * The Tool Dock (M22 §12.3, ADR 0140): the Studio-themed dock on the right of the Overlay's `dev`
 * layer that hosts the engine tool panels outside Edit Mode (editor never opened, closed, or a
 * Test Run). A tab strip lists the open panels (each tab with a close button), the shown panel
 * fills the body, and the left edge resizes the dock with the pointer or with the arrow keys
 * when focused. The open panels, the shown tab and the width persist in
 * `localStorage["toyart.<project>.tooldock"]`.
 *
 * In Edit Mode the dock is suspended: it unmounts its panel and hides, so the editor's docks can
 * host the panels (a panel lives in one host at a time, `tool_panel.ts`); leaving Edit Mode
 * mounts the shown panel here again.
 *
 * Plain DOM (no Preact), so `tool_dock_test.ts` drives it on the fake document. Marker attribute
 * `data-toyart-tool-dock`; the root carries `data-toyart-studio` with the Studio variant.
 *
 * Internal module (dev and automation builds: loaded with the dev panels).
 *
 * @module
 */

import { shortcutLabel } from "@toyart/input";
import { createIcon } from "./studio_seam.ts";
import {
  closeToolDockPanel,
  resizeToolDock,
  showToolDockPanel,
  toggleToolDockPanel,
  TOOL_DOCK_MAX_WIDTH,
  TOOL_DOCK_MIN_WIDTH,
  TOOL_DOCK_RESIZE_STEP,
  type ToolDockState,
  type ToolStudioVariant,
  writeToolDockState,
} from "./tool_dock_state.ts";
import type { ToolPanelMount, ToolPanelName, ToolPanelSet } from "./tool_panel.ts";
import { attachTooltip, tooltipText } from "./tool_tooltip.ts";

/** The part of `localStorage` the dock uses. */
export interface ToolDockStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** What {@link createToolDock} needs. */
export interface ToolDockOptions {
  /** The Overlay's `dev` layer. */
  readonly layer: HTMLElement;
  readonly panels: ToolPanelSet;
  /** The state to start from (read from storage by the caller). */
  readonly initial: ToolDockState;
  /** Where the state is written (null: not persisted). */
  readonly storage: ToolDockStorage | null;
  readonly storageKey: string;
  /** The Studio variant, read when the dock shows. */
  readonly variant: () => ToolStudioVariant;
  /** Localizes an `engine.*` String Table key. */
  readonly t: (key: string, args?: Readonly<Record<string, string>>) => string;
  /** The dock's CSS (Studio Theme, the dock's layout and the panels' CSS). */
  readonly css: string;
}

/** The Tool Dock of one Game. */
export interface ToolDock {
  readonly state: ToolDockState;
  /** The dock's root element (in the dev layer). */
  readonly element: HTMLElement;
  /** True while the editor hosts the panels (Edit Mode). */
  readonly suspended: boolean;
  /** Hotkey semantics: shows `name`, or closes it when it is the shown tab. */
  toggle(name: ToolPanelName): void;
  /** Opens and shows `name`. */
  show(name: ToolPanelName): void;
  /** Closes `name`. */
  close(name: ToolPanelName): void;
  /** True when `name` is the shown tab of a visible (not suspended) dock. */
  isShown(name: ToolPanelName): boolean;
  /** Edit Mode on (`true`): unmount and hide; off: show and mount again. */
  suspend(on: boolean): void;
  /** Calls `listener` after every state change; returns the unsubscribe. */
  onChange(listener: (state: ToolDockState) => void): () => void;
  /** Unmounts the panel and removes the dock. */
  dispose(): void;
}

/** Creates the Tool Dock in `options.layer` with `options.initial` (shown when it has a panel). */
export function createToolDock(options: ToolDockOptions): ToolDock {
  const { panels, t } = options;
  const document = options.layer.ownerDocument;
  let state = options.initial;
  let suspended = false;
  let mounted: { name: ToolPanelName; host: HTMLElement; mount: ToolPanelMount } | null = null;
  const listeners = new Set<(state: ToolDockState) => void>();

  const root = document.createElement("aside");
  root.setAttribute("data-toyart-tool-dock", "");
  root.setAttribute("aria-label", t("engine.dev.toolDock"));
  root.setAttribute("class", "tae-tool-dock");
  const style = document.createElement("style");
  style.textContent = options.css;
  const edge = document.createElement("div");
  edge.setAttribute("class", "tae-tool-dock__edge");
  edge.setAttribute("role", "separator");
  edge.setAttribute("aria-orientation", "vertical");
  edge.setAttribute("aria-label", t("engine.dev.resizeDock"));
  edge.setAttribute("aria-valuemin", String(TOOL_DOCK_MIN_WIDTH));
  edge.setAttribute("aria-valuemax", String(TOOL_DOCK_MAX_WIDTH));
  edge.setAttribute("tabindex", "0");
  const tabs = document.createElement("div");
  tabs.setAttribute("class", "tae-tabs tae-tool-dock__tabs");
  tabs.setAttribute("role", "tablist");
  const body = document.createElement("div");
  body.setAttribute("class", "tae-tool-dock__body");
  body.setAttribute("role", "tabpanel");
  root.append(style, edge, tabs, body);
  options.layer.append(root);

  const persist = () => {
    try {
      options.storage?.setItem(options.storageKey, writeToolDockState(state));
    } catch {
      // Storage full or blocked: the dock still works for this session.
    }
  };

  const unmount = () => {
    if (mounted === null) return;
    const current = mounted;
    mounted = null;
    current.mount.dispose();
    current.host.remove();
  };

  /** The tab buttons by panel, and what they were built from (the open panels and titles). */
  const tabButtons = new Map<ToolPanelName, HTMLElement>();
  let builtTabs = "";

  /** Builds the tab strip again (the open panels or a title changed). */
  const buildTabs = () => {
    tabButtons.clear();
    tabs.replaceChildren();
    for (const name of state.open) {
      const panel = panels.get(name);
      const hotkey = shortcutLabel(panel.hotkey);
      const wrapper = document.createElement("div");
      wrapper.setAttribute("class", "tae-tool-dock__tab");
      const tab = document.createElement("button");
      tab.setAttribute("type", "button");
      tab.setAttribute("class", "tae-tab");
      tab.setAttribute("role", "tab");
      tab.setAttribute("data-toyart-tool-tab", name);
      tab.setAttribute("title", tooltipText(panel.title, hotkey));
      const label = document.createElement("span");
      label.textContent = panel.title;
      tab.append(createIcon(document, panel.icon) as unknown as Node, label);
      tab.addEventListener("click", () => update(showToolDockPanel(state, name)));
      const close = document.createElement("button");
      close.setAttribute("type", "button");
      close.setAttribute("class", "tae-icon-button");
      close.setAttribute("data-toyart-tool-close", name);
      const closeLabel = t("engine.dev.closePanel", { panel: panel.title });
      close.setAttribute("aria-label", closeLabel);
      close.append(createIcon(document, "x") as unknown as Node);
      close.addEventListener("click", () => update(closeToolDockPanel(state, name)));
      wrapper.append(tab, close);
      attachTooltip(close, wrapper, tooltipText(closeLabel, hotkey));
      tabs.append(wrapper);
      tabButtons.set(name, tab);
    }
  };

  /**
   * Updates the tab strip in place: a tab switch only moves `aria-selected`, so a focused tab
   * keeps its focus. When the strip is built again (a tab opened or closed), the focus inside it
   * returns to the same control, or to the shown tab when its own control went away.
   */
  const renderTabs = () => {
    const key = state.open.map((name) => `${name}:${panels.get(name).title}`).join("|");
    if (key !== builtTabs) {
      builtTabs = key;
      const focused = document.activeElement;
      const hadFocus = focused !== null && tabs.contains(focused);
      const focusTab = hadFocus ? focused.getAttribute("data-toyart-tool-tab") : null;
      const focusClose = hadFocus ? focused.getAttribute("data-toyart-tool-close") : null;
      buildTabs();
      if (hadFocus) {
        const again = focusTab !== null
          ? tabButtons.get(focusTab as ToolPanelName)
          : focusClose !== null
          ? tabs.querySelector(`[data-toyart-tool-close="${focusClose}"]`)
          : null;
        const fallback = state.active === null ? undefined : tabButtons.get(state.active);
        ((again ?? fallback) as HTMLElement | null | undefined)?.focus();
      }
    }
    for (const [name, tab] of tabButtons) {
      tab.setAttribute("aria-selected", String(state.active === name));
    }
  };

  /** The width and its separator value (all a resize drag changes). */
  const renderWidth = () => {
    root.style.setProperty("--tae-tool-dock-width", `${state.width}px`);
    edge.setAttribute("aria-valuenow", String(state.width));
  };

  const render = () => {
    renderWidth();
    const visible = !suspended && state.active !== null;
    root.toggleAttribute("hidden", !visible);
    if (visible) root.setAttribute("data-toyart-studio", options.variant());
    renderTabs();
    const wanted = visible ? state.active : null;
    if (mounted !== null && mounted.name === wanted) return;
    unmount();
    if (wanted === null) return;
    const host = document.createElement("div");
    host.setAttribute("data-toyart-tool-panel", wanted);
    body.append(host);
    mounted = { name: wanted, host, mount: panels.get(wanted).mount(host) };
  };

  const update = (next: ToolDockState) => {
    if (next === state) return;
    state = next;
    render();
    persist();
    for (const listener of [...listeners]) listener(state);
  };

  // Another host (the editor's docks) took our panel: forget the mount, keep the state.
  const stopEvicted = panels.onEvicted((name, element) => {
    if (mounted !== null && mounted.name === name && mounted.host === element) {
      mounted.host.remove();
      mounted = null;
    }
  });

  // Resize: the pointer drags the left edge (wider to the left); arrows step it when focused.
  let drag: { startX: number; startWidth: number } | null = null;
  edge.addEventListener("pointerdown", (event) => {
    const pointer = event as PointerEvent;
    drag = { startX: pointer.clientX, startWidth: state.width };
    (edge as Partial<Element>).setPointerCapture?.(pointer.pointerId);
    pointer.preventDefault();
  });
  edge.addEventListener("pointermove", (event) => {
    if (drag === null) return;
    const width = drag.startWidth + drag.startX - (event as PointerEvent).clientX;
    state = resizeToolDock(state, width);
    renderWidth(); // only the width moves: the tabs and the panel stay as they are
  });
  const endDrag = () => {
    if (drag === null) return;
    drag = null;
    persist();
    for (const listener of [...listeners]) listener(state);
  };
  edge.addEventListener("pointerup", endDrag);
  edge.addEventListener("pointercancel", endDrag);
  edge.addEventListener("keydown", (event) => {
    const key = event as KeyboardEvent;
    const step = key.shiftKey ? TOOL_DOCK_RESIZE_STEP * 4 : TOOL_DOCK_RESIZE_STEP;
    if (key.key === "ArrowLeft") update(resizeToolDock(state, state.width + step));
    else if (key.key === "ArrowRight") update(resizeToolDock(state, state.width - step));
    else return;
    key.preventDefault();
  });

  render();

  return {
    get state() {
      return state;
    },
    element: root,
    get suspended() {
      return suspended;
    },
    toggle: (name) => update(toggleToolDockPanel(state, name)),
    show: (name) => update(showToolDockPanel(state, name)),
    close: (name) => update(closeToolDockPanel(state, name)),
    isShown: (name) => !suspended && state.active === name,
    suspend(on) {
      if (on === suspended) return;
      suspended = on;
      render();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose() {
      stopEvicted();
      unmount();
      listeners.clear();
      root.remove();
    },
  };
}
