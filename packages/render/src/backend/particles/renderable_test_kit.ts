/**
 * Test helper (not exported by `mod.ts`): a headless Simulation with the style, render (Components
 * and events only) and procgen Plugins, the real three.js module (objects only, no renderer) and a
 * recording stand-in for the toy material cache, for the cutout, particle and tuft tests.
 *
 * @module
 */

import { createSimulation, definePlugin, type Plugin, type Simulation } from "@toyart/core";
import { createProcgenPlugin } from "@toyart/procgen";
import { installGenerators } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { materialKey, type MaterialKeyParts } from "../../materials/material_key.ts";
import {
  Camera,
  FeltTufts,
  Light,
  Mesh,
  Model,
  PaperCutout,
  ParallaxLayer,
  ParticleEmitter,
  Readability,
} from "../../components.ts";
import { ParticleBurst } from "../../particles/particle_burst.ts";
import type { ToyMaterialsApi } from "../seams.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import type { Material, Scene, ThreeModule } from "../three_types.ts";

/** The real `three/webgpu` module (geometry, objects and TSL work without a GPU). */
export const three = (await import("three/webgpu")) as unknown as ThreeModule;

/**
 * A headless Simulation with style, render Components/events, procgen (its generation code
 * installed) and extra Plugins.
 */
export function renderableSimulation(
  plugins: readonly Plugin[] = [],
  style: "diorama" | "storybook" = "diorama",
  validate = true,
): Simulation {
  const simulation = createSimulation({
    validate,
    plugins: [
      createStylePlugin({ style }),
      renderDataPlugin(),
      createProcgenPlugin(),
      ...plugins,
    ],
  });
  installGenerators(simulation.world);
  return simulation;
}

/** A material stand-in: its name is the material key. */
export interface FakeMaterial extends Material {
  readonly parts: MaterialKeyParts;
}

/** A `ToyMaterialsApi` that records acquires and releases. */
export interface RecordingMaterials extends ToyMaterialsApi {
  readonly acquired: MaterialKeyParts[];
  /** acquire minus release. */
  readonly live: number;
}

/** Creates a {@link RecordingMaterials}. */
export function recordingMaterials(): RecordingMaterials {
  const acquired: MaterialKeyParts[] = [];
  let live = 0;
  return {
    acquired,
    get live() {
      return live;
    },
    get size() {
      return live;
    },
    acquire(parts: MaterialKeyParts): Material {
      acquired.push(parts);
      live++;
      return { name: materialKey(parts), parts, dispose() {} } as unknown as FakeMaterial;
    },
    release() {
      live--;
    },
    applyStyle() {},
    setMaterialClass() {},
  };
}

/** A fresh scene. */
export function scene(): Scene {
  return new three.Scene();
}

/**
 * A SyncFrame for the World's current time (alpha 1 unless given). The cutouts, particles and tufts
 * read only `alpha`, `tick` and `origin`; the rest is filled with neutral values.
 */
export function syncFrame(sim: Simulation, alpha = 1, origin = { x: 0, y: 0, z: 0 }): SyncFrame {
  const frame = {
    style: sim.world.resource("style"),
    alpha,
    tick: sim.time.tick,
    origin,
    aim: { x: 0, y: 0, z: 0 },
    cameraYawDeg: 0,
    visibleHalfExtent: 10,
  };
  return frame as unknown as SyncFrame;
}

/** The render Plugin's Components and events (what headless mode registers), without the backend. */
function renderDataPlugin(): Plugin {
  return definePlugin({
    name: "render",
    doc: "Render Components and events for tests.",
    components: [
      Mesh,
      Camera,
      Light,
      Readability,
      PaperCutout,
      ParallaxLayer,
      ParticleEmitter,
      FeltTufts,
      Model,
    ],
    events: [ParticleBurst],
  });
}
