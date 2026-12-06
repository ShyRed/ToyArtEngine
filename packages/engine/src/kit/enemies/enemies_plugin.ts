/**
 * Plugin "kitEnemies" (M16 contract §12): platformer enemies: patrol, stomp and contact damage.
 *
 * | System               | Phase    | Work                                                        |
 * | -------------------- | -------- | ----------------------------------------------------------- |
 * | `kitEnemies.patrol`  | tick     | walks between two points, turns at ledges and walls, chases |
 * | `kitEnemies.stomp`   | postTick | a Player Character landing on top bounces and damages       |
 * | `kitEnemies.contact` | postTick | touching an enemy damages Characters on its layers          |
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { ContactDamage, Patrol, Stompable } from "../kit_components.ts";
import { Stomped } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { disposeEnemiesRuntime } from "./enemies_state.ts";
import { patrolSystem } from "./patrol_system.ts";
import { contactSystem, stompSystem } from "./stomp_system.ts";

/** Plugin "kitEnemies": platformer enemies: patrol, stomp and contact damage. */
export function createEnemiesPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitEnemies",
    doc: "Platformer enemies: patrol, stomp and contact damage.",
    components: [Patrol, Stompable, ContactDamage],
    events: [Stomped],
    systems: { patrol: patrolSystem, stomp: stompSystem, contact: contactSystem },
    setup(world) {
      return () => disposeEnemiesRuntime(world);
    },
  });
}
