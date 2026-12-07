/**
 * Orientation lock (CORE-17; M18 contract §6): `game.platform.orientation`. A lock the browser
 * refuses (most allow it only in fullscreen on mobile) resolves false and logs TAE9046 at info
 * level.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { type FullscreenDom, reasonOf } from "./fullscreen.ts";
import type { PlatformService } from "./platform_service.ts";
import { platformErrors } from "./platform_errors.ts";

const log = getLogger("engine");

/** Logs TAE9046 at info level and resolves false: what a refused lock returns. */
export function lockRefused(orientation: string, reason: string): boolean {
  const refused = platformErrors.orientationLockRefused({ orientation, reason });
  log.info(refused.message, { code: refused.code });
  return false;
}

/** `game.platform.orientation` over `dom()` (null before start: landscape, every lock refused). */
export function createOrientationControl(
  dom: () => FullscreenDom | null,
): PlatformService["orientation"] {
  return {
    get current() {
      const page = dom();
      const type = page?.screen?.orientation?.type;
      if (typeof type === "string") return type.startsWith("portrait") ? "portrait" : "landscape";
      const width = page?.innerWidth ?? 0;
      const height = page?.innerHeight ?? 0;
      return height > width ? "portrait" : "landscape";
    },
    async lock(orientation) {
      const lock = dom()?.screen?.orientation;
      try {
        if (typeof lock?.lock !== "function") throw new Error("screen.orientation.lock is missing");
        await lock.lock(orientation);
        return true;
      } catch (error) {
        return lockRefused(orientation, reasonOf(error));
      }
    },
    unlock() {
      try {
        dom()?.screen?.orientation?.unlock?.();
      } catch {
        // Not locked or not supported: nothing to undo.
      }
    },
  };
}
