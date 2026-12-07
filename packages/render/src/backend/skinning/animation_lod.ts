/**
 * Animation LOD (ANI-15, PERF-12; M18 contract §10): which skinned model slots `render.skinning`
 * samples this Frame. Gameplay never sees it: the postTick animator rows and their Tick snapshots
 * are unchanged (I1); only the Frame's sampling, blending and skeleton matrices are skipped.
 *
 * - **Strides by distance** from the active camera: every Frame below `nearM`, every 2nd Frame
 *   below `midM`, every 4th beyond; both distances × the Quality Preset's `animationLodScale`
 *   (`low` 0.5, `medium` 0.75, `high` 1). The stride phase is `entity id mod stride`, so the load
 *   spreads across Frames. A sampled Frame still interpolates by the Frame alpha.
 * - **Off screen** (the model's bounding sphere × {@link OFFSCREEN_RADIUS_SCALE} outside the
 *   frustum of the last drawn Frame): not sampled; when it comes back on screen it is sampled that
 *   Frame, whatever its stride. A newly bound slot is sampled at once too.
 * - **Always every Frame**: Entities with `playerInput` (own Player Characters, every Local
 *   Player), Group Camera targets (`groupCameraTarget`) and Entities whose `readability.role` is
 *   `"player"`; and every slot while `renderer.animationLod.enabled` is false or nothing was drawn
 *   yet.
 *
 * Allocation-free per Frame: doubles stay in fields (`sample_args.ts`).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { AnimationLodSettings } from "../../animation_lod.ts";
import type { ReadabilityRole } from "../../components/readability.ts";

/** Default `renderer.animationLod.nearM` (m, TUNED, × animationLodScale). */
export const ANIMATION_LOD_NEAR_M = 20;
/** Default `renderer.animationLod.midM` (m, TUNED, × animationLodScale). */
export const ANIMATION_LOD_MID_M = 50;
/** Stride between `nearM` and `midM`. */
export const ANIMATION_LOD_MID_STRIDE = 2;
/** Stride beyond `midM`. */
export const ANIMATION_LOD_FAR_STRIDE = 4;
/** The bounding sphere of the off-screen test is this much larger than the model's (§10). */
export const OFFSCREEN_RADIUS_SCALE = 1.1;

/** A new `renderer.animationLod` with the defaults (enabled, 20 m, 50 m). */
export function defaultAnimationLodSettings(): AnimationLodSettings {
  return { enabled: true, nearM: ANIMATION_LOD_NEAR_M, midM: ANIMATION_LOD_MID_M };
}

/** The camera of the last drawn Frame (`ProjectionSnapshot` satisfies it). */
export interface AnimationLodFrustum {
  /** World (origin-relative) to clip, column-major. */
  readonly viewProjection: ArrayLike<number>;
  /** The Floating Origin the Frame was drawn with. */
  readonly origin: Readonly<Vec3>;
  /** False until a Frame was drawn. */
  readonly valid: boolean;
}

/** Where Animation LOD reads its inputs (set once by the backend). */
export interface AnimationLodSource {
  /** `renderer.animationLod` (read every Frame). */
  readonly settings: AnimationLodSettings;
  /** The Quality Preset in use (`animationLodScale`, `drawDistanceScale`). */
  quality(): { readonly animationLodScale: number; readonly drawDistanceScale: number };
  /** The active camera's World Position (float64; the editor's View Override while it is set). */
  camera(): Readonly<Vec3>;
  /** The frustum of the last drawn Frame. */
  readonly frustum: AnimationLodFrustum;
}

/** What Animation LOD reads of a model slot (`ModelSlot` satisfies it). */
export interface AnimationLodSlot {
  readonly id: number;
  /** Pose sampler slot (-1: not bound). */
  readonly samplerSlot: number;
  /** Interpolated World Position (float64). */
  readonly worldPosition: Readonly<Vec3>;
  /** Bounds in model-root metres. */
  readonly bounds: { readonly min: Readonly<Vec3>; readonly max: Readonly<Vec3> };
  /** The model root (its scale sizes the bounding sphere). */
  readonly object: { readonly scale: Readonly<Vec3> };
  readonly entity: object;
  readonly style: { readonly role: ReadabilityRole };
}

/** The Components that keep an Entity sampled every Frame (read by name: render imports neither). */
interface AlwaysFullComponents {
  readonly playerInput?: unknown;
  readonly groupCameraTarget?: unknown;
}

/**
 * True for Entities sampled every Frame whatever their distance: `playerInput`,
 * `groupCameraTarget` or role `"player"`. Their far outlines stay too.
 */
export function alwaysFullAnimation(slot: AnimationLodSlot): boolean {
  const entity = slot.entity as AlwaysFullComponents;
  return entity.playerInput !== undefined || entity.groupCameraTarget !== undefined ||
    slot.style.role === "player";
}

/** The Animation LOD of one backend (see the module doc). */
export class AnimationLod {
  /** Skinned slots sampled in the last Frame (`renderer.models.skinnedSampled`). */
  sampled = 0;
  /** Squared camera distance of the slot last measured (m²). */
  distanceSq = 0.5;
  /** Frames begun so far (the stride phase). */
  #frame = 0;
  #source: AnimationLodSource | null = null;
  #enabled = false;
  #nearSq = 0.5;
  #midSq = 0.5;
  #hasFrustum = false;
  #hasCamera = false;
  /** The camera's World Position of this Frame. */
  readonly #camera = new Float64Array(3);
  /** Four side planes and the far plane (a, b, c, d; normalized), origin-relative. */
  readonly #planes = new Float64Array(20);
  readonly #origin = new Float64Array(3);
  /** 1 = sample at the next chance whatever the stride (new binding, back on screen). */
  #pending = new Uint8Array(16);

  /** Sets where the settings, Quality, camera and frustum are read (once per backend). */
  attach(source: AnimationLodSource): void {
    this.#source = source;
  }

  /** Per Frame, before the slots: camera, thresholds, frustum planes and the stride phase. */
  begin(): void {
    this.#frame++;
    this.sampled = 0;
    const source = this.#source;
    this.#hasCamera = source !== null;
    if (source === null) {
      this.#enabled = false;
      return;
    }
    const camera = source.camera();
    this.#camera[0] = camera.x;
    this.#camera[1] = camera.y;
    this.#camera[2] = camera.z;
    this.#enabled = source.settings.enabled;
    if (!this.#enabled) return;
    const settings = source.settings;
    const scale = source.quality().animationLodScale;
    const near = settings.nearM > 0 ? settings.nearM * scale : 0;
    const mid = settings.midM > settings.nearM ? settings.midM * scale : near;
    this.#nearSq = near * near;
    this.#midSq = mid * mid;
    const frustum = source.frustum;
    this.#hasFrustum = frustum.valid;
    if (frustum.valid) {
      writeFrustumPlanes(frustum.viewProjection, this.#planes);
      this.#origin[0] = frustum.origin.x;
      this.#origin[1] = frustum.origin.y;
      this.#origin[2] = frustum.origin.z;
    }
  }

  /** Writes {@link distanceSq} of a slot from the camera (0 without a camera). */
  measure(slot: AnimationLodSlot): void {
    if (!this.#hasCamera) {
      this.distanceSq = 0;
      return;
    }
    const p = slot.worldPosition;
    const camera = this.#camera;
    const dx = p.x - camera[0];
    const dy = p.y - camera[1];
    const dz = p.z - camera[2];
    this.distanceSq = dx * dx + dy * dy + dz * dz;
  }

  /** A sampler slot was bound: sample it at the next Frame whatever its stride. */
  markPending(samplerSlot: number): void {
    if (samplerSlot < 0) return;
    if (samplerSlot >= this.#pending.length) {
      const grown = new Uint8Array(Math.max(this.#pending.length * 2, samplerSlot + 1));
      grown.set(this.#pending);
      this.#pending = grown;
    }
    this.#pending[samplerSlot] = 1;
  }

  /**
   * Whether `render.skinning` samples the slot this Frame (after {@link measure}); counts it in
   * {@link sampled} when it does.
   */
  shouldSample(slot: AnimationLodSlot, always: boolean): boolean {
    const index = slot.samplerSlot;
    const reduced = this.#enabled && !always;
    if (reduced && this.#hasFrustum && !this.#onScreen(slot)) {
      this.markPending(index); // sampled the Frame it comes back on screen
      return false;
    }
    const pending = index >= 0 && index < this.#pending.length && this.#pending[index] === 1;
    if (reduced && !pending) {
      const stride = this.#strideOf();
      if (stride !== 1 && this.#frame % stride !== slot.id % stride) return false;
    }
    if (pending) this.#pending[index] = 0;
    this.sampled++;
    return true;
  }

  /** The stride of the slot last measured: 1, 2 or 4. */
  #strideOf(): number {
    const distanceSq = this.distanceSq;
    if (distanceSq < this.#nearSq) return 1;
    if (distanceSq < this.#midSq) return ANIMATION_LOD_MID_STRIDE;
    return ANIMATION_LOD_FAR_STRIDE;
  }

  /** The slot's bounding sphere (× 1.1) touches the frustum of the last drawn Frame. */
  #onScreen(slot: AnimationLodSlot): boolean {
    const { min, max } = slot.bounds;
    const ex = Math.max(Math.abs(min.x), Math.abs(max.x));
    const ey = Math.max(Math.abs(min.y), Math.abs(max.y));
    const ez = Math.max(Math.abs(min.z), Math.abs(max.z));
    const s = slot.object.scale;
    const scale = Math.max(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z));
    const radius = Math.sqrt(ex * ex + ey * ey + ez * ez) * scale * OFFSCREEN_RADIUS_SCALE;
    const p = slot.worldPosition;
    const origin = this.#origin;
    const x = p.x - origin[0];
    const y = p.y - origin[1];
    const z = p.z - origin[2];
    const planes = this.#planes;
    for (let i = 0; i < 20; i += 4) {
      if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3] < -radius) {
        return false;
      }
    }
    return true;
  }
}

/**
 * The left, right, bottom, top and far planes of a view-projection matrix (column-major), each
 * `(a, b, c, d)` normalized so `a·x + b·y + c·z + d` is the signed distance (inside ≥ 0). The near
 * plane is left out: it differs between WebGPU and WebGL2 depth ranges, and the side planes already
 * reject everything behind the camera.
 */
export function writeFrustumPlanes(m: ArrayLike<number>, out: Float64Array): void {
  // Plane p is row3 + sign × row (PLANE_ROWS[p]); row r of the matrix: (m[r], m[4+r], m[8+r], m[12+r]).
  for (let p = 0; p < 5; p++) {
    const row = PLANE_ROWS[p];
    const sign = PLANE_SIGNS[p];
    const offset = p * 4;
    out[offset] = m[3] + sign * m[row];
    out[offset + 1] = m[7] + sign * m[4 + row];
    out[offset + 2] = m[11] + sign * m[8 + row];
    out[offset + 3] = m[15] + sign * m[12 + row];
    // Normalized through the array (no double locals across a branch: they box in V8's mid tier).
    const lengthSq = out[offset] * out[offset] + out[offset + 1] * out[offset + 1] +
      out[offset + 2] * out[offset + 2];
    const inverse = 1 / Math.sqrt(Math.max(lengthSq, 1e-24));
    for (let i = 0; i < 4; i++) out[offset + i] *= inverse;
  }
}

/** The matrix row of each frustum plane: left, right, bottom, top, far. */
const PLANE_ROWS = new Int32Array([0, 0, 1, 1, 2]);
/** The sign of that row in each plane (row3 + sign × row). */
const PLANE_SIGNS = new Int32Array([1, -1, 1, -1, -1]);
