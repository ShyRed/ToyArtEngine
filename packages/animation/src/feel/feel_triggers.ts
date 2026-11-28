/**
 * Feel triggers (M03 contract §10.2): `squash()` and `playCutout()` stamp the current Tick into the
 * feel Components; `animation.feel` evaluates the curves.
 *
 * @module
 */

import { didYouMean, type Entity, type World } from "@toyart/core";
import { animationErrors } from "../animation_errors.ts";
import "./cutout_motion_component.ts";
import "./squash_component.ts";

/** A squash trigger kind. */
export type SquashKind = "land" | "jump" | "anticipate" | "impact" | "pickup";
/** A Paper Cutout action. */
export type CutoutAction = "popIn" | "popOut" | "flip" | "fold" | "flutter" | "none";

const SQUASH_KINDS: readonly SquashKind[] = ["land", "jump", "anticipate", "impact", "pickup"];
const CUTOUT_ACTIONS: readonly CutoutAction[] = [
  "popIn",
  "popOut",
  "flip",
  "fold",
  "flutter",
  "none",
];

/** TAE5004 unless the World is inside a Tick phase. */
function requireTick(world: World, call: string): void {
  const phase = world.phase;
  if (phase !== "preTick" && phase !== "tick" && phase !== "postTick") {
    throw animationErrors.feelOutsideTick({ call, phase: phase ?? "none" });
  }
}

/** Start a squash on `entity` (adds `squash` with defaults when missing). Tick phases only (TAE5004);
 *  unknown kind TAE5005. A new trigger replaces a running one. */
export function squash(world: World, entity: Entity, kind: SquashKind, intensity = 1): void {
  if (!SQUASH_KINDS.includes(kind)) {
    throw animationErrors.unknownFeelKind({
      call: "squash()",
      kind: String(kind),
      candidates: didYouMean(String(kind), SQUASH_KINDS),
    });
  }
  requireTick(world, "squash()");
  const data = world.ensure(entity, "squash");
  data.kind = kind;
  data.startTick = world.resource("time").tick;
  data.intensity = Math.min(1, Math.max(0, intensity));
}

/** Start a cutout action (adds `cutoutMotion` when missing). Tick phases only (TAE5004). */
export function playCutout(world: World, entity: Entity, action: CutoutAction): void {
  if (!CUTOUT_ACTIONS.includes(action)) {
    throw animationErrors.unknownFeelKind({
      call: "playCutout()",
      kind: String(action),
      candidates: didYouMean(String(action), CUTOUT_ACTIONS),
    });
  }
  requireTick(world, "playCutout()");
  const data = world.ensure(entity, "cutoutMotion");
  data.action = action;
  data.actionStartTick = world.resource("time").tick;
}
