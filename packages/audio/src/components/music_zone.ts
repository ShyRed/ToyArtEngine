/**
 * `musicZone` (M15 contract §10): an area with its own music. While the Listener is inside, the
 * zone with the highest priority plays its style area, MIDI tune, track or score (or silence) and
 * sets the intensity; leaving every zone resumes the music the Game asked for last. The sound
 * sources evaluate it (`zones/music_zones.ts`). Authored, persisted, not visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** What a Music Zone plays. */
export const MUSIC_ZONE_KINDS = ["style", "midi", "track", "score", "silence"] as const;

/** One of {@link MUSIC_ZONE_KINDS}. */
export type MusicZoneKind = typeof MUSIC_ZONE_KINDS[number];

/** "musicZone": the music of an area around the Listener. */
export const MusicZone = defineComponent("musicZone", {
  doc:
    "An area with its own music: a style area, a MIDI tune, a track or a score, and an intensity.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({ default: { x: 20, y: 8, z: 20 }, unit: "m" }),
    kind: field.enum(MUSIC_ZONE_KINDS, { default: "style" }),
    music: field.string({
      maxLength: 128,
      doc:
        "Style id (empty = the Audio Feel's), a midi.* tune or audio.* track ID, or a score name.",
    }),
    area: field.string({
      maxLength: 64,
      doc: "Area name for the style seed (the motif varies per area).",
    }),
    intensity: field.number({
      default: -1,
      min: -1,
      max: 1,
      doc: "Intensity to set on entering, 0..1; -1 keeps the current one.",
    }),
    priority: field.integer({ default: 0, min: -100, max: 100 }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    musicZone: ComponentData<typeof MusicZone>;
  }
}
