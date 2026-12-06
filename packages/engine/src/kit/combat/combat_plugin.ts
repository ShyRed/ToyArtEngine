/**
 * Plugin "kitCombat" (M16 contract §8): Health, damage (applied here or sent to the Owner) and hit-stop.
 *
 * Seeded with the feature's Components and events; stream A adds its Resources and Systems
 * (System names `kitCombat.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Health } from "../kit_components.ts";
import { Damaged, Died } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitCombat": Health, damage (applied here or sent to the Owner) and hit-stop. */
export function createCombatPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitCombat",
    doc: "Health, damage (applied here or sent to the Owner) and hit-stop.",
    components: [Health],
    events: [Damaged, Died],
  });
}
