/**
 * The Group Camera's Keep-in-Frame Rules (M20 contract §8.5, ADR 0101; lazy). Both run only while
 * the last Tick framing has two or more targets, and both are pure functions of simulated state
 * (invariant 5):
 *
 * - **push** (`engine.groupPush`, tick, after `engine.playerIntent`; `group_push.ts`): the limit
 *   frame is the frame at the resolved `maxDistance` around the weighted centre of **all**
 *   targets (not the anchor subset). Move intent that would carry anyone past that frame's edge
 *   (within `pushEdgeSlack`) is removed, for every Local Player Character, Player 1 included. It
 *   acts before `atLimit` is reached, so a group walking apart stops at the limit with everyone
 *   framed. Nobody is teleported by push.
 * - **catch-up timers** (`engine.groupFraming`, postTick, after the Tick framing; only at the
 *   limit): a Player outside the frame (`inFrame` false) for `catchUpSeconds` worth of Ticks is
 *   respawned beside the anchor subset (`respawnNearGroup`); the timer resets when back in frame. Under push this
 *   catches a Player that physics pushed out; under catchUp it is the rule itself.
 *
 * Allocation-free per Tick.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { GroupPlacement } from "./group_placement.ts";
import { clampGroupPush } from "./group_push.ts";
import type { TickFraming } from "./tick_framing.ts";

/** The keep-in-frame rules of one World. */
export class KeepInFrame {
  readonly #world: World;
  readonly #framing: TickFraming;
  readonly #placement: GroupPlacement;
  /** Ticks outside the frame per slot (0–3). */
  readonly #outside = new Int32Array(4);

  constructor(world: World, framing: TickFraming, placement: GroupPlacement) {
    this.#world = world;
    this.#framing = framing;
    this.#placement = placement;
  }

  /** True when catch-up applies to the last Tick framing (two or more targets, at the limit). */
  get engaged(): boolean {
    const framing = this.#framing;
    return framing.active && framing.targets.length >= 2 && framing.framing.atLimit;
  }

  /** `engine.groupPush` (push mode only): clamps outward move intent at the limit frame. */
  push(): void {
    const framing = this.#framing;
    if (!framing.active || framing.targets.length < 2 || framing.keepInFrame !== "push") return;
    clampGroupPush(this.#world, framing);
  }

  /** `engine.groupFraming` after the framing: counts Ticks outside the frame and respawns. */
  catchUp(): void {
    const outside = this.#outside;
    if (!this.engaged) {
      outside.fill(0);
      return;
    }
    const framing = this.#framing;
    const limit = Math.max(
      1,
      Math.round(framing.catchUpSeconds * this.#world.resource("time").tickRate),
    );
    const targets = framing.targets;
    let seen = 0;
    for (let index = 0; index < targets.length; index++) {
      const slot = targets[index].slot;
      if (slot > 3) continue;
      seen |= 1 << slot;
      if (framing.framing.inFrame[index]) {
        outside[slot] = 0;
        continue;
      }
      outside[slot]++;
      if (outside[slot] >= limit) {
        outside[slot] = 0;
        this.#placement.respawn(framing.entityAt(index));
      }
    }
    for (let slot = 0; slot < 4; slot++) if ((seen & (1 << slot)) === 0) outside[slot] = 0;
  }
}
