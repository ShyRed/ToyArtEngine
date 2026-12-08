/**
 * Animation LOD (ANI-15, PERF-12; M18 contract §10): `renderer.animationLod`. Skinned models are
 * sampled every Frame below `nearM`, every 2nd Frame below `midM`, every 4th beyond (distances ×
 * the Quality Preset's `animationLodScale`) and not at all off screen; own Player Characters are
 * always sampled every Frame. Gameplay reads the Tick animator rows, which never change (I1).
 *
 * @module
 */

/** `renderer.animationLod`. */
export interface AnimationLodSettings {
  /** Default true. */
  enabled: boolean;
  /** Every Frame below this distance, m. Default 20 (× Quality animationLodScale). */
  nearM: number;
  /** Every 2nd Frame below this, every 4th beyond, m. Default 50 (× scale). */
  midM: number;
}
