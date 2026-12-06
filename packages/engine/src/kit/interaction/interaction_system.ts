/**
 * System `kitInteraction.focus` (M16 contract §4; postTick after `physicsWriteback`, so this
 * Tick's positions count): for each Player Character (`playerInput`) the kit simulates here, the
 * focused interactable is the nearest enabled one within its `rangeM` (ties: the lower Entity id),
 * kept per slot in `interactionFocus`. When that slot's Input pressed the interactable's `action`
 * this Tick, `interacted { entity, actor, slot }` is emitted once (and a `once` interactable turns
 * itself off). Remote Player Characters never focus or interact on this client. With several
 * Characters of one slot, the first in query order focuses. Allocation-free in steady state.
 *
 * @module
 */

import { defineSystem, type EntityWith, getLogger, isToyArtError } from "@toyart/core";
import type { ActionName, Input } from "@toyart/input";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import type { InteractionFocusState } from "./interaction_focus.ts";

const log = getLogger("engine");
/** Slots that got a focus this run (reused). */
const assigned = new Uint8Array(4);
/** Action names already warned about as unknown. */
const unknownActions = new Set<string>();

/** System `kitInteraction.focus`. */
export const interactionFocusSystem = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback"],
  queries: {
    players: { with: ["playerInput", "transform"] },
    interactables: { with: ["interactable", "transform"] },
  },
  doc:
    "Focuses the nearest enabled interactable in range of each local Player Character (per slot) and emits interacted when its Action is pressed.",
  run(world, ctx) {
    const focus = world.resource("interactionFocus") as InteractionFocusState;
    const localPlayers = world.resource("localPlayers");
    assigned.fill(0);
    const players = ctx.queries.players.entities;
    const interactables = ctx.queries.interactables.entities;
    for (let p = 0; p < players.length; p++) {
      const player = players[p];
      const slot = player.playerInput.slot;
      if (assigned[slot] === 1 || !kitSimulatesHere(world, player.id)) continue;
      assigned[slot] = 1;
      const target = nearest(player, interactables);
      focus.set(slot, target === null ? null : target.id);
      if (target === null) continue;
      const input = localPlayers.input(slot);
      if (input === null || !pressed(input, target.interactable.action)) continue;
      ctx.events.emit("interacted", { entity: target.id, actor: player.id, slot });
      if (target.interactable.once) target.interactable.enabled = false;
    }
    for (let slot = 0; slot < 4; slot++) if (assigned[slot] === 0) focus.set(slot, null);
  },
});

/** The nearest enabled interactable in range of `player` (ties: lower id), or null. */
function nearest(
  player: EntityWith<"transform">,
  interactables: readonly EntityWith<"interactable" | "transform">[],
): EntityWith<"interactable" | "transform"> | null {
  const from = player.transform.position;
  let best: EntityWith<"interactable" | "transform"> | null = null;
  let bestDistanceSq = Infinity;
  for (let i = 0; i < interactables.length; i++) {
    const candidate = interactables[i];
    const data = candidate.interactable;
    if (!data.enabled || candidate.id === player.id) continue;
    const at = candidate.transform.position;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    const dz = at.z - from.z;
    const distanceSq = dx * dx + dy * dy + dz * dz;
    if (distanceSq > data.rangeM * data.rangeM) continue;
    if (
      distanceSq < bestDistanceSq ||
      (distanceSq === bestDistanceSq && best !== null && candidate.id < best.id)
    ) {
      best = candidate;
      bestDistanceSq = distanceSq;
    }
  }
  return best;
}

/** `input.pressed(action)`; an Action the Game does not know reads as not pressed (warned once). */
function pressed(input: Input, action: string): boolean {
  try {
    return input.pressed(action as ActionName);
  } catch (error) {
    if (!isToyArtError(error, "TAE3001")) throw error;
    if (!unknownActions.has(action)) {
      unknownActions.add(action);
      log.warn(error);
    }
    return false;
  }
}
