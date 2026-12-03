/**
 * Render Component `water` (M13 §10.1, REN-17): a stylized toon water surface: flat colour bands by
 * water depth, foam lines at the shore, gentle vertex waves (periodic on the 1024 m tile) and, on
 * `high`, a sky-colour Fresnel reflection. Visual; headless Games keep the Entity and draw nothing.
 * An Open World with `settings.openWorld.seaLevel` gets one camera-following "sea" Entity.
 *
 * The browser backend draws it with `water_renderer.ts` (grid mesh, toon material in
 * `water_material.ts`, CPU references in `water_params.ts`).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** A stylized toon water surface (REN-17). */
export const Water = defineComponent("water", {
  doc: "A stylized toon water surface (REN-17).",
  version: 1,
  visual: true,
  fields: {
    size: field.number({ default: 256, min: 1, max: 4096, unit: "m", doc: "Square edge." }),
    followCamera: field.boolean({
      default: false,
      doc: "Snaps to the 64 m grid under the camera (a sea).",
    }),
    shallowColor: field.hex({ default: "#7fd3d0", doc: "Colour of the shallowest band." }),
    deepColor: field.hex({ default: "#2f7fa3", doc: "Colour of the deepest band." }),
    foamColor: field.hex({ default: "#f4fbff", doc: "Colour of the foam lines." }),
    depthBands: field.integer({ default: 3, min: 1, max: 6, doc: "Flat colour bands by depth." }),
    bandDepth: field.number({
      default: 1.5,
      min: 0.1,
      max: 50,
      unit: "m",
      doc: "Water depth per colour band.",
    }),
    foamWidth: field.number({
      default: 0.5,
      min: 0,
      max: 5,
      unit: "m",
      doc: "Foam where the water is shallower than this.",
    }),
    waveHeight: field.number({ default: 0.08, min: 0, max: 2, unit: "m" }),
    waveLength: field.number({ default: 6, min: 0.5, max: 256, unit: "m" }),
    waveSpeed: field.number({ default: 0.6, min: 0, max: 10, unit: "m/s" }),
    reflections: field.enum(["auto", "off"], {
      default: "auto",
      doc: '"auto": a sky Fresnel reflection on the high Quality Preset; "off": none.',
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    water: ComponentData<typeof Water>;
  }
}
