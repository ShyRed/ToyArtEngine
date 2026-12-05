/**
 * Ducking on the fake context's gain timeline (M14 contract §5.3, §19.1): the music duck gain
 * holds −6 dB while a voice plays, releases after it and extends for overlapping voices.
 *
 * @module
 */

import { assert, assertAlmostEquals } from "@std/assert";
import { createFakeAudioContext } from "../../testing.ts";
import type { FakeAudioParam } from "../testing/fake_nodes.ts";
import { gainToDb } from "./gain_math.ts";
import { createMixer } from "./mixer.ts";

/** A mixer plus the music duck gain's timeline in dB. */
function setup() {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  const duck = mixer.bus("music").duck!.gain as unknown as FakeAudioParam;
  return { context, mixer, duckDb: (time: number) => gainToDb(duck.valueAt(time)) };
}

Deno.test("a voice sound ducks music by 6 dB, holds, then releases", () => {
  const { mixer, duckDb } = setup();
  mixer.ducking.voiceStarted(0, "voice", 1, 2, 0, 1);
  assertAlmostEquals(duckDb(0.9), 0, 1e-9);
  assertAlmostEquals(duckDb(1.3), -6, 0.05);
  assertAlmostEquals(duckDb(1.9), -6, 0.01);
  // Released within releaseS (0.4 s) to within 5 % of unity gain.
  assert(duckDb(2.4) > -0.3);
  assertAlmostEquals(duckDb(3), 0, 0.01);
});

Deno.test("overlapping voices extend the hold to the latest end", () => {
  const { context, mixer, duckDb } = setup();
  mixer.ducking.voiceStarted(0, "voice", 1, 2, 0, 1);
  context.setTime(1.5);
  mixer.ducking.voiceStarted(1, "voice", 1.5, 3, 0, 1.5);
  assertAlmostEquals(duckDb(2.5), -6, 0.01);
  assertAlmostEquals(duckDb(2.9), -6, 0.01);
  assertAlmostEquals(duckDb(4), 0, 0.01);
});

Deno.test("an early stop releases from the stop time; sfx voices duck nothing", () => {
  const { context, mixer, duckDb } = setup();
  mixer.ducking.voiceStarted(2, "sfx", 0, 5, 0, 0);
  assertAlmostEquals(duckDb(1), 0, 1e-9);
  mixer.ducking.voiceStarted(0, "voice", 1, Infinity, 0, 1);
  assertAlmostEquals(duckDb(5), -6, 0.01);
  context.setTime(6);
  mixer.ducking.voiceEnded(0, 6, true, 6);
  assertAlmostEquals(duckDb(6), -6, 0.01);
  assertAlmostEquals(duckDb(7), 0, 0.01);
});

Deno.test("a per-play duckMusicDb ducks music on its own", () => {
  const { mixer, duckDb } = setup();
  mixer.ducking.voiceStarted(3, "sfx", 1, 1.5, 4, 1);
  assertAlmostEquals(duckDb(1.4), -4, 0.05);
  assertAlmostEquals(duckDb(3), 0, 0.01);
});

Deno.test("setDucking replaces the rules and lifts ducks that no longer apply", () => {
  const { context, mixer, duckDb } = setup();
  mixer.ducking.voiceStarted(0, "voice", 0, Infinity, 0, 0);
  assertAlmostEquals(duckDb(1), -6, 0.01);
  context.setTime(1);
  mixer.setDucking([]);
  assertAlmostEquals(duckDb(2), 0, 0.01);
});

Deno.test("a delayed trigger during a release lets the release finish before its attack", () => {
  const { context, mixer, duckDb } = setup();
  mixer.ducking.voiceStarted(0, "voice", 1, 2, 0, 1);
  context.setTime(2);
  mixer.ducking.voiceEnded(0, 2, false, 2); // natural end: the release is already scheduled
  context.setTime(2.1);
  const midRelease = duckDb(2.1);
  assert(midRelease < -0.5, `the release is under way (${midRelease} dB)`);
  mixer.ducking.voiceStarted(1, "voice", 4.1, 5, 0, 2.1); // a voice play with delayS 2
  assert(duckDb(3) > -0.3, `released toward unity before the attack (${duckDb(3)} dB)`);
  assertAlmostEquals(duckDb(4), 0, 0.01);
  assertAlmostEquals(duckDb(4.9), -6, 0.05, "the new hold still ducks");
});
