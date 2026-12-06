import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { SeededRandom } from "../../../core/src/random/seeded_random.ts";
import { swingBeat } from "./humanize.ts";
import { intervalClass, IntervalShares } from "./interval_shares.ts";
import {
  drawBarRhythm,
  isStrong,
  isStrongInPhrase,
  isSyncopated,
  mutateBarRhythm,
} from "./rhythm.ts";

Deno.test("bar rhythms fill the bar with quarters and 8ths", () => {
  const random = new SeededRandom(3);
  for (let i = 0; i < 200; i++) {
    const bar = drawBarRhythm(random, 4, 0.5, 0.4);
    let end = 0;
    for (const note of bar) {
      assert(note.length === 0.5 || note.length === 1);
      assert(note.beat >= end - 1e-9, "notes do not overlap");
      end = note.beat + note.length;
    }
    assert(end <= 4 + 1e-9);
  }
});

Deno.test("syncopation puts a note on the and of 2 or 4 and none on the beat", () => {
  const always = new SeededRandom(9);
  for (let i = 0; i < 50; i++) {
    const bar = drawBarRhythm(always, 4, 0.5, 1);
    assert(isSyncopated(bar, 4), JSON.stringify(bar));
  }
  const never = new SeededRandom(9);
  for (let i = 0; i < 50; i++) assert(!isSyncopated(drawBarRhythm(never, 4, 0.5, 0), 4));
  // In 3/4 only the and of 2 exists.
  assertEquals(drawBarRhythm(new SeededRandom(1), 3, 0, 1), [
    { beat: 0, length: 1 },
    { beat: 1.5, length: 1 },
    { beat: 2.5, length: 0.5 },
  ]);
});

Deno.test("strong positions are beats 1 and 3 and held syncopations", () => {
  assert(isStrong({ beat: 0, length: 0.5 }));
  assert(isStrong({ beat: 2, length: 1 }));
  assert(isStrong({ beat: 1.5, length: 1 }));
  assert(!isStrong({ beat: 1.5, length: 0.5 }));
  assert(!isStrong({ beat: 1, length: 1 }));
  assert(isStrongInPhrase(6, 1, 4));
});

Deno.test("a mutated bar differs, a rest bar stays a rest", () => {
  const quarters = [{ beat: 0, length: 1 }, { beat: 1, length: 1 }];
  assertEquals(mutateBarRhythm(quarters), [
    { beat: 0, length: 0.5 },
    { beat: 0.5, length: 0.5 },
    { beat: 1, length: 1 },
  ]);
  const eighths = [{ beat: 0, length: 0.5 }, { beat: 0.5, length: 0.5 }];
  assertNotEquals(mutateBarRhythm(eighths), eighths);
  assertEquals(mutateBarRhythm([]), []);
});

Deno.test("swing moves off-beat 8ths to the swing share and keeps beats", () => {
  assertEquals(swingBeat(2, 0.58), 2);
  assertEquals(swingBeat(2.5, 0.58), 2.58);
  assertEquals(swingBeat(1.5, 0.5), 1.5);
  assert(Math.abs(swingBeat(3.25, 0.6) - 3.3) < 1e-12);
});

Deno.test("interval classes and steered shares", () => {
  assertEquals([0, 2, -2, 3, 4, -5, 7, 12].map(intervalClass), [0, 0, 0, 1, 1, 2, 2, 2]);
  const shares = new IntervalShares({
    stepwise: 0.7,
    thirds: 0.25,
    leaps: 0.05,
    rangeSemitones: 17,
    low: 60,
    high: 84,
    syncopation: 0,
  });
  for (let i = 0; i < 10; i++) shares.record(1);
  // Ten steps in a row: thirds are furthest below their share and must come next.
  assertEquals(shares.next(new SeededRandom(1)), 1);
});
