/**
 * Applying the graphics settings: `graphics.resolutionScale` (M16 contract §17.4) sets
 * `renderer.resolutionScale`, which multiplies the device pixel ratio after the Quality Preset's
 * cap and shows on the next Frame. Since M18 (§3): `graphics.dynamicResolution` sets
 * `renderer.dynamicResolution.enabled` (REN-24) and `graphics.frameRateCap` sets
 * `game.frameRate.cap` (REN-31; browser Games, through the `gameLink` Resource; its default
 * `auto` applies the Game's `createGame({ frameRateCap })`, so the option holds until the Player
 * chooses another cap). Headless Games
 * have no renderer and no frame rate cap and apply nothing.
 *
 * Internal module of the applier (`apply_settings.ts`).
 *
 * @module
 */

import type { Renderer } from "@toyart/render";
import type { FrameRateCap } from "../frame_rate/frame_rate_cap.ts";
import type { GameLinkedFields } from "./apply_accessibility_settings.ts";
import type { FieldApplier } from "./settings_field_applier.ts";
import { DEFAULT_SETTINGS } from "./settings_format.ts";

/** The renderer members the graphics settings write (`dynamicResolution` since M18). */
export type GraphicsSettingsRenderer =
  & Pick<Renderer, "resolutionScale">
  & Partial<Pick<Renderer, "dynamicResolution">>;

/** The field appliers of the graphics settings. */
export function graphicsFieldAppliers(
  renderer: GraphicsSettingsRenderer | undefined,
  linked?: GameLinkedFields,
): FieldApplier[] {
  const graphics = DEFAULT_SETTINGS.graphics;
  const frameRateCap: FieldApplier = {
    field: "graphics.frameRateCap",
    read: (document) => document.graphics.frameRateCap,
    apply(value) {
      const frameRate = linked?.game(frameRateCap)?.frameRate;
      if (frameRate === undefined) return;
      // The default "auto" means "not chosen": the Game's createGame({ frameRateCap }) applies.
      const cap = value as FrameRateCap;
      frameRate.cap = cap === graphics.frameRateCap ? frameRate.optionCap ?? cap : cap;
    },
    reset: { graphics: { frameRateCap: graphics.frameRateCap } },
  };
  if (renderer === undefined) return [];
  return [
    {
      field: "graphics.resolutionScale",
      read: (document) => document.graphics.resolutionScale,
      apply: (value) => void (renderer.resolutionScale = value as number),
      reset: { graphics: { resolutionScale: graphics.resolutionScale } },
    },
    {
      field: "graphics.dynamicResolution",
      read: (document) => document.graphics.dynamicResolution,
      apply(value) {
        if (renderer.dynamicResolution !== undefined) {
          renderer.dynamicResolution.enabled = value as boolean;
        }
      },
      reset: { graphics: { dynamicResolution: graphics.dynamicResolution } },
    },
    frameRateCap,
  ];
}
