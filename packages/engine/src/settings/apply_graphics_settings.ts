/**
 * Applying the M16 graphics settings (contract §17.4): `graphics.resolutionScale` sets
 * `renderer.resolutionScale`, which multiplies the device pixel ratio after the Quality Preset's
 * cap and shows on the next Frame. Headless Games have no renderer and apply nothing.
 *
 * Internal module of the applier (`apply_settings.ts`).
 *
 * @module
 */

import type { Renderer } from "@toyart/render";
import type { FieldApplier } from "./settings_field_applier.ts";
import { DEFAULT_SETTINGS } from "./settings_format.ts";

/** The renderer members the graphics settings write. */
export type GraphicsSettingsRenderer = Pick<Renderer, "resolutionScale">;

/** The field appliers of the graphics settings (none without a renderer). */
export function graphicsFieldAppliers(
  renderer: GraphicsSettingsRenderer | undefined,
): FieldApplier[] {
  if (renderer === undefined) return [];
  return [{
    field: "graphics.resolutionScale",
    read: (document) => document.graphics.resolutionScale,
    apply: (value) => void (renderer.resolutionScale = value as number),
    reset: { graphics: { resolutionScale: DEFAULT_SETTINGS.graphics.resolutionScale } },
  }];
}
