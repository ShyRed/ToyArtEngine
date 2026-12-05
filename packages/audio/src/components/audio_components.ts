/**
 * Every audio Component, in registration order (M14 contract §2.4). The audio Plugin registers
 * them in every Game, headless included, so Levels with sound load anywhere.
 *
 * @module
 */

import type { ComponentDefinition } from "@toyart/core";
import { AmbienceZone } from "./ambience_zone.ts";
import { AudioListener } from "./audio_listener.ts";
import { AudioSource } from "./audio_source.ts";
import { ImpactSound } from "./impact_sound.ts";
import { ReverbZone } from "./reverb_zone.ts";

/** The five audio Components. */
export const AUDIO_COMPONENTS: readonly ComponentDefinition[] = Object.freeze([
  AudioSource,
  AudioListener,
  ReverbZone,
  AmbienceZone,
  ImpactSound,
]);
