import { assert, assertAlmostEquals } from "@std/assert";
import { StateVariableFilter, type SvfType, sweepHz } from "./filters.ts";

const RATE = 48000;

/** Steady-state amplitude of a sine at `hz` through a filter. */
function gainAt(type: SvfType, cutoff: number, hz: number, q = 0.707): number {
  const filter = new StateVariableFilter(type, cutoff, q, RATE);
  let peak = 0;
  for (let i = 0; i < RATE / 2; i++) {
    const out = filter.process(Math.sin(2 * Math.PI * hz * i / RATE));
    if (i > RATE / 4) peak = Math.max(peak, Math.abs(out));
  }
  return peak;
}

Deno.test("the low-pass passes lows and cuts highs", () => {
  assertAlmostEquals(gainAt("lowpass", 1000, 50), 1, 0.01);
  assert(gainAt("lowpass", 1000, 8000) < 0.03);
  assertAlmostEquals(gainAt("lowpass", 1000, 1000), 0.707, 0.01);
});

Deno.test("the high-pass cuts lows and passes highs", () => {
  assert(gainAt("highpass", 1000, 50) < 0.01);
  assertAlmostEquals(gainAt("highpass", 1000, 10000), 1, 0.02);
});

Deno.test("the band-pass has unity gain at its centre", () => {
  assertAlmostEquals(gainAt("bandpass", 2000, 2000, 4), 1, 0.01);
  assert(gainAt("bandpass", 2000, 200, 4) < 0.05);
});

Deno.test("cutoffs are clamped below Nyquist so the filter stays stable", () => {
  const filter = new StateVariableFilter("lowpass", 40000, 0.707, 8000);
  let out = 0;
  for (let i = 0; i < 1000; i++) out = filter.process(1);
  assertAlmostEquals(out, 1, 1e-6);
});

Deno.test("sweeps are exponential in Hz", () => {
  assertAlmostEquals(sweepHz(600, 2400, 0), 600);
  assertAlmostEquals(sweepHz(600, 2400, 0.5), 1200);
  assertAlmostEquals(sweepHz(600, 2400, 1), 2400);
});
