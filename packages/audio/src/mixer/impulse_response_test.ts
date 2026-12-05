import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotEquals,
  assertObjectMatch,
} from "@std/assert";
import {
  impulseResponse,
  impulseResponseLength,
  REVERB_PRESETS,
  reverbDefaultWet,
  reverbParams,
} from "./impulse_response.ts";

const feel = { reverb: { decayS: 1.4, wet: 0.14 } };

Deno.test("impulseResponse is deterministic per sample rate, params and seed", () => {
  const a = impulseResponse(48000, REVERB_PRESETS.room, 7);
  const b = impulseResponse(48000, REVERB_PRESETS.room, 7);
  assertEquals(a.left, b.left);
  assertEquals(a.right, b.right);
  const other = impulseResponse(48000, REVERB_PRESETS.room, 8);
  assertNotEquals(a.left, other.left);
  assertNotEquals(a.left, a.right, "the channels are independent noise");
});

Deno.test("impulseResponse has the pre-delay, the decay length and peak 1", () => {
  const params = REVERB_PRESETS.cave;
  const ir = impulseResponse(48000, params);
  assertEquals(ir.left.length, impulseResponseLength(48000, params));
  assertEquals(ir.left.length, Math.round((0.03 + 2.6) * 48000));
  const preDelay = Math.round(0.03 * 48000);
  for (let i = 0; i < preDelay; i++) assertEquals(ir.left[i], 0);
  let peak = 0;
  for (let i = 0; i < ir.left.length; i++) {
    peak = Math.max(peak, Math.abs(ir.left[i]), Math.abs(ir.right[i]));
  }
  assertAlmostEquals(peak, 1, 1e-6);
});

Deno.test("impulseResponse decays by about 60 dB over decayS", () => {
  const ir = impulseResponse(48000, REVERB_PRESETS.toyBox);
  const rms = (from: number, to: number) => {
    let sum = 0;
    for (let i = from; i < to; i++) sum += ir.left[i] * ir.left[i];
    return Math.sqrt(sum / (to - from));
  };
  const start = Math.round(0.01 * 48000);
  const head = rms(start, start + 2400);
  const tail = rms(ir.left.length - 2400, ir.left.length);
  const dropDb = 20 * Math.log10(head / tail);
  assert(dropDb > 45 && dropDb < 70, `drop ${dropDb} dB`);
});

Deno.test("reverbParams and reverbDefaultWet follow the §5.6 table and the Audio Feel", () => {
  assertObjectMatch(reverbParams("room", feel), { decayS: 1.2, preDelayMs: 15, dampingHz: 5000 });
  assertEquals(reverbParams("feel", feel), { decayS: 1.4, preDelayMs: 10, dampingHz: 6000 });
  assertEquals(reverbDefaultWet("cave", feel), 0.3);
  assertEquals(reverbDefaultWet("toyBox", feel), 0.12);
  assertEquals(reverbDefaultWet("feel", feel), 0.14);
});
