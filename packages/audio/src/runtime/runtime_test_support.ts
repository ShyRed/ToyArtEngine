/**
 * Test support for runtime tests: a runtime on the fake context with stub sound sources (SFX
 * Presets by name, one-second buffers) and an in-memory clip source. Not exported by the package.
 *
 * @module
 */

import type { AssetManifestEntry } from "@toyart/assets";
import type { SfxPreset } from "@toyart/procgen";
import {
  createFakeAudioContext,
  type FakeAudioContext,
  type FakeAudioContextOptions,
} from "../../testing.ts";
import type { AudioClip } from "../assets/audio_clip.ts";
import type { CaptionCue } from "../audio_types.ts";
import { type AudioRuntime, createAudioRuntime } from "./audio_runtime.ts";
import type { AudioClipHandle, AudioClipSource, AudioRuntimeOptions } from "./runtime_handle.ts";
import type { CreateSoundSources, SoundSources } from "./runtime_types.ts";

/** A small SFX Preset for tests. */
export function testPreset(name: string, extra: Partial<SfxPreset> = {}): SfxPreset {
  return {
    name,
    doc: "Test preset.",
    layers: [{
      wave: "sine",
      envelope: { attackMs: 1, sustainMs: 0, decayMs: 50 },
      pitch: { startHz: 440 },
    }],
    jitter: { pitch: 0, volumeDb: 0 },
    ...extra,
  };
}

/** Stub sound sources: presets by name, SFX buffers of `sfxSeconds`, sync or async. */
export function stubSources(
  presets: readonly SfxPreset[],
  options: { readonly sfxSeconds?: number; readonly async?: boolean } = {},
): CreateSoundSources {
  const factory: CreateSoundSources = (core) => {
    const byName = new Map(presets.map((preset) => [preset.name, preset]));
    const sources: SoundSources = {
      sfxBuffer() {
        const rate = core.context.sampleRate;
        const buffer = core.context.createBuffer(
          1,
          Math.round((options.sfxSeconds ?? 1) * rate),
          rate,
        );
        return options.async ? Promise.resolve(buffer) : buffer;
      },
      sfx: {
        define: (preset) => void byName.set(preset.name, preset),
        get: (name) => byName.get(name) ?? null,
        names: () => [...byName.keys()],
        render: () => Promise.resolve(new Float32Array(0)),
      },
      synth: { play: () => 0, available: false },
      start: () => Promise.resolve(),
      updateZones: () => {},
      handleImpacts: () => {},
      reverbName: "feel",
      cachedVariants: 0,
      sfxWorklet: false,
      dispose: () => {},
    };
    return sources;
  };
  return factory;
}

/**
 * An in-memory clip source. Clips listed in `delayed` stay loading until `resolve(id)`; unknown
 * ids fail. `entries` are the manifest entries `entry(id)` returns.
 */
export function memoryClips(
  clips: Readonly<Record<string, Partial<AudioClip>>>,
  options: {
    readonly delayed?: readonly string[];
    readonly entries?: Readonly<Record<string, AssetManifestEntry>>;
  } = {},
): AudioClipSource & { resolve(id: string): void } {
  const finishers = new Map<string, () => void>();
  return {
    acquire(id: string): AudioClipHandle {
      const partial = clips[id];
      if (partial === undefined) {
        const error = new Error(`unknown ${id}`);
        return {
          status: "failed",
          value: undefined,
          error,
          ready: new Promise(() => {}),
          release() {},
        };
      }
      const clip: AudioClip = {
        id,
        bytes: new ArrayBuffer(8),
        mime: "audio/wav",
        meta: null,
        settings: {},
        ...partial,
      };
      let resolveReady!: (clip: AudioClip) => void;
      const handle = {
        status: "loading" as AudioClipHandle["status"],
        value: undefined as unknown,
        ready: new Promise<unknown>((resolve) => resolveReady = resolve),
        release() {},
      };
      const finish = () => {
        handle.status = "ready";
        handle.value = clip;
        resolveReady(clip);
      };
      if (options.delayed?.includes(id)) finishers.set(id, finish);
      else finish();
      return handle;
    },
    entry: (id) => options.entries?.[id],
    resolve(id: string) {
      finishers.get(id)?.();
    },
  };
}

/** A runtime on a fake context with stub sources; records caption cues. */
export function testRuntime(
  options: AudioRuntimeOptions & {
    readonly presets?: readonly SfxPreset[];
    readonly contextOptions?: FakeAudioContextOptions;
  } = {},
): { context: FakeAudioContext; runtime: AudioRuntime; cues: CaptionCue[] } {
  const context = createFakeAudioContext(options.contextOptions);
  const cues: CaptionCue[] = [];
  const runtime = createAudioRuntime(context.asContext(), {
    createSources: stubSources(options.presets ?? [testPreset("boing"), testPreset("pop")]),
    createOfflineContext: null,
    onCaption: (cue) => cues.push(cue),
    ...options,
  });
  return { context, runtime, cues };
}

/** Lets pending promise callbacks run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}
