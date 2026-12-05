/**
 * Automation additions of M14 (contract §16.4; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.audio.*` with JSON-safe results. Like all of `window.__toyart`, it exists only in dev
 * and automation builds. The offline renders and measurements load the lazy audio entry on first
 * use, so none of their code is eager.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type {
  AudioResource,
  AudioState,
  AudioStats,
  AudioVoiceStart,
  PlayBusName,
  PlayOptions,
} from "@toyart/audio";
import type { SfxPreset } from "@toyart/procgen";
import type { AutomationHost } from "../automation.ts";
import type { AutomationGuard } from "../automation_style.ts";
import { engineErrors } from "../engine_errors.ts";
import { loadAudioLazy } from "./audio_lazy_types.ts";

/** Voice starts kept by `recentPlays()`. */
export const RECENT_PLAYS = 64;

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
}

/** The M14 automation member (merged into ToyArtAutomation). */
export interface AudioAutomationMember {
  readonly audio: AudioAutomation;
}

/** A ring of the last {@link RECENT_PLAYS} voice starts (records reused, no allocation per voice). */
export class RecentPlays {
  readonly #records: { -readonly [K in keyof AudioPlayRecord]: AudioPlayRecord[K] }[] = Array
    .from({ length: RECENT_PLAYS }, () => ({
      key: "",
      bus: "sfx" as PlayBusName,
      volumeDb: 0,
      pitch: 1,
      entity: null,
      time: 0,
    }));
  #next = 0;
  #count = 0;

  /** Records one voice start (copies its fields). */
  push(voice: AudioVoiceStart): void {
    const record = this.#records[this.#next];
    record.key = voice.key;
    record.bus = voice.bus;
    record.volumeDb = voice.volumeDb;
    record.pitch = voice.pitch;
    record.entity = voice.entity;
    record.time = voice.timeS;
    this.#next = (this.#next + 1) % RECENT_PLAYS;
    this.#count = Math.min(this.#count + 1, RECENT_PLAYS);
  }

  /** Copies of the records, oldest first. */
  list(): AudioPlayRecord[] {
    const first = (this.#next - this.#count + RECENT_PLAYS) % RECENT_PLAYS;
    const list: AudioPlayRecord[] = [];
    for (let i = 0; i < this.#count; i++) {
      list.push({ ...this.#records[(first + i) % RECENT_PLAYS] });
    }
    return list;
  }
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
  const recent = new RecentPlays();
  audio.onVoiceStart((voice) => recent.push(voice));
  return {
    audio: {
      state: () => guard("audio.state", () => audio.state),
      stats: () => guard("audio.stats", () => ({ ...audio.stats() })),
      recentPlays: () => guard("audio.recentPlays", () => recent.list()),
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
    },
  };
}
