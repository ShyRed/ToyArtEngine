/**
 * Contact-AO decals under static props (REN-37; M21 contract §8.2): an Entity with `contactShadow`
 * whose `ao` is on and that has no dynamic body gets a soft decal at the base of its rest pose,
 * 1.2 × its footprint radius, darkened by `aoStrength × lighting.shadows.aoStrength`. The decal is
 * an instance of the shared blob mesh (`blob_shapes.ts`, softness 1).
 *
 * Placement (position, yaw, size) is computed once per change of the prop's transform and cached
 * per Entity; each Frame only copies the cached numbers into the instance buffer. Entries of
 * Entities no longer drawn are dropped at the end of the Frame. Allocation-free while the set of
 * props is unchanged.
 *
 * @module
 */

import type { Entity, EntityId } from "@toyart/core";
import type { ContactShadow } from "../../components/contact_shadow.ts";
import type { ComponentData } from "@toyart/core";
import {
  type BlobShape,
  contactAoShape,
  createBlobShape,
  drawsContactAo,
} from "../../shadows/blob_shape_params.ts";
import type { DrawnSlot } from "../render_sync_types.ts";

/** `contactShadow` Component data. */
export type ContactShadowData = ComponentData<typeof ContactShadow>;

/** An Entity's `contactShadow`, read by name. */
export function contactShadowOf(entity: Entity): ContactShadowData | undefined {
  return (entity as unknown as { readonly contactShadow?: ContactShadowData }).contactShadow;
}

/** An Entity's `rigidBody.kind`, read by name (render does not import physics). */
export function rigidBodyKindOf(entity: Entity): string | undefined {
  return (entity as unknown as { readonly rigidBody?: { readonly kind?: string } }).rigidBody
    ?.kind;
}

/** The cached decal of one prop (World Position, not origin-relative). */
export interface ContactAoPlacement {
  x: number;
  y: number;
  z: number;
  cosYaw: number;
  sinYaw: number;
  readonly shape: BlobShape;
  /** Inputs the placement was computed from (a change recomputes it). */
  keyX: number;
  keyY: number;
  keyZ: number;
  keyFootprintX: number;
  keyFootprintZ: number;
  keyQx: number;
  keyQy: number;
  keyQz: number;
  keyQw: number;
  keyScaleX: number;
  keyScaleZ: number;
  stamp: number;
}

/** The quaternion members the yaw reads. */
interface Quaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

const IDENTITY: Quaternion = { x: 0, y: 0, z: 0, w: 1 };

/** The contact-AO decals of one backend (see the module doc). */
export class ContactAo {
  readonly #entries = new Map<EntityId, ContactAoPlacement>();
  #stamp = 0;
  #seen = 0;
  /** Placements computed since start (tests: a still prop is placed once). */
  placements = 0;

  /** Starts a Frame. */
  begin(): void {
    this.#stamp++;
    this.#seen = 0;
  }

  /**
   * The decal of `slot`, or null when it draws none (no `contactShadow`, `ao` off, a dynamic
   * body, or hidden).
   */
  place(slot: DrawnSlot): ContactAoPlacement | null {
    const data = contactShadowOf(slot.entity);
    if (data === undefined || !slot.object.visible) return null;
    if (!drawsContactAo(data.ao, rigidBodyKindOf(slot.entity))) return null;
    let entry = this.#entries.get(slot.id);
    if (entry === undefined) {
      entry = createPlacement();
      this.#entries.set(slot.id, entry);
    }
    const q = (slot.object as { readonly quaternion?: Quaternion }).quaternion ?? IDENTITY;
    if (changed(entry, slot, q, data)) this.#compute(entry, slot, q, data);
    if (entry.stamp !== this.#stamp) this.#seen++;
    entry.stamp = this.#stamp;
    return entry;
  }

  /** Ends a Frame: drops the decals of Entities not placed in it. */
  end(): void {
    if (this.#seen === this.#entries.size) return;
    for (const [id, entry] of this.#entries) {
      if (entry.stamp !== this.#stamp) this.#entries.delete(id);
    }
  }

  /** Cached decals (tests). */
  get size(): number {
    return this.#entries.size;
  }

  #compute(
    entry: ContactAoPlacement,
    slot: DrawnSlot,
    q: Quaternion,
    data: ContactShadowData,
  ): void {
    this.placements++;
    entry.keyX = slot.worldPosition.x;
    entry.keyY = slot.baseY;
    entry.keyZ = slot.worldPosition.z;
    entry.keyFootprintX = slot.footprintX;
    entry.keyFootprintZ = slot.footprintZ;
    entry.keyQx = q.x;
    entry.keyQy = q.y;
    entry.keyQz = q.z;
    entry.keyQw = q.w;
    entry.keyScaleX = data.scale.x;
    entry.keyScaleZ = data.scale.y;
    entry.x = slot.worldPosition.x;
    entry.y = slot.baseY;
    entry.z = slot.worldPosition.z;
    contactAoShape(slot.footprintX * data.scale.x, slot.footprintZ * data.scale.y, entry.shape);
    writeYaw(entry, q, entry.shape.alongZ);
  }
}

function createPlacement(): ContactAoPlacement {
  return {
    x: 0,
    y: 0,
    z: 0,
    cosYaw: 1,
    sinYaw: 0,
    shape: createBlobShape(),
    keyX: Number.NaN,
    keyY: Number.NaN,
    keyZ: Number.NaN,
    keyFootprintX: Number.NaN,
    keyFootprintZ: Number.NaN,
    keyQx: Number.NaN,
    keyQy: Number.NaN,
    keyQz: Number.NaN,
    keyQw: Number.NaN,
    keyScaleX: Number.NaN,
    keyScaleZ: Number.NaN,
    stamp: -1,
  };
}

function changed(
  entry: ContactAoPlacement,
  slot: DrawnSlot,
  q: Quaternion,
  data: ContactShadowData,
): boolean {
  return entry.keyX !== slot.worldPosition.x || entry.keyY !== slot.baseY ||
    entry.keyZ !== slot.worldPosition.z || entry.keyFootprintX !== slot.footprintX ||
    entry.keyFootprintZ !== slot.footprintZ || entry.keyQx !== q.x || entry.keyQy !== q.y ||
    entry.keyQz !== q.z || entry.keyQw !== q.w || entry.keyScaleX !== data.scale.x ||
    entry.keyScaleZ !== data.scale.y;
}

/**
 * The yaw that maps the quad's local X onto the object's local X (or Z when `alongZ`), as cosine
 * and sine, from the object's rotation projected on the ground plane.
 */
export function writeYaw(
  out: { cosYaw: number; sinYaw: number },
  q: Quaternion,
  alongZ: boolean,
): void {
  // The object's local X axis in World space, projected onto XZ.
  const ax = 1 - 2 * (q.y * q.y + q.z * q.z);
  const az = 2 * (q.x * q.z - q.w * q.y);
  const length = Math.sqrt(ax * ax + az * az); // not Math.hypot: it boxes its arguments (I7)
  let cos = length > 1e-6 ? ax / length : 1;
  let sin = length > 1e-6 ? -az / length : 0;
  if (alongZ) {
    const turned = -sin; // yaw + 90°
    sin = cos;
    cos = turned;
  }
  out.cosYaw = cos;
  out.sinYaw = sin;
}
