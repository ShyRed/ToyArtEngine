/**
 * The Tick Systems of the kit's combat feature (M16 contract §8):
 *
 * - `kitCombat.damageInbox` (preTick): subscribes to `Damage` Entity messages of the linked Room
 *   (NET-26) and applies the ones received since the last Tick to Entities this client owns, so a
 *   hit from another client lands at a Tick boundary like a local one (§3.3). The Owner is the
 *   only place that can check another client's hit (invariant 4): a payload whose amount is not
 *   finite and above 0 is dropped, the amount is capped at {@link DAMAGE_MAX_AMOUNT}, a knockback
 *   component that is not finite counts as 0 and is clamped to ±{@link DAMAGE_MAX_KNOCKBACK_MPS},
 *   and the stun is clamped to 0..{@link DAMAGE_MAX_STUN_S}.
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
/** The largest amount one received `Damage` message deals (hit points). */
export const DAMAGE_MAX_AMOUNT = 1_000_000;
/** The largest knockback component a received `Damage` message applies (m/s). */
export const DAMAGE_MAX_KNOCKBACK_MPS = 50;
/** The longest stun a received `Damage` message applies (s). */
export const DAMAGE_MAX_STUN_S = 10;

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
      if (!Number.isFinite(payload.amount) || !(payload.amount > 0)) continue;
      knockback.x = clampFinite(payload.kx, DAMAGE_MAX_KNOCKBACK_MPS);
      knockback.y = clampFinite(payload.ky, DAMAGE_MAX_KNOCKBACK_MPS);
      knockback.z = clampFinite(payload.kz, DAMAGE_MAX_KNOCKBACK_MPS);
      const pushes = knockback.x !== 0 || knockback.y !== 0 || knockback.z !== 0;
      const stunS = Number.isFinite(payload.stunS)
        ? Math.min(Math.max(payload.stunS, 0), DAMAGE_MAX_STUN_S)
        : 0;
      applyDamageHere(world, entity, {
        amount: Math.min(payload.amount, DAMAGE_MAX_AMOUNT),
        kind: payload.kind,
        source: payload.source === "" ? null : stableIds.get(payload.source) ?? null,
        knockback: pushes ? knockback : null,
        stunS,
      });
    }
    state.inbox.length = 0;
  },
});

/** `value` clamped to ±`limit`; 0 when it is not finite. */
function clampFinite(value: number, limit: number): number {
  if (!Number.isFinite(value)) return 0;
  return value > limit ? limit : value < -limit ? -limit : value;
}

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
