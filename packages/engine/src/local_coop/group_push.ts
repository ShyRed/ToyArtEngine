/**
 * The `push` Keep-in-Frame Rule's intent clamp (M20 contract §8.5, ADR 0101; lazy).
 *
 * The **limit frame** is the frame at the resolved `maxDistance` around the weighted centre of
 * **all** targets (not the anchor subset). A target's need on one frame axis is
 * `|offset · axis| / slope − offset · forward` (the distance it needs, as in `frameGroup`); the
 * axis is **active** when that need is within `pushEdgeSlack` of the limit or beyond. Offsets use
 * where each Character would stop if its intent were clamped now (its XZ velocity times one Tick
 * plus `speed / deceleration`), so momentum never carries the group past the limit.
 *
 * Moving one Character by `m` moves its own offset by `m` and every offset by `−m · w / W` (the
 * centre follows), so for each active axis of each target the Character gets one constraint
 * normal; the parts of its move (world XZ) that point along a constraint normal are removed. That
 * covers Player 1 walking away from a framed Player 2 and Player 2 walking away from Player 1
 * alike, and a Character that would pull the centre away from someone at the edge. A platformer
 * moves along X only, so its outward `move.x` becomes 0.
 *
 * Pure function of simulated state; allocation-free once the scratch buffers have grown.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { GROUP_CAMERA_DEFAULTS } from "@toyart/render";
import type { TickFraming } from "./tick_framing.ts";

/**
 * The longest look ahead (s) along a Character's velocity. The look ahead is one Tick plus
 * `speed / deceleration`, twice the stopping distance (a margin for reduced air control). TUNED.
 */
const MAX_LOOKAHEAD_SECONDS = 0.5;
/**
 * Degrees to radians, inlined: a non-inlined `degToRad` call returns a double that V8 may box, and
 * the PERF-05 gates count that.
 */
const DEG_TO_RAD = Math.PI / 180;
/** Constraint passes before a move that still points out is stopped. */
const PASSES = 3;
/** Projections smaller than this count as zero. */
const EPSILON = 1e-9;
/**
 * Fractional values the helpers read here instead of taking them as arguments: a non-inlined call
 * with a double argument can box it, and the PERF-05 gates count that.
 */
const scalars = { dt: 0, share: 0 };

/** The camera basis (followPose conventions, as `frameGroup`; module scratch). */
const basis = { rightX: 0, rightZ: 0, upX: 0, upY: 0, upZ: 0, fwdX: 0, fwdY: 0, fwdZ: 0 };
/**
 * Total weight, then the weighted sums of x, y, z, then (divided) the weighted centre of every
 * target's look-ahead position (module scratch; a typed array, so no double is boxed).
 */
const sums = new Float64Array(4);
/** The move being clamped in world XZ: x, z (module scratch). */
const move = new Float64Array(2);
/** Per target: look-ahead position (x, y, z). Grows only. */
let ahead = new Float64Array(3 * 8);
/** Per target and axis (right, up): the XZ gradient of its need, or NaN when inactive. Grows only. */
let gradients = new Float64Array(4 * 8);
/** The constraint normals of the Character being clamped (x, z pairs). Grows only. */
let normals = new Float64Array(2 * 2 * 8);

/** Clamps the move intent of every Local Player Character in the last Tick framing. */
export function clampGroupPush(world: World, framing: TickFraming): void {
  const targets = framing.targets;
  const count = targets.length;
  if (ahead.length < 3 * count) {
    ahead = new Float64Array(3 * count);
    gradients = new Float64Array(4 * count);
    normals = new Float64Array(4 * count);
  }
  fillBasis(framing.view);
  const view = framing.view;
  const settings = framing.settings;
  const slopeY = Math.max(
    Math.tan((view.verticalFovDeg * DEG_TO_RAD) / 2) * (1 - settings.margin),
    1e-6,
  );
  const slopeX = slopeY * Math.max(view.aspect, 1e-6);
  // The limit as frameGroup resolves it: never below the one-Player distance.
  const limit = Math.max(settings.maxDistance, settings.minDistance, view.baseDistance);
  const edge = limit * (1 - GROUP_CAMERA_DEFAULTS.pushEdgeSlack);
  scalars.dt = 1 / world.resource("time").tickRate;

  // Sums live in a typed array: a double carried around a loop can be boxed per iteration.
  sums.fill(0);
  for (let index = 0; index < count; index++) {
    lookAhead(world, framing, index);
    const weight = Math.max(targets[index].weight, 0);
    sums[0] += weight;
    sums[1] += ahead[3 * index] * weight;
    sums[2] += ahead[3 * index + 1] * weight;
    sums[3] += ahead[3 * index + 2] * weight;
  }
  const totalWeight = sums[0];
  if (totalWeight <= 0) return; // nothing weighs in: no centre to keep anyone around
  sums[1] /= totalWeight; // the centre from here on
  sums[2] /= totalWeight;
  sums[3] /= totalWeight;

  let anyActive = false;
  for (let index = 0; index < count; index++) {
    const dx = ahead[3 * index] - sums[1];
    const dy = ahead[3 * index + 1] - sums[2];
    const dz = ahead[3 * index + 2] - sums[3];
    const right = dx * basis.rightX + dz * basis.rightZ;
    const up = dx * basis.upX + dy * basis.upY + dz * basis.upZ;
    const depth = dx * basis.fwdX + dy * basis.fwdY + dz * basis.fwdZ;
    const base = 4 * index;
    gradients[base] = Number.NaN;
    gradients[base + 2] = Number.NaN;
    if (Math.abs(right) / slopeX - depth >= edge) {
      const sign = right > 0 ? 1 : -1;
      gradients[base] = (sign * basis.rightX) / slopeX - basis.fwdX;
      gradients[base + 1] = (sign * basis.rightZ) / slopeX - basis.fwdZ;
      anyActive = true;
    }
    if (Math.abs(up) / slopeY - depth >= edge) {
      const sign = up > 0 ? 1 : -1;
      gradients[base + 2] = (sign * basis.upX) / slopeY - basis.fwdX;
      gradients[base + 3] = (sign * basis.upZ) / slopeY - basis.fwdZ;
      anyActive = true;
    }
  }
  if (!anyActive) return;

  for (let mover = 0; mover < count; mover++) {
    if (targets[mover].slot > 3) continue; // companions have no intent to clamp
    const entity = world.get(framing.entityAt(mover));
    const intent = entity?.characterIntent;
    if (entity === undefined || intent === undefined) continue;
    scalars.share = Math.max(targets[mover].weight, 0) / totalWeight;
    const normalCount = collectNormals(count, mover);
    if (normalCount === 0) continue;
    const platformer = entity.characterController?.movement.mode === "platformer";
    clampIntent(intent, platformer, normalCount);
  }
}

/** Fills `ahead` for target `index`: its position plus its XZ velocity times the look ahead. */
function lookAhead(world: World, framing: TickFraming, index: number): void {
  // Straight-line code without merged doubles: a value assigned in two branches can be boxed.
  const position = framing.targets[index].position;
  ahead[3 * index] = position.x;
  ahead[3 * index + 1] = position.y;
  ahead[3 * index + 2] = position.z;
  if (framing.targets[index].slot > 3) return; // companions keep their position
  const entity = world.get(framing.entityAt(index));
  const state = entity?.characterState;
  const movement = entity?.characterController?.movement;
  if (state === undefined || movement === undefined) return;
  const vx = state.velocity.x;
  const vz = state.velocity.z;
  const speed = Math.sqrt(vx * vx + vz * vz);
  const knobs = state.grounded ? movement.ground : movement.air;
  // A deceleration of 0 gives a huge stopping time, which the cap turns into the longest look.
  const seconds = Math.min(
    scalars.dt + speed / Math.max(knobs.deceleration, 1e-9),
    MAX_LOOKAHEAD_SECONDS,
  );
  ahead[3 * index] += vx * seconds;
  ahead[3 * index + 2] += vz * seconds;
}

/**
 * Fills `normals` with the unit constraint normals of moving target `mover` (whose weight share
 * of the centre is `scalars.share`); returns how many.
 */
function collectNormals(count: number, mover: number): number {
  const share = scalars.share;
  let normalCount = 0;
  for (let index = 0; index < count; index++) {
    const along = (index === mover ? 1 : 0) - share;
    if (Math.abs(along) < EPSILON) continue;
    for (let axis = 0; axis < 2; axis++) {
      const gx = gradients[4 * index + 2 * axis];
      if (Number.isNaN(gx)) continue;
      const nx = along * gx;
      const nz = along * gradients[4 * index + 2 * axis + 1];
      const length = Math.sqrt(nx * nx + nz * nz);
      if (length < 1e-6) continue;
      normals[2 * normalCount] = nx / length;
      normals[2 * normalCount + 1] = nz / length;
      normalCount++;
    }
  }
  return normalCount;
}

/**
 * Removes the outward parts of `intent.move` along the first `normalCount` normals: the move is
 * rotated into world XZ by `moveYawDeg` (platformer: `move.x` is +X), clamped, and rotated back.
 * A move that still points out after {@link PASSES} passes (a corner) is stopped. Values are
 * written only when they change.
 */
function clampIntent(
  intent: { readonly move: { x: number; y: number }; readonly moveYawDeg: number },
  platformer: boolean,
  normalCount: number,
): void {
  const yaw = intent.moveYawDeg * DEG_TO_RAD;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const mx = intent.move.x;
  const my = intent.move.y;
  // x and z live in a typed array: doubles carried around the loops could be boxed.
  move[0] = platformer ? mx : cos * mx - sin * my;
  move[1] = platformer ? 0 : -sin * mx - cos * my;
  let clamped = false;
  for (let pass = 0; pass < PASSES; pass++) {
    let changed = false;
    for (let index = 0; index < normalCount; index++) {
      const nx = normals[2 * index];
      const nz = normals[2 * index + 1];
      const along = move[0] * nx + move[1] * nz;
      if (along <= EPSILON) continue;
      changed = true;
      if (platformer) {
        move[0] = 0; // a platformer moves along X only: nothing is left to slide along the edge
      } else {
        move[0] -= along * nx;
        move[1] -= along * nz;
      }
    }
    if (!changed) break;
    clamped = true;
  }
  if (!clamped) return; // the rotation round trip would only add rounding noise
  for (let index = 0; index < normalCount; index++) {
    if (move[0] * normals[2 * index] + move[1] * normals[2 * index + 1] > EPSILON) {
      move.fill(0);
      break;
    }
  }
  const x = move[0];
  const z = move[1];
  const nextX = platformer ? x : cos * x - sin * z;
  const nextY = platformer ? my : -sin * x - cos * z;
  if (intent.move.x !== nextX) intent.move.x = nextX;
  if (intent.move.y !== nextY) intent.move.y = nextY;
}

/** The camera basis of `view` (followPose conventions, as `frameGroup`). */
function fillBasis(view: { readonly yawDeg: number; readonly pitchDeg: number }): void {
  const yaw = view.yawDeg * DEG_TO_RAD;
  const pitch = view.pitchDeg * DEG_TO_RAD;
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  basis.rightX = cosYaw;
  basis.rightZ = -sinYaw;
  basis.upX = -sinYaw * sinPitch;
  basis.upY = cosPitch;
  basis.upZ = -cosYaw * sinPitch;
  basis.fwdX = -sinYaw * cosPitch;
  basis.fwdY = -sinPitch;
  basis.fwdZ = -cosYaw * cosPitch;
}
