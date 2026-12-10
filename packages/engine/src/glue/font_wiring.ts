/**
 * Browser font wiring (UI-20, M22 contract §4.4): at start a browser Game loads the Player's
 * display and body fonts (`ui.fonts.load`, which also adds the preload links), registers the ui
 * runtime's font loads as the Work Queue `fonts` (M24 §3), and waits for them before its first
 * playable Frame for at most {@link FONT_LOAD_WAIT_S} seconds; after that the metric-matched
 * fallback shows and the swap happens later without moving text.
 *
 * Internal module: the browser Game handle calls {@link attachFontWiring} right after the Overlay
 * is attached and awaits {@link FontWiring.ready} before its loop starts. `font_wiring_test.ts`
 * runs it on a headless ui runtime.
 *
 * @module
 */

import type { WorkQueues } from "@toyart/core";
import { FONT_LOAD_WAIT_S, type FontRole, type UiRuntime, uiRuntimeInternal } from "@toyart/ui";

/** The roles a browser Game loads at start (§4.4). */
export const START_FONT_ROLES: readonly FontRole[] = ["display", "body"];

/** What {@link attachFontWiring} needs. */
export interface FontWiringOptions {
  readonly ui: UiRuntime;
  readonly work: WorkQueues;
  /** Default {@link START_FONT_ROLES}. */
  readonly roles?: readonly FontRole[];
  /** Default {@link FONT_LOAD_WAIT_S}. */
  readonly waitS?: number;
}

/** The attached font wiring of one browser Game. */
export interface FontWiring {
  /** Resolves when the start fonts loaded (or failed), or after the wait, whichever is first. */
  ready(): Promise<void>;
  /** Unregisters the `fonts` Work Queue. */
  detach(): void;
}

/** Starts loading the start fonts and registers the `fonts` Work Queue. */
export function attachFontWiring(options: FontWiringOptions): FontWiring {
  const unregister = options.work.register(uiRuntimeInternal(options.ui).fontsQueue);
  const loading = options.ui.fonts.load(options.roles ?? START_FONT_ROLES).catch(() => {});
  const waitMs = (options.waitS ?? FONT_LOAD_WAIT_S) * 1000;
  return {
    ready() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitMs);
      });
      return Promise.race([loading, timeout]).finally(() => clearTimeout(timer));
    },
    detach: unregister,
  };
}
