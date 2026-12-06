/**
 * Damage (M16 contract §8, GPK-05): `applyDamage` applies a hit to an Entity this client simulates
 * (invulnerability window, knockback, `damaged`, `died`, hit-stop), or sends the engine Entity
 * message `Damage` (tag 160) to the target's Owner when it is a Remote Copy (NET-26).
 *
 * @module
 */

import { type Entity, type EntityId, getLogger, timer, type Vec3, type World } from "@toyart/core";
import { Damage, ownershipOf } from "@toyart/net";
import { applyKnockback } from "@toyart/physics";
import type { LocalPlayerSlot } from "@toyart/input";
import { linkedGame } from "../../game_link.ts";
import { kitErrors } from "../kit_errors.ts";
import { isOnline, kitSimulatesHere } from "../kit_simulates_here.ts";
import { combatStateOf } from "./combat_state.ts";
import { requestHitStop } from "./hit_stop.ts";
import { scratchVec3 } from "./scratch_vec3.ts";

/** One hit. */
export interface DamageHit {
  /** > 0. */
  readonly amount: number;
  readonly source?: EntityId | null;
  /** "contact" | "stomp" | "hit" | game-defined; default "hit". */
  readonly kind?: string;
  /** Knockback velocity (m/s); scaled by the target's `health.knockbackScale`. */
  readonly knockback?: Vec3 | null;
  /** Stun time in seconds; default 0.25. */
  readonly stunS?: number;
  /** Apply even inside the invulnerability window. */
  readonly ignoreInvulnerable?: boolean;
}

/** What {@link applyDamage} did. */
export type DamageOutcome = "applied" | "sent" | "ignored";

/** Default stun of a knockback (s), the M02 hurt reaction. */
export const DEFAULT_STUN_S = 0.25;
/** Longest `kind` the `Damage` message carries (`string(32)`). */
const MAX_KIND_LENGTH = 32;

const log = getLogger("engine");
/** Reused knockback vector (applyKnockback copies it). */
const knockbackScratch: Vec3 = scratchVec3();

/**
 * Applies the hit here, or sends `Damage` to the target's Owner; "ignored" while invulnerable, at
 * 0 health, for an amount that is not a finite number > 0, for an Entity another client simulates
 * that is not a Remote Copy, or without health (TAE9035, logged once per Entity). Call it from
 * Tick phases: the hit changes simulation state and emits `damaged` and `died`.
 */
export function applyDamage(world: World, target: EntityId, hit: DamageHit): DamageOutcome {
  if (!(hit.amount > 0) || !Number.isFinite(hit.amount)) return "ignored";
  const entity = world.get(target);
  if (entity === undefined) return "ignored";
  if (entity.health === undefined) {
    warnWithoutHealth(world, target);
    return "ignored";
  }
  if (isOnline(world) && ownershipOf(world, target) === "remote") {
    return sendDamage(world, target, hit) ? "sent" : "ignored";
  }
  if (!kitSimulatesHere(world, target)) return "ignored";
  return applyDamageHere(world, entity, hit) ? "applied" : "ignored";
}

/**
 * Applies a hit to an Entity this client simulates (the Owner side of `Damage` too): true when it
 * landed. Internal: callers checked ownership.
 */
export function applyDamageHere(world: World, entity: Entity, hit: DamageHit): boolean {
  const health = entity.health;
  if (health === undefined || health.current <= 0) return false;
  const time = world.resource("time");
  if (hit.ignoreInvulnerable !== true && time.tick < health.invulnerableUntilTick) return false;
  const remaining = Math.max(0, health.current - hit.amount);
  health.current = remaining;
  health.invulnerableUntilTick = timer.start(time, health.invulnerableS);
  const knockback = hit.knockback;
  if (knockback !== undefined && knockback !== null && health.knockbackScale > 0) {
    knockbackScratch.x = knockback.x * health.knockbackScale;
    knockbackScratch.y = knockback.y * health.knockbackScale;
    knockbackScratch.z = knockback.z * health.knockbackScale;
    if (entity.characterState !== undefined || entity.rigidBody !== undefined) {
      applyKnockback(world, entity.id, knockbackScratch, hit.stunS ?? DEFAULT_STUN_S);
    }
  }
  const source = hit.source ?? null;
  const kind = hit.kind ?? "hit";
  world.events.emit("damaged", { target: entity.id, source, amount: hit.amount, remaining, kind });
  requestHitStop(world, entity);
  if (remaining > 0) return true;
  world.events.emit("died", { entity: entity.id, source, kind });
  if (entity.respawner === undefined) {
    combatStateOf(world).defeats.set(entity.id, timer.start(time, health.defeatDelayS));
  }
  return true;
}

/** Sends `Damage` to the Owner of a Remote Copy; false when there is no Room to send through. */
function sendDamage(world: World, target: EntityId, hit: DamageHit): boolean {
  const game = linkedGame(world);
  if (game === null) return false;
  const source = hit.source ?? null;
  const knockback = hit.knockback ?? null;
  const uid = source === null ? undefined : world.resource("stableIds").uidOf(source);
  const slot = source === null ? undefined : world.get(source)?.playerInput?.slot;
  game.room.sendEntityMessage(target, Damage, {
    amount: hit.amount,
    kind: (hit.kind ?? "hit").slice(0, MAX_KIND_LENGTH),
    kx: knockback?.x ?? 0,
    ky: knockback?.y ?? 0,
    kz: knockback?.z ?? 0,
    stunS: hit.stunS ?? DEFAULT_STUN_S,
    source: uid ?? "",
  }, slot === undefined ? undefined : { player: slot as LocalPlayerSlot });
  return true;
}

function warnWithoutHealth(world: World, target: EntityId): void {
  const warned = combatStateOf(world).warnedWithoutHealth;
  if (warned.has(target)) return;
  warned.add(target);
  log.warn(kitErrors.damageWithoutHealth({ entity: describeEntity(world, target) }));
}

/** "name (#id)" or "#id" for messages. */
export function describeEntity(world: World, id: EntityId): string {
  const name = world.get(id)?.name?.value;
  return name === undefined ? `#${id}` : `${name} (#${id})`;
}
