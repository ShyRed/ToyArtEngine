import { assertAlmostEquals, assertEquals } from "@std/assert";
import { envelopeAt, envelopeDuration, type EnvelopeTimes } from "./envelope.ts";

const times: EnvelopeTimes = { attack: 0.01, sustain: 0.02, decay: 0.1, sustainLevel: 1 };

Deno.test("the attack is linear and the sustain holds", () => {
  assertEquals(envelopeAt(times, -0.001), 0);
  assertAlmostEquals(envelopeAt(times, 0.005), 0.5);
  assertEquals(envelopeAt(times, 0.02), 1);
  assertEquals(envelopeDuration(times), 0.13);
});

Deno.test("the decay is exponential to -60 dB and reaches exactly 0 at its end", () => {
  const start = 0.03;
  // Half-way through the decay: 10^(-1.5) before the small offset that ends it at 0.
  assertAlmostEquals(envelopeAt(times, start + 0.05), (10 ** -1.5 - 0.001) / 0.999, 1e-12);
  assertEquals(envelopeAt(times, start + 0.1), 0);
  assertEquals(envelopeAt(times, 1), 0);
});

Deno.test("a sustain level below 1 settles from the peak without a jump", () => {
  const soft = { ...times, sustainLevel: 0.5 };
  assertAlmostEquals(envelopeAt(soft, 0.01), 1);
  assertAlmostEquals(envelopeAt(soft, 0.0125), 0.75);
  assertEquals(envelopeAt(soft, 0.02), 0.5);
  // The decay starts from the sustain level.
  assertAlmostEquals(envelopeAt(soft, 0.03), 0.5);
});

Deno.test("no attack starts at full level; no sustain decays from 1", () => {
  const hit = { attack: 0, sustain: 0, decay: 0.05, sustainLevel: 0.2 };
  assertEquals(envelopeAt(hit, 0), 1);
});
