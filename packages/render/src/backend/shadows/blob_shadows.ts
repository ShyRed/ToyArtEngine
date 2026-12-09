/**
 * Blob shadows (REN-11, M03 contract §7.4; shapes, squash and contact AO since M21 §8.2): one
 * `InstancedMesh` (`blob_shapes.ts`) for every Entity whose `readability.blobShadow` resolves to on
 * and every contact-AO decal of a static prop (`contact_ao.ts`), one draw on every Quality Preset.
 * Per-instance alpha `lighting.blobShadow.opacity × fade(height)` times the shape falloff, clamped
 * to `1 − minBrightness` where the Quality Preset has no `floor` MRT channel (`low`).
 *
 * Shape: an Entity without `contactShadow` keeps the M03 disc from its footprint; with it, the
 * shape (`auto`: oval above aspect 1.3) and `scale` apply. Every blob follows the feel pose: its
 * horizontal scale × (1 + squash) (`blob_shape_params.ts`), lifted with the body.
 *
 * Ground height: a grounded character uses `CameraPhysics.groundY` (no cast); everything else uses a
 * cached `groundBelow` result refreshed round-robin, at most 8 casts per Frame, airborne characters
 * first. Without the seam (no physics) the object's own base height is the ground.
 *
 * Mesh slots and glTF model slots (M04 §12.1) both cast blobs; a model slot whose Asset is still
 * loading draws only its blob, sized from the manifest bounds.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { styleChannel } from "@toyart/style";
import type { CameraPhysics } from "../../render_plugin.ts";
import {
  BLOB_LIFT_M,
  blobAlphaCap,
  blobOpacity,
  blobShadowEnabled,
  GROUND_SEARCH_DISTANCE_M,
  MAX_GROUND_CASTS_PER_FRAME,
} from "../../shadows/blob_params.ts";
import {
  blobShape,
  contactAoAlpha,
  createBlobShape,
  createBlobShapeInput,
  resolveBlobShape,
} from "../../shadows/blob_shape_params.ts";
import type { InstancedMesh } from "../materials/toy_three.ts";
import type { ToySharedUniforms } from "../materials/toy_uniforms.ts";
import type { DrawnSlot, SyncFrame } from "../render_sync_types.ts";
import type { ThreeModule } from "../three_types.ts";
import {
  BLOB_CAPACITY,
  type BlobMesh,
  commitBlobInstances,
  createBlobInstance,
  createBlobMesh,
  disposeBlobMesh,
  writeBlobInstance,
} from "./blob_shapes.ts";
import { ContactAo, contactShadowOf, writeYaw } from "./contact_ao.ts";

export { BLOB_ALPHA_ATTRIBUTE, BLOB_CAPACITY, BLOB_SHAPE_ATTRIBUTE } from "./blob_shapes.ts";

const OPACITY = styleChannel("lighting.blobShadow.opacity");
const RADIUS_SCALE = styleChannel("lighting.blobShadow.radiusScale");
const MIN_BRIGHTNESS = styleChannel("lighting.shadows.minBrightness");
const AO_STRENGTH = styleChannel("lighting.shadows.aoStrength");

/** Blob instances keep the M03 falloff; contact-AO decals fade from the centre. */
const BLOB_SOFTNESS = 0;
const CONTACT_AO_SOFTNESS = 1;

/**
 * The ground cast origin, an instance of its own class: the `{ x, y, z }` literal map is shared
 * engine-wide and may hold tagged fields, where every double store boxes (M21 I7).
 */
class CastOrigin implements Vec3 {
  x = 0.5;
  y = 0.5;
  z = 0.5;
}
const castOrigin: Vec3 = new CastOrigin();
const NO_SLOTS: readonly DrawnSlot[] = [];
const scratchShape = createBlobShape();
// Records, not call arguments: a call that is not inlined boxes its double arguments (M21 I7).
const scratchShapeInput = createBlobShapeInput();
const scratchInstance = createBlobInstance();

/** The blob shadows of one backend (see the module doc). */
export class BlobShadows {
  readonly mesh: InstancedMesh;
  readonly #blobs: BlobMesh;
  readonly #physics: CameraPhysics | undefined;
  /** Since M21 (§8.2): the contact-AO decals of static props. */
  readonly contactAo = new ContactAo();
  #hasFloorChannel: boolean;
  #cursor = 0;
  /** `groundBelow` casts made in the last Frame (tests). */
  castsLastFrame = 0;

  constructor(
    three: ThreeModule,
    shared: ToySharedUniforms,
    options: { readonly cameraPhysics?: CameraPhysics; readonly hasFloorChannel: boolean },
  ) {
    this.#physics = options.cameraPhysics;
    this.#hasFloorChannel = options.hasFloorChannel;
    this.#blobs = createBlobMesh(three, shared);
    this.mesh = this.#blobs.mesh;
  }

  /** The current alpha cap (1, or `1 − minBrightness` without a floor channel). */
  get alphaCap(): number {
    return this.#blobs.alphaCap.value;
  }

  /** The alpha of instance `index` written by the last update (tests). */
  alphaOf(index: number): number {
    return this.#blobs.alpha.array[index];
  }

  /** The shape `(kind, aspect, softness)` of instance `index` (tests). */
  shapeOf(index: number): [number, number, number] {
    const shapes = this.#blobs.shape.array;
    return [shapes[index * 3], shapes[index * 3 + 1], shapes[index * 3 + 2]];
  }

  /** Quality switch: whether the scene pass has the `floor` MRT channel (medium/high). */
  setFloorChannel(hasFloorChannel: boolean): void {
    this.#hasFloorChannel = hasFloorChannel;
  }

  /**
   * `render.sync`, after the slots are placed: per drawn slot its contact-AO decal (static props)
   * and its blob, `slots` then `more` (the model slots). Allocation-free.
   */
  update(
    slots: readonly DrawnSlot[],
    frame: SyncFrame,
    more: readonly DrawnSlot[] = NO_SLOTS,
  ): void {
    const vector = frame.uniforms.frameVector;
    const aoStrength = vector[AO_STRENGTH];
    this.#blobs.alphaCap.value = blobAlphaCap(this.#hasFloorChannel, vector[MIN_BRIGHTNESS]);
    this.#refreshGround(slots, more);
    const origin = frame.origin;
    const total = slots.length + more.length;
    const contactAo = this.contactAo;
    contactAo.begin();
    let count = 0;
    for (let index = 0; index < total && count < BLOB_CAPACITY; index++) {
      const slot = slotAt(slots, more, index);
      const decal = contactAo.place(slot);
      if (decal !== null) {
        const data = contactShadowOf(slot.entity);
        const shape = decal.shape;
        const instance = scratchInstance;
        instance.x = decal.x - origin.x;
        instance.y = decal.y + BLOB_LIFT_M - origin.y;
        instance.z = decal.z - origin.z;
        instance.cosYaw = decal.cosYaw;
        instance.sinYaw = decal.sinYaw;
        instance.radiusX = shape.radiusX;
        instance.radiusZ = shape.radiusZ;
        instance.alpha = contactAoAlpha(data?.aoStrength ?? 0, aoStrength);
        instance.kind = shape.kind;
        instance.aspect = shape.aspect;
        instance.softness = CONTACT_AO_SOFTNESS;
        writeBlobInstance(this.#blobs, count++, instance);
        if (count >= BLOB_CAPACITY) break;
      }
      if (!hasBlob(slot) || !slot.object.visible) continue;
      this.#writeBlob(slot, count++, vector, origin);
    }
    contactAo.end();
    commitBlobInstances(this.#blobs, count);
  }

  /** Removes the blob mesh from its parent and frees its geometry and material. */
  dispose(): void {
    disposeBlobMesh(this.#blobs);
  }

  /** One blob: shape from `contactShadow` (disc without it), size from the feel pose and height. */
  #writeBlob(
    slot: DrawnSlot,
    index: number,
    vector: ArrayLike<number>,
    origin: Readonly<Vec3>,
  ): void {
    const ground = Number.isNaN(slot.groundY) ? slot.baseY : Math.min(slot.groundY, slot.baseY);
    const height = slot.baseY - ground;
    const data = contactShadowOf(slot.entity);
    const input = scratchShapeInput;
    input.radiusScale = vector[RADIUS_SCALE];
    input.footprintX = slot.footprintX * (data?.scale.x ?? 1);
    input.footprintZ = slot.footprintZ * (data?.scale.y ?? 1);
    input.heightAboveGround = height;
    input.feelX = slot.feelX;
    input.feelY = slot.feelY;
    input.feelZ = slot.feelZ;
    const kind = data === undefined
      ? "disc"
      : resolveBlobShape(data.shape, input.footprintX, input.footprintZ);
    const shape = blobShape(kind, input, scratchShape);
    const instance = scratchInstance;
    if (kind === "disc") {
      instance.cosYaw = 1;
      instance.sinYaw = 0;
    } else {
      const q = (slot.object as { readonly quaternion?: Parameters<typeof writeYaw>[1] })
        .quaternion;
      if (q === undefined) {
        instance.cosYaw = shape.alongZ ? 0 : 1;
        instance.sinYaw = shape.alongZ ? 1 : 0;
      } else writeYaw(instance, q, shape.alongZ);
    }
    instance.x = slot.worldPosition.x - origin.x;
    instance.y = ground + BLOB_LIFT_M - origin.y;
    instance.z = slot.worldPosition.z - origin.z;
    instance.radiusX = shape.radiusX;
    instance.radiusZ = shape.radiusZ;
    instance.alpha = blobOpacity(vector[OPACITY], height);
    instance.kind = shape.kind;
    instance.aspect = shape.aspect;
    instance.softness = BLOB_SOFTNESS;
    writeBlobInstance(this.#blobs, index, instance);
  }

  /** Ground heights: groundY for grounded characters, ≤ 8 casts per Frame (airborne first). */
  #refreshGround(slots: readonly DrawnSlot[], more: readonly DrawnSlot[]): void {
    this.castsLastFrame = 0;
    const physics = this.#physics;
    const total = slots.length + more.length;
    if (physics === undefined) {
      for (let index = 0; index < total; index++) slotAt(slots, more, index).groundY = Number.NaN;
      return;
    }
    let casts = 0;
    for (let index = 0; index < total; index++) {
      const slot = slotAt(slots, more, index);
      if (!hasBlob(slot)) continue;
      const grounded = physics.grounded(slot.id);
      if (grounded === true) {
        slot.groundY = physics.groundY(slot.id) ?? slot.baseY;
      } else if (grounded === false && casts < MAX_GROUND_CASTS_PER_FRAME) {
        this.#cast(slot, physics);
        casts++;
      }
    }
    // Round-robin over the rest (non-characters), within the remaining budget.
    for (let visited = 0; visited < total && casts < MAX_GROUND_CASTS_PER_FRAME; visited++) {
      this.#cursor = (this.#cursor + 1) % total;
      const slot = slotAt(slots, more, this.#cursor);
      if (!hasBlob(slot) || physics.grounded(slot.id) !== undefined) continue;
      this.#cast(slot, physics);
      casts++;
    }
    this.castsLastFrame = casts;
  }

  #cast(slot: DrawnSlot, physics: CameraPhysics): void {
    // Field writes, not vec3.set: a call V8 does not inline boxes `baseY + 0.05` (M21 I7).
    castOrigin.x = slot.worldPosition.x;
    castOrigin.y = slot.baseY + 0.05;
    castOrigin.z = slot.worldPosition.z;
    const hit = physics.groundBelow(castOrigin, GROUND_SEARCH_DISTANCE_M, slot.id);
    slot.groundY = hit ?? Number.NaN;
  }
}

/** Slot `index` of the two lists taken as one. */
function slotAt(slots: readonly DrawnSlot[], more: readonly DrawnSlot[], index: number): DrawnSlot {
  return index < slots.length ? slots[index] : more[index - slots.length];
}

function hasBlob(slot: DrawnSlot): boolean {
  return blobShadowEnabled(slot.role, slot.blobShadow);
}
