/**
 * Automation additions of M14 (contract §16.4; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.audio.*` with JSON-safe results, and `__toyart.audio.music` of M15 (§11.3,
 * `automation_music.ts`). Like all of `window.__toyart`, it exists only in dev
 * and automation builds, but `game.automation.audio` is in every Game, so this facade stays small:
 * the recent plays ring comes from the lazy audio entry when the first voice starts (voices need
 * the runtime, which that entry carries), and the offline renders and measurements load it on
 * first use, so none of their code is eager.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type {
  AudioResource,
  AudioState,
  AudioStats,
  PlayBusName,
  PlayOptions,
} from "@toyart/audio";
import type { SfxPreset } from "@toyart/procgen";
import type { AutomationHost } from "../automation.ts";
import type { AutomationGuard } from "../automation_style.ts";
import { engineErrors } from "../engine_errors.ts";
import { loadAudioLazy, loadedAudioLazy } from "./audio_lazy_types.ts";
import type { RecentPlays } from "./recent_plays.ts";
import { createMusicAutomation, type MusicAutomation } from "./automation_music.ts";

/** One voice start (`__toyart.audio.recentPlays()`). */
export interface AudioPlayRecord {
  /** Sound key: Asset ID or "sfx.<name>". */
  readonly key: string;
  readonly bus: PlayBusName;
  /** The voice's gain, dB. */
  readonly volumeDb: number;
  /** The source's playback rate. */
  readonly pitch: number;
  /** The followed Entity's id, or null. */
  readonly entity: number | null;
  /** Audio clock time the voice starts, s. */
  readonly time: number;
}

/** `play` options as JSON: `entity` is an Entity id. */
export type AutomationPlayOptions = Omit<PlayOptions, "entity"> & { readonly entity?: number };

/** What `__toyart.audio.renderPreset` returns: the sample summary and the path that rendered. */
export interface RenderPresetResult {
  /** FNV-1a hash of the samples. */
  readonly hash: string;
  /** Sample count. */
  readonly length: number;
  /** Largest absolute sample. */
  readonly peak: number;
  /**
   * `"worklet"` when the offline AudioWorklet rendered it; `"main"` on the main-thread fallback
   * (`synthWorklet` false, or the worklet failed: TAE9808). The e2e gate requires `"worklet"`.
   */
  readonly path: "worklet" | "main";
}

/** `__toyart.audio` (M14 §16.4). */
export interface AudioAutomation {
  /** `game.audio.state`. */
  state(): AudioState;
  /** `game.audio.stats()`. */
  stats(): AudioStats;
  /** The last 64 voice starts, oldest first. */
  recentPlays(): readonly AudioPlayRecord[];
  /** `game.audio.play`; returns the SoundId (0 = not played). */
  play(ref: string, options?: AutomationPlayOptions): number;
  /** Offline worklet render of a preset at 48 kHz: FNV-1a hash, length, peak and render path. */
  renderPreset(name: string, seed: number): Promise<RenderPresetResult>;
  /** The §5.3 offline ducking measurement: RMS before and during the duck, dB. */
  measureDucking(): Promise<{ quietDb: number; duckedDb: number }>;
  /** Offline render of a hard-left source with mono on or off: max |L − R|. */
  measureMono(mono: boolean): Promise<number>;
  /** `game.audio.sfx.define(preset)` (validated by the runtime, TAE7950). */
  defineSfx(preset: unknown): void;
  /** Music state, notes, changes, the beat log and music calls (M15 §11.3). */
  readonly music: MusicAutomation;
}

/** The M14 automation member (merged into ToyArtAutomation). */
export interface AudioAutomationMember {
  readonly audio: AudioAutomation;
}

/** JSON play options to `PlayOptions` (an Entity id becomes the live Entity; TAE9005 otherwise). */
function playOptions(world: World, options: AutomationPlayOptions | undefined): PlayOptions {
  if (options?.entity === undefined) return (options ?? {}) as PlayOptions;
  const entity = world.get(options.entity as EntityId);
  if (entity === undefined) {
    throw engineErrors.unknownEntity({ method: "__toyart.audio.play()", entity: options.entity });
  }
  return { ...options, entity };
}

/** Builds `__toyart.audio` for a Game. */
export function createAudioAutomation(
  host: AutomationHost,
  guard: AutomationGuard,
): AudioAutomationMember {
  const world = host.game.world;
  const audio = world.resource("audio") as AudioResource;
  let recent: RecentPlays | null = null;
  let requested = false;
  audio.onVoiceStart((voice) => {
    if (recent === null) {
      const lazy = loadedAudioLazy();
      if (lazy === null) {
        // A runtime attached without the engine's lazy entry: record from once it has loaded.
        if (!requested) loadAudioLazy().catch(() => requested = false);
        requested = true;
        return;
      }
      recent = new lazy.RecentPlays();
    }
    recent.push(voice);
  });
  return {
    audio: {
      state: () => guard("audio.state", () => audio.state),
      stats: () => guard("audio.stats", () => ({ ...audio.stats() })),
      recentPlays: () => guard("audio.recentPlays", () => recent?.list() ?? []),
      play: (ref, options) =>
        guard("audio.play", () => audio.play(ref, playOptions(world, options))),
      renderPreset: (name, seed) =>
        guard("audio.renderPreset", async () => {
          const samples = await audio.sfx.render(name, { seed, sampleRate: 48000 });
          // Read after the render: a worklet failure mid-render falls back and clears the flag.
          const path: RenderPresetResult["path"] = audio.stats().sfxWorklet ? "worklet" : "main";
          return { ...(await loadAudioLazy()).summarizeSamples(samples), path };
        }),
      measureDucking: () =>
        guard("audio.measureDucking", async () => (await loadAudioLazy()).measureDucking()),
      measureMono: (mono) =>
        guard("audio.measureMono", async () => (await loadAudioLazy()).measureMono(mono)),
      defineSfx: (preset) => guard("audio.defineSfx", () => audio.sfx.define(preset as SfxPreset)),
      music: createMusicAutomation(audio, guard),
    },
  };
}
