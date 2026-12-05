/**
 * Ambience Zones (AUD-11, M14 contract §11): per zone a looping Ambience Bed on a reserved
 * channel (the {@link MAX_AMBIENCE_BEDS} loudest audible, volume `bedVolumeDb + 20·log10(weight)`
 * ramped over {@link AMBIENCE_FADE_S}) and Ambience Emitters that fire one-shots at random points
 * around the listener, timed by a core PRNG seeded from the zone's Stable ID and the emitter index.
 * Allocation-free in steady state except the plays themselves.
 *
 * @module
 */

import {
  deriveSeed,
  type Entity,
  type Query,
  SeededRandom,
  type Vec3,
  type World,
} from "@toyart/core";
import type { AudioRuntimeCore, BedChannel } from "../runtime/runtime_types.ts";
import {
  type AmbienceEmitterData,
  type AmbienceZoneData,
  stableIdOf,
  type TransformData,
} from "../sources/component_reads.ts";
import { SILENCE_DB, weightToDb } from "../sources/decibels.ts";
import { selectLoudest, writeZoneWeight } from "./zone_eval.ts";

/** Most Ambience Beds audible at once (TUNED). */
export const MAX_AMBIENCE_BEDS = 4;
/** Bed volume ramp, s (TUNED). */
export const AMBIENCE_FADE_S = 1.5;
/** A bed silent this long after its fade stops, s. */
export const AMBIENCE_BED_STOP_S = 2;
/** Voice priority of emitter one-shots (the ambience bus default). */
export const AMBIENCE_PRIORITY = 64;
/** Highest emitter height above the listener, m. */
export const EMITTER_MAX_HEIGHT_M = 3;
/** Root seed of emitter PRNGs. */
const AMBIENCE_SEED = 0xa3b1e7;
/**
 * {@link SILENCE_DB} as this module's own, unexported constant: V8 folds it into the per-Frame
 * bed math, while an imported or exported binding there boxes the computed doubles.
 */
const BED_SILENCE_DB = -80;
/** Bed volume changes smaller than this are not scheduled, dB. */
const BED_VOLUME_EPSILON_DB = 0.25;

/** Finds the buffer of a bed's Sound Reference (null when it cannot be played). */
export type BedBufferSource = (sound: string) => AudioBuffer | Promise<AudioBuffer> | null;

/** Timing state of one emitter. */
interface EmitterState {
  readonly random: SeededRandom;
  nextS: number;
}

/** Derived state of one Ambience Zone Entity. */
interface ZoneState {
  readonly id: number;
  readonly seedKey: string | number;
  frame: number;
  active: boolean;
  audible: number;
  bed: string;
  channel: BedChannel | null;
  loading: boolean;
  /** The bed that failed to load (not retried until the zone names another bed), or "". */
  failedBed: string;
  targetDb: number;
  silentSinceS: number;
  readonly emitters: EmitterState[];
}

/** Plays Ambience Beds and Emitters for the listener. */
export class Ambience {
  readonly #core: AudioRuntimeCore;
  readonly #bedBuffer: BedBufferSource;
  readonly #states: ZoneState[] = [];
  readonly #byId = new Map<number, ZoneState>();
  #world: World | null = null;
  #query: Query<"ambienceZone" | "transform"> | null = null;
  #frame = 0;
  #weights = new Float64Array(8);
  #eligible = new Uint8Array(8);
  readonly #loudest = new Int32Array(MAX_AMBIENCE_BEDS);
  /** This Frame's audio time, s. */
  readonly #clock = new Float64Array(1);

  /** Plays through `core`; beds get their buffers from `bedBuffer`. */
  constructor(core: AudioRuntimeCore, bedBuffer: BedBufferSource) {
    this.#core = core;
    this.#bedBuffer = bedBuffer;
  }

  /** Beds currently playing (fading ones included). */
  get playingBeds(): number {
    let count = 0;
    for (const state of this.#states) if (state.channel !== null) count++;
    return count;
  }

  /** Updates weights, beds and emitters for a listener at `listener` (once per Frame). */
  update(world: World, listener: Readonly<Vec3>): void {
    const frame = ++this.#frame;
    // The clock goes through a typed array: a fractional double passed as an argument can box.
    this.#clock[0] = this.#core.now();
    const query = this.#queryOf(world);
    const count = query.size;
    if (count > this.#weights.length) this.#grow(count);
    const entities = query.entities;
    for (let i = 0; i < count; i++) {
      const entity = entities[i];
      const zone = entity.ambienceZone!;
      const transform: TransformData = entity.transform!;
      const state = this.#stateOf(entity);
      state.frame = frame;
      writeZoneWeight(this.#weights, i, zone, transform.position, transform.rotation, listener);
      state.audible = 0;
      this.#eligible[i] = zone.bed.length > 0 ? 1 : 0;
    }
    const loud = selectLoudest(
      this.#weights,
      this.#eligible,
      count,
      MAX_AMBIENCE_BEDS,
      this.#loudest,
    );
    for (let i = 0; i < loud; i++) this.#byId.get(entities[this.#loudest[i]].id)!.audible = 1;
    for (let i = 0; i < count; i++) {
      const zone = entities[i].ambienceZone!;
      const state = this.#byId.get(entities[i].id)!;
      this.#updateBed(state, zone, i);
      this.#updateEmitters(state, zone, i, listener);
    }
    this.#sweep(frame);
  }

  /** Stops every bed (dispose). */
  dispose(): void {
    for (const state of this.#states) this.#stopBed(state, 0);
    this.#states.length = 0;
    this.#byId.clear();
  }

  #updateBed(state: ZoneState, zone: AmbienceZoneData, index: number): void {
    const weight = this.#weights[index];
    const now = this.#clock[0];
    if (state.bed !== zone.bed) {
      this.#stopBed(state, AMBIENCE_FADE_S);
      state.bed = zone.bed;
    }
    if (state.bed.length === 0) return;
    // Plain arithmetic on purpose (this runs per Frame): weightToDb inline, since a fractional
    // argument is boxed, and BED_SILENCE_DB instead of the imported SILENCE_DB.
    const level = weight > 0 ? Math.max(BED_SILENCE_DB, 20 * Math.log10(weight)) : BED_SILENCE_DB;
    const target = state.audible === 1 ? zone.bedVolumeDb + level : BED_SILENCE_DB;
    if (state.channel === null) {
      if (state.audible === 1 && !state.loading && state.failedBed !== state.bed) {
        this.#startBed(state, target);
      }
      return;
    }
    if (Math.abs(target - state.targetDb) > BED_VOLUME_EPSILON_DB) {
      state.targetDb = target;
      state.channel.setVolumeDb(target, AMBIENCE_FADE_S);
    }
    if (target > BED_SILENCE_DB) {
      state.silentSinceS = -1;
    } else if (state.silentSinceS < 0) {
      state.silentSinceS = now;
    } else if (now - state.silentSinceS >= AMBIENCE_FADE_S + AMBIENCE_BED_STOP_S) {
      this.#stopBed(state, 0);
    }
  }

  #startBed(state: ZoneState, target: number): void {
    const bed = state.bed;
    const source = this.#bedBuffer(bed);
    if (source === null) {
      state.failedBed = bed;
      return;
    }
    const begin = (buffer: AudioBuffer): void => {
      state.loading = false;
      // The zone may have left or changed its bed while the buffer loaded.
      if (this.#byId.get(state.id) !== state || state.bed !== bed || state.channel !== null) return;
      state.channel = this.#core.playBed(buffer, SILENCE_DB);
      state.targetDb = SILENCE_DB;
      state.silentSinceS = -1;
      if (state.audible === 1) {
        state.targetDb = target;
        state.channel.setVolumeDb(target, AMBIENCE_FADE_S);
      }
    };
    if (source instanceof Promise) {
      state.loading = true;
      source.then(begin, (error: unknown) => {
        state.loading = false;
        state.failedBed = bed;
        this.#core.log.warn(`Ambience Bed "${bed}" could not load: ${error}`);
      });
    } else {
      begin(source);
    }
  }

  #stopBed(state: ZoneState, fadeS: number): void {
    if (state.channel !== null) state.channel.stop(fadeS);
    state.channel = null;
    state.silentSinceS = -1;
    state.targetDb = SILENCE_DB;
  }

  #updateEmitters(
    state: ZoneState,
    zone: AmbienceZoneData,
    index: number,
    listener: Readonly<Vec3>,
  ): void {
    const now = this.#clock[0];
    const weight = this.#weights[index];
    const emitters = zone.emitters;
    while (state.emitters.length < emitters.length) {
      const index = state.emitters.length;
      state.emitters.push({
        random: new SeededRandom(deriveSeed(AMBIENCE_SEED, state.seedKey, index)),
        nextS: 0,
      });
    }
    if (!(weight > 0)) {
      state.active = false;
      return;
    }
    const starting = !state.active;
    state.active = true;
    for (let j = 0; j < emitters.length; j++) {
      const emitter = emitters[j];
      const timing = state.emitters[j];
      if (starting) {
        timing.nextS = now + emitterInterval(timing.random, emitter);
      } else if (now >= timing.nextS) {
        this.#fire(timing.random, emitter, weight, listener);
        timing.nextS = now + emitterInterval(timing.random, emitter);
      }
    }
  }

  #fire(
    random: SeededRandom,
    emitter: AmbienceEmitterData,
    weight: number,
    listener: Readonly<Vec3>,
  ): void {
    const angle = random.range(0, 2 * Math.PI);
    const low = Math.min(emitter.minDistance, emitter.maxDistance);
    const distance = random.range(low, Math.max(emitter.minDistance, emitter.maxDistance));
    const height = random.range(0, EMITTER_MAX_HEIGHT_M);
    const jitter = random.range(-emitter.volumeJitterDb, emitter.volumeJitterDb);
    if (emitter.sound.length === 0) return;
    this.#core.playRef(emitter.sound, {
      bus: "ambience",
      priority: AMBIENCE_PRIORITY,
      volumeDb: emitter.volumeDb + jitter + weightToDb(weight),
      spatial: {
        entity: null,
        position: {
          x: listener.x + Math.cos(angle) * distance,
          y: listener.y + height,
          z: listener.z + Math.sin(angle) * distance,
        },
        refDistance: 2,
        maxDistance: 30,
        rolloff: 1,
      },
    });
  }

  #stateOf(entity: Entity): ZoneState {
    let state = this.#byId.get(entity.id);
    if (state === undefined) {
      state = {
        id: entity.id,
        seedKey: stableIdOf(entity) ?? entity.id,
        frame: 0,
        active: false,
        audible: 0,
        bed: "",
        channel: null,
        loading: false,
        failedBed: "",
        targetDb: SILENCE_DB,
        silentSinceS: -1,
        emitters: [],
      };
      this.#byId.set(entity.id, state);
      this.#states.push(state);
    }
    return state;
  }

  /** Fades out and forgets zones that left the Query. */
  #sweep(frame: number): void {
    for (let i = this.#states.length - 1; i >= 0; i--) {
      const state = this.#states[i];
      if (state.frame === frame) continue;
      this.#stopBed(state, AMBIENCE_FADE_S);
      this.#byId.delete(state.id);
      this.#states[i] = this.#states[this.#states.length - 1];
      this.#states.pop();
    }
  }

  #queryOf(world: World): Query<"ambienceZone" | "transform"> {
    if (world !== this.#world || this.#query === null) {
      this.#world = world;
      this.#query = world.query({ with: ["ambienceZone", "transform"] });
    }
    return this.#query;
  }

  #grow(count: number): void {
    const size = Math.max(count, this.#weights.length * 2);
    this.#weights = new Float64Array(size);
    this.#eligible = new Uint8Array(size);
  }
}

/** A uniform interval in `[minIntervalS, maxIntervalS]` (either order). */
export function emitterInterval(random: SeededRandom, emitter: AmbienceEmitterData): number {
  const low = Math.min(emitter.minIntervalS, emitter.maxIntervalS);
  const high = Math.max(emitter.minIntervalS, emitter.maxIntervalS);
  return random.range(low, high);
}
