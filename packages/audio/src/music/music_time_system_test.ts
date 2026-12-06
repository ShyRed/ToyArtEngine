import { assertEquals } from "@std/assert";
import { MUSIC_MAX_BEATS_PER_FRAME } from "../audio_constants.ts";
import type { AudioRuntimeHandle } from "../runtime/runtime_handle.ts";
import { createMusicTime, type MusicTime } from "./music_time.ts";
import type { TimelineBeat } from "./music_timeline.ts";
import { type MusicEventSink, MusicTimeEmitter } from "./music_time_system.ts";

/** A fake runtime at 120 BPM in 4/4 from audio time 0 (0.5 s per beat), heard at `heardS`. */
function fakeRuntime(state: { heardS: number; section: string | null; playing: boolean }) {
  const beatS = 0.5;
  return {
    readMusicTime(target: MusicTime) {
      target.timeS = state.heardS;
      target.playing = state.playing;
      target.section = state.playing ? state.section : null;
      const beat = state.playing ? state.heardS / beatS : 0;
      target.beat = beat;
      target.bar = Math.floor(Math.floor(beat) / 4);
      target.intensity = 0.5;
    },
    nextMusicBeatAfter(afterS: number, out: TimelineBeat): boolean {
      if (!state.playing) return false;
      let beat = Math.ceil(afterS / beatS);
      if (beat * beatS <= afterS) beat++;
      out.beat = beat;
      out.bar = Math.floor(beat / 4);
      out.beatInBar = beat % 4;
      out.downbeat = beat % 4 === 0;
      out.section = state.section;
      out.atS = beat * beatS;
      return true;
    },
    nextMusicBeat(out: TimelineBeat): boolean {
      return (this as unknown as AudioRuntimeHandle).nextMusicBeatAfter(out.atS, out);
    },
  } as unknown as AudioRuntimeHandle;
}

function sink() {
  const beats: { beat: number; downbeat: boolean; atS: number }[] = [];
  const sections: { section: string; previous: string; bar: number }[] = [];
  const events = {
    emit(name: string, payload: never) {
      if (name === "musicBeat") beats.push(payload);
      else sections.push(payload);
    },
  } as MusicEventSink;
  return { beats, sections, events };
}

Deno.test("before the runtime the snapshot stays silent and copies the intensity target", () => {
  const time = createMusicTime();
  time.playing = true;
  const { beats, events } = sink();
  new MusicTimeEmitter().update(time, { runtime: null, music: { intensity: 0.7 } }, events);
  assertEquals(time.playing, false);
  assertEquals(time.intensity, 0.7);
  assertEquals(beats.length, 0);
});

Deno.test("emits each beat heard since the last Frame once and in order", () => {
  const state = { heardS: 0.1, section: "A", playing: true };
  const audio = { runtime: fakeRuntime(state), music: { intensity: 0 } };
  const emitter = new MusicTimeEmitter();
  const time = createMusicTime();
  const { beats, sections, events } = sink();
  emitter.update(time, audio, events); // the first Frame emits no backlog
  assertEquals(beats.length, 0);
  assertEquals(sections, [{ section: "A", previous: "", bar: 0 }]);
  state.heardS = 0.5; // beat 1 exactly at the heard time
  emitter.update(time, audio, events);
  state.heardS = 0.6;
  emitter.update(time, audio, events);
  state.heardS = 1.55; // beats 2 and 3
  emitter.update(time, audio, events);
  state.heardS = 1.5; // jitter backwards: nothing twice
  emitter.update(time, audio, events);
  state.heardS = 2.0; // beat 4, a downbeat
  emitter.update(time, audio, events);
  assertEquals(beats.map((beat) => beat.beat), [1, 2, 3, 4]);
  assertEquals(beats.map((beat) => beat.downbeat), [false, false, false, true]);
  assertEquals(beats[3].atS, 2);
});

Deno.test("keeps the newest beats after a stall and counts the dropped ones", () => {
  const state = { heardS: 0, section: "A", playing: true };
  const audio = { runtime: fakeRuntime(state), music: { intensity: 0 } };
  const emitter = new MusicTimeEmitter();
  const time = createMusicTime();
  const { beats, events } = sink();
  emitter.update(time, audio, events);
  state.heardS = 10; // beats 1..20
  emitter.update(time, audio, events);
  assertEquals(beats.length, MUSIC_MAX_BEATS_PER_FRAME);
  assertEquals(beats[0].beat, 20 - MUSIC_MAX_BEATS_PER_FRAME + 1);
  assertEquals(beats.at(-1)!.beat, 20);
  assertEquals(emitter.dropped, 20 - MUSIC_MAX_BEATS_PER_FRAME);
});

Deno.test("emits musicSection when the heard section changes, not when the music stops", () => {
  const state = { heardS: 0, section: "A", playing: true };
  const audio = { runtime: fakeRuntime(state), music: { intensity: 0 } };
  const emitter = new MusicTimeEmitter();
  const time = createMusicTime();
  const { sections, events } = sink();
  emitter.update(time, audio, events);
  state.heardS = 8;
  state.section = "B";
  emitter.update(time, audio, events);
  state.heardS = 9;
  emitter.update(time, audio, events);
  state.playing = false;
  emitter.update(time, audio, events);
  state.playing = true;
  emitter.update(time, audio, events);
  assertEquals(sections, [
    { section: "A", previous: "", bar: 0 },
    { section: "B", previous: "A", bar: 4 },
    { section: "B", previous: "", bar: 4 },
  ]);
});

Deno.test("a heard time that jumped back by more than a beat starts over instead of waiting", () => {
  const state = { heardS: 30, section: "A", playing: true };
  const audio = { runtime: fakeRuntime(state), music: { intensity: 0 } };
  const time = createMusicTime();
  const emitter = new MusicTimeEmitter();
  const { beats, events } = sink();
  emitter.update(time, audio, events); // a stale heard time far ahead of the real one
  state.heardS = 5.1;
  emitter.update(time, audio, events);
  state.heardS = 5.6;
  emitter.update(time, audio, events);
  assertEquals(beats.map((beat) => beat.atS), [5.5], "beats resume at once");
});
