/**
 * The sound sources (M14 contract §9–§12): SFX cache, worklet, reverb, zones, ambience,
 * impacts. SEED STUB: stream B2 replaces this file; the runtime core (stream B1) imports
 * `createSoundSources` from here.
 *
 * @module
 */

import type { CreateSoundSources, SoundSources } from "../runtime/runtime_types.ts";

/** Creates the sound sources for a runtime core. Stub: plays no SFX. */
export const createSoundSources: CreateSoundSources = (_core, _options): SoundSources => ({
  sfxBuffer: () => Promise.reject(new Error("sound sources not implemented (seed stub)")),
  sfx: {
    define: () => {},
    get: () => null,
    names: () => [],
    render: () => Promise.resolve(new Float32Array(0)),
  },
  synth: { play: () => 0, available: false },
  start: () => Promise.resolve(),
  updateZones: () => {},
  handleImpacts: () => {},
  reverbName: "feel",
  cachedVariants: 0,
  dispose: () => {},
});
