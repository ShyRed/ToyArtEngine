/** @jsxImportSource preact */
/**
 * The four engine tool panels (M22 §12.2) as panel definitions: Dev Tools (F2), profiler (F3),
 * Network (Shift+F2) and console (Backquote), each with its localized title, sprite icon and
 * hotkey. The Preact panels render into a child of the host element after their own copy of the
 * panels' CSS; the profiler is plain DOM.
 *
 * Internal module (dev and automation builds: part of the lazy dev panels chunk).
 *
 * @module
 */

import { mountPreact } from "@toyart/ui/preact";
import type { ComponentChildren } from "preact";
import type { BrowserGame } from "../../game.ts";
import type { DebugOverlay } from "../debug_overlay.ts";
import type { ToolPanelDefinition, ToolPanelName } from "../tool_panel.ts";
import { ConsolePanel, type ConsoleState } from "./console_panel.tsx";
import { devPanelStyle } from "./dev_panels_css.ts";
import { DevToolsPanel } from "./dev_tools_panel.tsx";
import { NetworkPanel } from "./network_panel.tsx";
import { renderProfilerPanel } from "./profiler_panel.ts";

/**
 * The hotkey binding strings (M22 §12.3): `@toyart/input` shortcut bindings the editor matches
 * with `matchesShortcut`; tooltips and the palette show them through `shortcutLabel` ("`").
 */
export const TOOL_PANEL_HOTKEYS: Readonly<Record<ToolPanelName, string>> = {
  devTools: "F2",
  profiler: "F3",
  network: "Shift+F2",
  console: "Backquote",
};

/** The sprite icons of the panels (`IconName`s). */
export const TOOL_PANEL_ICONS: Readonly<Record<ToolPanelName, string>> = {
  devTools: "bug",
  profiler: "gauge",
  network: "network",
  console: "terminal",
};

/** The String Table key of each panel's title. */
const TITLE_KEYS: Readonly<Record<ToolPanelName, string>> = {
  devTools: "engine.dev.title",
  profiler: "engine.dev.profiler",
  network: "engine.net.panel.title",
  console: "engine.console.title",
};

/** What the definitions need. */
export interface ToolPanelSources {
  readonly game: BrowserGame;
  readonly overlay: DebugOverlay;
  readonly stylePresets: readonly string[];
  /** The console's output and history (kept while the console is closed). */
  readonly consoleState: ConsoleState;
  /** Escape in the console: closes it where it is hosted (the Tool Dock). */
  readonly closeConsole: () => void;
}

/** Renders Preact `content` into a child of `element`, after the panels' CSS. */
function renderPreact(
  game: BrowserGame,
  element: HTMLElement,
  content: ComponentChildren,
): { readonly root: HTMLElement; readonly cleanup: () => void } {
  const document = element.ownerDocument;
  const style = devPanelStyle(document);
  const root = document.createElement("div");
  root.setAttribute("class", "toy-dev-panel-root");
  element.append(style, root);
  const unmount = mountPreact(game.ui, root, content as Parameters<typeof mountPreact>[2]);
  return {
    root,
    cleanup: () => {
      unmount();
      style.remove();
      root.remove();
    },
  };
}

/** The four panel definitions in Tool Dock order. */
export function toolPanelDefinitions(sources: ToolPanelSources): ToolPanelDefinition[] {
  const { game } = sources;
  const t = (key: string) => game.ui.localization.t(key);
  const define = (
    name: ToolPanelName,
    render: (element: HTMLElement) => () => void,
  ): ToolPanelDefinition => ({
    name,
    title: () => t(TITLE_KEYS[name]),
    icon: TOOL_PANEL_ICONS[name],
    hotkey: TOOL_PANEL_HOTKEYS[name],
    render,
  });
  return [
    define("devTools", (element) =>
      renderPreact(
        game,
        element,
        <DevToolsPanel game={game} stylePresets={sources.stylePresets} />,
      ).cleanup),
    define("profiler", (element) => renderProfilerPanel(element, sources.overlay, t)),
    define(
      "network",
      (element) => renderPreact(game, element, <NetworkPanel game={game} />).cleanup,
    ),
    define("console", (element) => {
      const { root, cleanup } = renderPreact(
        game,
        element,
        <ConsolePanel game={game} state={sources.consoleState} onClose={sources.closeConsole} />,
      );
      // The Tool Dock shows the console when a Player opens it, so its input takes focus there.
      // In the editor's docks a layout switch mounts it too; the editor focuses a panel it was
      // asked to open (its `focusPanel`), and a switch must leave the focus (and Ctrl+1) alone.
      if (element.closest("[data-toyart-tool-panel]") !== null) {
        (root.querySelector("input") as { focus?: () => void } | null)?.focus?.();
      }
      return cleanup;
    }),
  ];
}
