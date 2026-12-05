/**
 * The sound sources (M14 contract §9–§12, §20.2): the SFX Variant cache with its offline worklet
 * and main-thread renders, the live synth, the reverb send, Reverb and Ambience Zones and impact
 * sounds, composed over the runtime core's {@link AudioRuntimeCore} seam.
 *
 * @module
 */

import type { SfxPreset, SfxVariation } from "@toyart/procgen";
import { renderSfx, sfxVariantSeed } from "@toyart/procgen/sfx";
import { ReverbSend } from "../mixer/reverb_send.ts";
import type {
  AudioRuntimeCore,
  CreateSoundSources,
  SfxApi,
  SoundSources,
  SoundSourcesOptions,
} from "../runtime/runtime_types.ts";
import { ImpactSounds } from "../impact/impact_system.ts";
import {
  defaultSynthEnvironment,
  SfxRenderer,
  type SynthEnvironment,
} from "../synth/offline_render.ts";
import { SfxCache } from "../synth/sfx_cache.ts";
import { SfxPresetRegistry } from "../synth/sfx_presets.ts";
import { soundSourceErrors } from "../synth/synth_errors.ts";
import { LiveSynth } from "../synth/synth_node.ts";
import { Ambience } from "../zones/ambience.ts";
import { ReverbZones } from "../zones/reverb_zones.ts";

/**
 * Optional core member the Ambience Beds need for `audio.*` beds: loads and decodes an Asset's
 * buffer (sfx and feel beds come from the SFX cache).
 */
export interface AudioBufferLoader {
  loadBuffer(sound: string): Promise<AudioBuffer>;
}

/** Test seams of {@link createSoundSourcesWith}. */
export interface SoundSourcesSeams {
  /** Web Audio constructors of the synth (default: the browser's). */
  readonly environment?: SynthEnvironment;
}

/** Creates the sound sources for a runtime core. */
export const createSoundSources: CreateSoundSources = (core, options) =>
  createSoundSourcesWith(core, options, {});

/** {@link createSoundSources} with injectable seams (tests). */
export function createSoundSourcesWith(
  core: AudioRuntimeCore,
  options: SoundSourcesOptions,
  seams: SoundSourcesSeams,
): SoundSources {
  const presets = new SfxPresetRegistry();
  for (const preset of options.sfxPresets) {
    try {
      presets.define(preset);
    } catch (error) {
      core.log.error(error instanceof Error ? error.message : String(error));
    }
  }
  const environment = seams.environment ?? defaultSynthEnvironment();
  const renderer = new SfxRenderer({
    context: core.context,
    log: core.log,
    useWorklet: options.synthWorklet,
    environment,
  });
  const cache = new SfxCache(presets, renderer, core.context.sampleRate);
  const synth = new LiveSynth(core, presets, environment, renderer.workletActive);
  const reverb = new ReverbSend(core.context, core.mixer);
  const reverbZones = new ReverbZones(reverb, core.mixer);
  const ambience = new Ambience(core, bedBufferSource(core, cache));
  const impacts = new ImpactSounds(core);

  const sfx: SfxApi = {
    define: (preset: SfxPreset) => presets.define(preset),
    get: (name) => presets.get(name),
    names: () => presets.names(),
    render: (name, renderOptions = {}) => {
      const preset = presets.get(name);
      if (preset === null) return Promise.reject(soundSourceErrors.unknownSfxPreset({ name }));
      const seed = renderOptions.seed ?? sfxVariantSeed(name, 0);
      const sampleRate = renderOptions.sampleRate ?? core.context.sampleRate;
      return renderSamples(renderer, preset, seed, renderOptions.variation, sampleRate);
    },
  };

  return {
    sfxBuffer: (name, variant, variation) => cache.buffer(name, variant, variation),
    sfx,
    synth,
    start: async () => {
      await synth.start();
    },
    updateZones: (world) => {
      renderer.pump();
      const listener = core.listener.position;
      reverbZones.update(world, listener, core.feel);
      ambience.update(world, listener);
    },
    handleImpacts: (world, events, bodies) => impacts.handle(world, events, bodies),
    get reverbName() {
      return reverb.name;
    },
    get cachedVariants() {
      return cache.count;
    },
    dispose: () => {
      synth.dispose();
      ambience.dispose();
      reverb.dispose();
      renderer.dispose();
    },
  };
}

/**
 * One variant's samples for `game.audio.sfx.render`: through the offline worklet when it is
 * active, else rendered at once on the main thread (a tool call, not a per-Frame path).
 */
async function renderSamples(
  renderer: SfxRenderer,
  preset: SfxPreset,
  seed: number,
  variation: SfxVariation | undefined,
  sampleRate: number,
): Promise<Float32Array> {
  if (!renderer.workletActive) return renderSfx(preset, { seed, sampleRate, variation });
  const buffer = await renderer.render(preset, seed, variation, sampleRate);
  return buffer.getChannelData(0).slice();
}

/** Resolves a bed's Sound Reference: SFX from the cache, `feel.*` by role, Assets by the core. */
function bedBufferSource(
  core: AudioRuntimeCore,
  cache: SfxCache,
): (sound: string) => AudioBuffer | Promise<AudioBuffer> | null {
  let warnedNoLoader = false;
  const resolve = (sound: string, depth: number): AudioBuffer | Promise<AudioBuffer> | null => {
    if (sound.startsWith("sfx.")) return cache.buffer(sound.slice(4), 0, undefined);
    if (sound.startsWith("feel.")) {
      const role = core.feel.sfx.roles[sound.slice(5)];
      return role === undefined || depth > 0 ? null : resolve(role, depth + 1);
    }
    const loader = core as Partial<AudioBufferLoader>;
    if (typeof loader.loadBuffer === "function") return loader.loadBuffer(sound);
    if (!warnedNoLoader) {
      warnedNoLoader = true;
      core.log.warn(`Ambience Bed "${sound}" needs AudioRuntimeCore.loadBuffer to play.`);
    }
    return null;
  };
  return (sound) => resolve(sound, 0);
}
