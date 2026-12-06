/**
 * `game.audio.sfx` and `.synth` before and after the runtime (M14 contract §9.4, §9.5, §16.2):
 * Game SFX Presets defined early are handed over when the runtime arrives; afterwards every call
 * delegates. `game.audio.music` of the facade lives in `facade_music.ts`.
 *
 * @module
 */

import type { SfxPreset, SfxVariation } from "@toyart/procgen";
import type { PlayBusName } from "../audio_types.ts";
import type { AudioRuntimeHandle } from "../runtime/runtime_handle.ts";
import type { SfxApi, SynthApi } from "../runtime/runtime_types.ts";

/** Reads the runtime (null before it exists). */
type RuntimeRef = () => AudioRuntimeHandle | null;

/** `game.audio.sfx` of the facade: Game presets defined early go to the runtime's options. */
export class FacadeSfx implements SfxApi {
  readonly #runtime: RuntimeRef;
  readonly #arrived: Promise<AudioRuntimeHandle>;
  readonly #defined = new Map<string, SfxPreset>();

  /**
   * `arrived` resolves with the runtime once it exists and rejects with TAE9801 when audio is or
   * becomes unavailable.
   */
  constructor(
    runtime: RuntimeRef,
    arrived: Promise<AudioRuntimeHandle>,
    presets: readonly SfxPreset[],
  ) {
    this.#runtime = runtime;
    this.#arrived = arrived;
    for (const preset of presets) this.#defined.set(preset.name, preset);
  }

  /** Every Game preset defined so far (the runtime's `sfxPresets`). */
  presets(): SfxPreset[] {
    return [...this.#defined.values()];
  }

  define(preset: SfxPreset): void {
    const runtime = this.#runtime();
    if (runtime) runtime.sfx.define(preset);
    else this.#defined.set(preset.name, preset);
  }

  get(name: string): SfxPreset | null {
    const runtime = this.#runtime();
    return runtime ? runtime.sfx.get(name) : this.#defined.get(name) ?? null;
  }

  names(): readonly string[] {
    const runtime = this.#runtime();
    return runtime ? runtime.sfx.names() : [...this.#defined.keys()];
  }

  /**
   * Before the runtime exists, waits for it (the Audio Unlock); rejects with TAE9801 (audio
   * unavailable) when audio is unavailable from the start or after `AudioResource.fail()`.
   */
  render(
    name: string,
    options?: {
      readonly seed?: number;
      readonly variation?: SfxVariation;
      readonly sampleRate?: number;
    },
  ): Promise<Float32Array> {
    const runtime = this.#runtime();
    if (runtime) return runtime.sfx.render(name, options);
    return this.#arrived.then((ready) => ready.sfx.render(name, options));
  }
}

/** `game.audio.synth` of the facade: plays nothing before the runtime. */
export class FacadeSynth implements SynthApi {
  readonly #runtime: RuntimeRef;

  constructor(runtime: RuntimeRef) {
    this.#runtime = runtime;
  }

  play(
    preset: string,
    options?: {
      readonly seed?: number;
      readonly gainDb?: number;
      readonly bus?: PlayBusName;
      readonly variation?: SfxVariation;
    },
  ): number {
    return this.#runtime()?.synth.play(preset, options) ?? 0;
  }

  get available(): boolean {
    return this.#runtime()?.synth.available ?? false;
  }
}
