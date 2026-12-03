/**
 * Loading the Open World code on demand (M13 §2.1 implementation note (fix)): `open_world_glue.ts`
 * arrives through `import()` the first time a Level with `settings.openWorld` is current (the
 * M11 generation split is the precedent), so Games without Open World Levels never load it. The
 * Systems skip their work until it is there.
 *
 * Internal module.
 *
 * @module
 */

import { isToyArtError, type Logger, type World } from "@toyart/core";
import type * as OpenWorldGlue from "./open_world_glue.ts";

/** The lazily loaded Open World code. */
export type OpenWorldGlueModule = typeof OpenWorldGlue;

let glue: OpenWorldGlueModule | null = null;
let glueLoad: Promise<OpenWorldGlueModule> | null = null;

/** Loads the Open World code (once). */
export function loadOpenWorld(): Promise<OpenWorldGlueModule> {
  glueLoad ??= import("./open_world_glue.ts").then((module) => (glue = module));
  return glueLoad;
}

/** The Open World code once loaded, else null. */
export function loadedOpenWorld(): OpenWorldGlueModule | null {
  return glue;
}

let warned = false;

/** Starts {@link loadOpenWorld} for a System that found it missing. */
export function requestOpenWorld(log: Logger): void {
  if (glueLoad !== null) return;
  loadOpenWorld().catch((error: unknown) => {
    glueLoad = null; // try again on the next Frame that needs it
    if (warned) return;
    warned = true;
    log.warn(
      isToyArtError(error)
        ? error
        : `The Open World code did not load: ${
          error instanceof Error ? error.message : String(error)
        }`,
    );
  });
}

/** True when the current Level has `settings.openWorld` (a cheap check, every Frame). */
export function levelWantsOpenWorld(world: World): boolean {
  const settings = world.resource("level").document?.settings as
    | { readonly openWorld?: unknown }
    | undefined;
  return settings?.openWorld !== undefined;
}
