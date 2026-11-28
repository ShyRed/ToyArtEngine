/**
 * Paper Cutout renderables (REN-14, §9.1): materials and keys, placement, camera facing, rebuilds,
 * TAE2010 fallbacks (warn once per Entity), cleanup.
 *
 * @module
 */

import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotStrictEquals,
  assertStrictEquals,
} from "@std/assert";
import { captureLogs } from "@toyart/core";
import { CutoutMeshes } from "./cutout_meshes.ts";
import {
  recordingMaterials,
  renderableSimulation,
  scene,
  syncFrame,
  three,
} from "../particles/renderable_test_kit.ts";
import type { ExtraBufferGeometry } from "../particles/three_extras.ts";

function bounds(
  geometry: ExtraBufferGeometry,
): { minX: number; maxX: number; minY: number; maxY: number } {
  const position = geometry.getAttribute("position");
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < position.count; i++) {
    minX = Math.min(minX, position.getX(i));
    maxX = Math.max(maxX, position.getX(i));
    minY = Math.min(minY, position.getY(i));
    maxY = Math.max(maxY, position.getY(i));
  }
  return { minX, maxX, minY, maxY };
}

Deno.test("cutouts: one mesh per Entity with cutoutFront caps and cutoutEdge walls, environment role", () => {
  const sim = renderableSimulation();
  const materials = recordingMaterials();
  const target = scene();
  const cutouts = new CutoutMeshes(three, materials);
  cutouts.attach(sim.world, target);
  const hill = sim.world.spawn({
    transform: { position: { x: 1, y: 0, z: -25 } },
    paperCutout: { shape: "hill", size: { x: 30, y: 12 }, seed: 3, color: "felt-grass" },
    parallaxLayer: { layer: 3 },
  });
  assertEquals(cutouts.size, 1);
  const mesh = cutouts.objectOf(hill.id);
  assert(mesh !== undefined);
  const parentOf = (object: unknown) => (object as { parent: unknown }).parent;
  assertStrictEquals(parentOf(mesh), target);
  assertEquals(materials.acquired.map((p) => p.kind), ["cutoutFront", "cutoutEdge"]);
  for (const parts of materials.acquired) {
    assertEquals(
      [parts.family, parts.colorRef, parts.roleClass, parts.parallaxLayer],
      ["paper", "felt-grass", "environment", 3],
    );
  }
  const box = bounds(mesh.geometry);
  assertAlmostEquals(box.minY, 0, 1e-6, "pivot at the bottom");
  assertAlmostEquals(box.maxY, 12, 1e-4);
  assert(box.minX >= -15 - 1e-4 && box.maxX <= 15 + 1e-4);
  // 12 m tall: auto edge thickness is 1 % of the height.
  const z = mesh.geometry.getAttribute("position").getZ(0);
  assertAlmostEquals(Math.abs(z) * 2, 0.12, 1e-6);
  cutouts.sync(syncFrame(sim, 1, { x: 1, y: 0, z: 0 }));
  assertEquals([mesh.position.x, mesh.position.y, mesh.position.z], [0, 0, -25], "origin applied");
  sim.world.despawn(hill);
  assertEquals(cutouts.size, 0);
  assertEquals(materials.live, 0);
  assertEquals(parentOf(mesh), null);
  cutouts.detach();
});

Deno.test("cutouts: interpolate transform between Ticks by the Frame alpha", () => {
  const sim = renderableSimulation();
  const cutouts = new CutoutMeshes(three, recordingMaterials());
  cutouts.attach(sim.world, scene());
  const card = sim.world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } }, paperCutout: {} });
  sim.step(1);
  cutouts.snapshot();
  card.transform.position.x = 2;
  sim.step(1);
  cutouts.snapshot();
  cutouts.sync(syncFrame(sim, 0.25));
  assertAlmostEquals(cutouts.objectOf(card.id)!.position.x, 0.5, 1e-12);
  cutouts.sync({ ...syncFrame(sim, 1), tick: sim.time.tick + 1 });
  assertAlmostEquals(cutouts.objectOf(card.id)!.position.x, 2, 1e-12);
  cutouts.detach();
});

Deno.test("cutouts: facing camera turns the card once at spawn, toward the Used Camera", () => {
  const sim = renderableSimulation();
  let yawDeg = 90;
  const cutouts = new CutoutMeshes(three, recordingMaterials(), { cameraYawDeg: () => yawDeg });
  cutouts.attach(sim.world, scene());
  const card = sim.world.spawn({ transform: {}, paperCutout: { facing: "camera" } });
  const fixed = sim.world.spawn({ transform: {}, paperCutout: {} });
  cutouts.sync(syncFrame(sim));
  const q = cutouts.objectOf(card.id)!.quaternion;
  assertAlmostEquals(q.y, Math.sin(Math.PI / 4), 1e-9);
  assertAlmostEquals(q.w, Math.cos(Math.PI / 4), 1e-9);
  assertEquals(cutouts.objectOf(fixed.id)!.quaternion.y, 0);
  yawDeg = 0; // never re-evaluated per Frame
  cutouts.sync(syncFrame(sim));
  assertAlmostEquals(cutouts.objectOf(card.id)!.quaternion.y, Math.sin(Math.PI / 4), 1e-9);
  cutouts.detach();
});

Deno.test("cutouts: a changed paperCutout rebuilds the mesh at the next Frame", () => {
  const sim = renderableSimulation();
  const materials = recordingMaterials();
  const cutouts = new CutoutMeshes(three, materials);
  cutouts.attach(sim.world, scene());
  const card = sim.world.spawn({ transform: {}, paperCutout: { size: { x: 1, y: 1 } } });
  const before = cutouts.objectOf(card.id)!;
  cutouts.sync(syncFrame(sim));
  assertStrictEquals(cutouts.objectOf(card.id), before, "unchanged data keeps the mesh");
  card.paperCutout.size.x = 2;
  cutouts.sync(syncFrame(sim));
  const after = cutouts.objectOf(card.id)!;
  assertNotStrictEquals(after, before);
  assertAlmostEquals(bounds(after.geometry).maxX, 1, 1e-6);
  assertEquals(materials.live, 2, "old materials released");
  cutouts.detach();
});

Deno.test("cutouts: TAE2010 once per Entity; invalid polygons render as the rect of size", () => {
  const logs = captureLogs();
  try {
    const sim = renderableSimulation();
    const cutouts = new CutoutMeshes(three, recordingMaterials());
    cutouts.attach(sim.world, scene());
    const bowTie = sim.world.spawn({
      transform: {},
      paperCutout: {
        shape: "polygon",
        points: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }],
        size: { x: 2, y: 3 },
      },
    });
    const tooFew = sim.world.spawn({
      transform: {},
      paperCutout: { shape: "polygon", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
    });
    sim.world.spawn({ transform: {}, mesh: {}, paperCutout: {} });
    const valid = sim.world.spawn({
      transform: {},
      paperCutout: { shape: "polygon", points: [{ x: -1, y: 0 }, { x: 0, y: 2 }, { x: 1, y: 0 }] },
    });
    cutouts.sync(syncFrame(sim));
    cutouts.sync(syncFrame(sim));
    const warnings = logs.records.filter((r) => r.code === "TAE2010");
    assertEquals(warnings.length, 3, "one per bad Entity, not per Frame");
    const box = bounds(cutouts.objectOf(bowTie.id)!.geometry);
    assertAlmostEquals(box.maxX - box.minX, 2, 1e-6);
    assertAlmostEquals(box.maxY, 3, 1e-6);
    assert(cutouts.objectOf(tooFew.id) !== undefined);
    assertAlmostEquals(bounds(cutouts.objectOf(valid.id)!.geometry).maxY, 2, 1e-6);
    cutouts.detach();
  } finally {
    logs.dispose();
  }
});
