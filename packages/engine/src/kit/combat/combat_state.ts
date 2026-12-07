/**
 * Per-World state of the kit's combat feature (M16 contract §8): the hit-stop length from the
 * resolved kit options, the active hit-stop hold, pending defeats (Entities waiting
 * `defeatDelayS` before their despawn or `Defeat`) and `Damage` Entity messages received in Frame
 * code, applied at the start of the next Tick. Kept outside the World (no hashed state) in a
 * WeakMap, so one Plugin object can serve several Games.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { DamageMessage } from "@toyart/net";
import { LinkedSubscriptions } from "./linked_subscriptions.ts";

/** A `Damage` message received for an Entity this client may own. */
export interface QueuedDamage {
  readonly entity: EntityId;
  readonly payload: DamageMessage;
}

/** The combat state of one World. */
export interface CombatState {
  /** `KitOptions.hitStopMs`; 0 (no hit-stop) until the combat Plugin is set up. */
  hitStopMs: number;
  /** Releases the active `kit.hitStop` hold, or null. */
  hitStopRelease: (() => void) | null;
  /** Real milliseconds left on the active hold. */
  hitStopLeftMs: number;
  /** Entities waiting for their defeat: Entity → the Tick it happens. */
  readonly defeats: Map<EntityId, number>;
  /** `Damage` messages received since the last Tick. */
  readonly inbox: QueuedDamage[];
  /** Entity ids already warned about with TAE9035. */
  readonly warnedWithoutHealth: Set<EntityId>;
  /** The `game.room.onEntityMessage(Damage)` subscription of the linked Game. */
  readonly subscriptions: LinkedSubscriptions;
}

const states = new WeakMap<World, CombatState>();

/** The combat state of `world`, created on first use. */
export function combatStateOf(world: World): CombatState {
  let state = states.get(world);
  if (state === undefined) {
    state = {
      hitStopMs: 0,
      hitStopRelease: null,
      hitStopLeftMs: 0,
      defeats: new Map(),
      inbox: [],
      warnedWithoutHealth: new Set(),
      subscriptions: new LinkedSubscriptions(),
    };
    states.set(world, state);
  }
  return state;
}

/** Releases the hold and the subscriptions and forgets the state (Plugin teardown). */
export function disposeCombatState(world: World): void {
  const state = states.get(world);
  if (state === undefined) return;
  state.hitStopRelease?.();
  state.hitStopRelease = null;
  state.subscriptions.dispose();
  states.delete(world);
}
