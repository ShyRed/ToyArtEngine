/**
 * One-way platforms (PHY-14; M02 contract §6.2): the Rapier `PhysicsHooks` object with the sticky
 * per-pair rule for dynamic bodies, the per-body cache it reads, and the vertical bounds used for
 * cached one-way tops (and the bottoms of dynamic bodies).
 *
 * Invariant P6: the hook reads only JS-side caches (slot fields filled before the step); it never
 * calls a Rapier method. Characters use the KCC predicate (stream P2) over `RapierSlot.oneWayTop`.
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";
import type { RapierSlot } from "./rapier_slots.ts";
import type { PhysicsHooks, SolverFlags, SolverFlagsEnum } from "./rapier_types.ts";
import { pairKey } from "./rapier_events.ts";

/** A dynamic body lands on a one-way collider when its bottom is at most this far below the top. */
export const ONE_WAY_LANDING_TOLERANCE = 0.05;

/** Lowest and highest world Y of a collider (origin-relative). */
export interface VerticalBounds {
  min: number;
  max: number;
}

/**
 * Vertical bounds of the built shape of `slot` at collider pose (`position`, `rotation`): every
 * primitive part, or the points of hulls, trimeshes and heightfields. Allocation-free.
 */
export function verticalBounds(
  slot: RapierSlot,
  position: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  out: VerticalBounds,
): VerticalBounds {
  const { x, y, z, w } = rotation;
  // Row 1 (world Y) of the collider's rotation matrix.
  const r10 = 2 * (x * y + w * z);
  const r11 = 1 - 2 * (x * x + z * z);
  const r12 = 2 * (y * z - w * x);
  out.min = Number.POSITIVE_INFINITY;
  out.max = Number.NEGATIVE_INFINITY;
  const points = slot.points;
  if (points !== null) {
    for (let i = 0; i < points.length; i += 3) {
      const py = position.y + r10 * points[i] + r11 * points[i + 1] + r12 * points[i + 2];
      if (py < out.min) out.min = py;
      if (py > out.max) out.max = py;
    }
    return out;
  }
  for (const part of slot.parts) {
    const p = part.position;
    const center = position.y + r10 * p.x + r11 * p.y + r12 * p.z;
    const extent = partExtentY(part.kind, part.size, rotation, part.rotation);
    if (center - extent < out.min) out.min = center - extent;
    if (center + extent > out.max) out.max = center + extent;
  }
  if (out.min > out.max) out.min = out.max = position.y;
  return out;
}

/** Half extent along world Y of one primitive part rotated by `outer` × `inner`. */
function partExtentY(
  kind: RapierSlot["parts"][number]["kind"],
  size: Readonly<Vec3>,
  outer: Readonly<Quat>,
  inner: Readonly<Quat>,
): number {
  // Combined rotation q = outer * inner (only row 1 is needed).
  const x = outer.w * inner.x + outer.x * inner.w + outer.y * inner.z - outer.z * inner.y;
  const y = outer.w * inner.y - outer.x * inner.z + outer.y * inner.w + outer.z * inner.x;
  const z = outer.w * inner.z + outer.x * inner.y - outer.y * inner.x + outer.z * inner.w;
  const w = outer.w * inner.w - outer.x * inner.x - outer.y * inner.y - outer.z * inner.z;
  const r10 = 2 * (x * y + w * z);
  const r11 = 1 - 2 * (x * x + z * z);
  const r12 = 2 * (y * z - w * x);
  switch (kind) {
    case "box":
      return (Math.abs(r10) * size.x + Math.abs(r11) * size.y + Math.abs(r12) * size.z) / 2;
    case "sphere":
      return size.x;
    case "capsule":
      return Math.abs(r11) * (size.y / 2 - size.x) + size.x;
    case "cylinder":
    case "cone":
      return Math.abs(r11) * size.y / 2 + size.x * Math.sqrt(Math.max(0, 1 - r11 * r11));
  }
}

/**
 * The one hooks object per Rapier World, passed to every `world.step` (§4.11). Dynamic bodies get
 * a sticky decision per (one-way collider, body) pair: made when the pair is first reported, kept
 * while it is reported every step, forgotten after a step without it.
 */
export class OneWayHooks implements PhysicsHooks {
  /** Steps counted by the backend's stepRapier() (sticky decisions compare against it). */
  step = 0;
  readonly #slotOfCollider: (handle: number) => RapierSlot | undefined;
  readonly #flags: SolverFlagsEnum;
  /** pairKey -> step * 2 + (solid ? 1 : 0). */
  readonly #decisions = new Map<number, number>();
  readonly #prune = (value: number, key: number): void => {
    if (Math.floor(value / 2) < this.step) this.#decisions.delete(key);
  };

  constructor(slotOfCollider: (handle: number) => RapierSlot | undefined, flags: SolverFlagsEnum) {
    this.#slotOfCollider = slotOfCollider;
    this.#flags = flags;
  }

  /** Number of remembered pair decisions (tests). */
  get decisions(): number {
    return this.#decisions.size;
  }

  filterContactPair(
    collider1: number,
    collider2: number,
    _body1: number,
    _body2: number,
  ): SolverFlags | null {
    const s1 = this.#slotOfCollider(collider1);
    const s2 = this.#slotOfCollider(collider2);
    const impulse = this.#flags.COMPUTE_IMPULSE;
    if (s1 === undefined || s2 === undefined || s1.oneWay === s2.oneWay) return impulse;
    const platform = s1.oneWay ? s1 : s2;
    const other = s1.oneWay ? s2 : s1;
    if (!other.dynamic) return impulse;
    const key = pairKey(platform.entity, other.entity);
    const previous = this.#decisions.get(key);
    let solid: boolean;
    if (previous !== undefined && Math.floor(previous / 2) >= this.step - 1) {
      solid = (previous & 1) === 1;
    } else {
      solid = other.cacheVy <= 0 &&
        other.cacheBottom >= platform.oneWayTop - ONE_WAY_LANDING_TOLERANCE;
    }
    this.#decisions.set(key, this.step * 2 + (solid ? 1 : 0));
    return solid ? impulse : this.#flags.EMPTY;
  }

  filterIntersectionPair(
    _collider1: number,
    _collider2: number,
    _body1: number,
    _body2: number,
  ): boolean {
    return true;
  }

  /** After a step: forget pairs that were not reported in it. */
  endStep(): void {
    if (this.#decisions.size > 0) this.#decisions.forEach(this.#prune);
  }

  /** Forget everything (reset, rebuild). */
  clear(): void {
    this.#decisions.clear();
    this.step = 0;
  }
}
