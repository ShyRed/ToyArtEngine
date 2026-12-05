import { assert, assertEquals } from "@std/assert";
import { SeededRandom } from "@toyart/core";
import { PinkNoise, whiteNoise } from "./noise.ts";

function white(seed: number, count: number): number[] {
  const random = new SeededRandom(seed);
  return Array.from({ length: count }, () => whiteNoise(random));
}

function pink(seed: number, count: number): number[] {
  const noise = new PinkNoise(new SeededRandom(seed));
  return Array.from({ length: count }, () => noise.next());
}

/** Mean squared first difference over mean square: high for bright noise. */
function brightness(samples: number[]): number {
  let diff = 0;
  let power = 0;
  for (let i = 1; i < samples.length; i++) {
    diff += (samples[i] - samples[i - 1]) ** 2;
    power += samples[i] ** 2;
  }
  return diff / power;
}

Deno.test("white noise is core's PRNG mapped to -1..1", () => {
  const samples = white(7, 4096);
  assert(samples.every((s) => s >= -1 && s < 1));
  assertEquals(samples, white(7, 4096));
  assert(samples.some((s, i) => s !== white(8, 4096)[i]));
});

Deno.test("pink noise is deterministic, bounded and darker than white noise", () => {
  const samples = pink(7, 8192);
  assertEquals(samples, pink(7, 8192));
  assert(samples.every((s) => Math.abs(s) < 1.5));
  assert(brightness(samples) < brightness(white(7, 8192)) / 4);
});
