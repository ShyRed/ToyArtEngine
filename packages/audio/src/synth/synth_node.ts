/**
 * The live `toy-synth` node behind `game.audio.synth` (M14 contract §9.5): one `AudioWorkletNode`
 * in live mode per Bus it plays on (created at the unlock for `sfx`, others on first use). Voices
 * have no pool slot and no panner; M15's sequencer builds on this seam.
 *
 * @module
 */

import type { SfxVariation } from "@toyart/procgen";
import { renderSfx } from "@toyart/procgen/sfx";
import type { PlayBusName } from "../audio_types.ts";
import type { AudioRuntimeCore, SynthApi } from "../runtime/runtime_types.ts";
import { dbToGain } from "../sources/decibels.ts";
import type { SynthEnvironment } from "./offline_render.ts";
import type { SfxPresetRegistry } from "./sfx_presets.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";
import {
  TOY_SYNTH_PROCESSOR_NAME,
  type ToySynthLiveOptions,
  type ToySynthPlayMessage,
} from "./toy_synth_core.ts";

/** Options of one live synth play. */
export interface SynthPlayOptions {
  readonly seed?: number;
  readonly gainDb?: number;
  readonly bus?: PlayBusName;
  readonly variation?: SfxVariation;
}

/** `game.audio.synth`: plays presets on live worklet nodes. */
export class LiveSynth implements SynthApi {
  readonly #core: AudioRuntimeCore;
  readonly #presets: SfxPresetRegistry;
  readonly #environment: SynthEnvironment;
  readonly #enabled: boolean;
  readonly #nodes = new Map<PlayBusName, AudioWorkletNode>();
  readonly #warnedNames = new Set<string>();
  #started = false;
  #disposed = false;
  #nextId = 1;

  /** `enabled: false` (fallback path or `synthWorklet: false`) keeps the synth unavailable. */
  constructor(
    core: AudioRuntimeCore,
    presets: SfxPresetRegistry,
    environment: SynthEnvironment,
    enabled: boolean,
  ) {
    this.#core = core;
    this.#presets = presets;
    this.#environment = environment;
    this.#enabled = enabled;
  }

  /** False on the fallback path or before the live context runs. */
  get available(): boolean {
    return this.#started;
  }

  /** Loads the processor into the live context and creates the `sfx` node. False on failure. */
  async start(): Promise<boolean> {
    if (this.#started) return true;
    if (!this.#enabled || this.#environment.createWorkletNode === null) return false;
    const worklet = (this.#core.context as Partial<BaseAudioContext>).audioWorklet;
    if (worklet === undefined) return false;
    try {
      await worklet.addModule(this.#environment.moduleUrl);
    } catch {
      return false;
    }
    // dispose() may have run (and closed the context) while the module loaded.
    if (this.#disposed) return false;
    this.#started = true;
    this.#node("sfx");
    return true;
  }

  /** Plays `preset` on the live node of `options.bus` (default `sfx`); 0 when unavailable. */
  play(preset: string, options: SynthPlayOptions = {}): number {
    if (!this.#started) return 0;
    const data = this.#presets.get(preset);
    if (data === null) {
      if (!this.#warnedNames.has(preset)) {
        this.#warnedNames.add(preset);
        this.#core.log.warn(
          audioRuntimeErrors.unknownSfx({ ref: `sfx.${preset}`, candidates: [] }),
        );
      }
      return 0;
    }
    const sampleRate = this.#core.context.sampleRate;
    // Rendered here, not in the processor: a render takes longer than one render quantum, and
    // renderSfx validates the variation (TAE7950 is thrown before anything is posted).
    const samples = renderSfx(data, {
      seed: (options.seed ?? this.#nextId) >>> 0,
      sampleRate,
      variation: options.variation,
    });
    const gain = dbToGain(options.gainDb ?? 0);
    const node = this.#node(options.bus ?? "sfx");
    const message: ToySynthPlayMessage = {
      type: "play",
      samples,
      gain: Number.isFinite(gain) ? gain : 1,
      atFrame: Math.round(this.#core.now() * sampleRate),
    };
    node.port.postMessage(message, [samples.buffer]);
    return this.#nextId++;
  }

  /** Disconnects every live node; a pending {@link start} then resolves false. */
  dispose(): void {
    this.#disposed = true;
    this.#nodes.forEach((node) => node.disconnect());
    this.#nodes.clear();
    this.#started = false;
  }

  #node(bus: PlayBusName): AudioWorkletNode {
    let node = this.#nodes.get(bus);
    if (node === undefined) {
      const processorOptions: ToySynthLiveOptions = { mode: "live" };
      node = this.#environment.createWorkletNode!(this.#core.context, TOY_SYNTH_PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions,
      });
      node.connect(this.#core.mixer.busInput(bus));
      this.#nodes.set(bus, node);
    }
    return node;
  }
}
