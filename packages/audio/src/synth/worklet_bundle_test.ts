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

/** Size budget of the generated worklet bundle (minified, without core's ECS or the presets). */
const WORKLET_BUNDLE_BUDGET_BYTES = 40_000;

Deno.test("the worklet bundle stays small: no core barrel, no presets, no import.meta.env", async () => {
  const url = new URL("../../worklet/toy-synth-processor.js", import.meta.url);
  const bytes = await Deno.readFile(url);
  const text = new TextDecoder().decode(bytes);
  assert(!text.includes("import.meta.env"), "core's build_env.ts is not bundled");
  assert(!text.includes("SHIPPED_SFX_PRESETS"), "the shipped presets are not bundled");
  assert(!text.includes("woodClack"), "no shipped preset data");
  assert(!text.includes("defineComponent"), "no core ECS");
  assert(
    bytes.length <= WORKLET_BUNDLE_BUDGET_BYTES,
    `${bytes.length} B > ${WORKLET_BUNDLE_BUDGET_BYTES} B`,
  );
});
