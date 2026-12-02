/**
 * Avoid shapes (§11.6): circles for colliders and spawn points, rects for path, floor and line Kit
 * Grid cells, in the Recipe Entity's local XZ, limited to its area, never the Recipe Entity.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { defineComponent, definePlugin, field } from "@toyart/core";
import { KIT_GRID_COLLIDER_NAME } from "@toyart/procgen";
import { renderableSimulation } from "../particles/renderable_test_kit.ts";
import {
  cellAvoids,
  collectAvoidShapes,
  colliderRadius,
  colliderTop,
  DEFAULT_AVOID_RADIUS_M,
  type PlainTransform,
  readAvoidSources,
} from "./avoid_shapes.ts";

const IDENTITY: PlainTransform = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  scale: { x: 1, y: 1, z: 1 },
};

Deno.test("avoid shapes: circles and cells move into the Recipe's local XZ; outside ones drop", () => {
  const recipe: PlainTransform = {
    ...IDENTITY,
    position: { x: 10, y: 0, z: 0 },
    rotation: { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }, // 90° yaw
  };
  const shapes = collectAvoidShapes(recipe, { x: 20, y: 20 }, [
    { kind: "circle", x: 10, z: -5, radius: 2 },
    { kind: "circle", x: 100, z: 0, radius: 1 },
    {
      kind: "cell",
      corners: [{ x: 11, y: 1 }, { x: 12, y: 1 }, { x: 12, y: 2 }, { x: 11, y: 2 }],
    },
  ]);
  assertEquals(shapes.length, 2);
  const circle = shapes[0];
  if (circle.kind !== "circle") throw new Error("circle expected");
  assertAlmostEquals(circle.center.x, 5, 1e-9);
  assertAlmostEquals(circle.center.y, 0, 1e-9);
  assertEquals(circle.radius, 2);
  const rect = shapes[1];
  if (rect.kind !== "rect") throw new Error("rect expected");
  assertAlmostEquals(rect.min.x, -2, 1e-9);
  assertAlmostEquals(rect.max.x, -1, 1e-9);
  assertAlmostEquals(rect.min.y, 1, 1e-9);
  assertAlmostEquals(rect.max.y, 2, 1e-9);
});

Deno.test("avoid shapes: collider radius by shape; sensors and terrain are skipped", () => {
  const unit = { x: 1, y: 1, z: 1 };
  assertAlmostEquals(
    colliderRadius({ shape: { kind: "box", size: { x: 3, y: 1, z: 4 } } }, unit)!,
    2.5,
    1e-9,
  );
  assertEquals(colliderRadius({ shape: { kind: "sphere", radius: 0.5 } }, { x: 2, y: 1, z: 1 }), 1);
  assertEquals(colliderRadius({ shape: { kind: "auto" } }, unit), DEFAULT_AVOID_RADIUS_M);
  assertEquals(colliderRadius({ sensor: true, shape: { kind: "box" } }, unit), null);
  assertEquals(colliderRadius({ shape: { kind: "heightfield" } }, unit), null);
});

Deno.test("avoid shapes: line Kit Sets and area path/floor cells avoid; others do not", () => {
  assertEquals(cellAvoids({ tiling: "line", piece: "wall" }, "auto"), true);
  assertEquals(cellAvoids({ tiling: "area", piece: "path" }, "auto"), true);
  assertEquals(cellAvoids({ tiling: "area", piece: "floor" }, "auto"), true);
  assertEquals(cellAvoids({ tiling: "none", piece: "ramp" }, "auto"), false);
  assertEquals(cellAvoids({ tiling: "area", piece: "path" }, "ramp"), false);
});

Deno.test("avoid shapes: read by Component name from the World, never the Recipe Entity", () => {
  const SpawnPoint = defineComponent("spawnPoint", {
    doc: "test",
    fields: { tag: field.string() },
  });
  const sim = renderableSimulation([
    definePlugin({ name: "spawnTest", doc: "test", components: [SpawnPoint] }),
  ]);
  const world = sim.world;
  const recipe = world.spawn({ transform: {}, recipe: { recipe: "scatter.meadow" } });
  world.spawn({ transform: { position: { x: 3, y: 0, z: 4 } }, spawnPoint: {} } as never);
  world.spawn({
    transform: {},
    kitGrid: {
      kit: "kit.stone-path",
      cells: [{ x: 0, y: 0, z: 0, piece: "auto", rotation: 0 }],
    },
  });
  const sources = readAvoidSources(
    world,
    recipe.id,
    (kit) => kit === "kit.stone-path" ? { tiling: "area", piece: "path" } : null,
  );
  assertEquals(sources.map((source) => source.kind), ["circle", "cell"]);
});

Deno.test("avoid shapes: the ground under the Recipe is no avoid shape; a box on it is", () => {
  const unit = { x: 1, y: 1, z: 1 };
  const ground = { shape: { kind: "box", size: { x: 64, y: 0.5, z: 64 } } };
  assertEquals(colliderTop(ground, { x: 0, y: -0.25, z: 0 }, unit), 0);
  assertEquals(
    colliderTop({ shape: { kind: "sphere", radius: 1 } }, { x: 0, y: 0, z: 0 }, unit),
    undefined,
  );
  const shapes = collectAvoidShapes(IDENTITY, { x: 64, y: 64 }, [
    { kind: "circle", x: 0, z: 0, radius: 45, top: 0 },
    { kind: "circle", x: 2, z: 2, radius: 1, top: 1.5 },
    { kind: "circle", x: -2, z: 2, radius: 1 },
  ]);
  assertEquals(shapes.length, 2, "the ground slab (top at the Recipe's height) is skipped");
});

Deno.test("avoid shapes: the engine's Kit Grid collider Entities are skipped (their cells count)", () => {
  const Collider = defineComponent("collider", {
    doc: "test",
    fields: { sensor: field.boolean() },
  });
  const sim = renderableSimulation([
    definePlugin({ name: "colliderTest", doc: "test", components: [Collider] }),
  ]);
  const world = sim.world;
  const recipe = world.spawn({ transform: {}, recipe: { recipe: "scatter.meadow" } });
  world.spawn(
    {
      transform: { position: { x: 3, y: 1, z: 0 } },
      collider: {},
      name: { value: "crate" },
    } as never,
  );
  world.spawn(
    {
      transform: { position: { x: 5, y: 1, z: 0 } },
      collider: {},
      name: { value: KIT_GRID_COLLIDER_NAME },
    } as never,
  );
  const sources = readAvoidSources(world, recipe.id, () => null);
  assertEquals(sources.length, 1);
  assertEquals(sources[0].kind === "circle" ? sources[0].x : NaN, 3);
});
