/**
 * Plugin "kitCombat" (M16 contract §8): health, damage (applied here or sent to the Owner as the
 * `Damage` Entity message) and hit-stop.
 *
 * | System                    | Phase     | Work                                                     |
 * | ------------------------- | --------- | -------------------------------------------------------- |
 * | `kitCombat.damageInbox`   | preTick   | applies received `Damage` messages (Owner side, NET-26)  |
 * | `kitCombat.defeats`       | postTick  | despawn or `Defeat` `defeatDelayS` after `died`          |
 * | `kitCombat.hitStop`       | preRender | releases the offline hit-stop hold after `hitStopMs`     |
 *
 * `applyDamage` itself is a function Games and the other kit features call from Tick Systems.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Health } from "../kit_components.ts";
import { Damaged, Died } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { damageInboxSystem, defeatSystem } from "./combat_systems.ts";
import { combatStateOf, disposeCombatState } from "./combat_state.ts";
import { hitStopSystem } from "./hit_stop.ts";

/** Plugin "kitCombat": health, damage (applied here or sent to the Owner) and hit-stop. */
export function createCombatPlugin(options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitCombat",
    doc: "Health, damage (applied here or sent to the Owner) and hit-stop.",
    components: [Health],
    events: [Damaged, Died],
    systems: {
      damageInbox: damageInboxSystem,
      defeats: defeatSystem,
      hitStop: hitStopSystem,
    },
    setup(world) {
      combatStateOf(world).hitStopMs = options.hitStopMs;
      return () => disposeCombatState(world);
    },
  });
}
