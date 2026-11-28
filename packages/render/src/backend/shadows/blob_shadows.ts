/**
 * Blob shadows (REN-11, M03 contract §7.4): one `InstancedMesh` of a unit disc for every Entity
 * whose `readability.blobShadow` resolves to on, one draw on every Quality Preset. Ink-colored,
 * transparent, no depth write, polygon offset −1/−1, no fog; per-instance alpha
 * `lighting.blobShadow.opacity × fade(height)` times the radial falloff, clamped to
 * `1 − minBrightness` where the Quality Preset has no `floor` MRT channel (`low`).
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

import { type Vec3, vec3 } from "@toyart/core";
import { styleChannel } from "@toyart/style";
import type { CameraPhysics } from "../../render_plugin.ts";
import {
  BLOB_LIFT_M,
  blobAlphaCap,
  blobOpacity,
  blobRadius,
  blobShadowEnabled,
  GROUND_SEARCH_DISTANCE_M,
  MAX_GROUND_CASTS_PER_FRAME,
} from "../../shadows/blob_params.ts";
import {
  type InstancedBufferAttribute,
  type InstancedMesh,
  toyThree,
} from "../materials/toy_three.ts";
import { KEEPS_FLOOR_BELOW } from "../materials/toy_lighting_model.ts";
import type { ToySharedUniforms } from "../materials/toy_uniforms.ts";
import type { DrawnSlot, SyncFrame } from "../render_sync_types.ts";
import type { ThreeModule, TslUniform } from "../three_types.ts";

/** Most blob shadows drawn at once (the instance buffers are sized once). */
export const BLOB_CAPACITY = 1024;
/** The per-instance alpha attribute. */
export const BLOB_ALPHA_ATTRIBUTE = "blobAlpha";

const OPACITY = styleChannel("lighting.blobShadow.opacity");
const RADIUS_SCALE = styleChannel("lighting.blobShadow.radiusScale");
const MIN_BRIGHTNESS = styleChannel("lighting.shadows.minBrightness");

const castOrigin: Vec3 = vec3.create();
const NO_SLOTS: readonly DrawnSlot[] = [];

/** The blob shadows of one backend (see the module doc). */
export class BlobShadows {
  readonly mesh: InstancedMesh;
  readonly #alpha: InstancedBufferAttribute;
  readonly #alphaCap: TslUniform<number>;
  readonly #physics: CameraPhysics | undefined;
  #hasFloorChannel: boolean;
  #cursor = 0;
  /** `groundBelow` casts made in the last Frame (tests). */
  castsLastFrame = 0;

  constructor(
    three: ThreeModule,
    shared: ToySharedUniforms,
    options: { readonly cameraPhysics?: CameraPhysics; readonly hasFloorChannel: boolean },
  ) {
    const toy = toyThree(three);
    const { attribute, length, smoothstep, uv } = three.TSL;
    this.#physics = options.cameraPhysics;
    this.#hasFloorChannel = options.hasFloorChannel;
    this.#alphaCap = three.TSL.uniform(1);
    const geometry = new toy.CircleGeometry(0.5, 32).rotateX(-Math.PI / 2);
    this.#alpha = new toy.InstancedBufferAttribute(new Float32Array(BLOB_CAPACITY), 1);
    this.#alpha.setUsage(three.DynamicDrawUsage);
    geometry.setAttribute(BLOB_ALPHA_ATTRIBUTE, this.#alpha);
    const material = new toy.MeshBasicNodeMaterial();
    material.name = "toyart:blobShadow";
    material.transparent = true;
    material.depthWrite = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -1;
    material.polygonOffsetUnits = -1;
    material.fog = false;
    material.colorNode = shared.ink;
    material.userData[KEEPS_FLOOR_BELOW] = true; // the floor MRT keeps the surface's floor (§7.4)
    const falloff = smoothstep(0.5, 0.1, length(uv().sub(0.5)));
    material.opacityNode = attribute(BLOB_ALPHA_ATTRIBUTE, "float").min(this.#alphaCap).mul(
      falloff,
    );
    this.mesh = new toy.InstancedMesh(geometry, material, BLOB_CAPACITY);
    this.mesh.name = "toyart:blobShadows";
    this.mesh.instanceMatrix.setUsage(three.DynamicDrawUsage);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** The current alpha cap (1, or `1 − minBrightness` without a floor channel). */
  get alphaCap(): number {
    return this.#alphaCap.value;
  }

  /** The alpha of instance `index` written by the last update (tests). */
  alphaOf(index: number): number {
    return this.#alpha.array[index];
  }

  /** Quality switch: whether the scene pass has the `floor` MRT channel (medium/high). */
  setFloorChannel(hasFloorChannel: boolean): void {
    this.#hasFloorChannel = hasFloorChannel;
  }

  /**
   * `render.sync`, after the slots are placed: one instance per visible blob of `slots` and then
   * `more` (the model slots). Allocation-free.
   */
  update(
    slots: readonly DrawnSlot[],
    frame: SyncFrame,
    more: readonly DrawnSlot[] = NO_SLOTS,
  ): void {
    const vector = frame.uniforms.frameVector;
    const opacity = vector[OPACITY];
    const radiusScale = vector[RADIUS_SCALE];
    this.#alphaCap.value = blobAlphaCap(this.#hasFloorChannel, vector[MIN_BRIGHTNESS]);
    this.#refreshGround(slots, more);
    const matrices = this.mesh.instanceMatrix.array;
    const alphas = this.#alpha.array;
    const origin = frame.origin;
    const total = slots.length + more.length;
    let count = 0;
    for (let index = 0; index < total && count < BLOB_CAPACITY; index++) {
      const slot = slotAt(slots, more, index);
      if (!hasBlob(slot) || !slot.object.visible) continue;
      const ground = Number.isNaN(slot.groundY) ? slot.baseY : Math.min(slot.groundY, slot.baseY);
      const height = slot.baseY - ground;
      const diameter = 2 * blobRadius(radiusScale, slot.footprintX, slot.footprintZ, height);
      const m = count * 16;
      matrices[m] = diameter;
      matrices[m + 1] = 0;
      matrices[m + 2] = 0;
      matrices[m + 3] = 0;
      matrices[m + 4] = 0;
      matrices[m + 5] = 1;
      matrices[m + 6] = 0;
      matrices[m + 7] = 0;
      matrices[m + 8] = 0;
      matrices[m + 9] = 0;
      matrices[m + 10] = diameter;
      matrices[m + 11] = 0;
      matrices[m + 12] = slot.worldPosition.x - origin.x;
      matrices[m + 13] = ground + BLOB_LIFT_M - origin.y;
      matrices[m + 14] = slot.worldPosition.z - origin.z;
      matrices[m + 15] = 1;
      alphas[count] = blobOpacity(opacity, height);
      count++;
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.#alpha.needsUpdate = true;
  }

  /** Removes the blob mesh from its parent and frees its geometry and material. */
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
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
    vec3.set(castOrigin, slot.worldPosition.x, slot.baseY + 0.05, slot.worldPosition.z);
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
