/**
 * Damage (M16 contract §8, GPK-05): `applyDamage` applies a hit to an Entity this client simulates
 * (invulnerability window, knockback, `damaged`, `died`, hit-stop), or sends the engine Entity
 * message `Damage` (tag 160) to the target's Owner when it is a Remote Copy (NET-26).
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";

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

/**
 * Applies the hit here, or sends `Damage` to the target's Owner; "ignored" while invulnerable, at
 * 0 health, or without health (TAE9035, debug).
 */
export function applyDamage(_world: World, _target: EntityId, _hit: DamageHit): DamageOutcome {
  throw new Error("not implemented: applyDamage");
}
