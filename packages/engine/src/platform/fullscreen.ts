/**
 * Fullscreen (CORE-17; M18 contract §6): `game.platform.fullscreen`. Fullscreen applies to the
 * Game's container (canvas and Overlay together); a refusal or a missing API resolves false and
 * logs TAE9045 (warn). With `platform.orientation` set, entering fullscreen also tries the
 * orientation lock (`orientation.ts`).
 *
 * Internal module.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { PlatformService } from "./platform_service.ts";
import { platformErrors } from "./platform_errors.ts";

const log = getLogger("engine");

/** The DOM the fullscreen and orientation controls use (a test seam; the page in browsers). */
export interface FullscreenDom {
  readonly document: {
    readonly fullscreenEnabled?: boolean;
    readonly fullscreenElement?: unknown;
    exitFullscreen?(): Promise<void>;
  };
  /** The element made fullscreen (the Game's container). */
  readonly element: { requestFullscreen?(): Promise<void> };
  readonly screen?: {
    readonly orientation?: {
      readonly type?: string;
      lock?(orientation: string): Promise<void>;
      unlock?(): void;
    };
  };
  readonly innerWidth?: number;
  readonly innerHeight?: number;
}

/** Logs TAE9045 (warn) with `reason` and resolves false: what a refused request returns. */
export function fullscreenUnavailable(reason: string): boolean {
  log.warn(platformErrors.fullscreenUnavailable({ reason }));
  return false;
}

/** A message for a rejection reason. */
export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `game.platform.fullscreen` over `dom()`; `orientation` is locked after entering when set. */
export function createFullscreenControl(
  dom: () => FullscreenDom | null,
  orientation: () => "any" | "landscape" | "portrait",
  lock: PlatformService["orientation"]["lock"],
): PlatformService["fullscreen"] {
  const control: PlatformService["fullscreen"] = {
    get active() {
      const fullscreenElement = dom()?.document.fullscreenElement;
      return fullscreenElement !== null && fullscreenElement !== undefined;
    },
    async request() {
      const page = dom();
      const unavailable = fullscreenUnavailable;
      if (page === null) return unavailable("the Game has not started");
      if (page.document.fullscreenEnabled !== true) {
        return unavailable("document.fullscreenEnabled is false");
      }
      if (typeof page.element.requestFullscreen !== "function") {
        return unavailable("the container has no requestFullscreen()");
      }
      try {
        await page.element.requestFullscreen();
      } catch (error) {
        return unavailable(reasonOf(error));
      }
      const wanted = orientation();
      if (wanted !== "any") await lock(wanted);
      return true;
    },
    async exit() {
      const page = dom();
      if (page === null || !control.active) return;
      try {
        await page.document.exitFullscreen?.();
      } catch {
        // Already left (the Escape key) or refused: nothing to do.
      }
    },
    async toggle() {
      if (control.active) {
        await control.exit();
        return false;
      }
      return await control.request();
    },
  };
  return control;
}
