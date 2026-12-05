import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { SeededRandom } from "@toyart/core";
import { layerNotes, semitoneRatio } from "./sfx_notes.ts";
import type { SfxLayer } from "./sfx_types.ts";

const base: SfxLayer = {
  wave: "sine",
  envelope: { attackMs: 2, sustainMs: 8, decayMs: 30 },
  pitch: { startHz: 440 },
};

Deno.test("a plain layer plays one note and draws nothing", () => {
  const random = new SeededRandom(1);
  assertEquals(layerNotes(base, random), [{ offsetMs: 0, pitchScale: 1, timeScale: 1 }]);
  assertEquals(random.nextUint32(), new SeededRandom(1).nextUint32());
});

Deno.test("an arpeggio plays one note per step", () => {
  const notes = layerNotes(
    { ...base, arpeggio: { semitones: [0, 7, 12], stepMs: 60 } },
    new SeededRandom(1),
  );
  assertEquals(notes.map((n) => n.offsetMs), [0, 60, 120]);
  assertAlmostEquals(notes[1].pitchScale, semitoneRatio(7));
  assertAlmostEquals(notes[2].pitchScale, 2);
});

Deno.test("a shuffled arpeggio permutes its steps per seed", () => {
  const layer = {
    ...base,
    arpeggio: { semitones: [0, 2, 4, 7, 9, 12], stepMs: 40, shuffle: true },
  };
  const order = (seed: number) =>
    layerNotes(layer, new SeededRandom(seed)).map((n) => n.pitchScale);
  assertEquals(order(3), order(3));
  assertEquals([...order(3)].sort((a, b) => a - b), [0, 2, 4, 7, 9, 12].map(semitoneRatio));
  const orders = new Set([1, 2, 3, 4, 5].map((seed) => order(seed).join()));
  assertNotEquals(orders.size, 1);
});

Deno.test("grains fall inside their span with a count, length and pitch in range", () => {
  const layer = {
    ...base,
    grains: { count: [3, 6] as const, lengthMs: [15, 40] as const, spanMs: 250 },
  };
  const counts = new Set<number>();
  for (let seed = 0; seed < 40; seed++) {
    const notes = layerNotes(layer, new SeededRandom(seed));
    counts.add(notes.length);
    for (const note of notes) {
      const length = note.timeScale * 40;
      assert(length >= 15 && length <= 40);
      assert(note.offsetMs >= 0 && note.offsetMs + 40 <= 250);
      assert(note.pitchScale >= semitoneRatio(-3) && note.pitchScale <= semitoneRatio(3));
    }
  }
  assertEquals([...counts].sort(), [3, 4, 5, 6]);
});
