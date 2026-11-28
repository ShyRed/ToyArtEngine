/**
 * The gear counter HUD: an HTML element over the canvas (UI is HTML/CSS, never drawn into the
 * canvas). A frame-phase System copies `progress` into the element's text when it changes.
 *
 * Browser only: `main.ts` passes the element. Headless tests pass any object with `textContent`.
 *
 * @module
 */

import { definePlugin, defineSystem, type Plugin } from "@toyart/engine";
import { DEMO_GEAR_COUNT } from "../levels/demo_levels.ts";

/** The part of an HTML element the counter writes. */
export interface TextTarget {
  textContent: string | null;
}

/** The counter text for `collected` gears, e.g. "Gears 2 / 11". */
export function gearCounterText(collected: number, total: number = DEMO_GEAR_COUNT): string {
  return `Gears ${collected} / ${total}`;
}

/**
 * Plugin "demoHud": System `demoHud.gearCounter` (postRender) writes {@link gearCounterText} into
 * `target` whenever the number of collected gears changes. It reads data and writes only the DOM.
 */
export function createGearCounterPlugin(target: TextTarget): Plugin {
  let shown = -1;
  const gearCounter = defineSystem({
    doc: "Shows the number of collected gears in the HUD element.",
    phase: "postRender",
    run(world) {
      const collected = world.resource("progress").collected.size;
      if (collected === shown) return;
      shown = collected;
      target.textContent = gearCounterText(collected);
    },
  });
  return definePlugin({
    name: "demoHud",
    doc: "The HTML gear counter over the canvas.",
    systems: { gearCounter },
  });
}
