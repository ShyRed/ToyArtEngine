/**
 * The identity of the current Level load for kit Systems that reset per Level (Signals, settled
 * World Transformations): `LevelControl`'s load serial, which every `loadLevel` (a reload of the
 * same Level included) advances and a hot reload keeps. Without it (a World without the serial)
 * the Level document, else the Level name, stands in.
 *
 * Internal to the kit.
 *
 * @module
 */

import type { World } from "@toyart/core";

/** A value that changes exactly when a new Level load starts (compare with `!==`). */
export function levelLoadOf(world: World): unknown {
  const control = world.resource("level");
  const serial = (control as { readonly loadSerial?: number }).loadSerial;
  return serial ?? control.document ?? control.current;
}
