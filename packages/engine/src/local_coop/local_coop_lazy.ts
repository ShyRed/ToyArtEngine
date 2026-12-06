/**
 * The one dynamic `import()` of the co-op runtime (M20 contract §2.2, §2.3): the engine reaches
 * `@toyart/input/local` and its own lazy `local_coop/` modules only through this loader, called
 * when `localPlayers.max > 1` (a Game's options, or a replayed recording with Local Player
 * streams). No eager module imports `local_coop_runtime.ts` statically.
 *
 * @module
 */

import type { LocalCoopModule } from "./local_coop_types.ts";

let loading: Promise<LocalCoopModule> | null = null;

/** Loads the co-op runtime once (later calls share the promise; a failed load is retried). */
export function loadLocalCoop(): Promise<LocalCoopModule> {
  loading ??= (import("./local_coop_runtime.ts") as Promise<LocalCoopModule>).catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}
