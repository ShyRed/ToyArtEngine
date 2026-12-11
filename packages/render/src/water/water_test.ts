/**
 * Water rendering (REN-17, M13 §10.1): the CPU references (64 m camera snap, grid segments, waves
 * periodic on the 1024 m tile and continuous, depth bands, reflection on `high` only) and a render
 * smoke test of `WaterRenderer` on a stand-in three module: one transparent, shadowless grid per
 * Entity (patches of at most `WATER_PATCH_SEGMENTS` cells per side, M23 §6.6), placed from World
 * Positions minus the Floating Origin, snapped under the camera with `followCamera`, uniforms and
 * geometry following Component changes, removed on despawn.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, FLOATING_ORIGIN_TILE_M, vec3 } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { recordingThree } from "../backend/three_stand_in.ts";
import type { ThreeModule, TslNode } from "../backend/three_types.ts";
import { createRenderPlugin } from "../render_plugin.ts";
import {
  depthBand,
  drawnWaveHeight,
  reflectionStrength,
  snapToWaterGrid,
  WATER_PATCH_SEGMENTS,
  WATER_REFLECTION_STRENGTH,
  waterGridSegments,
  waterPatchLayout,
  waveCyclesPerTile,
  waveOffset,
} from "./water_params.ts";
import { WaterRenderer } from "./water_renderer.ts";

Deno.test("water params: 64 m snap, grid segments, bands, reflection only on high", () => {
  assertEquals(snapToWaterGrid(31.9), 0);
  assertEquals(snapToWaterGrid(32.1), 64);
  assertEquals(snapToWaterGrid(-100), -128);
  assertEquals(snapToWaterGrid(1_000_100), 1_000_128);
  assertEquals(waterGridSegments(256), 128);
  assertEquals(waterGridSegments(896), 256, "a sea is capped at 256 cells per side");
  assertEquals(waterGridSegments(1), 1);
  assertEquals(depthBand(0.2, 1.5, 3), 0);
  assertEquals(depthBand(1.6, 1.5, 3), 1);
  assertEquals(depthBand(40, 1.5, 3), 2);
  assertEquals(reflectionStrength("high", "auto"), WATER_REFLECTION_STRENGTH);
  assertEquals(reflectionStrength("medium", "auto"), 0);
  assertEquals(reflectionStrength("high", "off"), 0);
});

Deno.test("water grid per Quality: low caps a sea at 64 cells and flattens waves it cannot carry", () => {
  assertEquals(waterGridSegments(896, "low"), 64);
  assertEquals(waterGridSegments(896, "medium"), 256);
  assertEquals(waterGridSegments(896, "ultra"), 256);
  assertEquals(waterGridSegments(64, "low"), 32, "a small pond keeps its 2 m cells");
  const sea = { size: 896, waveHeight: 0.08, waveLength: 6 };
  assertEquals(drawnWaveHeight(sea, 256), 0.08, "3.5 m cells carry 6 m waves");
  assertEquals(drawnWaveHeight(sea, 64), 0, "14 m cells would alias them: flat");
  assertEquals(drawnWaveHeight({ ...sea, waveLength: 32 }, 64), 0.08, "long swells stay");
});

Deno.test("water waves are periodic on the 1024 m tile and continuous across its border", () => {
  const params = { waveHeight: 0.08, waveLength: 6, waveSpeed: 0.6 };
  assertEquals(waveCyclesPerTile(6), 171);
  const tile = FLOATING_ORIGIN_TILE_M;
  for (let i = 0; i < 30; i++) {
    const x = i * 13.37 - 200;
    const z = i * -7.1 + 50;
    const t = i * 0.4;
    const base = waveOffset(x, z, t, params);
    assert(Math.abs(base) <= params.waveHeight + 1e-12);
    assertAlmostEquals(waveOffset(x + 3 * tile, z - 977 * tile, t, params), base, 1e-9);
  }
  const epsilon = 1e-4;
  assertAlmostEquals(
    waveOffset(tile - epsilon, 10, 1, params),
    waveOffset(tile + epsilon, 10, 1, params),
    1e-3,
  );
});

/** A stand-in three module whose meshes, geometries and colours keep their state. */
function waterThree() {
  const recording = recordingThree().three;
  const disposed = { geometries: 0, materials: 0 };
  const scene = {
    children: [] as unknown[],
    add(mesh: unknown) {
      this.children.push(mesh);
    },
  };
  class Color {
    style = "";
    setStyle(style: string) {
      this.style = style;
      return this;
    }
    copy(other: Color) {
      this.style = other.style;
      return this;
    }
  }
  class PlaneGeometry {
    constructor(readonly size: number, _h: number, readonly segments: number) {}
    rotateX() {
      return this;
    }
    dispose() {
      disposed.geometries++;
    }
  }
  class MeshBasicNodeMaterial {
    name = "";
    transparent = false;
    depthWrite = true;
    colorNode: TslNode | null = null;
    opacityNode: TslNode | null = null;
    positionNode: TslNode | null = null;
    dispose() {
      disposed.materials++;
    }
  }
  class Mesh {
    name = "";
    castShadow = true;
    receiveShadow = true;
    readonly position = vec3.create();
    constructor(public geometry: PlaneGeometry, readonly material: MeshBasicNodeMaterial) {
      Object.defineProperty(this.position, "set", {
        enumerable: false,
        value: (x: number, y: number, z: number) => {
          this.position.x = x;
          this.position.y = y;
          this.position.z = z;
        },
      });
    }
    removeFromParent() {
      scene.children.splice(scene.children.indexOf(this), 1);
    }
  }
  const three = {
    TSL: recording.TSL,
    Color,
    PlaneGeometry,
    MeshBasicNodeMaterial,
    Mesh,
    // M21 §5.2: the environment probe the water tint reads.
    Vector3: recording.Vector3,
    CubeRenderTarget: (recording as unknown as Record<string, unknown>).CubeRenderTarget,
  } as unknown as ThreeModule;
  return { three, scene, disposed, Color };
}

function setup() {
  const sim = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const { three, scene, disposed, Color } = waterThree();
  const sky = new Color().setStyle("#aabbcc");
  const renderer = new WaterRenderer(three, {
    world: sim.world,
    scene: scene as never,
    tickTime: recordingThree().three.TSL.float(0),
    skyColor: () => sky as never,
  });
  renderer.start();
  return { sim, renderer, scene, disposed };
}

Deno.test("waterPatchLayout: at most WATER_PATCH_SEGMENTS cells a patch, a single patch up to it", () => {
  assertEquals(WATER_PATCH_SEGMENTS, 64);
  assertEquals(waterPatchLayout(16), { patchesPerSide: 1, patchSegments: 16 });
  assertEquals(waterPatchLayout(64), { patchesPerSide: 1, patchSegments: 64 }); // `low`'s sea
  assertEquals(waterPatchLayout(256), { patchesPerSide: 4, patchSegments: 64 }); // `high`'s sea
  assertEquals(waterPatchLayout(150), { patchesPerSide: 3, patchSegments: 50 });
  assertEquals(waterPatchLayout(130), { patchesPerSide: 3, patchSegments: 44 }); // never coarser
});

Deno.test("WaterRenderer: one transparent, shadowless mesh per water Entity at World − origin", () => {
  const { sim, renderer, scene, disposed } = setup();
  const pond = sim.world.spawn({
    transform: { position: { x: 2050, y: 1, z: -10 } },
    water: { size: 64 },
  });
  assertEquals(renderer.count, 1);
  assertEquals(scene.children.length, 1);
  const mesh = renderer.meshOf(pond.id) as unknown as {
    position: { x: number; y: number; z: number };
    castShadow: boolean;
    receiveShadow: boolean;
    geometry: { size: number; segments: number };
    material: { transparent: boolean; depthWrite: boolean; colorNode: unknown };
  };
  assertEquals(mesh.material.transparent, true);
  assertEquals(mesh.material.depthWrite, false);
  assert(mesh.material.colorNode !== null, "the water graph is assigned");
  assertEquals([mesh.castShadow, mesh.receiveShadow], [false, false]);
  assertEquals(mesh.geometry.size, 64);

  renderer.update({ x: 0, y: 10, z: 0 }, { x: 2048, y: 0, z: 0 }, "high");
  assertEquals({ ...mesh.position }, { x: 2, y: 1, z: -10 });

  pond.water!.size = 32;
  renderer.update({ x: 0, y: 10, z: 0 }, { x: 2048, y: 0, z: 0 }, "high");
  const rebuilt = renderer.meshOf(pond.id)! as unknown as typeof mesh;
  assertEquals(rebuilt.geometry.size, 32, "a new size rebuilds the grid");
  assertEquals(rebuilt.material, mesh.material, "same material");
  assertEquals(scene.children, [rebuilt]);
  assertEquals(disposed.geometries, 1);

  sim.world.despawn(pond);
  assertEquals(renderer.count, 0);
  assertEquals(scene.children.length, 0);
  assertEquals(disposed, { geometries: 2, materials: 1 });
  renderer.dispose();
});

Deno.test("WaterRenderer: a sea wider than one patch draws patches that tile its grid", () => {
  const { sim, renderer, scene, disposed } = setup();
  const sea = sim.world.spawn({
    transform: { position: { x: 0, y: -0.5, z: 0 } },
    water: { followCamera: true, size: 896 },
  });
  const meshes = renderer.meshesOf(sea.id) as unknown as readonly {
    position: { x: number; y: number; z: number };
    geometry: { size: number; segments: number };
    material: unknown;
  }[];
  assertEquals(meshes.length, 16);
  assertEquals(scene.children.length, 16);
  for (const mesh of meshes) {
    assertEquals(mesh.geometry, meshes[0].geometry, "one shared patch geometry");
    assertEquals(mesh.material, meshes[0].material, "one material");
  }
  assertEquals(meshes[0].geometry.size, 224);
  assertEquals(meshes[0].geometry.segments, 64);
  renderer.update({ x: 10, y: 10, z: 0 }, { x: 0, y: 0, z: 0 }, "high");
  const centres = meshes.map((mesh) => [mesh.position.x, mesh.position.z]);
  assertEquals(centres[0], [-336, -336]);
  assertEquals(centres[1], [-112, -336]);
  assertEquals(centres[15], [336, 336]);
  assertEquals(meshes[0].position.y, -0.5);
  sim.world.despawn(sea);
  assertEquals(scene.children.length, 0);
  assertEquals(disposed, { geometries: 1, materials: 1 });
  renderer.dispose();
});

Deno.test("WaterRenderer: a Quality switch to low rebuilds a coarser, flat grid and back", () => {
  const { sim, renderer, disposed } = setup();
  const sea = sim.world.spawn({
    transform: { position: { x: 0, y: -0.5, z: 0 } },
    water: { followCamera: true, size: 896 },
  });
  const geometry = () =>
    renderer.meshOf(sea.id)!.geometry as unknown as { size: number; segments: number };
  const material = renderer.meshOf(sea.id)!.material;
  const origin = { x: 0, y: 0, z: 0 };
  renderer.update({ x: 0, y: 10, z: 0 }, origin, "high");
  assertEquals([geometry().segments, renderer.meshesOf(sea.id).length], [64, 16]); // 4 × 4 × 64²
  assertEquals(disposed.geometries, 0, "high keeps the first grid");
  renderer.update({ x: 0, y: 10, z: 0 }, origin, "low");
  assertEquals([geometry().segments, renderer.meshesOf(sea.id).length], [64, 1]); // one draw
  assertEquals(geometry().size, 896);
  assertEquals(disposed.geometries, 1);
  assertEquals(renderer.meshOf(sea.id)!.material, material, "same material, no new graph");
  renderer.update({ x: 0, y: 10, z: 0 }, origin, "low");
  assertEquals(disposed.geometries, 1, "no rebuild while the Quality stays");
  renderer.update({ x: 0, y: 10, z: 0 }, origin, "high");
  assertEquals([geometry().segments, renderer.meshesOf(sea.id).length], [64, 16]);
  renderer.dispose();
});

Deno.test("WaterRenderer: followCamera snaps x and z to the 64 m grid under the camera", () => {
  const { sim, renderer } = setup();
  const sea = sim.world.spawn({
    transform: { position: { x: 0, y: -0.5, z: 0 } },
    water: { followCamera: true, size: 64 },
  });
  const mesh = renderer.meshOf(sea.id)!;
  renderer.update({ x: 1_000_100, y: 30, z: -70 }, { x: 999_424, y: 0, z: 0 }, "medium");
  assertEquals({ ...mesh.position }, { x: 1_000_128 - 999_424, y: -0.5, z: -64 });
  renderer.update({ x: 1_000_120, y: 30, z: -90 }, { x: 999_424, y: 0, z: 0 }, "medium");
  assertEquals(mesh.position.x, 1_000_128 - 999_424, "inside the same cell: no move");
  renderer.dispose();
  assertEquals(renderer.count, 0);
});

Deno.test("WaterRenderer: a Recenter moves a surface by old − new (M13 §6.3)", () => {
  const { sim, renderer } = setup();
  const pond = sim.world.spawn({
    transform: { position: { x: 1_000_000.25, y: 1, z: -3 } },
    water: {},
  });
  const sea = sim.world.spawn({
    transform: { position: { x: 0, y: -0.5, z: 0 } },
    water: { followCamera: true, size: 896 },
  });
  const camera = { x: 1_000_010, y: 30, z: 5 };
  const before = { x: 998_400, y: 0, z: 0 };
  const after = { x: 999_424, y: 0, z: 0 };
  renderer.update(camera, before, "high");
  const pondBefore = { ...renderer.meshOf(pond.id)!.position };
  const seaBefore = { ...renderer.meshOf(sea.id)!.position };
  renderer.update(camera, after, "high");
  for (const [id, was] of [[pond.id, pondBefore], [sea.id, seaBefore]] as const) {
    const now = renderer.meshOf(id)!.position;
    assertEquals(now.x - was.x, before.x - after.x);
    assertEquals([now.y, now.z], [was.y, was.z]);
  }
  renderer.dispose();
});
