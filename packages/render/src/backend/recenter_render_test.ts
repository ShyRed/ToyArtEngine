/**
 * Render origin shift (M13 §6.3, REN-07): in the first Frame that sees a new Floating Origin every
 * render object keeps its World Position, so its render-space position moves by exactly
 * (old origin − new origin) (float32 tolerance 1e-3 m): meshes and lights (`placeObject`),
 * world-space particles (records shifted in place, so float32 keeps millimetres at 1,000 km), blob
 * shadows and debug lines.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, definePlugin, defineSystem, type Vec3, type World } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { emitParticles } from "../particles/particle_burst.ts";
import { PARTICLE_PRESETS } from "../particles/particle_presets.ts";
import { qualitySettings } from "../quality.ts";
import { ColorResolver } from "./color_resolver.ts";
import { DebugDrawLayer } from "./debug_draw_three.ts";
import { ParticleSystem } from "./particles/particle_system.ts";
import {
  recordingMaterials,
  renderableSimulation,
  scene,
  syncFrame,
  three,
} from "./particles/renderable_test_kit.ts";
import { placeObject } from "./render_sync.ts";
import { standIn, standInThree } from "./three_stand_in.ts";
import type { Object3D } from "./three_types.ts";

const TOLERANCE = 1e-3;
/** 1,000 km from the World origin, the tile before and the tile of a Recenter. */
const FAR = 1_000_000;
const BEFORE: Vec3 = { x: 998_400, y: 0, z: 0 };
const AFTER: Vec3 = { x: 999_424, y: 0, z: 0 };
const DELTA = { x: BEFORE.x - AFTER.x, y: 0, z: 0 };

function assertShifted(before: Vec3, after: Vec3, what: string): void {
  assertAlmostEquals(after.x - before.x, DELTA.x, TOLERANCE, `${what}: x`);
  assertAlmostEquals(after.y - before.y, DELTA.y, TOLERANCE, `${what}: y`);
  assertAlmostEquals(after.z - before.z, DELTA.z, TOLERANCE, `${what}: z`);
}

Deno.test("meshes and lights: placeObject moves the render position by old − new", () => {
  const object = { position: { x: 0, y: 0, z: 0 } } as unknown as Object3D;
  const world = { x: FAR + 0.125, y: 2.5, z: -7.75 };
  placeObject(object, world, BEFORE);
  const before = { ...object.position };
  assertAlmostEquals(before.x, FAR + 0.125 - BEFORE.x, TOLERANCE, "render space is small");
  placeObject(object, world, AFTER);
  assertShifted(before, { ...object.position }, "mesh");
});

Deno.test("particles: live records shift with the origin and keep their World Position", () => {
  const burst = definePlugin({
    name: "farBurst",
    doc: "One burst 1,000 km out.",
    systems: {
      emit: defineSystem({
        phase: "tick",
        doc: "Emits one burst at Tick 1.",
        run(world: World, { time }) {
          if (time.tick === 1) {
            emitParticles(world, "confetti", { x: FAR + 0.375, y: 1, z: 2 }, { count: 4 });
          }
        },
      }),
    },
  });
  const sim = renderableSimulation([burst]);
  const particles = new ParticleSystem(
    three,
    sim.world,
    scene(),
    recordingMaterials(),
    qualitySettings("high"),
  );
  const preset = PARTICLE_PRESETS.confetti;
  const mesh = particles.meshes.meshFor(preset.shape, preset.material);
  sim.step(2);
  particles.update(sim.world, syncFrame(sim, 1, BEFORE));
  const start = (slot: number): Vec3 => ({
    x: mesh.ring.read(slot, "start", 0) + mesh.mesh.position.x,
    y: mesh.ring.read(slot, "start", 1) + mesh.mesh.position.y,
    z: mesh.ring.read(slot, "start", 2) + mesh.mesh.position.z,
  });
  assertEquals(mesh.ring.count, 4);
  const before = [0, 1, 2, 3].map(start);
  assertAlmostEquals(before[0].x + BEFORE.x, FAR + 0.375, 0.01, "the World Position");
  particles.update(sim.world, syncFrame(sim, 1, AFTER));
  const after = [0, 1, 2, 3].map(start);
  for (let i = 0; i < 4; i++) assertShifted(before[i], after[i], `particle ${i}`);
  assertEquals(mesh.ring.dirtyCount, 0, "the shifted records were uploaded");
  particles.dispose();
  sim.dispose();
});

Deno.test("debug lines are written relative to the new origin", () => {
  const { three: standInModule, members } = standInThree();
  const arrays: Float32Array[] = [];
  members.Float32BufferAttribute = function (array: Float32Array) {
    arrays.push(array);
    const attribute = {
      array,
      setUsage: () => attribute,
      clearUpdateRanges: () => {},
      addUpdateRange: () => {},
      needsUpdate: false,
    };
    return attribute;
  };
  const simulation = createSimulation({
    debugDraw: true,
    plugins: [createStylePlugin({ style: "diorama" })],
  });
  const draw = simulation.world.resource("debugDraw");
  const style = simulation.world.resource("style");
  const layer = new DebugDrawLayer(
    standInModule,
    standIn() as unknown as Object3D,
    new ColorResolver(),
  );
  draw.line({ x: FAR, y: 0, z: 0 }, { x: FAR + 1, y: 2, z: 3 });
  layer.update(draw, style.preset, style.version, BEFORE);
  const positions = arrays[0];
  const before = { x: positions[3], y: positions[4], z: positions[5] };
  layer.update(draw, style.preset, style.version, AFTER);
  assertShifted(before, { x: positions[3], y: positions[4], z: positions[5] }, "debug line end");
  layer.dispose();
  simulation.dispose();
});
