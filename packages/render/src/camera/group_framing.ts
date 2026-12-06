/**
 * Group Camera framing (M20 contract §8.2): pure and three-free. `frameGroup` finds the weighted
 * centre and the camera distance that fits every target with a margin, clamped to the Group
 * Camera's limits; at the limit it frames the anchor subset.
 *
 * Conventions match `followPose`: at yaw 0 the camera looks toward -Z, pitch is the angle of the
 * view below the horizon, and the camera sits `distance` back from the centre along the view
 * direction. A target's offset from the centre is split into right, up and depth (along the view);
 * at camera distance `d` it fits when `|right| ≤ halfWidth(d + depth)` and
 * `|up| ≤ halfHeight(d + depth)`, with the half extents of {@link frameHalfExtents}.
 *
 * The limit `maxDistance` is never below the one-Player distance `max(minDistance, baseDistance)`,
 * so a single target always gets that distance exactly.
 *
 * Nothing allocates once `out.inFrame` has its length; a module scratch buffer grows only when a
 * call has more targets than any call before.
 *
 * @module
 */

import { degToRad, type Vec2, type Vec3 } from "@toyart/core";
import { GROUP_FRAMING_EXHAUSTIVE_TARGETS } from "./group_framing_constants.ts";

/** One Entity the Group Camera keeps in frame. */
export interface GroupFramingTarget {
  /** World position (simulated in Tick framing, drawn in render fallback framing). */
  readonly position: Readonly<Vec3>;
  /** Weight in the centre (1 for Player Characters, `groupCameraTarget.weight` otherwise). */
  readonly weight: number;
  /** The Local Player slot, or a value above 3 for companions (ties go to the lowest slot). */
  readonly slot: number;
}

/** The used camera's view the framing is computed for. */
export interface GroupFramingView {
  /** Camera yaw in degrees. */
  readonly yawDeg: number;
  /** Camera pitch in degrees. */
  readonly pitchDeg: number;
  /** Vertical field of view in degrees. */
  readonly verticalFovDeg: number;
  /** Width / height. */
  readonly aspect: number;
  /** The rig's distance × camera.zoom (the one-Player distance). */
  readonly baseDistance: number;
}

/** The resolved `groupCamera` settings. */
export interface GroupFramingSettings {
  /** Closest camera distance in metres. */
  readonly minDistance: number;
  /** The zoom-out limit in metres, resolved (never 0). */
  readonly maxDistance: number;
  /** Screen-space margin as a fraction of the half view (0–0.45). */
  readonly margin: number;
  /** Direction of progress for choosing the anchor subset; zero = none. */
  readonly progress: Readonly<Vec3>;
}

/** The result of {@link frameGroup}; reused across calls. */
export interface GroupFraming {
  /** The point the rig aims at (weighted centre of the framed subset). */
  readonly centre: Vec3;
  /** Camera distance, in [max(minDistance, baseDistance), maxDistance]. */
  distance: number;
  /** True when the targets need more than maxDistance. */
  atLimit: boolean;
  /** Per target index: inside the frame (with margin) at this framing. */
  readonly inFrame: boolean[];
}

/** A fresh framing result (setup only; reuse it across {@link frameGroup} calls). */
export function createGroupFraming(): GroupFraming {
  return { centre: { x: 0, y: 0, z: 0 }, distance: 0, atLimit: false, inFrame: [] };
}

/** Slack (m) for the in-frame test and the progress tie, so rounding never flips a result. */
const EPSILON = 1e-9;

/** The camera basis and the frame slopes of the current call (module scratch, no allocation). */
const view = {
  rightX: 0,
  rightZ: 0,
  upX: 0,
  upY: 0,
  upZ: 0,
  forwardX: 0,
  forwardY: 0,
  forwardZ: 0,
  /** Half width per metre of depth (margin applied). */
  slopeX: 1,
  /** Half height per metre of depth (margin applied). */
  slopeY: 1,
  /** The resolved zoom-out limit (m); helpers read it here so no call passes a double (PERF-05). */
  limit: 1,
};
/**
 * Results of the distance helpers. They write here instead of returning a number: a call that
 * returns a double without being inlined boxes it, and the PERF-05 gates count that.
 */
const result = { need: 0, required: 0 };
/** Subset membership per target index (grows only). */
let members = new Uint8Array(16);
/** Scratch centre for trying subsets. */
const trial: Vec3 = { x: 0, y: 0, z: 0 };

/** Computes the framing into `out` (no allocation once `out` is sized). */
export function frameGroup(
  targets: readonly GroupFramingTarget[],
  frameView: GroupFramingView,
  settings: GroupFramingSettings,
  out: GroupFraming,
): GroupFraming {
  const count = targets.length;
  out.inFrame.length = count;
  prepareView(frameView, settings);
  const lower = Math.max(settings.minDistance, frameView.baseDistance);
  const limit = Math.max(settings.maxDistance, lower);
  view.limit = limit;
  if (members.length < count) members = new Uint8Array(Math.max(count, members.length * 2));

  members.fill(1, 0, count);
  weightedCentre(targets, out.centre);
  requiredDistance(targets, out.centre);
  const required = result.required;
  if (required <= limit) {
    out.distance = Math.max(required, lower);
    out.atLimit = false;
    out.inFrame.fill(true);
    return out;
  }

  out.atLimit = true;
  out.distance = limit;
  if (count <= GROUP_FRAMING_EXHAUSTIVE_TARGETS) chooseAnchorExhaustive(targets, settings);
  else chooseAnchorGreedy(targets);
  weightedCentre(targets, out.centre);
  for (let index = 0; index < count; index++) {
    out.inFrame[index] = members[index] === 1 || fitsAt(targets[index], out.centre);
  }
  return out;
}

/** The world-space half extents (right, up axes) of the frame at `distance` (margin applied). */
export function frameHalfExtents(
  frameView: GroupFramingView,
  distance: number,
  margin: number,
  out: Vec2,
): Vec2 {
  const halfHeight = distance * Math.tan(degToRad(frameView.verticalFovDeg) / 2) * (1 - margin);
  out.x = halfHeight * frameView.aspect;
  out.y = halfHeight;
  return out;
}

/** Fills the module basis and slopes from the view (followPose conventions). */
function prepareView(frameView: GroupFramingView, settings: GroupFramingSettings): void {
  const margin = settings.margin;
  const yaw = degToRad(frameView.yawDeg);
  const pitch = degToRad(frameView.pitchDeg);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  view.rightX = cosYaw;
  view.rightZ = -sinYaw;
  view.upX = -sinYaw * sinPitch;
  view.upY = cosPitch;
  view.upZ = -cosYaw * sinPitch;
  view.forwardX = -sinYaw * cosPitch;
  view.forwardY = -sinPitch;
  view.forwardZ = -cosYaw * cosPitch;
  const slope = Math.max(Math.tan(degToRad(frameView.verticalFovDeg) / 2) * (1 - margin), 1e-6);
  view.slopeY = slope;
  view.slopeX = slope * Math.max(frameView.aspect, 1e-6);
}

/** Weighted mean of the member targets into `out` (plain mean when their weights sum to 0). */
function weightedCentre(targets: readonly GroupFramingTarget[], out: Vec3): void {
  let total = 0;
  let x = 0;
  let y = 0;
  let z = 0;
  let plainX = 0;
  let plainY = 0;
  let plainZ = 0;
  let memberCount = 0;
  for (let index = 0; index < targets.length; index++) {
    if (members[index] !== 1) continue;
    const { position, weight } = targets[index];
    const w = weight > 0 ? weight : 0;
    total += w;
    x += position.x * w;
    y += position.y * w;
    z += position.z * w;
    plainX += position.x;
    plainY += position.y;
    plainZ += position.z;
    memberCount++;
  }
  if (total > 0) {
    out.x = x / total;
    out.y = y / total;
    out.z = z / total;
  } else if (memberCount > 0) {
    out.x = plainX / memberCount;
    out.y = plainY / memberCount;
    out.z = plainZ / memberCount;
  } else {
    out.x = 0;
    out.y = 0;
    out.z = 0;
  }
}

/**
 * The distance one target needs around `centre` (may be negative when it sits on the centre),
 * left in `result.need`.
 */
function targetRequirement(target: GroupFramingTarget, centre: Readonly<Vec3>): void {
  const dx = target.position.x - centre.x;
  const dy = target.position.y - centre.y;
  const dz = target.position.z - centre.z;
  const right = dx * view.rightX + dz * view.rightZ;
  const up = dx * view.upX + dy * view.upY + dz * view.upZ;
  const depth = dx * view.forwardX + dy * view.forwardY + dz * view.forwardZ;
  result.need = Math.max(Math.abs(right) / view.slopeX, Math.abs(up) / view.slopeY) - depth;
}

/**
 * The smallest distance that fits every member target around `centre` (0 with no members), left
 * in `result.required`.
 */
function requiredDistance(targets: readonly GroupFramingTarget[], centre: Readonly<Vec3>): void {
  let required = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < targets.length; index++) {
    if (members[index] !== 1) continue;
    targetRequirement(targets[index], centre);
    if (result.need > required) required = result.need;
  }
  result.required = required === Number.NEGATIVE_INFINITY ? 0 : required;
}

/** True when the target lies inside the frame (margin applied) at the limit around `centre`. */
function fitsAt(target: GroupFramingTarget, centre: Readonly<Vec3>): boolean {
  const limit = view.limit;
  targetRequirement(target, centre);
  return result.need <= limit + EPSILON * Math.max(1, limit);
}

/**
 * Leaves the anchor subset in `members`: the largest subset that fits at the limit; ties go to the
 * centre farthest along `progress` (when non-zero), then to the subset containing the lowest slot.
 */
function chooseAnchorExhaustive(
  targets: readonly GroupFramingTarget[],
  settings: GroupFramingSettings,
): void {
  const count = targets.length;
  const limit = view.limit;
  const progress = settings.progress;
  const progressLength = Math.sqrt(
    progress.x * progress.x + progress.y * progress.y + progress.z * progress.z,
  );
  const progressSlack = EPSILON * Math.max(1, progressLength);
  let bestMask = 0;
  let bestSize = 0;
  let bestAlong = 0;
  for (let mask = 1; mask < 1 << count; mask++) {
    const size = fillMembers(mask, count);
    if (size < bestSize) continue;
    weightedCentre(targets, trial);
    requiredDistance(targets, trial);
    if (result.required > limit) continue;
    const along = trial.x * progress.x + trial.y * progress.y + trial.z * progress.z;
    let better = size > bestSize;
    if (!better && progressLength > 0 && Math.abs(along - bestAlong) > progressSlack) {
      better = along > bestAlong;
    } else if (!better) {
      better = containsLowestSlot(targets, mask, bestMask);
    }
    if (better) {
      bestMask = mask;
      bestSize = size;
      bestAlong = along;
    }
  }
  fillMembers(bestMask, count);
}

/** Leaves in `members` what remains after dropping the most demanding target until the rest fit. */
function chooseAnchorGreedy(targets: readonly GroupFramingTarget[]): void {
  const limit = view.limit;
  for (;;) {
    weightedCentre(targets, trial);
    let worst = -1;
    let worstNeed = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < targets.length; index++) {
      if (members[index] !== 1) continue;
      targetRequirement(targets[index], trial);
      const need = result.need;
      // Ties drop the higher slot (then the higher index), so the lowest slot stays framed.
      if (
        need > worstNeed || (need === worstNeed && isLowerSlot(targets, worst, index))
      ) {
        worst = index;
        worstNeed = need;
      }
    }
    if (worst < 0 || worstNeed <= limit) return;
    members[worst] = 0;
  }
}

/** Sets `members` from a bit mask; returns the member count. */
function fillMembers(mask: number, count: number): number {
  let size = 0;
  for (let index = 0; index < count; index++) {
    const member = (mask >> index) & 1;
    members[index] = member;
    size += member;
  }
  return size;
}

/** True when `a` comes before `b` by (slot, index). */
function isLowerSlot(targets: readonly GroupFramingTarget[], a: number, b: number): boolean {
  const slotA = targets[a].slot;
  const slotB = targets[b].slot;
  return slotA < slotB || (slotA === slotB && a < b);
}

/**
 * The lowest-slot tie rule between two subsets of equal size: the one holding the lowest (slot,
 * index) target they do not share wins; equal masks never replace each other.
 */
function containsLowestSlot(
  targets: readonly GroupFramingTarget[],
  candidate: number,
  best: number,
): boolean {
  const differ = candidate ^ best;
  let lowest = -1;
  for (let index = 0; index < targets.length; index++) {
    if (((differ >> index) & 1) === 0) continue;
    if (lowest < 0 || isLowerSlot(targets, index, lowest)) lowest = index;
  }
  return lowest >= 0 && ((candidate >> lowest) & 1) === 1;
}
