import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { PitchCurve, type ResolvedPitch, slideRatio } from "./pitch_curve.ts";

const plain: ResolvedPitch = {
  startHz: 100,
  slideTo: 4,
  slideVia: undefined,
  slide: "exponential",
  vibratoHz: 0,
  vibratoDepth: 0,
  vibratoEndRatio: 1,
};

Deno.test("an exponential slide doubles half-way to a ratio of 4; a linear one is at 2.5", () => {
  assertEquals(slideRatio(plain, 0), 1);
  assertAlmostEquals(slideRatio(plain, 0.5), 2);
  assertAlmostEquals(slideRatio(plain, 1), 4);
  assertAlmostEquals(slideRatio({ ...plain, slide: "linear" }, 0.5), 2.5);
});

Deno.test("a three-point slide passes its middle point half-way", () => {
  const squeak = { ...plain, slideVia: 1400 / 900, slideTo: 1000 / 900 };
  assertAlmostEquals(slideRatio(squeak, 0.5), 1400 / 900);
  assertAlmostEquals(slideRatio(squeak, 1), 1000 / 900);
});

Deno.test("a curve applies the note scale, the slide and a vibrato that slows", () => {
  const curve = new PitchCurve(plain, 2, 1, 1000);
  assertEquals(curve.next(0), 200);
  assertAlmostEquals(curve.next(1), 800);

  const wobbly = { ...plain, slideTo: 1, vibratoHz: 10, vibratoDepth: 0.1, vibratoEndRatio: 0.5 };
  const vibrato = new PitchCurve(wobbly, 1, 1, 1000);
  const hz = Array.from({ length: 1000 }, (_, i) => vibrato.next(i / 1000));
  assert(Math.max(...hz) > 109 && Math.min(...hz) < 91);
  // Rate 10 → 5 Hz: 7.5 cycles on average, so 15 zero crossings around the start pitch (± 1).
  let crossings = 0;
  for (let i = 1; i < hz.length; i++) if ((hz[i - 1] - 100) * (hz[i] - 100) < 0) crossings++;
  assert(Math.abs(crossings - 15) <= 1, `${crossings}`);
});
