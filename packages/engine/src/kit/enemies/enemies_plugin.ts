/**
 * Plugin "kitEnemies" (M16 contract §12): Platformer enemies: patrol, stomp and contact damage.
 *
 * Seeded with the feature's Components and events; stream A adds its Resources and Systems
 * (System names `kitEnemies.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { ContactDamage, Patrol, Stompable } from "../kit_components.ts";
import { Stomped } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitEnemies": Platformer enemies: patrol, stomp and contact damage. */
export function createEnemiesPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitEnemies",
    doc: "Platformer enemies: patrol, stomp and contact damage.",
    components: [Patrol, Stompable, ContactDamage],
    events: [Stomped],
  });
}
