/**
 * `audioSource` voices (M14 contract §7.1): a voice starts when the Entity appears (autoplay) and
 * audio runs; it stops with a 0.2 s fade when the Entity or the Component goes away. Changing
 * `sound` restarts; changing `volumeDb` or `pitch` ramps. A looping voice the pool stole is
 * requested again while the Entity exists. An invalid Sound Reference logs TAE9802
 * once per Entity and is skipped. Allocation-free in steady state.
 *
 * @module
 */

import { type EntityId, isToyArtError, type Logger, type Query, type World } from "@toyart/core";
import { SOURCE_STOP_FADE_S } from "../audio_constants.ts";
import type { PlayOptions, SoundId } from "../audio_types.ts";
import type { ComponentData } from "@toyart/core";
import type { AudioSource } from "../components/audio_source.ts";

/** Ramp of an `audioSource` volume or pitch change, s. */
const SOURCE_RAMP_S = 0.1;

/** The spatial distances of an `audioSource`. */
export interface SourceDistances {
  readonly refDistance: number;
  readonly maxDistance: number;
  readonly rolloff: number;
}

/** What the source voices call on the runtime. */
export interface SourceVoiceOps {
  /** Plays with the Component's distances; returns 0 when not played; throws TAE9802. */
  playSource(sound: string, options: PlayOptions, distances: SourceDistances): SoundId | null;
  stop(id: SoundId, fadeS: number): void;
  setVolume(id: SoundId, volumeDb: number, fadeS: number): void;
  setPitch(id: SoundId, pitch: number, fadeS: number): void;
  /** False once the voice ended, was stopped, stolen by the pool or cut by a capacity change. */
  isPlaying(id: SoundId): boolean;
}

/** Per-Entity state. */
interface SourceState {
  voice: SoundId;
  sound: string;
  volumeDb: number;
  pitch: number;
  /** Played (or skipped as invalid) for the current `sound`. */
  done: boolean;
}

type AudioSourceData = ComponentData<typeof AudioSource>;

/** Tracks the voices of `audioSource` Entities. */
export class SourceVoices {
  readonly #ops: SourceVoiceOps;
  readonly #log: Logger;
  readonly #states = new Map<EntityId, SourceState>();
  #query: Query<"audioSource"> | null = null;
  #unsubscribe: (() => void) | null = null;

  constructor(ops: SourceVoiceOps, log: Logger) {
    this.#ops = ops;
    this.#log = log;
  }

  /** Starts, restarts, ramps and stops voices for the query's Entities (once per Frame). */
  update(_world: World, query: Query<"audioSource">, running: boolean): void {
    if (query !== this.#query) this.#watch(query);
    const entities = query.entities;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      let state = this.#states.get(entity.id);
      if (state === undefined) {
        state = { voice: 0, sound: "", volumeDb: 0, pitch: 1, done: false };
        this.#states.set(entity.id, state);
      }
      const source = entity.audioSource;
      if (source.sound !== state.sound) {
        if (state.voice !== 0) this.#ops.stop(state.voice, SOURCE_STOP_FADE_S);
        state.voice = 0;
        state.sound = source.sound;
        state.done = false;
      }
      if (!state.done) {
        if (running && source.autoplay && source.sound !== "") this.#start(entity, source, state);
        continue;
      }
      if (state.voice === 0) continue;
      if (source.loop && !this.#ops.isPlaying(state.voice)) {
        // The pool stole the loop (or a Quality drop cut it): request it again, from next Frame
        // on (the pool decides whether it gets a slot).
        state.voice = 0;
        state.done = false;
        continue;
      }
      if (source.volumeDb !== state.volumeDb) {
        state.volumeDb = source.volumeDb;
        this.#ops.setVolume(state.voice, source.volumeDb, SOURCE_RAMP_S);
      }
      if (source.pitch !== state.pitch) {
        state.pitch = source.pitch;
        this.#ops.setPitch(state.voice, source.pitch, SOURCE_RAMP_S);
      }
    }
  }

  /** Stops every source voice and forgets the query. */
  dispose(): void {
    this.#unsubscribe?.();
    for (const state of this.#states.values()) {
      if (state.voice !== 0) this.#ops.stop(state.voice, SOURCE_STOP_FADE_S);
    }
    this.#states.clear();
  }

  #watch(query: Query<"audioSource">): void {
    this.#unsubscribe?.();
    this.#query = query;
    this.#unsubscribe = query.onEntityRemoved((entity) => {
      const state = this.#states.get(entity.id);
      if (state === undefined) return;
      if (state.voice !== 0) this.#ops.stop(state.voice, SOURCE_STOP_FADE_S);
      this.#states.delete(entity.id);
    });
  }

  #start(entity: { readonly id: EntityId }, source: AudioSourceData, state: SourceState): void {
    let voice: SoundId | null;
    try {
      voice = this.#ops.playSource(source.sound, {
        bus: source.bus,
        volumeDb: source.volumeDb,
        pitch: source.pitch,
        loop: source.loop,
        ...(source.spatial ? { entity } : {}),
        caption: source.caption === "" ? undefined : source.caption,
        indicate: source.indicate,
      }, source);
    } catch (error) {
      this.#log.error(isToyArtError(error) ? error : String(error));
      state.done = true;
      return;
    }
    // null = unknown sound (logged by the resolver): never retried for this `sound`.
    if (voice === null) {
      state.done = true;
      return;
    }
    if (voice === 0) return; // refused by the pool: retried next Frame
    state.voice = voice;
    state.volumeDb = source.volumeDb;
    state.pitch = source.pitch;
    state.done = true;
  }
}
