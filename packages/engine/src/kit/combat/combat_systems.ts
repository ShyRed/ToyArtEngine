/**
 * The Tick Systems of the kit's combat feature (M16 contract §8):
 *
 * - `kitCombat.damageInbox` (preTick): subscribes to `Damage` Entity messages of the linked Room
 *   (NET-26) and applies the ones received since the last Tick to Entities this client owns, so a
 *   hit from another client lands at a Tick boundary like a local one (§3.3).
 * - `kitCombat.defeats` (postTick): `defeatDelayS` after `died`, a non-respawner is despawned with
 *   a `hitStars` burst (offline, or not networked), or its Owner calls the built-in `Defeat`
 *   (online, §18.3) and the server despawns it.
 *
 * @module
 */

import { defineSystem, type EntityId, getLogger, timer, type World } from "@toyart/core";
import { Damage, Defeat } from "@toyart/net";
import { isOnline, kitSimulatesHere } from "../kit_simulates_here.ts";
import { applyDamageHere } from "./apply_damage.ts";
import { combatStateOf } from "./combat_state.ts";
import { playKitVfx } from "./kit_feedback.ts";
import { linkedGame } from "../../game_link.ts";
import { scratchVec3 } from "./scratch_vec3.ts";

const log = getLogger("engine");
/** The burst a defeated Entity leaves (offline despawn). */
export const DEFEAT_VFX = "hitStars";
/** Reused knockback vector of queued messages. */
const knockback = scratchVec3();

/** System `kitCombat.damageInbox`. */
export const damageInboxSystem = defineSystem({
  phase: "preTick",
  doc:
    "Applies Damage Entity messages received since the last Tick to the Entities this client owns.",
  run(world) {
    const state = combatStateOf(world);
    state.subscriptions.sync(world, (game) => [
      game.room.onEntityMessage(Damage, (_world, entity, payload) => {
        state.inbox.push({ entity, payload });
      }),
    ]);
    if (state.inbox.length === 0) return;
    const stableIds = world.resource("stableIds");
    for (let i = 0; i < state.inbox.length; i++) {
      const { entity: id, payload } = state.inbox[i];
      const entity = world.get(id);
      if (entity === undefined || !kitSimulatesHere(world, id)) continue;
      knockback.x = payload.kx;
      knockback.y = payload.ky;
      knockback.z = payload.kz;
      const pushes = payload.kx !== 0 || payload.ky !== 0 || payload.kz !== 0;
      applyDamageHere(world, entity, {
        amount: payload.amount,
        kind: payload.kind,
        source: payload.source === "" ? null : stableIds.get(payload.source) ?? null,
        knockback: pushes ? knockback : null,
        stunS: payload.stunS,
      });
    }
    state.inbox.length = 0;
  },
});

/** System `kitCombat.defeats`. */
export const defeatSystem = defineSystem({
  phase: "postTick",
  doc:
    "defeatDelayS after died, despawns a non-respawner (offline) or calls the built-in Defeat as its Owner (online).",
  run(world, ctx) {
    const defeats = combatStateOf(world).defeats;
    if (defeats.size === 0) return;
    for (const [id, tick] of defeats) {
      if (world.get(id) === undefined) {
        defeats.delete(id);
        continue;
      }
      if (!timer.done(ctx.time, tick)) continue;
      defeats.delete(id);
      defeat(world, id);
    }
  },
});

/** Despawns `id`, or asks the server to (a networked Entity in a Room). */
function defeat(world: World, id: EntityId): void {
  const entity = world.get(id);
  if (entity === undefined) return;
  const netId = entity.netEntity?.netId;
  const game = linkedGame(world);
  if (isOnline(world) && netId !== undefined && game !== null) {
    game.actions.call(Defeat, { netId }).catch((error: unknown) => {
      log.warn(`Gameplay Kit: Defeat of Net Id ${netId} was refused: ${String(error)}`);
    });
    return;
  }
  const position = entity.transform?.position;
  if (position !== undefined) playKitVfx(world, DEFEAT_VFX, position);
  world.despawn(entity);
}
