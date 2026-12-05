import { assert, assertEquals } from "@std/assert";
import { renderSfx, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import { SYNTH_LIVE_VOICES, ToySynthCore } from "./toy_synth_core.ts";

const preset = SHIPPED_SFX_PRESETS.pop;

Deno.test("render mode keeps the renderSfx samples and ends after them", () => {
  const core = new ToySynthCore({ mode: "render", preset, seed: 11 }, 24000);
  const expected = renderSfx(preset, { seed: 11, sampleRate: 24000 });
  const out = new Float32Array(expected.length + 128);
  const block = new Float32Array(128);
  let alive = true;
  for (let frame = 0; alive; frame += 128) {
    alive = core.process(block, frame);
    out.set(block.subarray(0, Math.min(128, out.length - frame)), frame);
  }
  assertEquals(out.subarray(0, expected.length), expected);
  assertEquals(core.receive({ type: "play" }), undefined, "messages are ignored in render mode");
});

Deno.test("live mode holds at most 16 voices and replaces the oldest", () => {
  const core = new ToySynthCore({ mode: "live" }, 48000);
  for (let i = 0; i < SYNTH_LIVE_VOICES + 3; i++) {
    const samples = renderSfx(preset, { seed: i, sampleRate: 48000 });
    core.receive({ type: "play", samples, gain: 1, atFrame: 0 });
  }
  assertEquals(core.activeVoices, SYNTH_LIVE_VOICES);
  core.receive({ type: "stop" });
  core.receive(null);
  assertEquals(core.activeVoices, SYNTH_LIVE_VOICES, "unknown messages are ignored");
  const block = new Float32Array(128);
  for (let frame = 0; frame < 48000; frame += 128) core.process(block, frame);
  assertEquals(core.activeVoices, 0, "voices end with their samples");
  assert(block.every((v) => v === 0));
});

Deno.test("live mode only mixes posted samples and never renders a preset", () => {
  const core = new ToySynthCore({ mode: "live" }, 48000);
  // The old message shape (a preset to render on the audio thread) is ignored.
  core.receive({ type: "play", preset, seed: 1, gain: 1, atFrame: 0 });
  assertEquals(core.activeVoices, 0, "no DSP work on the render thread");
  const samples = new Float32Array([0.25, -0.5, 0.75]);
  core.receive({ type: "play", samples, gain: 2, atFrame: 1 });
  assertEquals(core.activeVoices, 1);
  const block = new Float32Array(4);
  core.process(block, 0);
  assertEquals(Array.from(block), [0, 0.5, -1, 1.5]);
  assertEquals(core.activeVoices, 0);
});
