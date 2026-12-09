/**
 * Test helper (not exported by `mod.ts`): a headless Simulation with style and an inline procgen
 * Plugin (`generationWorkers: 0`), the real three.js module (objects only, no GPU), a recording
 * generated-material source and a fake clock, for the generated-content tests.
 *
 * @module
 */

import { createSimulation, type Simulation } from "@toyart/core";
import { createProcgenPlugin } from "@toyart/procgen";
import { installGenerators } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { type QualityLevel, qualitySettings } from "../../quality.ts";
import { ColorResolver } from "../color_resolver.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { three } from "../particles/renderable_test_kit.ts";
import type { Material, Scene } from "../three_types.ts";
import { GeneratedContent } from "./generated_content.ts";

/** A material source that records acquires (`family:instanced`) and counts live materials. */
export interface RecordingGeneratedMaterials extends GeneratedMaterialSource {
  readonly acquired: string[];
  readonly live: number;
}

/** Creates a {@link RecordingGeneratedMaterials}. */
export function recordingGeneratedMaterials(): RecordingGeneratedMaterials {
  const acquired: string[] = [];
  let live = 0;
  return {
    acquired,
    get live() {
      return live;
    },
    acquire(family, instanced) {
      acquired.push(`${family}:${instanced ? "instanced" : "static"}`);
      live++;
      return { name: `${family}:${instanced}`, dispose() {} } as unknown as Material;
    },
    release() {
      live--;
    },
  };
}

/** A generated-content test bench. */
export interface GeneratedBench {
  readonly sim: Simulation;
  readonly scene: Scene;
  readonly materials: RecordingGeneratedMaterials;
  readonly content: GeneratedContent;
  readonly clock: { time: number };
  readonly cull: number[];
  /** Syncs Frames (advancing the clock 50 ms each) until nothing is pending, up to `frames`. */
  settle(frames?: number): Promise<number>;
}

/** Creates a bench at a Quality Preset (default high). */
export function generatedBench(level: QualityLevel = "high"): GeneratedBench {
  const sim = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createProcgenPlugin({ generationWorkers: 0 }),
    ],
  });
  installGenerators(sim.world);
  const scene = new three.Scene();
  const materials = recordingGeneratedMaterials();
  const clock = { time: 0 };
  const cull: number[] = [];
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const paletteFrame = { style, framePalette, revision: 0 }; // one view, as the backend's
  const content = new GeneratedContent({
    three,
    world: sim.world,
    scene,
    materials,
    colors: new ColorResolver(),
    palette: () => paletteFrame,
    quality: qualitySettings(level),
    setCullDistance: (distance) => cull.push(distance),
    now: () => clock.time,
  });
  const origin = { x: 0, y: 0, z: 0 };
  return {
    sim,
    scene,
    materials,
    content,
    clock,
    cull,
    async settle(frames = 400) {
      for (let frame = 0; frame < frames; frame++) {
        content.sync(origin);
        clock.time += 50;
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (frame > 2 && content.pending === 0 && !content.drawables.busy) return frame;
      }
      throw new Error("generated content did not settle");
    },
  };
}
