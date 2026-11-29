/**
 * The built-in "reduceMotion" Style Layer (M03 contract §11.7): registered in every style registry
 * (`{ animation: { motionScale: 0.5 }, camera: { shakeScale: 0, rollDeg: 0 } }`, priority 1000).
 * Since M05 the settings applier (`settings/apply_settings.ts`) pushes and releases it from
 * `settings.accessibility.reduceMotion` (`"system"` follows `prefers-reduced-motion`); Games may
 * also toggle it with `game.style.push("reduceMotion")` and the returned layer's `release()`.
 *
 * Internal module.
 *
 * @module
 */

/** Id of the built-in accessibility layer. */
export const REDUCE_MOTION_LAYER = "reduceMotion";
