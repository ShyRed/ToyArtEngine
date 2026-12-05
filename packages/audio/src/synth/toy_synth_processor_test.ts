import { assert, assertEquals } from "@std/assert";
import { renderSfx, sfxLength, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import type { ToySynthPlayMessage } from "./toy_synth_core.ts";

type ProcessorClass = new (options: { processorOptions?: unknown }) => {
  port: { onmessage: ((event: { data: unknown }) => void) | null };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
};

/** Loads the processor module with stubbed AudioWorkletGlobalScope globals. */
async function loadProcessor(): Promise<{ name: string; Processor: ProcessorClass }> {
  const scope = globalThis as Record<string, unknown>;
  let registered: { name: string; Processor: ProcessorClass } | null = null;
  scope.AudioWorkletProcessor = class {
    port = { onmessage: null };
  };
  scope.registerProcessor = (name: string, Processor: ProcessorClass) => {
    registered = { name, Processor };
  };
  scope.sampleRate = 48000;
  scope.currentFrame = 0;
  await import("./toy_synth_processor.ts");
  assert(registered !== null, "registerProcessor was called");
  return registered;
}

const loaded = loadProcessor();

function pull(
  processor: InstanceType<ProcessorClass>,
  length: number,
  channels = 1,
): { samples: Float32Array; second: Float32Array; aliveAtEnd: boolean } {
  const samples = new Float32Array(length);
  const second = new Float32Array(length);
  let alive = true;
  for (let frame = 0; frame < length; frame += 128) {
    (globalThis as Record<string, unknown>).currentFrame = frame;
    const outputs = [Array.from({ length: channels }, () => new Float32Array(128))];
    alive = processor.process([], outputs);
    const count = Math.min(128, length - frame);
    samples.set(outputs[0][0].subarray(0, count), frame);
    if (channels > 1) second.set(outputs[0][1].subarray(0, count), frame);
  }
  return { samples, second, aliveAtEnd: alive };
}

Deno.test("the processor registers as toy-synth", async () => {
  assertEquals((await loaded).name, "toy-synth");
});

Deno.test("render mode streams exactly what renderSfx renders, then silence", async () => {
  const { Processor } = await loaded;
  for (const name of ["boing", "paperRustle", "plasticClick"]) {
    const preset = SHIPPED_SFX_PRESETS[name];
    const variation = name === "boing" ? { pitchScale: 1.3 } : undefined;
    const expected = renderSfx(preset, { seed: 7, sampleRate: 48000, variation });
    assertEquals(expected.length, sfxLength(preset, 48000, variation));
    const processor = new Processor({
      processorOptions: { mode: "render", preset, seed: 7, variation },
    });
    const { samples, second, aliveAtEnd } = pull(processor, expected.length + 256, 2);
    assertEquals(samples.subarray(0, expected.length), expected, name);
    assertEquals(second.subarray(0, expected.length), expected, "extra channels copy the mono");
    assert(samples.subarray(expected.length).every((v) => v === 0));
    assertEquals(aliveAtEnd, false);
  }
});

Deno.test("live mode mixes voices started by port messages at their frame", async () => {
  const { Processor } = await loaded;
  const processor = new Processor({ processorOptions: { mode: "live" } });
  const preset = SHIPPED_SFX_PRESETS.plink;
  const expected = renderSfx(preset, { seed: 3, sampleRate: 48000 });
  const message: ToySynthPlayMessage = {
    type: "play",
    samples: expected.slice(),
    gain: 0.5,
    atFrame: 256,
  };
  processor.port.onmessage!({ data: message });
  const { samples, aliveAtEnd } = pull(processor, 256 + expected.length);
  assert(samples.subarray(0, 256).every((v) => v === 0));
  for (let i = 0; i < expected.length; i += 97) {
    assertEquals(samples[256 + i], Math.fround(expected[i] * 0.5));
  }
  assert(aliveAtEnd, "live nodes stay alive");
});
