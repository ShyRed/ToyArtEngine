/**
 * The shape of the engine's lazy audio entry (`audio_lazy.ts`), written by hand so eager modules
 * can type the `import()` result without a type edge to `@toyart/audio/runtime` (the layering
 * test treats type imports as static edges, M14 §2.3). The glue classes are typed from their own
 * modules, which import no runtime code.
 *
 * @module
 */

import type { AudioResource, AudioRuntimeFactory } from "@toyart/audio";
import type { SfxPreset } from "@toyart/procgen";
import type { ImpactGlue } from "./audio_impact_glue.ts";
import type { ListenerGlue } from "./audio_listener_glue.ts";
import type { CaptionRouter } from "./audio_ui_glue.ts";
import type { CaptionSettings } from "./caption_settings.ts";
import type { RecentPlays } from "./recent_plays.ts";
import type { RunningBeatLog } from "./automation_music_start.ts";
import type {
  BeatLog,
  BeatLogClock,
  MusicRecords,
  OutputTimestampSource,
} from "./music_records.ts";

/** What `import("./audio_lazy.ts")` provides. */
export interface AudioLazyModule extends AudioRuntimeFactory {
  /** FNV-1a over the Float32 bits (`@toyart/procgen/sfx`). */
  hashSamples(samples: Float32Array): string;
  /** The 16 shipped SFX Presets by name. */
  readonly SHIPPED_SFX_PRESETS: Readonly<Record<string, SfxPreset>>;
  /** §5.3 offline ducking measurement. */
  measureDucking(): Promise<{ quietDb: number; duckedDb: number }>;
  /** §5.5 offline mono measurement: max |L − R|. */
  measureMono(mono: boolean): Promise<number>;
  /** Hash, length and peak of rendered samples. */
  summarizeSamples(samples: Float32Array): { hash: string; length: number; peak: number };
  /** The Listener pose glue (`audio_listener_glue.ts`). */
  readonly ListenerGlue: new () => ListenerGlue;
  /** The `contactImpact` forwarding glue (`audio_impact_glue.ts`). */
  readonly ImpactGlue: new () => ImpactGlue;
  /** The caption cue router (`audio_ui_glue.ts`). */
  readonly CaptionRouter: new (settings?: CaptionSettings) => CaptionRouter;
  /** The recent plays ring of automation (`recent_plays.ts`). */
  readonly RecentPlays: new () => RecentPlays;
  /** The music automation's note and change rings (`music_records.ts`). */
  readonly MusicRecords: new () => MusicRecords;
  /** The music automation's `onBeat` log (`music_records.ts`). */
  readonly BeatLog: new (clock: BeatLogClock) => BeatLog;
  /** The beat log's clock over an audio context (`music_records.ts`). */
  outputTimestampClock(context: OutputTimestampSource, now?: () => number): BeatLogClock;
  /** Starts the music automation's beat log (`automation_music_start.ts`). */
  startMusicBeatLog(audio: AudioResource): RunningBeatLog;
  /** Waits until a music request's start is heard (`automation_music_start.ts`). */
  waitForMusicStart(
    audio: AudioResource,
    name: string | null,
    lastSectionAtS: () => number,
  ): Promise<void>;
  /** The seed of a Game World area (`@toyart/procgen/music`). */
  musicAreaSeed(worldSeed: number, area: string): number;
}

let loading: Promise<AudioLazyModule> | null = null;
let loaded: AudioLazyModule | null = null;

/**
 * Loads the lazy audio entry once (later calls share the promise; a failed load is retried). The
 * module is recorded for {@link loadedAudioLazy} before any caller's `then` runs, so code reacting
 * to the load (the runtime's `attach`) already finds it.
 */
export function loadAudioLazy(): Promise<AudioLazyModule> {
  loading ??= (import("./audio_lazy.ts") as Promise<AudioLazyModule>).then(
    (module) => (loaded = module),
    (error) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** The lazy audio entry once {@link loadAudioLazy} has loaded it; null before. */
export function loadedAudioLazy(): AudioLazyModule | null {
  return loaded;
}
