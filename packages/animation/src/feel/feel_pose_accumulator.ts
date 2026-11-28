/**
 * Composition of one Entity's feel layers into `feelPose` (M03 contract §10.3, last paragraph):
 * positions and rotations add up, scales multiply, in the fixed order idle, locomotion, lean,
 * jiggle, followThrough, airborne, squash, cutout. The final Y scale is clamped to `squashClamp`
 * (except during a pickup), keeping the volume.
 *
 * @module
 */

import type { ComponentTypes } from "@toyart/core";
import { volumeKeepingXZ } from "./feel_amounts.ts";

/** Pivot codes while composing (the string is written once at the end). */
const PIVOT_NONE = 0;
const PIVOT_BASE = 1;
const PIVOT_CENTER = 2;

/** One Entity's feel pose while `animation.feel` composes it (reused for every Entity). */
export class FeelPoseAccumulator {
  /** Position offset (m), local frame. */
  px = 0;
  py = 0;
  pz = 0;
  /** Euler rotation (deg, XYZ), local frame. */
  rx = 0;
  ry = 0;
  rz = 0;
  /** Scale factors. */
  sx = 1;
  sy = 1;
  sz = 1;
  /** False while a pickup runs (its uniform scale is never clamped). */
  clampY = true;
  /** The running squash's pivot (PIVOT_*). */
  squashPivot = PIVOT_NONE;
  /** True while an airborne stretch or a hazard pulse is active (pivot `center` without a squash). */
  centerHint = false;

  /** Back to the rest pose. */
  reset(): void {
    this.px = 0;
    this.py = 0;
    this.pz = 0;
    this.rx = 0;
    this.ry = 0;
    this.rz = 0;
    this.sx = 1;
    this.sy = 1;
    this.sz = 1;
    this.clampY = true;
    this.squashPivot = PIVOT_NONE;
    this.centerHint = false;
  }

  /** Multiply a volume-preserving Y scale `s`: `(1/√s, s, 1/√s)`. */
  scaleY(s: number): void {
    const xz = volumeKeepingXZ(s);
    this.sx *= xz;
    this.sy *= s;
    this.sz *= xz;
  }

  /** Multiply a uniform scale. */
  scaleUniform(s: number): void {
    this.sx *= s;
    this.sy *= s;
    this.sz *= s;
  }

  /** Record the pivot of the running squash. */
  setSquashPivot(pivot: "base" | "center"): void {
    this.squashPivot = pivot === "center" ? PIVOT_CENTER : PIVOT_BASE;
  }

  /** Clamp Y to `[min, max]` (unless a pickup runs), rescaling X/Z so the volume stays the same. */
  clamp(min: number, max: number): void {
    if (!this.clampY) return;
    const y = this.sy;
    const clamped = Math.min(Math.max(y, min), max);
    if (clamped === y || !(clamped > 0) || !(y > 0)) return;
    const xz = Math.sqrt(y / clamped);
    this.sx *= xz;
    this.sz *= xz;
    this.sy = clamped;
  }

  /** The pivot: the running squash's, else `center` while stretched airborne or pulsing, else `base`. */
  pivot(): "base" | "center" {
    if (this.squashPivot !== PIVOT_NONE) {
      return this.squashPivot === PIVOT_CENTER ? "center" : "base";
    }
    return this.centerHint ? "center" : "base";
  }

  /** Write the pose into a `feelPose` Component (in place). */
  writeTo(pose: ComponentTypes["feelPose"]): void {
    const position = pose.position;
    position.x = this.px;
    position.y = this.py;
    position.z = this.pz;
    const rotation = pose.rotationDeg;
    rotation.x = this.rx;
    rotation.y = this.ry;
    rotation.z = this.rz;
    const scale = pose.scale;
    scale.x = this.sx;
    scale.y = this.sy;
    scale.z = this.sz;
    const pivot = this.pivot();
    if (pose.pivot !== pivot) pose.pivot = pivot;
  }
}
