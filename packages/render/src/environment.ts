/**
 * Environment Light (REN-33; M21 contract §5, ADR 0124): the three-free types of
 * `renderer.environment`, the image-based light from the resolved sky and Lighting Mood.
 *
 * @module
 */

/** `renderer.environment`: image-based light from the resolved sky and Lighting Mood. */
export interface RenderEnvironment {
  /**
   * Multiplies `lighting.environment.intensity` and `.reflection`; 0 = environment off (Negative
   * Control). Never rebuilds. Default 1.
   */
  weight: number;
  /** Face size of the environment cube in px (from QualitySettings.environmentMapSize). */
  readonly mapSize: number;
  /** L2 spherical harmonics of the current sky radiance, 9 × RGB, linear. Updated every Frame. */
  readonly probe: Float32Array; // length 27, read-only view
  readonly stats: EnvironmentStats;
  /** Forces a regeneration at the next Frame (tests, captures). */
  invalidate(): void;
}

/** Counters of the environment map's regenerations. */
export interface EnvironmentStats {
  /** Regenerations since start. */
  readonly regenerations: number;
  /** CPU time to record the last regeneration, ms. */
  readonly lastRegenerationMs: number;
  /** Increments with each regeneration. */
  readonly version: number;
}

/** Minimum seconds between two environment map regenerations (TUNED). */
export const ENVIRONMENT_MIN_INTERVAL_S = 0.5;

/** OKLab ΔE of the sky/horizon/ground/sun/fog colours (or 2° of sun angle) that triggers one. */
export const ENVIRONMENT_CHANGE_DELTA_E = 0.02;

/** Floats in {@link RenderEnvironment.probe}: 9 L2 spherical-harmonics coefficients × RGB. */
export const ENVIRONMENT_PROBE_FLOATS = 27;
