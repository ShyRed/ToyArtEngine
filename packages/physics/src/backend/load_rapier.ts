/**
 * Loads Rapier (M02 contract §0, §4.11, ADR 0028): the only `import()` of the Rapier compat build in
 * the repository. The compat build inlines its WASM, so it needs no Vite plugin, no `.wasm` asset
 * and no extra Deno permission.
 *
 * The import is dynamic on purpose: a static `import` or `import type` would put Rapier into the
 * static graph of `@toyart/engine` (invariant P10). The module is cast to the hand-written
 * {@link RapierModule} from `rapier_types.ts`.
 *
 * @module
 */

import type { RapierModule } from "./rapier_types.ts";

/** One promise per process: every Game shares the module, each creates its own Rapier World. */
let cached: Promise<RapierModule> | null = null;

/**
 * Import and initialize Rapier once per process. Later calls return the same promise. A failed
 * import or `init()` rejects with the original error and clears the cache, so a later call (for
 * example after a network hiccup in a browser) tries again.
 */
export function loadRapier(): Promise<RapierModule> {
  if (cached === null) {
    cached = importAndInit();
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
}

async function importAndInit(): Promise<RapierModule> {
  const imported = await import("@dimforge/rapier3d-compat");
  const module = ((imported as { default?: unknown }).default ?? imported) as RapierModule;
  await module.init();
  return module;
}
