/**
 * The gameplay side of the Music Clock (AUD-07, M15 contract §4.2, §4.3, §11.2, ADR 0099): the
 * `musicTime` Resource, the `musicBeat` and `musicSection` events and the System
 * `audio.musicTime` (phase `input`) that writes the one and emits the others once per Frame from
 * the runtime handle (`readMusicTime`, `nextMusicBeatAfter`). Eager and small: before the runtime
 * and headless the System only keeps `musicTime.playing` false and copies the intensity target.
 *
 * Music is cosmetic (Invariant 4): these are for feel (animation, VFX), never for authoritative
 * logic.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  defineEvent,
  defineResource,
  defineSystem,
  type EventData,
  field,
  type World,
} from "@toyart/core";
import { MUSIC_MAX_BEATS_PER_FRAME } from "../audio_constants.ts";
import type { AudioRuntimeHandle } from "../runtime/runtime_handle.ts";
import { createMusicTime, MUSIC_TIME_RESOURCE, type MusicTime } from "./music_time.ts";
import type { TimelineBeat } from "./music_timeline.ts";

/** Event `musicBeat`: one per beat heard since the last Frame (at most 8 per Frame). */
export const MusicBeat = defineEvent("musicBeat", {
  doc: "A beat of the music was heard since the last Frame.",
  fields: {
    beat: field.integer({ min: 0, doc: "Beat index since the music started." }),
    bar: field.integer({ min: 0 }),
    beatInBar: field.integer({ min: 0 }),
    downbeat: field.boolean({ doc: "beatInBar == 0." }),
    atS: field.number({ unit: "s", doc: "Audio time of the beat." }),
  },
});

/** Event `musicSection`: the heard Music Section changed. */
export const MusicSectionChanged = defineEvent("musicSection", {
  doc: "The heard Music Section changed.",
  fields: {
    section: field.string(),
    previous: field.string({ doc: 'The section heard before; "" when the music just started.' }),
    bar: field.integer({ min: 0 }),
  },
});

/** The `musicTime` Resource: one {@link MusicTime} per Game, mutated in place. */
export const MusicTimeResource = defineResource(MUSIC_TIME_RESOURCE, {
  doc:
    "The music position for gameplay feel (beat, bar, section, intensity), written in phase input.",
  create: (): MusicTime => createMusicTime(),
});

declare module "@toyart/core" {
  interface ResourceTypes {
    musicTime: MusicTime;
  }
  interface EventTypes {
    musicBeat: EventData<typeof MusicBeat>;
    musicSection: EventData<typeof MusicSectionChanged>;
  }
}

/** Beats walked at most in one Frame before the rest is skipped (a guard after long stalls). */
const MAX_BEATS_WALKED = 4096;

/** Where the System emits (the System context's `events`). */
export interface MusicEventSink {
  emit(name: "musicBeat", payload: EventData<typeof MusicBeat>): void;
  emit(name: "musicSection", payload: EventData<typeof MusicSectionChanged>): void;
}

/** The per-Game state of `audio.musicTime`: the last heard time and section. */
export class MusicTimeEmitter {
  readonly #beat: TimelineBeat = {
    beat: 0,
    bar: 0,
    beatInBar: 0,
    downbeat: false,
    section: null,
    atS: 0,
  };
  /** The heard time of the last Frame, s; NaN before the first read. */
  #heardS = Number.NaN;
  #section: string | null = null;
  /** Beats dropped because more than {@link MUSIC_MAX_BEATS_PER_FRAME} passed in one Frame. */
  dropped = 0;

  /**
   * Writes `time` and emits the beats heard in (last Frame's heard time, this one's] and a section
   * change. Before the runtime (and headless) it writes a silent snapshot.
   */
  update(time: MusicTime, audio: MusicTimeAudio, events: MusicEventSink): void {
    const runtime = audio.runtime;
    if (runtime === null) {
      if (time.playing) silence(time);
      time.intensity = audio.music.intensity;
      this.#section = null;
      return;
    }
    runtime.readMusicTime(time);
    const heardS = time.timeS;
    const fromS = this.#heardS;
    // The heard time may jitter backwards a little; never walk the same beats twice.
    if (!(heardS <= fromS)) this.#heardS = heardS;
    if (fromS === fromS && heardS > fromS) this.#emitBeats(runtime, fromS, heardS, events);
    this.#emitSection(time, events);
  }

  #emitBeats(
    runtime: AudioRuntimeHandle,
    fromS: number,
    toS: number,
    events: MusicEventSink,
  ): void {
    const beat = this.#beat;
    let count = 0;
    let cursorS = fromS;
    while (
      count < MAX_BEATS_WALKED && runtime.nextMusicBeatAfter(cursorS, beat) && beat.atS <= toS
    ) {
      count++;
      cursorS = beat.atS;
    }
    if (count === 0) return;
    // Keep the newest beats; older ones are dropped and counted.
    const skip = Math.max(0, count - MUSIC_MAX_BEATS_PER_FRAME);
    this.dropped += skip;
    cursorS = fromS;
    for (let i = 0; i < count; i++) {
      if (!runtime.nextMusicBeatAfter(cursorS, beat)) return;
      cursorS = beat.atS;
      if (i < skip) continue;
      events.emit("musicBeat", {
        beat: beat.beat,
        bar: beat.bar,
        beatInBar: beat.beatInBar,
        downbeat: beat.downbeat,
        atS: beat.atS,
      });
    }
  }

  #emitSection(time: MusicTime, events: MusicEventSink): void {
    const section = time.section;
    if (section === this.#section) return;
    const previous = this.#section;
    this.#section = section;
    if (section !== null) {
      events.emit("musicSection", { section, previous: previous ?? "", bar: time.bar });
    }
  }
}

/** Writes a silent snapshot (keeps `beatsPerBar` and the time). */
function silence(time: MusicTime): void {
  time.playing = false;
  time.bpm = 0;
  time.beat = 0;
  time.bar = 0;
  time.beatInBar = 0;
  time.beatPhase = 0;
  time.section = null;
}

/** What the System reads from the `audio` Resource. */
export interface MusicTimeAudio {
  readonly runtime: AudioRuntimeHandle | null;
  readonly music: { readonly intensity: number };
}

/**
 * Creates the System `audio.musicTime` (phase `input`, registered by the audio Plugin as
 * `musicTime`): one {@link MusicTimeEmitter} per World.
 */
export function createMusicTimeSystem(
  audioOf: (world: World) => MusicTimeAudio,
): AnySystemDefinition {
  const emitters = new WeakMap<World, MusicTimeEmitter>();
  return defineSystem({
    phase: "input",
    doc:
      "Writes the musicTime Resource at the heard time and emits musicBeat and musicSection for what was heard since the last Frame (silent until the audio runtime runs).",
    run(world, ctx) {
      let emitter = emitters.get(world);
      if (emitter === undefined) {
        emitter = new MusicTimeEmitter();
        emitters.set(world, emitter);
      }
      emitter.update(world.resource("musicTime"), audioOf(world), ctx.events);
    },
  });
}
