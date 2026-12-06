/**
 * PERF-05 allocation gates for the music runtime with the clock moving (`deno task test:alloc`,
 * M15 contract §14.2). Run only with `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored
 * under plain `deno test`.
 *
 * The common Frame of a Game: the heard time advances every Frame while no note, boundary or beat
 * is crossed. The clock moves 10 µs per iteration through a slow score (3 s beats) and gates the
 * per-Frame update, `readMusicTime` and the `audio.musicTime` System. A file of its own: each test
 * file runs in a fresh isolate, and a second runtime in the same isolate (`music_alloc_test.ts`
 * gates the clock standing still) would make V8 compile these paths for two fake contexts and
 * renderers, which no Game has. The fake's `getOutputTimestamp` returns a fresh object per call,
 * as browsers do.
 *
 * @module
 */

import { assert } from "@std/assert";
import type { MusicScore } from "@toyart/procgen";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createFakeAudioContext, createFakeTimers } from "../../testing.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import { stubSources } from "../runtime/runtime_test_support.ts";
import { createMusicTime } from "./music_time.ts";
import { type MusicEventSink, MusicTimeEmitter } from "./music_time_system.ts";
import { fakeProcgenMusic, recordingRenderer } from "./music_test_support.ts";

// Long warm-up: V8 tiers the loops up for a while in a fresh isolate (see input_alloc_test).
const WARMUP = 20_000;

/** Clock step per iteration, s: the heard time moves every iteration. */
const ADVANCE_STEP_S = 1e-5;

/** A score of 3 s beats (20 BPM) with one note per bar: long stretches with nothing due. */
function slowScore(): MusicScore {
  const note = (beat: number) => ({ beat, length: 1, note: 60, velocity: 1, instrument: "piano" });
  return {
    name: "slow",
    bpm: 20,
    beatsPerBar: 4,
    layers: [{ name: "base", threshold: 0 }],
    sections: [{ name: "A", bars: 2, notes: { base: [note(0), note(4)] } }],
  };
}

Deno.test({
  name: "the per-Frame music work with the clock advancing and nothing crossed does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const context = createFakeAudioContext();
    const timers = createFakeTimers(context);
    const runtime = createAudioRuntime(context.asContext(), {
      createSources: stubSources([]),
      createOfflineContext: null,
      music: {
        loadProcgenMusic: () => Promise.resolve(fakeProcgenMusic()),
        noteRenderer: recordingRenderer(context, 0.5),
        timers,
        performanceNow: () => context.performanceNow(),
      },
    });
    runtime.setRunning(true);
    runtime.music.playScore(slowScore(), { fadeS: 0 });
    for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    const frame = () => {
      timers.runUntilAudioTime(context.currentTime + 0.025);
      runtime.updateFrame(null as never);
    };
    while (!runtime.music.clock.running && context.currentTime < 5) frame();
    // Just past bar 1 (beat 4): the next beat is 3 s away, the next note a bar away.
    const barOne = runtime.music.clock.timeOfBeat(4);
    const beatFive = runtime.music.clock.timeOfBeat(5);
    assert(Number.isFinite(barOne) && beatFive - barOne > 2, "the slow score's clock runs");
    while (context.currentTime < barOne + 0.1) frame();
    assert(runtime.music.score === "slow", "a score plays");
    const musicTime = createMusicTime();
    const emitter = new MusicTimeEmitter();
    const emitterTime = createMusicTime();
    const audio = { runtime, music: { intensity: 0.5 } };
    const state = { emitted: 0 };
    const events: MusicEventSink = { emit: () => state.emitted++ };
    emitter.update(emitterTime, audio, events);
    state.emitted = 0; // The first update reports the section heard.
    // A constant step: `advance` passes no computed fractional argument.
    const step = () => context.advance(ADVANCE_STEP_S);
    const gates: readonly (readonly [string, () => void])[] = [
      ["update with the clock advancing", () => {
        step();
        runtime.music.update();
      }],
      ["readMusicTime with the clock advancing", () => {
        step();
        runtime.readMusicTime(musicTime);
      }],
      ["audio.musicTime with the clock advancing and no beat crossed", () => {
        step();
        emitter.update(emitterTime, audio, events);
      }],
    ];
    try {
      for (const [label, iteration] of gates) {
        await assertNoAllocation({ label, warmUp: WARMUP, iteration });
      }
    } finally {
      runtime.dispose();
    }
    assert(context.currentTime < beatFive, "no beat was crossed");
    assert(state.emitted === 0, "no beat was emitted");
    assert(emitterTime.playing, "the System's snapshot describes the score");
  },
});
