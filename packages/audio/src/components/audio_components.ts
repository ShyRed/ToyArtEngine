/**
 * Every audio Component, in registration order (M14 contract §2.4; `musicZone` from M15 §10).
 * The audio Plugin registers them in every Game, headless included, so Levels with sound and
 * music load anywhere.
 *
 * @module
 */

import type { ComponentDefinition } from "@toyart/core";
import { AmbienceZone } from "./ambience_zone.ts";
import { AudioListener } from "./audio_listener.ts";
import { AudioSource } from "./audio_source.ts";
import { ImpactSound } from "./impact_sound.ts";
import { MusicZone } from "./music_zone.ts";
import { ReverbZone } from "./reverb_zone.ts";

/** The six audio Components. */
export const AUDIO_COMPONENTS: readonly ComponentDefinition[] = Object.freeze([
  AudioSource,
  AudioListener,
  ReverbZone,
  AmbienceZone,
  ImpactSound,
  MusicZone,
]);
