/**
 * Restoring a World dump the way `restoreWorldDump` (M08 §4.4) does: every Entity despawned, then
 * the dump loaded. Used where the content tools put back an Edit State they replaced (the merge
 * command's undo, closing a Prefab edited in isolation).
 *
 * @module
 */

import type { World } from "@toyart/core";
import { type LevelDocument, loadWorldDump, type WorldDumpDocument } from "@toyart/world";

/** Despawns every Entity, then loads `dump`. Must be called outside a phase. */
export function restoreDump(world: World, dump: WorldDumpDocument): void {
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  loadWorldDump(world, dump);
  world.flush();
}

/** The `level` Resource's request state, or null when the World has no `level` Resource. */
function levelRequestOf(
  world: World,
): { readonly pending: string | null; readonly ready: Promise<void> } | null {
  const has = world.registry.resources().some((resource) => resource.name === "level");
  return has ? world.resource("level") : null;
}

/**
 * Puts an Edit State back after something else replaced the Level (a Prefab in isolation, a Level
 * switch during a Test Run): loads `document` through `loadEditState`, so the `level` Resource
 * (current id, settings, Level Script, style) names the Edit State's Level again, then restores
 * `dump` over it. A dump alone brings back Entities only (`loadWorldDump` ignores its `level`).
 *
 * When the load cannot finish at once (its Assets are loading) the dump is restored again once
 * it has, and `restored` runs then; the returned promise settles after that (at once otherwise).
 */
export function reloadEditState(
  host: { readonly world: World; loadEditState(document: LevelDocument): void },
  document: LevelDocument,
  dump: WorldDumpDocument,
  restored?: () => void,
): Promise<void> {
  const world = host.world;
  host.loadEditState(document);
  restoreDump(world, dump);
  const level = levelRequestOf(world);
  if (level === null || level.pending === null) return Promise.resolve();
  return level.ready.then(
    () => {
      restoreDump(world, dump);
      restored?.();
    },
    () => {
      // The load failed (logged by the level Resource); the dump restored above stays.
    },
  );
}
