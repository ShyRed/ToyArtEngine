/**
 * The seam between the engine and the lazily imported dev panels (M05 §15.2, M22 §12): what
 * `panels/mount_dev_panels.tsx` receives and returns. It lives outside `dev/panels/` and imports no
 * Preact, so the engine's static graph can name these types while the panels themselves are only
 * reached through the gated dynamic import in `glue/ui_wiring.ts`.
 *
 * Internal module.
 *
 * @module
 */

import type { UiElement } from "@toyart/ui";
import type { BrowserGame } from "../game.ts";
import type { DebugOverlay } from "./debug_overlay.ts";
import type { ToolDockStorage } from "./tool_dock.ts";
import type { HostToolPanel, ToolPanelName } from "./tool_panel.ts";

/** What the engine tool panels and the Tool Dock need from their Game. */
export interface DevPanelsHost {
  /** The Game the panels control (time, style, renderer, debug toggles, commands, ui, editor). */
  readonly game: BrowserGame;
  /** The ui runtime's `dev` layer, where the Tool Dock mounts. */
  readonly devLayer: UiElement;
  /** Exits this Game's pointer lock as an engine-caused exit, so `openOn` ignores it (§11.2). */
  readonly exitPointerLock: () => void;
  /** Style Preset ids the Style and UI Theme selects offer (shipped plus the Game's own). */
  readonly stylePresets: readonly string[];
  /** The profiler switch (F3, `game.debug.overlay`) and its rows' source and refresh clock. */
  readonly overlay: DebugOverlay;
  /** The Project name of the storage keys (`toyart.<project>.tooldock`), "game" without one. */
  readonly project: string;
  /** `localStorage`, or null where it is unavailable. */
  readonly storage: ToolDockStorage | null;
  /** True when the page prefers a light colour scheme (a Workspace State theme "system"). */
  readonly prefersLight: () => boolean;
}

/** The mounted engine tool panels of one Game. */
export interface DevPanels {
  /** The console is the shown tab of the Tool Dock (it holds the `blocked` Binding Context then). */
  readonly consoleOpen: boolean;
  /** The Dev Tools panel is the shown tab of the Tool Dock. */
  readonly toolsOpen: boolean;
  /** The panels as the Editor Host hands them to the editor (`EditorHost.toolPanels`). */
  readonly toolPanels: readonly HostToolPanel[];
  /** A dev hotkey outside Edit Mode: shows `name` in the Tool Dock, or closes its shown tab. */
  toggle(name: ToolPanelName): void;
  /** Backquote: `toggle("console")`. */
  toggleConsole(): void;
  /** F2: `toggle("devTools")`. */
  toggleTools(): void;
  /** Closes every panel mount, releases the console's context and removes the Tool Dock. */
  dispose(): void;
}

/** The lazy module's entry point (`panels/mount_dev_panels.tsx`). */
export interface DevPanelsModule {
  mountDevPanels(host: DevPanelsHost): DevPanels;
}
