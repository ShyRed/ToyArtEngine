/**
 * The `midi` Asset loader (AST-06, M15 contract §8.2): keeps the fetched bytes of a `.mid` file
 * and parses nothing, so the eager bundle carries no MIDI parser. Headless-safe (no DOM, no Web
 * Audio). The engine registers it next to the `audio` loader.
 *
 * @module
 */

import type { AssetLoader } from "@toyart/assets";
import type { MidiClip } from "./midi_clip.ts";

/** The `midi` Asset loader: `AssetLoader<MidiClip>` of type "midi". */
export interface MidiAssetLoader extends AssetLoader<MidiClip> {
  readonly type: "midi";
}

/** Creates the `midi` Asset loader: `load` wraps the fetched bytes in a {@link MidiClip}. */
export function createMidiLoader(): MidiAssetLoader {
  return {
    type: "midi",
    load(_entry, bytes, ctx) {
      const value: MidiClip = { id: ctx.id, bytes: new Uint8Array(bytes) };
      return Promise.resolve({ value, gpuBytes: 0 });
    },
    dispose() {},
  };
}
