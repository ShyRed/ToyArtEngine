import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Oscillator, polyBlep, SinePhase } from "./oscillators.ts";

const RATE = 48000;

function run(oscillator: Oscillator, hz: number, count: number): number[] {
  return Array.from({ length: count }, () => oscillator.next(hz));
}

Deno.test("polyBlep is zero away from the edge and smooths the jump next to it", () => {
  assertEquals(polyBlep(0.5, 0.01), 0);
  assertAlmostEquals(polyBlep(0, 0.01), -1);
  assertAlmostEquals(polyBlep(0.999999, 0.01), 1, 1e-3);
});

Deno.test("sine and triangle start at 0 rising and peak at a quarter period", () => {
  for (const shape of ["sine", "triangle"] as const) {
    const samples = run(new Oscillator(shape, RATE), 1000, 13);
    assertEquals(samples[0], 0, shape);
    assertAlmostEquals(samples[12], 1, 1e-9, shape); // 48 samples per period
    assert(samples[1] > 0, shape);
  }
});

Deno.test("the square's mean follows its duty and the saw stays near -1..1", () => {
  const period = 48; // 1000 Hz at 48 kHz
  const square = run(new Oscillator("square", RATE, 0.3), 1000, period * 10);
  const mean = square.reduce((a, b) => a + b, 0) / square.length;
  assertAlmostEquals(mean, 2 * 0.3 - 1, 0.02);
  const saw = run(new Oscillator("saw", RATE), 1000, period * 10);
  assert(saw.every((s) => Math.abs(s) <= 1.05));
  assertAlmostEquals(saw.reduce((a, b) => a + b, 0) / saw.length, 0, 0.03);
});

Deno.test("an oscillator is deterministic", () => {
  assertEquals(
    run(new Oscillator("saw", RATE), 333, 100),
    run(new Oscillator("saw", RATE), 333, 100),
  );
});

Deno.test("SinePhase advances by its step and wraps", () => {
  const phase = new SinePhase();
  assertEquals(phase.next(0.75), 0);
  assertAlmostEquals(phase.next(0.75), -1);
  assertAlmostEquals(phase.phase, 0.5);
});
