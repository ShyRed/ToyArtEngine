/**
 * `newPlays` and `loudestPlay`: the audio e2e tests' reading of the `recentPlays()` ring.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { type AudioPlayRecord, loudestPlay, newPlays } from "./audio_plays.ts";

function play(key: string, entity: number | null, time: number, volumeDb = 0): AudioPlayRecord {
  return { key, bus: "sfx", volumeDb, pitch: 1, entity, time };
}

Deno.test("newPlays returns what came after the last record seen, or everything", () => {
  const a = play("sfx.plink", null, 1);
  const b = play("sfx.feltThump", 7, 2);
  const c = play("sfx.woodClack", 8, 3);
  assertEquals(newPlays([], [a, b]), [a, b]);
  assertEquals(newPlays([a, b], [a, b, c]), [c]);
  assertEquals(newPlays([a, b], [b, c]), [c], "the ring dropped a");
  assertEquals(newPlays([a, b], [a, b]), []);
  assertEquals(newPlays([a], [c]), [c], "the ring moved past everything seen");
});

Deno.test("loudestPlay picks the loudest record of one key and Entity", () => {
  const plays = [
    play("sfx.feltThump", 7, 1, -20),
    play("sfx.feltThump", 7, 2, -12),
    play("sfx.feltThump", 8, 2, 0),
    play("sfx.woodClack", 7, 3, 3),
  ];
  assertEquals(loudestPlay(plays, "sfx.feltThump", 7), plays[1]);
  assertEquals(loudestPlay(plays, "sfx.plasticClick", 7), null);
});
