/**
 * The wind of generated content (M11 contract §11.3) and its CPU reference, apart from the TSL
 * vertex stage (`generated_vertex.ts`), so `@toyart/render` exports them without that stage.
 *
 * @module
 */

/** Wind of generated content (TUNED). */
export const WIND_DEFAULTS: {
  /** Unit wind direction in XZ. */
  readonly direction: { readonly x: number; readonly y: number };
  /** Offset of a vertex with sway 1, meters. */
  readonly strength: number;
  /** Seconds per sway cycle. */
  readonly periodS: number;
} = Object.freeze({
  direction: Object.freeze({ x: 0.8, y: 0.6 }),
  strength: 0.06,
  periodS: 3.5,
});

/** The sway offset in meters along the wind direction (CPU reference of the stage). */
export function generatedSway(
  tickTime: number,
  phase: number,
  sway: number,
  wind: { readonly strength: number; readonly periodS: number } = WIND_DEFAULTS,
): number {
  return sway * wind.strength *
    Math.sin((2 * Math.PI * tickTime) / wind.periodS + phase * 2 * Math.PI);
}
