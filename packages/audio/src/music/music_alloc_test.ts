/**
 * PERF-05 allocation gates for the music runtime (`deno task test:alloc`, M15 contract §14.2).
 * Run only with `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain
 * `deno test`.
 *
 * The per-Frame music work with a score playing: the per-Frame update (renderer pump and a
 * scheduler pass with nothing due), the Music Clock's `running`, the `musicTime` write, the
 * next-beat lookup, the `audio.musicTime` System's update with no beat heard, and the layer plan on
 * a boundary without changes. The clock stays put between iterations: moving it through a busy
 * score would schedule notes, and starting a note creates its source node.
 * `music_advancing_alloc_test.ts` gates the same work with the clock moving.
 *
 * @module
 */

import { assert } from "@std/assert";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createFakeAudioContext, createFakeTimers } from "../../testing.ts";
import { createAudioRuntime } from "../runtime/audio_runtime.ts";
import { stubSources } from "../runtime/runtime_test_support.ts";
import { LayerPlan } from "./layer_plan.ts";
import { createMusicTime } from "./music_time.ts";
import { type MusicEventSink, MusicTimeEmitter } from "./music_time_system.ts";
import type { TimelineBeat } from "./music_timeline.ts";
import {
  fakeProcgenMusic,
  notesScore,
  recordingRenderer,
  TEST_LAYERS,
} from "./music_test_support.ts";

// Long warm-up: V8 tiers the loops up for a while in a fresh isolate (see input_alloc_test).
const WARMUP = 20_000;

Deno.test({
  name: "the per-Frame music work with a score playing does not allocate",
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
    runtime.music.playScore(notesScore(), { fadeS: 0 });
    for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    // Into the score, past its first boundary decisions; every note in the window is scheduled.
    while (context.currentTime < 3) {
      timers.runUntilAudioTime(context.currentTime + 0.025);
      runtime.updateFrame(null as never);
    }
    assert(runtime.music.score === "notes", "a score plays");
    const musicTime = createMusicTime();
    const beat: TimelineBeat = {
      beat: 0,
      bar: 0,
      beatInBar: 0,
      downbeat: false,
      section: null,
      atS: 0,
    };
    const clock = runtime.music.clock;
    const plan = new LayerPlan(TEST_LAYERS, 0.5, new Map(), 0);
    const overrides = new Map<string, boolean>();
    const state = { beats: 0, changed: 0, emitted: 0 };
    const emitter = new MusicTimeEmitter();
    const emitterTime = createMusicTime();
    const audio = { runtime, music: { intensity: 0.5 } };
    const events: MusicEventSink = { emit: () => state.emitted++ };
    emitter.update(emitterTime, audio, events);
    // One gate per call site: in a Game each runs from its own System (`audio.frame`,
    // `audio.musicTime`), so V8 inlines and optimizes them separately.
    const gates: readonly (readonly [string, () => void])[] = [
      ["update: renderer pump and a scheduler pass with nothing due", () => runtime.music.update()],
      ["readMusicTime", () => runtime.readMusicTime(musicTime)],
      ["the next heard beat", () => {
        if (runtime.nextMusicBeatAfter(runtime.musicHeardTime(), beat)) state.beats++;
      }],
      // `clock.beat` is not gated: returning a fresh fractional number to a caller that does not
      // inline the getter boxes it (a V8 call-boundary cost); the engine reads the beat through
      // `readMusicTime`, which writes fields in place.
      ["audio.musicTime with no beat heard since the last Frame", () => {
        emitter.update(emitterTime, audio, events);
      }],
      ["clock.running", () => {
        if (clock.running) state.beats++;
      }],
      ["LayerPlan.apply on a boundary without changes", () => {
        state.changed += plan.apply(0.5, overrides, 4);
      }],
    ];
    try {
      for (const [label, iteration] of gates) {
        await assertNoAllocation({ label, warmUp: WARMUP, iteration });
      }
    } finally {
      runtime.dispose();
    }
    assert(musicTime.playing, "musicTime describes the score");
    assert(state.changed === 0, "no layer changes");
    assert(emitterTime.playing, "the System's snapshot describes the score");
  },
});
