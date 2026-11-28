/**
 * The browser dev content channel (AST-09, M04 §10.9): connects Vite's `import.meta.hot` to the
 * Asset registry. Each `toyart:content-changed` event is noted (arrival time for `lastHotReload()`)
 * and applied by the registry (live manifest, document reload, mesh and texture reloads in place);
 * the registry's `onChange` then reaches the Level through `level_wiring.ts`.
 *
 * Only dev builds load this module (a dynamic import behind `import.meta.hot`, which Vite replaces
 * with `undefined` in production builds), so no production chunk carries the event name (D15).
 *
 * Internal module.
 *
 * @module
 */

import { assetRegistrySeams, connectContentChanges, type ContentHotChannel } from "@toyart/assets";
import type { Unsubscribe, World } from "@toyart/core";
import type { LevelWiring } from "../level_wiring.ts";

/**
 * Subscribe the Game's registry to `hot` (`wiring`: the engine Plugin's, see `levelWiringOf`);
 * returns the unsubscribe function.
 */
export function connectContentChannel(
  world: World,
  hot: ContentHotChannel,
  wiring: LevelWiring,
): Unsubscribe {
  const seams = assetRegistrySeams(world.resource("assets"));
  return connectContentChanges(hot, (change) => {
    wiring.noteReceived(change.id, Date.now());
    void seams.applyContentChange(change).catch(() => {}); // the registry logs failures
  });
}
