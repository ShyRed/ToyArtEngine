import { assert, assertEquals } from "@std/assert";
import { renderSfx, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";

type ProcessorClass = new (options: { processorOptions?: unknown }) => {
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
};

Deno.test("the generated worklet bundle registers toy-synth and renders like renderSfx", async () => {
  const scope = globalThis as Record<string, unknown>;
  let registered: { name: string; Processor: ProcessorClass } | null = null;
  scope.AudioWorkletProcessor = class {
    port = { onmessage: null };
  };
  scope.registerProcessor = (name: string, Processor: ProcessorClass) => {
    registered = { name, Processor };
  };
  scope.sampleRate = 44100;
  scope.currentFrame = 0;
  await import("../../worklet/toy-synth-processor.js");
  assert(registered !== null, "the bundle registers its processor when loaded");
  const { name, Processor } = registered as { name: string; Processor: ProcessorClass };
  assertEquals(name, "toy-synth");
  const preset = SHIPPED_SFX_PRESETS.squeak;
  const expected = renderSfx(preset, { seed: 21, sampleRate: 44100 });
  const processor = new Processor({ processorOptions: { mode: "render", preset, seed: 21 } });
  const out = new Float32Array(expected.length);
  for (let frame = 0; frame < out.length; frame += 128) {
    const block = [[new Float32Array(128)]];
    processor.process([], block);
    out.set(block[0][0].subarray(0, Math.min(128, out.length - frame)), frame);
  }
  assertEquals(out, expected);
});
