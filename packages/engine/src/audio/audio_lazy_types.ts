/**
 * The shape of the engine's lazy audio entry (`audio_lazy.ts`), written by hand so eager modules
 * can type the `import()` result without a type edge to `@toyart/audio/runtime` (the layering
 * test treats type imports as static edges, M14 §2.3).
 *
 * @module
 */

import type { AudioRuntimeFactory } from "@toyart/audio";
import type { SfxPreset } from "@toyart/procgen";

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
}

let loading: Promise<AudioLazyModule> | null = null;

/** Loads the lazy audio entry once (later calls share the promise; a failed load is retried). */
export function loadAudioLazy(): Promise<AudioLazyModule> {
  loading ??= (import("./audio_lazy.ts") as Promise<AudioLazyModule>).catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}
