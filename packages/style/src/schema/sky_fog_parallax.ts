/**
 * Schema of the `sky`, `fog` and `parallax` sections (M03 contract §3.1; REN-21, REN-22).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { ratio } from "./field_helpers.ts";

/** Fields of SkyStyle. */
export const skyFields = {
  zenith: field.color({ default: "sky", doc: "Zenith color (StyleColor)." }),
  horizon: field.color({ default: "horizon", doc: "Horizon color (StyleColor)." }),
  ground: field.color({ default: "bounce", doc: "Below-horizon color (StyleColor)." }),
  screenSpace: field.boolean({
    doc: "Gradient by screen height instead of view direction (a weight).",
  }),
  sun: field.object({
    enabled: field.boolean({ doc: "Sun disc on or off (a weight)." }),
    color: field.color({ default: "#FFF0D9", doc: "Sun color (StyleColor)." }),
    sizeDeg: field.number({ min: 0, max: 20, unit: "deg", doc: "Disc angular size." }),
    intensity: intensity20("Disc intensity."),
    azimuthDeg: field.number({
      min: -360,
      max: 360,
      unit: "deg",
      doc: "From the camera's backward direction (180 = straight ahead).",
    }),
    elevationDeg: field.number({ min: -90, max: 90, unit: "deg", doc: "Above the horizon." }),
  }, { doc: "Sun disc, camera-relative like the key light." }),
  clouds: field.object({
    coverage: ratio("Cloud coverage; 0 = none."),
    scale: field.number({ default: 25, min: 0.01, max: 1_000, doc: "Noise scale." }),
    speed: field.number({ min: 0, max: 100, doc: "Drift speed (Tick time)." }),
    color: field.color({ default: "cream", doc: "Cloud color (StyleColor)." }),
  }, { doc: "Procedural noise clouds in the sky gradient." }),
} satisfies Fields;

/** Fields of FogStyle. */
export const fogFields = {
  color: field.color({ default: "horizon", doc: "Fog color (StyleColor)." }),
  near: field.number({ min: 0, max: 100_000, unit: "m", doc: "Range fog start distance." }),
  far: field.number({ min: 0, max: 100_000, unit: "m", doc: "Range fog full distance." }),
  maxOpacity: ratio("Fog opacity cap; 0 = no fog."),
  heightDensity: field.number({ min: 0, max: 10, doc: "Height fog density below baseHeight." }),
  heightFalloff: field.number({ min: 0, max: 10, doc: "Height fog falloff per meter." }),
  baseHeight: field.number({ min: -1_000, max: 1_000, unit: "m", doc: "Height fog base." }),
  skyAmount: ratio("How far height and distance haze reach into the sky; 0 = none."),
} satisfies Fields;

/** One Parallax Layer's look. */
function parallaxLayer(doc: string) {
  return field.object({
    tint: ratio("OKLab mix toward palette.horizon."),
    lightness: field.number({ min: -1, max: 1, doc: "OKLab L offset after tinting." }),
    contrast: ratio("Contrast around L 0.75; 1 = unchanged.", 2),
  }, { doc });
}

/** Fields of ParallaxStyle. */
export const parallaxFields = {
  l0: parallaxLayer("L0 foreground."),
  l1: parallaxLayer("L1 gameplay plane."),
  l2: parallaxLayer("L2 near background."),
  l3: parallaxLayer("L3 mid background."),
  l4: parallaxLayer("L4 far hills."),
  l5: parallaxLayer("L5 clouds."),
} satisfies Fields;

/** An intensity 0..20. */
function intensity20(doc: string) {
  return field.number({ min: 0, max: 20, doc });
}
