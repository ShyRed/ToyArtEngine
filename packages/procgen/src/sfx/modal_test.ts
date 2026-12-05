import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { ModalVoice } from "./modal.ts";

const RATE = 48000;
const envelope = { attack: 0, sustain: 0, decay: 0.1, sustainLevel: 1 };

function render(voice: ModalVoice, hz: number, seconds: number): number[] {
  return Array.from({ length: Math.round(seconds * RATE) }, (_, i) => voice.next(hz, i / RATE));
}

Deno.test("one mode is a decaying sine", () => {
  const samples = render(new ModalVoice([1], envelope, RATE), 1200, 0.1);
  assertEquals(samples[0], 0);
  assertAlmostEquals(samples[10], Math.sin(2 * Math.PI * 1200 * 10 / RATE), 0.02);
  assert(Math.abs(samples[samples.length - 1]) < 0.002);
});

Deno.test("higher modes decay faster (decay / ratio)", () => {
  // Mode 2 at ratio 4 is silent after a quarter of the decay; only mode 1 remains.
  const two = render(new ModalVoice([1, 4], envelope, RATE), 500, 0.05);
  const one = render(new ModalVoice([1], envelope, RATE), 500, 0.05);
  const late = Math.round(0.03 * RATE);
  assertAlmostEquals(two[late], one[late], 1e-12);
  assert(Math.abs(two[100] - one[100]) > 1e-3);
});

Deno.test("modes above the usable band are silent", () => {
  const high = render(new ModalVoice([1, 6], envelope, 8000), 1000, 0.01);
  const low = render(new ModalVoice([1], envelope, 8000), 1000, 0.01);
  assertEquals(high, low);
});
