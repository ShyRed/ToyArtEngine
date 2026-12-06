/**
 * The music timeline (M15 contract §4): entries that are no longer heard are pruned, so the
 * timeline stays bounded and releases ended score runs.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createFakeAudioContext } from "../../testing.ts";
import { MusicClock } from "./music_clock.ts";
import { MusicTimeline } from "./music_timeline.ts";
import { ScoreStarts, type ScoreStartsDeps } from "./score_starts.ts";

Deno.test("pruning drops ended and replaced entries and keeps the heard one", () => {
  const timeline = new MusicTimeline();
  for (let i = 0; i < 200; i++) {
    const startS = i * 5;
    timeline.endTracks(startS);
    timeline.addTrack(new MusicClock(startS, 120, 4), startS);
    timeline.prune(startS + 4);
  }
  assert(timeline.size <= 2, `${timeline.size} entries after 200 track switches`);
  assert(timeline.clockAt(999) !== null, "the heard track stays");
});

Deno.test("ScoreStarts prunes the timeline every Frame", () => {
  const context = createFakeAudioContext();
  const timeline = new MusicTimeline();
  const starts = new ScoreStarts({
    context: context.asContext(),
    conductor: { pass() {}, runs: [], current: null },
    player: { playing: true },
    timeline,
    refresh() {},
  } as unknown as ScoreStartsDeps);
  for (let i = 0; i < 100; i++) {
    context.setTime(i * 3);
    timeline.endTracks(context.currentTime);
    timeline.addTrack(new MusicClock(context.currentTime, 100, 4), context.currentTime);
    starts.update();
  }
  assertEquals(timeline.size <= 2, true, `${timeline.size} entries after 100 switches`);
});

Deno.test("nextBeat walks from out.atS and leaves out as it was when no beat follows", () => {
  const timeline = new MusicTimeline();
  timeline.addTrack(new MusicClock(1, 120, 4), 1);
  timeline.endTracks(3);
  const beat = { beat: 0, bar: 0, beatInBar: 0, downbeat: false, section: null, atS: 1.2 };
  assert(timeline.nextBeat(beat));
  assertEquals([beat.beat, beat.atS], [1, 1.5]);
  assert(timeline.nextBeat(beat));
  assertEquals([beat.beat, beat.bar, beat.beatInBar, beat.atS], [2, 0, 2, 2]);
  beat.atS = 2.9;
  assertEquals(timeline.nextBeat(beat), false);
  assertEquals([beat.beat, beat.atS], [2, 2.9]);
  // nextBeatAfter keeps its contract: a miss leaves `out` untouched.
  beat.atS = 7;
  assertEquals(timeline.nextBeatAfter(2.9, beat), false);
  assertEquals(beat.atS, 7);
  assert(timeline.nextBeatAfter(1, beat));
  assertEquals(beat.atS, 1.5);
});

Deno.test("readHeard writes the clock heard and nulls in silence", () => {
  const timeline = new MusicTimeline();
  const clock = new MusicClock(1, 120, 4);
  timeline.addTrack(clock, 1);
  timeline.endTracks(3);
  const heard = { clock: null as MusicClock | null, run: null };
  timeline.readHeard({ heardS: 2 }, heard);
  assertEquals(heard.clock, clock);
  assertEquals(heard.run, null);
  timeline.readHeard({ heardS: 4 }, heard);
  assertEquals(heard.clock, null);
});
