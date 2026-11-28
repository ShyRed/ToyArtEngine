/**
 * The analytic particle vertex stage on a real GPU (REN-15, §9.3): the pixels a particle covers sit
 * where the CPU closed form (`particle_motion.ts`) puts it, for ballistic, dragged and orbiting
 * particles, and a dead slot draws nothing. Runs the WebGPU backend in Deno through wgpu; ignored
 * without an adapter (§16.2 GPU test rule).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { particleDisplacement } from "../../particles/particle_motion.ts";
import { createSpawnRecord, type ParticleSpawnRecord } from "../../particles/particle_spawn.ts";
import type { MaterialKeyParts } from "../../materials/material_key.ts";
import type { ToyMaterialsApi } from "../seams.ts";
import type { Material, ThreeModule } from "../three_types.ts";
import { ParticleMeshes } from "./particle_meshes.ts";
import { createParticleVertexStage } from "./particle_vertex.ts";

const adapter = await navigator.gpu?.requestAdapter().catch(() => null) ?? null;

const SIZE = 128;
/** The orthographic view spans [-HALF, HALF] m on both axes. */
const HALF = 2;

// deno-lint-ignore no-explicit-any
type Any = any;

interface Rig {
  readonly three: Any;
  readonly renderer: Any;
  readonly scene: Any;
  readonly camera: Any;
  readonly target: Any;
  readonly tickTime: Any;
  readonly meshes: ParticleMeshes;
}

async function createRig(): Promise<Rig> {
  const g = globalThis as Any;
  g.requestAnimationFrame ??= (callback: (t: number) => void) =>
    setTimeout(() => callback(performance.now()), 16);
  g.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
  const three: Any = await import("three/webgpu");
  const canvas = {
    width: SIZE,
    height: SIZE,
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext() {
      throw new Error("no canvas context in Deno");
    },
  };
  const renderer = new three.WebGPURenderer({ canvas, antialias: false });
  await renderer.init();
  const target = new three.RenderTarget(SIZE, SIZE);
  renderer.setRenderTarget(target);
  renderer.setClearColor(new three.Color(0, 0, 0), 1);
  const scene = new three.Scene();
  const camera = new three.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  const tickTime = three.TSL.uniform(0);
  const stage = createParticleVertexStage(three as ThreeModule);
  const material = new three.MeshBasicNodeMaterial();
  material.positionNode = stage({ tickTime }).positionNode;
  material.colorNode = three.TSL.vec3(1, 1, 1);
  const materials: ToyMaterialsApi = {
    acquire: (_parts: MaterialKeyParts): Material => material,
    release() {},
    applyStyle() {},
    setMaterialClass() {},
    size: 1,
  };
  const meshes = new ParticleMeshes(three as ThreeModule, scene, materials, 8);
  return { three, renderer, scene, camera, target, tickTime, meshes };
}

/** Renders one Frame at `time` and returns the centroid (world x, y) of the lit pixels, or null. */
async function centroidAt(rig: Rig, time: number): Promise<{ x: number; y: number } | null> {
  rig.tickTime.value = time;
  rig.meshes.upload({ x: 0, y: 0, z: 0 });
  rig.renderer.render(rig.scene, rig.camera);
  const pixels: Uint8Array = await rig.renderer.readRenderTargetPixelsAsync(
    rig.target,
    0,
    0,
    SIZE,
    SIZE,
  );
  let sumX = 0;
  let sumY = 0;
  let lit = 0;
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      if (pixels[(row * SIZE + column) * 4] < 128) continue;
      sumX += column + 0.5;
      sumY += row + 0.5;
      lit++;
    }
  }
  if (lit === 0) return null;
  // WebGPU reads back with row 0 at the top of the image.
  return {
    x: -HALF + (sumX / lit / SIZE) * 2 * HALF,
    y: HALF - (sumY / lit / SIZE) * 2 * HALF,
  };
}

function record(fields: Partial<ParticleSpawnRecord>): ParticleSpawnRecord {
  return { ...createSpawnRecord(), life: 2, sizeStart: 0.25, sizeEnd: 0.25, ...fields };
}

const PIXEL = (2 * HALF) / SIZE;
const WHITE = new Float32Array([1, 1, 1]);

Deno.test({
  name:
    "GPU: particles move along the CPU closed form (ballistic, drag, orbit); dead slots draw nothing",
  ignore: adapter === null,
  async fn() {
    const rig = await createRig();
    try {
      const ring = rig.meshes.meshFor("sphere", "toon").ring;
      const cases: {
        readonly name: string;
        readonly spawn: ParticleSpawnRecord;
        readonly age: number;
        readonly expected: () => { x: number; y: number };
      }[] = [
        {
          name: "ballistic",
          spawn: record({ x: -1, y: -1, vx: 2, vy: 3, accelY: -6, birth: 1 }),
          age: 0.5,
          expected: () => ({
            x: -1 + particleDisplacement(2, 0, 0, 0.5),
            y: -1 + particleDisplacement(3, -6, 0, 0.5),
          }),
        },
        {
          name: "drag",
          spawn: record({ x: -1.5, y: 0, vx: 4, vy: 1, accelY: 0.5, drag: 1.5, birth: 1 }),
          age: 0.7,
          expected: () => ({
            x: -1.5 + particleDisplacement(4, 0, 1.5, 0.7),
            y: particleDisplacement(1, 0.5, 1.5, 0.7),
          }),
        },
      ];
      for (const { name, spawn, age, expected } of cases) {
        ring.now = 0;
        // One live particle per case: overwrite the whole small ring with it plus dead copies.
        for (let slot = 0; slot < ring.capacity; slot++) {
          ring.write(slot === 0 ? spawn : record({ birth: -100 }), WHITE);
        }
        const seen = await centroidAt(rig, spawn.birth + age);
        assert(seen !== null, `${name}: drawn`);
        const want = expected();
        assertAlmostEquals(seen.x, want.x, 1.5 * PIXEL, `${name} x`);
        assertAlmostEquals(seen.y, want.y, 1.5 * PIXEL, `${name} y`);
      }
      // Orbit: viewed from the front the circle is horizontal (x = cos, z = sin): x = r·cos(ωτ + 2π·seed).
      for (let slot = 0; slot < ring.capacity; slot++) {
        ring.write(
          slot === 0
            ? record({ x: 0, y: 1, orbitRadius: 0.8, orbitOmega: 2 * Math.PI, seed: 0, birth: 1 })
            : record({ birth: -100 }),
          WHITE,
        );
      }
      const orbit = await centroidAt(rig, 1 + 0.5); // half a revolution: x = -0.8
      assert(orbit !== null);
      assertAlmostEquals(orbit.x, -0.8, 1.5 * PIXEL, "orbit x");
      assertAlmostEquals(orbit.y, 1, 1.5 * PIXEL, "orbit y");
      // After its life (and before its birth) the particle collapses: no pixel is lit.
      assertEquals(await centroidAt(rig, 1 + 2.01), null, "dead after life");
      assertEquals(await centroidAt(rig, 0.5), null, "not born yet");
    } finally {
      rig.meshes.dispose();
      await rig.renderer.dispose();
    }
  },
});
