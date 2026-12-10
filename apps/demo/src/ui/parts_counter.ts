/**
 * The HUD parts counter: "4 parts of 14" (German "4 Teile von 14") in the top-right Overlay Slot.
 * `hudCounter` re-reads `progress` once per Frame and writes the text only when the count or the
 * language changed, so collecting a gear costs one DOM write.
 *
 * Since M22 (§14, §17) it is a HUD kit v2 counter: a plate that keeps the text readable over the 3D
 * view, the sprite's gear icon (`settings`, a cog) that bumps on a pickup, a count-up and a pulse
 * on change (stilled by reduced motion), and an icon-and-number compact variant at large text on
 * phones.
 *
 * @module
 */

import { hudCounter, type UiRuntime } from "@toyart/engine";
import { DEMO_GEAR_COUNT } from "../progress.ts";

/** Element id of the counter (tests and the page's CSS find it by this id). */
export const PARTS_COUNTER_ID = "parts-counter";

/** The counter's icon in the engine's sprite: a cog, the closest to the toy's gears. */
export const PARTS_ICON = "settings";

/** Mounts the counter; returns the function that removes it. */
export function mountPartsCounter(ui: UiRuntime): () => void {
  const counter = hudCounter(ui, {
    key: "hud.parts", // "{count, plural, one {# part} other {# parts}} of {max}"
    count: (world) => world.resource("progress").collected.size,
    max: () => DEMO_GEAR_COUNT,
    icon: PARTS_ICON,
    label: "demo.parts", // the Bound's name in logs and automation (boundWrites)
  });
  counter.element.id = PARTS_COUNTER_ID;
  const unmount = ui.mount("top-right", counter.element);
  return () => {
    unmount();
    counter.dispose();
  };
}
