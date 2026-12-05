/**
 * Mix Snapshots (M14 contract §5.4): shipped `pause` and `underwater`, Game snapshots, fades and
 * TAE9806.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createFakeAudioContext } from "../../testing.ts";
import type { FakeAudioParam } from "../testing/fake_nodes.ts";
import { dbToGain } from "./gain_math.ts";
import { createMixer } from "./mixer.ts";

Deno.test("pause lowers music, sfx and ambience and muffles sfx and ambience", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  mixer.setSnapshot("pause");
  assertEquals(mixer.snapshot, "pause");
  assertEquals(mixer.bus("sfx").snapshotDb, -12);
  assertEquals(mixer.bus("ambience").lowpassHz, 1200);
  assertEquals(mixer.bus("ui").snapshotDb, 0);
  mixer.setSnapshot(null);
  assertEquals(mixer.snapshot, null);
  assertEquals(mixer.bus("sfx").snapshotDb, 0);
  assertEquals(mixer.bus("ambience").lowpassHz, 22000);
});

Deno.test("a snapshot fades over fadeS", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  context.setTime(1);
  mixer.setSnapshot("pause", { fadeS: 1 });
  const sfx = mixer.bus("sfx").volume.gain as unknown as FakeAudioParam;
  const halfway = sfx.valueAt(1.2);
  // Still moving at 0.2 s, settled after the fade.
  assertEquals(halfway > dbToGain(-12) + 0.05, true);
  assertAlmostEquals(sfx.valueAt(2.5), dbToGain(-12), 0.01);
});

Deno.test("Game snapshots are defined by options and at runtime", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext(), {
    snapshots: { menu: { buses: { music: { volumeDb: 3 } } } },
  });
  mixer.setSnapshot("menu", { fadeS: 0 });
  assertEquals(mixer.bus("music").snapshotDb, 3);
  mixer.defineSnapshot("quiet", { buses: { master: { volumeDb: -20 } } });
  mixer.setSnapshot("quiet", { fadeS: 0 });
  assertEquals(mixer.bus("master").snapshotDb, -20);
  assertEquals(mixer.bus("music").snapshotDb, 0);
});

Deno.test("an unknown snapshot fails with TAE9806", () => {
  const context = createFakeAudioContext();
  const mixer = createMixer(context.asContext());
  const error = assertThrows(() => mixer.setSnapshot("pasue"));
  assertEquals(isToyArtError(error) && error.code, "TAE9806");
  assertEquals(mixer.snapshot, null);
});
