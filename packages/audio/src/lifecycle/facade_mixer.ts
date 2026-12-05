/**
 * `game.audio.mixer` before and after the runtime (M14 contract §16.2): Bus trims, mutes,
 * ducking, snapshots and mono set before the runtime loads are kept and applied when it arrives;
 * afterwards every call goes straight to the runtime's mixer. The objects stay the same, so a Game
 * may keep `game.audio.mixer.bus("music")` around.
 *
 * @module
 */

import { getLogger, type Logger } from "@toyart/core";
import { DEFAULT_BUS_VOLUMES, DEFAULT_DUCK_RULES, SHIPPED_SNAPSHOTS } from "../audio_constants.ts";
import type { BusControl, MixerApi } from "../audio_api.ts";
import { audioErrors } from "../audio_errors.ts";
import { BUS_NAMES, type BusName, type DuckRule, type MixSnapshot } from "../audio_types.ts";
import { effectiveBusDb } from "../mixer/gain_math.ts";
import { checkSnapshot, validDuckRules, validSnapshots } from "../mixer/mix_checks.ts";
import type { ResolvedAudioFeel } from "../runtime/runtime_types.ts";

/** The stored state of one Bus before the runtime. */
interface StoredBus {
  volumeDb: number;
  muted: boolean;
  settingsVolume: number;
}

/** A Bus control that stores until the runtime's mixer exists, then delegates. */
class FacadeBus implements BusControl {
  readonly name: BusName;
  readonly #owner: FacadeMixer;
  readonly stored: StoredBus;

  constructor(owner: FacadeMixer, name: BusName) {
    this.#owner = owner;
    this.name = name;
    this.stored = { volumeDb: 0, muted: false, settingsVolume: DEFAULT_BUS_VOLUMES[name] };
  }

  get volumeDb(): number {
    return this.#owner.live?.bus(this.name).volumeDb ?? this.stored.volumeDb;
  }
  set volumeDb(volumeDb: number) {
    if (!Number.isFinite(volumeDb)) return;
    this.stored.volumeDb = volumeDb;
    const live = this.#owner.live;
    if (live) live.bus(this.name).volumeDb = volumeDb;
  }

  get muted(): boolean {
    return this.#owner.live?.bus(this.name).muted ?? this.stored.muted;
  }
  set muted(muted: boolean) {
    this.stored.muted = muted === true;
    const live = this.#owner.live;
    if (live) live.bus(this.name).muted = this.stored.muted;
  }

  get effectiveDb(): number {
    const live = this.#owner.live;
    if (live) return live.bus(this.name).effectiveDb;
    return effectiveBusDb({
      settingsVolume: this.stored.settingsVolume,
      feelDb: this.#owner.feelDb(this.name),
      gameDb: this.stored.volumeDb,
      snapshotDb: this.#owner.snapshotDb(this.name),
      muted: this.stored.muted,
    });
  }
}

/** The facade's mixer. */
export class FacadeMixer implements MixerApi {
  /** The runtime's mixer once attached. */
  live: MixerApi | null = null;
  readonly #buses: Record<BusName, FacadeBus>;
  readonly #snapshots = new Map<string, MixSnapshot>(Object.entries(SHIPPED_SNAPSHOTS));
  readonly #defined = new Map<string, MixSnapshot>();
  #ducking: readonly DuckRule[];
  #duckingSet = false;
  #snapshot: string | null = null;
  #mono = false;
  #feel: ResolvedAudioFeel | null = null;
  readonly #log: Logger;
  /** The valid `AudioOptions.snapshots` (the runtime's mixer starts with them). */
  readonly optionSnapshots: Readonly<Record<string, MixSnapshot>>;

  /**
   * `ducking` and `snapshots` are the AudioOptions values; invalid entries are dropped with
   * TAE9809, here and in {@link setDucking} and {@link defineSnapshot}.
   */
  constructor(
    ducking?: readonly DuckRule[],
    snapshots?: Readonly<Record<string, MixSnapshot>>,
    log: Logger = getLogger("audio"),
  ) {
    this.#log = log;
    this.#ducking = ducking === undefined
      ? DEFAULT_DUCK_RULES
      : validDuckRules(ducking, "audio.ducking", log);
    this.optionSnapshots = validSnapshots(snapshots ?? {}, "audio.snapshots", log);
    for (const [name, snapshot] of Object.entries(this.optionSnapshots)) {
      this.#snapshots.set(name, snapshot);
    }
    const buses = {} as Record<BusName, FacadeBus>;
    for (const name of BUS_NAMES) buses[name] = new FacadeBus(this, name);
    this.#buses = buses;
  }

  /** The duck rules the runtime starts with. */
  get ducking(): readonly DuckRule[] {
    return this.#ducking;
  }

  bus(name: BusName): BusControl {
    return this.#buses[name];
  }

  setDucking(rules: readonly DuckRule[]): void {
    this.#ducking = validDuckRules(rules, "game.audio.mixer.setDucking(rules)", this.#log);
    this.#duckingSet = true;
    this.live?.setDucking(this.#ducking);
  }

  defineSnapshot(name: string, snapshot: MixSnapshot): void {
    if (!checkSnapshot(snapshot, `game.audio.mixer.defineSnapshot("${name}")`, this.#log)) return;
    this.#snapshots.set(name, snapshot);
    this.#defined.set(name, snapshot);
    this.live?.defineSnapshot(name, snapshot);
  }

  setSnapshot(name: string | null, options?: { readonly fadeS?: number }): void {
    if (this.live) {
      this.live.setSnapshot(name, options);
      this.#snapshot = name;
      return;
    }
    if (name !== null && !this.#snapshots.has(name)) {
      throw audioErrors.unknownSnapshot({ name, candidates: [...this.#snapshots.keys()] });
    }
    this.#snapshot = name;
  }

  get snapshot(): string | null {
    return this.live?.snapshot ?? this.#snapshot;
  }

  get mono(): boolean {
    return this.live?.mono ?? this.#mono;
  }
  set mono(mono: boolean) {
    this.#mono = mono === true;
    if (this.live) this.live.mono = this.#mono;
  }

  /** Stores the settings stage before the runtime (the runtime gets it from the facade). */
  storeSettingsVolume(name: BusName, volume: number): void {
    this.#buses[name].stored.settingsVolume = Math.min(1, Math.max(0, volume));
  }

  /** Stores the Audio Feel for `effectiveDb` before the runtime. */
  storeFeel(feel: ResolvedAudioFeel): void {
    this.#feel = feel;
  }

  /** The stored Audio Feel trim of a Bus, dB. */
  feelDb(name: BusName): number {
    const buses = this.#feel?.buses as Readonly<Record<string, number>> | undefined;
    return buses?.[name] ?? 0;
  }

  /** The stored snapshot's volume on a Bus, dB. */
  snapshotDb(name: BusName): number {
    if (this.#snapshot === null) return 0;
    return this.#snapshots.get(this.#snapshot)?.buses[name]?.volumeDb ?? 0;
  }

  /** Hands everything stored to the runtime's mixer; later calls delegate. */
  attach(live: MixerApi): void {
    this.live = live;
    for (const [name, snapshot] of this.#defined) live.defineSnapshot(name, snapshot);
    if (this.#duckingSet) live.setDucking(this.#ducking);
    for (const name of BUS_NAMES) {
      const stored = this.#buses[name].stored;
      if (stored.volumeDb !== 0) live.bus(name).volumeDb = stored.volumeDb;
      if (stored.muted) live.bus(name).muted = true;
    }
    if (this.#snapshot !== null) live.setSnapshot(this.#snapshot, { fadeS: 0 });
    live.mono = this.#mono;
  }

  /** The stored settings volumes (every Bus). */
  settingsVolumes(): Record<BusName, number> {
    const volumes = {} as Record<BusName, number>;
    for (const name of BUS_NAMES) volumes[name] = this.#buses[name].stored.settingsVolume;
    return volumes;
  }
}
