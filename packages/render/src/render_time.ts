/**
 * Render Time (QA-21; M21 contract §16): the one clock every shader time input reads (generated
 * wind and sway, felt tufts, cloud scroll, water waves, film grain, particles' visual phase,
 * emissive pulses). Three-free types; the clock itself is `backend/render_time.ts`.
 *
 * @module
 */

/** `renderer.time`: the one clock every shader time input reads. */
export interface RenderTime {
  /** Seconds of render time (advances with the interpolated Tick time unless frozen). */
  readonly nowS: number;
  readonly frozen: boolean;
  /**
   * Pins render time; wind, grass, clouds, water, grain, motes and particles' visual phase hold
   * still. While frozen the renderer also holds Dynamic Resolution at the Player scale, turns
   * Adaptive Quality off and skips the Luminance Guard's readback. A negative or non-finite value
   * pins 0.
   */
  freeze(atS: number): void;
  /** Render time follows the Tick time again. */
  unfreeze(): void;
}
