/**
 * Squash and stretch curves (ANI-02, M03 contract §10.3): land, jump, anticipate, impact, pickup
 * and the airborne stretch target. Pure functions of the profile, the strength `E`, the per-Entity
 * `amount`, the trigger intensity and `tau`, the seconds since the trigger Tick.
 *
 * Every curve returns the Y scale before volume preservation; `animation.feel` applies
 * `(1/√s, s, 1/√s)` (all but pickup, which scales uniformly) and the `squashClamp`.
 *
 * Multi-segment curves evaluate every segment and pick one by `tau` (no call inside a branch, see
 * `feel_frame.ts`); the clamped progress holds each segment at its ends.
 *
 * @module
 */

import { ease } from "@toyart/core";
import type { SquashFeel } from "@toyart/style";
import { effectiveScale, unitProgress } from "./feel_amounts.ts";

/** A squash kind stored in the `squash` Component (`"none"` = nothing triggered yet). */
export type SquashState = "none" | "land" | "jump" | "anticipate" | "impact" | "pickup";

/** How high a pickup pops (m at exaggeration 1, scaled by `E`). */
export const PICKUP_LIFT_M = 0.3;
/** Airborne stretch: rising faster than this (m/s) targets `airborne.rise`. */
export const AIRBORNE_RISE_SPEED = 1;
/** Airborne stretch: falling faster than this (m/s, downward) targets `airborne.fall`. */
export const AIRBORNE_FALL_SPEED = 2;

/**
 * Landing: `[0, squashS]` 1 → a (easeOutQuad), `[.., +overshootS]` a → o (easeInOutSine),
 * `[.., +settleS]` o → 1 (easeOutQuad), with `a`/`o` the effective amount/overshoot at intensity
 * `k`. Diorama at full speed: 0.82 → 1.048 → 1; Storybook: 0.70 → 1.08 → 1. Pivot `base`.
 */
export function landScaleY(
  land: Readonly<SquashFeel["land"]>,
  strength: number,
  amount: number,
  intensity: number,
  tau: number,
): number {
  const a = effectiveScale(land.amount, strength, amount * intensity);
  const o = effectiveScale(land.overshoot, strength, amount * intensity);
  const overshootStart = land.squashS;
  const settleStart = overshootStart + land.overshootS;
  const squash = 1 + (a - 1) * ease("easeOutQuad", unitProgress(tau, land.squashS));
  const overshoot = a +
    (o - a) * ease("easeInOutSine", unitProgress(tau - overshootStart, land.overshootS));
  const settle = o + (1 - o) * ease("easeOutQuad", unitProgress(tau - settleStart, land.settleS));
  return tau < overshootStart ? squash : tau < settleStart ? overshoot : settle;
}

/** Takeoff: stretch at τ = 0, → relax over `relaxS` (easeOutQuad), → 1 over `settleS` (easeInOutSine). Pivot `center`. */
export function jumpScaleY(
  jump: Readonly<SquashFeel["jump"]>,
  strength: number,
  amount: number,
  intensity: number,
  tau: number,
): number {
  const s = effectiveScale(jump.stretch, strength, amount * intensity);
  const r = effectiveScale(jump.relax, strength, amount * intensity);
  const relax = s + (r - s) * ease("easeOutQuad", unitProgress(tau, jump.relaxS));
  const settle = r + (1 - r) * ease("easeInOutSine", unitProgress(tau - jump.relaxS, jump.settleS));
  return tau < jump.relaxS ? relax : settle;
}

/**
 * Anticipation weight 0 → 1 over `durationS/2` and back to 0 over `durationS/2` (easeInOutSine
 * both ways). The squash is `1 + (amount_eff − 1) · w`; the backward lean `leanDeg · E · w`.
 */
export function anticipateWeight(
  anticipate: Readonly<SquashFeel["anticipate"]>,
  tau: number,
): number {
  const half = anticipate.durationS / 2;
  const up = ease("easeInOutSine", unitProgress(tau, half));
  const down = ease("easeInOutSine", unitProgress(tau - half, half));
  return up - down;
}

/** Anticipation Y scale at `weight = anticipateWeight(anticipate, tau)` (pivot `base`). */
export function anticipateScaleY(
  anticipate: Readonly<SquashFeel["anticipate"]>,
  strength: number,
  amount: number,
  intensity: number,
  weight: number,
): number {
  const a = effectiveScale(anticipate.amount, strength, amount * intensity);
  return 1 + (a - 1) * weight;
}

/**
 * Anticipation backward lean in degrees at `weight = anticipateWeight(anticipate, tau)` (positive
 * pitch tips the top backward, away from -Z).
 */
export function anticipateLeanDeg(
  anticipate: Readonly<SquashFeel["anticipate"]>,
  strength: number,
  intensity: number,
  weight: number,
): number {
  return anticipate.leanDeg * strength * intensity * weight;
}

/**
 * Impact (hit/hurt): 1 → amount over `squashS` (easeOutQuad), then
 * `1 + (amount − 1) · cos(2π · jitters · u) · (1 − u)` over `jitterS`. Pivot `center`.
 */
export function impactScaleY(
  impact: Readonly<SquashFeel["impact"]>,
  strength: number,
  amount: number,
  intensity: number,
  tau: number,
): number {
  const a = effectiveScale(impact.amount, strength, amount * intensity);
  const squash = 1 + (a - 1) * ease("easeOutQuad", unitProgress(tau, impact.squashS));
  const u = unitProgress(tau - impact.squashS, impact.jitterS);
  const jitter = 1 + (a - 1) * Math.cos(2 * Math.PI * impact.jitters * u) * (1 - u);
  return tau < impact.squashS ? squash : jitter;
}

/**
 * Pickup uniform scale: 1 → scale_eff over `upS` (easeOutQuad), then → 0 over `shrinkS`
 * (easeInBack), and 0 afterwards (gameplay despawns the collectible). Never clamped.
 */
export function pickupScale(
  pickup: Readonly<SquashFeel["pickup"]>,
  strength: number,
  amount: number,
  intensity: number,
  tau: number,
): number {
  const peak = effectiveScale(pickup.scale, strength, amount * intensity);
  const up = 1 + (peak - 1) * ease("easeOutQuad", unitProgress(tau, pickup.upS));
  const shrink = peak * (1 - ease("easeInBack", unitProgress(tau - pickup.upS, pickup.shrinkS)));
  return tau < pickup.upS ? up : shrink;
}

/** Pickup lift: 0 → `0.3 m · E` over `upS` (easeOutQuad), then held. */
export function pickupLiftM(
  pickup: Readonly<SquashFeel["pickup"]>,
  strength: number,
  tau: number,
): number {
  return PICKUP_LIFT_M * strength * ease("easeOutQuad", unitProgress(tau, pickup.upS));
}

/** Seconds a squash of `kind` runs (`Infinity` for pickup, which holds 0; 0 for none). */
export function squashDurationS(kind: SquashState, squash: Readonly<SquashFeel>): number {
  switch (kind) {
    case "land":
      return squash.land.squashS + squash.land.overshootS + squash.land.settleS;
    case "jump":
      return squash.jump.relaxS + squash.jump.settleS;
    case "anticipate":
      return squash.anticipate.durationS;
    case "impact":
      return squash.impact.squashS + squash.impact.jitterS;
    case "pickup":
      return Infinity;
    case "none":
      return 0;
  }
}

/** The pivot a running squash of `kind` scales about. */
export function squashPivot(kind: SquashState): "base" | "center" {
  return kind === "land" || kind === "anticipate" || kind === "none" ? "base" : "center";
}

/**
 * Airborne stretch target from the vertical velocity `vy` (m/s): `rise_eff` above +1 m/s,
 * `fall_eff` below −2 m/s, else 1. `animation.feel` follows it with the `snappy` spring.
 */
export function airborneTarget(
  airborne: Readonly<SquashFeel["airborne"]>,
  strength: number,
  amount: number,
  vy: number,
): number {
  const rise = effectiveScale(airborne.rise, strength, amount);
  const fall = effectiveScale(airborne.fall, strength, amount);
  return vy > AIRBORNE_RISE_SPEED ? rise : vy < -AIRBORNE_FALL_SPEED ? fall : 1;
}
