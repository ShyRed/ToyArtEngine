/**
 * Plugin "kitEnemies" (M16 contract §12): platformer enemies: patrol, stomp and contact damage.
 *
 * | System               | Phase    | Work                                                        |
 * | -------------------- | -------- | ----------------------------------------------------------- |
 * | `kitEnemies.patrol`  | tick     | walks between two points, turns at ledges and walls, chases |
 * | `kitEnemies.stomp`   | postTick | a Player Character landing on top bounces and damages       |
 * | `kitEnemies.contact` | postTick | touching an enemy damages Characters on its layers          |
 *
 * Their Entities (and hostile NPCs with `contactDamage`) are Assist Targets by default (M18 §12.6).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { ContactDamage, Patrol, Stompable } from "../kit_components.ts";
import { Stomped } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { disposeEnemiesRuntime } from "./enemies_state.ts";
import { patrolSystem } from "./patrol_system.ts";
import { addImplicitAssistTargets } from "../../touch/assist_target_sources.ts";
import { contactSystem, stompSystem } from "./stomp_system.ts";

/**
 * Components that make an Entity a default Assist Target of weight 1 (M18 §12.6): platformer
 * enemies (`patrol`, `stompable`) and hostile NPCs (`contactDamage`). An explicit `assistTarget`
 * overrides the weight; weight 0 opts out.
 */
export const ASSIST_TARGET_COMPONENTS = ["patrol", "stompable", "contactDamage"] as const;

/** Plugin "kitEnemies": platformer enemies: patrol, stomp and contact damage. */
export function createEnemiesPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitEnemies",
    doc: "Platformer enemies: patrol, stomp and contact damage.",
    components: [Patrol, Stompable, ContactDamage],
    events: [Stomped],
    systems: { patrol: patrolSystem, stomp: stompSystem, contact: contactSystem },
    setup(world) {
      // M18 §12.6: platformer enemies and hostile NPCs (contact damage) are Assist Targets.
      for (const component of ASSIST_TARGET_COMPONENTS) addImplicitAssistTargets(world, component);
      return () => disposeEnemiesRuntime(world);
    },
  });
}
