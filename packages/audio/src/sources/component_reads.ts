/**
 * The audio Component data the sound sources consume (M14 contract §10–§12), named after the
 * Component definitions in `src/components/`, plus the Stable ID read the ambience seeds use.
 *
 * @module
 */

import type { ComponentData, ComponentTypes, Entity } from "@toyart/core";
import type { AmbienceZone } from "../components/ambience_zone.ts";
import type { ImpactSound } from "../components/impact_sound.ts";
import type { ReverbZone } from "../components/reverb_zone.ts";

/** `reverbZone` fields (§10). */
export type ReverbZoneData = ComponentData<typeof ReverbZone>;

/** `ambienceZone` fields (§11). */
export type AmbienceZoneData = ComponentData<typeof AmbienceZone>;

/** One `ambienceZone` emitter (§11). */
export type AmbienceEmitterData = AmbienceZoneData["emitters"][number];

/** `impactSound` fields (§12). */
export type ImpactSoundData = ComponentData<typeof ImpactSound>;

/** `transform` fields the zones read. */
export type TransformData = ComponentTypes["transform"];

/** The Entity's Stable ID (`uid.value`), or null. */
export function stableIdOf(entity: Entity): string | null {
  const value = entity.uid?.value;
  return typeof value === "string" && value.length > 0 ? value : null;
}
