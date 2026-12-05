/**
 * One mixer Bus (M14 contract §5.1, §5.2): `input → duck gain → low-pass → volume gain` (master:
 * `input → volume gain`) and its gain stages. Implements the public {@link BusControl}.
 *
 * @module
 */

import { DEFAULT_BUS_VOLUMES, LOWPASS_OPEN_HZ, MIX_RAMP_S } from "../audio_constants.ts";
import type { BusControl } from "../audio_api.ts";
import type { BusName } from "../audio_types.ts";
import { combineLowpass, dbToGain, effectiveBusDb } from "./gain_math.ts";

/** A Bus in the live graph. */
export class MixerBus implements BusControl {
  readonly name: BusName;
  readonly #context: BaseAudioContext;
  /** Where voices (and child Buses) connect. */
  readonly input: GainNode;
  /** The duck gain (null on master). */
  readonly duck: GainNode | null;
  /** The bus low-pass (null on master). */
  readonly lowpass: BiquadFilterNode | null;
  /** The volume gain: the Bus's output node. */
  readonly volume: GainNode;
  /** Settings stage, linear 0..1. */
  settingsVolume: number;
  /** Audio Feel trim, dB. */
  feelDb = 0;
  /** Active snapshot stage, dB. */
  snapshotDb = 0;
  /** Active snapshot low-pass, Hz (0 = off). */
  snapshotLowpassHz = 0;
  /** Reverb Zone low-pass, Hz (0 = off). */
  zoneLowpassHz = 0;
  #gameDb = 0;
  #muted = false;

  constructor(context: BaseAudioContext, name: BusName) {
    this.name = name;
    this.#context = context;
    this.settingsVolume = DEFAULT_BUS_VOLUMES[name];
    this.input = context.createGain();
    this.volume = context.createGain();
    if (name === "master") {
      this.duck = null;
      this.lowpass = null;
      this.input.connect(this.volume);
    } else {
      this.duck = context.createGain();
      this.lowpass = context.createBiquadFilter();
      this.lowpass.type = "lowpass";
      this.lowpass.frequency.value = LOWPASS_OPEN_HZ;
      this.input.connect(this.duck).connect(this.lowpass).connect(this.volume);
    }
    this.volume.gain.value = dbToGain(this.effectiveDb);
  }

  /** The Game's own trim, dB. */
  get volumeDb(): number {
    return this.#gameDb;
  }
  set volumeDb(volumeDb: number) {
    if (!Number.isFinite(volumeDb)) return;
    this.#gameDb = volumeDb;
    this.apply(MIX_RAMP_S);
  }

  get muted(): boolean {
    return this.#muted;
  }
  set muted(muted: boolean) {
    this.#muted = muted === true;
    this.apply(MIX_RAMP_S);
  }

  /** Effective gain in dB after every stage. */
  get effectiveDb(): number {
    return effectiveBusDb({
      settingsVolume: this.settingsVolume,
      feelDb: this.feelDb,
      gameDb: this.#gameDb,
      snapshotDb: this.snapshotDb,
      muted: this.#muted,
    });
  }

  /** The low-pass cutoff the stages ask for, Hz. */
  get lowpassHz(): number {
    return combineLowpass(this.snapshotLowpassHz, this.zoneLowpassHz, LOWPASS_OPEN_HZ);
  }

  /** Ramps the volume gain and low-pass to the stages over `rampS` (setTargetAtTime). */
  apply(rampS: number): void {
    const now = this.#context.currentTime;
    const constant = Math.max(rampS, 0) / 3;
    this.volume.gain.setTargetAtTime(dbToGain(this.effectiveDb), now, constant);
    this.lowpass?.frequency.setTargetAtTime(this.lowpassHz, now, constant);
  }

  /** Disconnects every node of the Bus. */
  disconnect(): void {
    this.input.disconnect();
    this.duck?.disconnect();
    this.lowpass?.disconnect();
    this.volume.disconnect();
  }
}
