/**
 * The mixer (AUD-02, M14 contract §5): the Bus graph, gain stages (settings, Audio Feel, Game,
 * snapshot), ducking, snapshots, the mono stage and limiter, the reverb send input and the zone
 * low-pass. Built on any `BaseAudioContext` (live, offline or the fake context).
 *
 * ```text
 * bus (non-master): input → duckGain → lowpass → volumeGain → master.input
 * master: input → volumeGain → monoStage → limiter → destination
 * reverb: reverbInput → (sound sources: convolvers, wet) → reverbReturn (= master.input)
 * ```
 *
 * @module
 */

import { MIX_RAMP_S } from "../audio_constants.ts";
import type { MixerApi } from "../audio_api.ts";
import {
  BUS_NAMES,
  type BusName,
  type DuckRule,
  type MixSnapshot,
  type PlayBusName,
} from "../audio_types.ts";
import type { AudioSettingsInput } from "../runtime/runtime_handle.ts";
import type { MixerNodes, ResolvedAudioFeel } from "../runtime/runtime_types.ts";
import { MixerBus } from "./bus.ts";
import { Ducking } from "./ducking.ts";
import { MasterChain } from "./master_chain.ts";
import { Snapshots } from "./snapshots.ts";

/** Options of {@link createMixer}. */
export interface MixerOptions {
  /** Default DEFAULT_DUCK_RULES. */
  readonly ducking?: readonly DuckRule[];
  /** Added to (or replacing) the shipped snapshots. */
  readonly snapshots?: Readonly<Record<string, MixSnapshot>>;
}

/** Buses the Reverb Zone low-pass applies to (§10). */
const ZONE_LOWPASS_BUSES: readonly PlayBusName[] = ["sfx", "ambience", "voice"];

/** The live mixer: public {@link MixerApi} plus the {@link MixerNodes} the sound sources use. */
export class Mixer implements MixerApi, MixerNodes {
  readonly #context: BaseAudioContext;
  /** Every Bus by name. */
  readonly buses: Readonly<Record<BusName, MixerBus>>;
  /** Mono stage and limiter. */
  readonly master: MasterChain;
  /** Where voice reverb sends go. */
  readonly reverbInput: GainNode;
  /** Schedules the duck gains. */
  readonly ducking: Ducking;
  readonly #snapshots: Snapshots;
  #zoneLowpassHz = 0;

  constructor(context: BaseAudioContext, options: MixerOptions = {}) {
    this.#context = context;
    const buses = {} as Record<BusName, MixerBus>;
    for (const name of BUS_NAMES) buses[name] = new MixerBus(context, name);
    this.buses = buses;
    this.master = new MasterChain(context);
    buses.master.volume.connect(this.master.monoStage);
    for (const name of BUS_NAMES) {
      if (name !== "master") buses[name].volume.connect(buses.master.input);
    }
    this.reverbInput = context.createGain();
    this.ducking = new Ducking((bus) => buses[bus].duck!.gain, options.ducking);
    this.#snapshots = new Snapshots(options.snapshots);
  }

  /** The reverb return: the master input. */
  get reverbReturn(): AudioNode {
    return this.buses.master.input;
  }

  /** A Bus's controls. */
  bus(name: BusName): MixerBus {
    return this.buses[name];
  }

  /** A playable Bus's input node. */
  busInput(bus: PlayBusName): AudioNode {
    return this.buses[bus].input;
  }

  /** Replaces the duck rules. */
  setDucking(rules: readonly DuckRule[]): void {
    this.ducking.setRules([...rules], this.#context.currentTime);
  }

  /** Adds or replaces a Mix Snapshot. */
  defineSnapshot(name: string, snapshot: MixSnapshot): void {
    this.#snapshots.define(name, snapshot);
  }

  /** Activates a snapshot (or none) with a fade; TAE9806 for unknown names. */
  setSnapshot(name: string | null, options?: { readonly fadeS?: number }): void {
    this.#snapshots.set(name, this.buses, options?.fadeS);
  }

  /** The active snapshot. */
  get snapshot(): string | null {
    return this.#snapshots.active;
  }

  /** The snapshot names (shipped and defined). */
  snapshotNames(): string[] {
    return this.#snapshots.names();
  }

  get mono(): boolean {
    return this.master.mono;
  }
  set mono(mono: boolean) {
    this.master.mono = mono;
  }

  /** Reverb Zone low-pass on sfx, ambience and voice (0 = off); no-op when unchanged. */
  setZoneLowpass(hz: number): void {
    const value = hz > 0 ? hz : 0;
    if (value === this.#zoneLowpassHz) return;
    this.#zoneLowpassHz = value;
    for (const name of ZONE_LOWPASS_BUSES) {
      const bus = this.buses[name];
      bus.zoneLowpassHz = value;
      bus.apply(MIX_RAMP_S);
    }
  }

  /** The Audio Feel stage: bus trims (dB) of music, sfx, ui and ambience. */
  setFeel(feel: ResolvedAudioFeel): void {
    const trims = feel.buses;
    this.#setFeelDb("music", trims.music);
    this.#setFeelDb("sfx", trims.sfx);
    this.#setFeelDb("ui", trims.ui);
    this.#setFeelDb("ambience", trims.ambience);
  }

  /** The settings stage: linear volumes per Bus and mono. */
  applySettings(settings: AudioSettingsInput): void {
    const volumes = settings.volumes ?? {};
    for (const name of BUS_NAMES) {
      const volume = volumes[name];
      if (volume === undefined || !Number.isFinite(volume)) continue;
      const bus = this.buses[name];
      bus.settingsVolume = Math.min(1, Math.max(0, volume));
      bus.apply(MIX_RAMP_S);
    }
    if (settings.mono !== undefined) this.mono = settings.mono;
  }

  /** Disconnects the graph. */
  dispose(): void {
    for (const name of BUS_NAMES) this.buses[name].disconnect();
    this.master.disconnect();
    this.reverbInput.disconnect();
  }

  #setFeelDb(name: BusName, db: number): void {
    const bus = this.buses[name];
    const value = Number.isFinite(db) ? db : 0;
    if (bus.feelDb === value) return;
    bus.feelDb = value;
    bus.apply(MIX_RAMP_S);
  }
}

/** Builds the mixer graph on `context`. */
export function createMixer(context: BaseAudioContext, options: MixerOptions = {}): Mixer {
  return new Mixer(context, options);
}
