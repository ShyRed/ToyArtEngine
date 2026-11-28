/**
 * Platform path evaluation (PHY-13; M02 contract §6.1), pure: sampling, progress advance, pauses
 * and spin. `physics.sync` calls {@link stepPlatformPath} once per Tick for every
 * `kinematicPosition` body with a `platformPath` (before the Tick's driven targets are set), then
 * uses the written `transform` as the body's target.
 *
 * Progress units: segment index + fraction. Segment `i` runs from `points[i]` to `points[i + 1]`;
 * a `loop` path has one more segment, from the last point back to the first. Advancing moves
 * `speed · dt` meters along the path (segment lengths are straight-line distances), so the
 * progress delta is `speed · dt / segmentLength`; `ease` only shapes the motion inside a segment.
 *
 * Nothing here allocates. The per-Tick functions read `dt` from the Tick time (`time.delta`) and
 * the progress from the path, because a fractional number passed to or returned from a call V8
 * does not inline is boxed (PERF-05).
 *
 * @module
 */

import { type ComponentData, type Quat, type TickTime, timer, type Vec3 } from "@toyart/core";
import type { PlatformPath } from "../components/platform_path.ts";
import { FloatQuat, FloatVec3 } from "../sync/float_vectors.ts";

/** Component data of `platformPath`. */
type PlatformPathData = ComponentData<typeof PlatformPath>;

/** Degrees to radians. */
const DEG = Math.PI / 180;

/** Safety bound for the waypoint loop of one advance (a Tick never crosses more than this many). */
const MAX_WAYPOINTS_PER_TICK = 64;

/** The progress samplePlatformPath was asked for (sampled through the shared code path). */
const requested = { progress: 0 };
/** Pose scratch of stepPlatformPath (typed-array backed: writing fractions never allocates). */
const scratchPosition = new FloatVec3();
const scratchRotation = new FloatQuat();

/** `easeInOutSine(t) = 0.5 − 0.5·cos(π·t)`, local copy (physics does not import animation). */
export function easeInOutSine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

/**
 * Position on the path for `progress` (eased per segment) into `out`. `progress` is clamped to
 * [0, points.length - 1] for pingPong/once; for loop it is taken modulo points.length, so
 * points.length samples the first point again.
 */
export function samplePlatformPath(
  out: Vec3,
  path: Readonly<PlatformPathData>,
  progress: number,
): Vec3 {
  requested.progress = progress;
  return sampleAt(out, path, requested);
}

/** samplePlatformPath at `at.progress` (the path's own progress in the per-Tick path). */
function sampleAt(
  out: Vec3,
  path: Readonly<PlatformPathData>,
  at: Readonly<{ progress: number }>,
): Vec3 {
  const points = path.points;
  const count = points.length;
  if (count === 0) return out;
  const progress = at.progress;
  let index = 0;
  let fraction = 0;
  let next = 0;
  if (count > 1 && path.mode === "loop") {
    const wrapped = ((progress % count) + count) % count;
    index = Math.floor(wrapped);
    fraction = wrapped - index;
    next = (index + 1) % count;
  } else if (count > 1) {
    const clamped = Math.min(Math.max(progress, 0), count - 1);
    index = Math.min(Math.floor(clamped), count - 2);
    fraction = clamped - index;
    next = index + 1;
  }
  const t = path.ease === "linear" ? fraction : 0.5 - 0.5 * Math.cos(Math.PI * fraction);
  const a = points[index]!;
  const b = points[next]!;
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
}

/**
 * Advances `progress` by one Tick (§6.1): `speed · time.delta` meters along `direction`, unless
 * `time.tick < pauseEndTick`, the path has fewer than 2 points or `speed` is 0 (then progress is
 * whatever gameplay or a tween wrote). At each waypoint reached a pause of `pauseSeconds` starts
 * (`pauseEndTick = timer.start(time, pauseSeconds)`) and the rest of this Tick's distance is
 * dropped; without a pause the remainder carries into the next segment. Ends: `pingPong` reverses
 * at 0 and `points.length − 1`; `loop` wraps from `points.length` to 0 (forward) or from 0 to
 * `points.length` (backward); `once` stops at the end it runs toward.
 */
export function advancePlatformPath(path: PlatformPathData, time: TickTime): void {
  const points = path.points;
  const count = points.length;
  if (count < 2 || !(path.speed > 0) || time.tick < path.pauseEndTick) return;
  const loop = path.mode === "loop";
  const end = loop ? count : count - 1;
  let progress = Math.min(Math.max(path.progress, 0), end);
  let direction = path.direction < 0 ? -1 : 1;
  let remaining = path.speed * time.delta;
  for (let guard = 0; remaining > 0 && guard < MAX_WAYPOINTS_PER_TICK; guard++) {
    // Leave an end before moving: reverse (pingPong), wrap (loop) or stop (once).
    if (direction > 0 && progress >= end) {
      if (path.mode === "pingPong") direction = -1;
      else if (loop) progress = 0;
      else break;
    } else if (direction < 0 && progress <= 0) {
      if (path.mode === "pingPong") direction = 1;
      else if (loop) progress = end;
      else break;
    }
    const segment = direction > 0
      ? Math.floor(progress)
      : (Number.isInteger(progress) ? progress - 1 : Math.floor(progress));
    const boundary = direction > 0 ? segment + 1 : segment;
    const a = points[segment]!;
    const b = points[(segment + 1) % count]!;
    const length = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2 + (b.z - a.z) ** 2);
    const needed = Math.abs(boundary - progress) * length;
    if (length > 0 && remaining < needed) {
      progress += (direction * remaining) / length;
      remaining = 0;
      break;
    }
    remaining -= needed;
    progress = boundary;
    if (path.pauseSeconds > 0) {
      path.pauseEndTick = timer.start(time, path.pauseSeconds);
      remaining = 0;
    }
  }
  // Reaching an end reverses or wraps at once, so the stored state never sits past an end.
  if (path.mode === "pingPong") {
    if (direction > 0 && progress >= end) direction = -1;
    else if (direction < 0 && progress <= 0) direction = 1;
  } else if (loop && direction > 0 && progress >= end) {
    progress = 0;
  } else if (loop && direction < 0 && progress <= 0) {
    progress = end;
  }
  path.progress = progress;
  path.direction = direction;
}

/**
 * Integrates `spinDegPerS` (World axes, about the body origin) over `time.delta` into `rotation`,
 * in place: rotation := normalize(fromAxisAngle(spin axis, |spin|·dt) · rotation).
 */
export function spinPlatformRotation(
  rotation: Quat,
  spinDegPerS: Readonly<Vec3>,
  time: Readonly<{ delta: number }>,
): Quat {
  const sx = spinDegPerS.x;
  const sy = spinDegPerS.y;
  const sz = spinDegPerS.z;
  const rate = Math.sqrt(sx * sx + sy * sy + sz * sz);
  if (!(rate > 0)) return rotation;
  // fromAxisAngle(axis, angle) inlined: s = sin(angle / 2) on the unit axis.
  const half = (rate * DEG * time.delta) / 2;
  const s = Math.sin(half) / rate;
  const ax = sx * s;
  const ay = sy * s;
  const az = sz * s;
  const aw = Math.cos(half);
  // spin · rotation (quat.multiply inlined), then normalize.
  const { x, y, z, w } = rotation;
  const nx = ax * w + aw * x + ay * z - az * y;
  const ny = ay * w + aw * y + az * x - ax * z;
  const nz = az * w + aw * z + ax * y - ay * x;
  const nw = aw * w - ax * x - ay * y - az * z;
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
  rotation.x = nx / length;
  rotation.y = ny / length;
  rotation.z = nz / length;
  rotation.w = nw / length;
  return rotation;
}

/**
 * One Tick of a platform path (§6.1): {@link advancePlatformPath}, then `transform.position` from
 * the path at its progress (only with 2 or more points) and `transform.rotation` from the spin,
 * both over `time.delta`. The caller checks the body kind (TAE6108) and sets the driven target from
 * the written transform. `_dt` is ignored (the Tick time carries it); pass `ctx.time` only.
 */
export function stepPlatformPath(
  path: PlatformPathData,
  transform: { position: Vec3; rotation: Quat },
  time: TickTime,
  _dt?: number,
): void {
  advancePlatformPath(path, time);
  // Computed in scratch, then only changed components are written to the Component: most Ticks
  // of a paused or spin-only platform change nothing, and Component writes may box (PERF-05).
  const position = transform.position;
  if (path.points.length >= 2) {
    sampleAt(scratchPosition, path, path);
    if (position.x !== scratchPosition.x) position.x = scratchPosition.x;
    if (position.y !== scratchPosition.y) position.y = scratchPosition.y;
    if (position.z !== scratchPosition.z) position.z = scratchPosition.z;
  }
  const rotation = transform.rotation;
  scratchRotation.x = rotation.x;
  scratchRotation.y = rotation.y;
  scratchRotation.z = rotation.z;
  scratchRotation.w = rotation.w;
  spinPlatformRotation(scratchRotation, path.spinDegPerS, time);
  if (rotation.x !== scratchRotation.x) rotation.x = scratchRotation.x;
  if (rotation.y !== scratchRotation.y) rotation.y = scratchRotation.y;
  if (rotation.z !== scratchRotation.z) rotation.z = scratchRotation.z;
  if (rotation.w !== scratchRotation.w) rotation.w = scratchRotation.w;
}
