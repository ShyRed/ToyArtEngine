/**
 * The `screenFade` Resource (M16 contract §6.3): Tick state written by respawns (only for slot 0's
 * Character, the one whose view the full screen shows); the engine's Level fade glue
 * (`src/glue/level_fade.ts`) shows max(`level.fade`, `screenFade.value`). The glue reads the
 * Resource optionally, so Games without the kit fade exactly as before.
 *
 * @module
 */

import { defineResource, type World } from "@toyart/core";

/** Resource "screenFade": the respawn fade of the full screen. */
export interface ScreenFade {
  /** 0 = clear, 1 = fully faded. */
  readonly value: number;
}

/** The writable value behind the Resource (kit-internal). */
interface ScreenFadeValue {
  value: number;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    /** M16 §6: the respawn fade of the full screen (Tick state). */
    screenFade: ScreenFade;
  }
}

/** Resource "screenFade" (registered by the kit's checkpoints Plugin). */
export const ScreenFadeResource = defineResource("screenFade", {
  doc:
    "The respawn fade of the full screen (0 clear, 1 faded; Tick state); the Level fade layer shows the larger of it and level.fade.",
  create: (): ScreenFade => ({ value: 0 } satisfies ScreenFadeValue),
});

/** Sets `screenFade.value` (kit-internal; Tick phases), clamped to 0..1. */
export function setScreenFade(world: World, value: number): void {
  const fade = world.resource("screenFade") as ScreenFadeValue;
  const clamped = value < 0 ? 0 : value > 1 ? 1 : value;
  if (fade.value !== clamped) fade.value = clamped;
}
