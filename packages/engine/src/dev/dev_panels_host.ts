/**
 * The seam between the engine and the lazily imported dev panels (M05 §15.2): what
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

/** What the dev console and the dev tools panel need from their Game. */
export interface DevPanelsHost {
  /** The Game the panels control (time, style, renderer, debug toggles, commands, ui). */
  readonly game: BrowserGame;
  /** The ui runtime's `dev` layer, where both panels mount. */
  readonly devLayer: UiElement;
  /** Exits this Game's pointer lock as an engine-caused exit, so `openOn` ignores it (§11.2). */
  readonly exitPointerLock: () => void;
  /** Style Preset ids the Style and UI Theme selects offer (shipped plus the Game's own). */
  readonly stylePresets: readonly string[];
}

/** The mounted dev panels of one Game. */
export interface DevPanels {
  /** The console is open (it holds the `blocked` Binding Context while open). */
  readonly consoleOpen: boolean;
  /** The dev tools panel is shown. */
  readonly toolsOpen: boolean;
  /** Backquote: opens or closes the dev console. */
  toggleConsole(): void;
  /** F2: shows or hides the dev tools panel. */
  toggleTools(): void;
  /** Closes both, releases the console's context and removes the panels. */
  dispose(): void;
}

/** The lazy module's entry point (`panels/mount_dev_panels.tsx`). */
export interface DevPanelsModule {
  mountDevPanels(host: DevPanelsHost): DevPanels;
}
