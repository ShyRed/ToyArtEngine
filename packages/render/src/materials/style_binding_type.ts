/**
 * The shape of one Style Vector binding (M03 contract §6.6), shared by every STYLE_BINDINGS part.
 *
 * @module
 */

/** Every Style Vector channel render consumes, and what it drives. */
export interface StyleBinding {
  /** STYLE_LAYOUT path. */
  readonly channel: string;
  /** e.g. "uniform:toonMix", "material:roughness", "light:key.color", "shadow:key.intensity",
   *  "post:bloomStrength", "camera:threeQuarter.fovDeg". */
  readonly target: string;
}
