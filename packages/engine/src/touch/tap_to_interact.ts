/**
 * Tap-to-interact, the engine half (INP-16; M18 contract §12.6): a tap in a Look Zone picks through
 * `renderer.pick(x, y)` and emits `touchTapped { x, y, entity, point }`. The Gameplay Kit's
 * Interactables act on it (`kit/interaction/interaction_taps.ts`); Games may read it too.
 *
 * Internal module: the touch glue (`touch_lazy.ts`) passes it as the touch runtime's `onTap`.
 *
 * @module
 */

import type { EventBus } from "@toyart/core";
import type { Renderer } from "@toyart/render";

/** Picks under the canvas point (CSS px) and emits `touchTapped`. */
export function emitTouchTapped(
  events: Pick<EventBus, "emit">,
  renderer: Pick<Renderer, "pick"> | null,
  x: number,
  y: number,
): void {
  const hit = renderer?.pick?.(x, y) ?? null;
  if (hit === null) {
    events.emit("touchTapped", { x, y, entity: null });
    return;
  }
  const point = { x: hit.point.x, y: hit.point.y, z: hit.point.z };
  events.emit("touchTapped", { x, y, entity: hit.entity.id, point });
}
