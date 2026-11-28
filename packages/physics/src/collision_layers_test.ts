/**
 * Collision Layers (PHY-04; M02 contract §4.2): bit layout, symmetry of ignored pairs, the 16-layer
 * limit, solver class constants, query masks cached by content, and TAE6101 with did-you-mean.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import {
  type CollisionLayer,
  DEFAULT_COLLISION_LAYERS,
  DEFAULT_IGNORED_LAYER_PAIRS,
  LayerTable,
  MAX_COLLISION_LAYERS,
  SOLVER_CLASS,
} from "./collision_layers.ts";
import { resolvePhysicsOptions } from "./physics_options.ts";

const table = new LayerTable([...DEFAULT_COLLISION_LAYERS], DEFAULT_IGNORED_LAYER_PAIRS);

Deno.test("layer i owns membership bit i and its filter excludes ignored layers", () => {
  const world = table.indexOf("world");
  const pickup = table.indexOf("pickup");
  assertEquals(world, 0);
  assertEquals(pickup, 4);
  const groups = table.collisionGroups(pickup);
  assertEquals(groups >>> 16, 1 << pickup);
  const filter = groups & 0xffff;
  assertEquals(filter & (1 << world), 0, "pickup ignores world");
  assertEquals(filter & (1 << pickup), 0, "pickup ignores pickup");
  assert((filter & (1 << table.indexOf("player"))) !== 0, "pickup collides with player");
});

Deno.test("ignored pairs are symmetric by construction", () => {
  for (let a = 0; a < table.names.length; a++) {
    for (let b = 0; b < table.names.length; b++) {
      assertEquals(table.collides(a, b), table.collides(b, a), `${a} / ${b}`);
    }
  }
  assertEquals(table.collides(table.indexOf("world"), table.indexOf("trigger")), false);
  assertEquals(table.collides(table.indexOf("prop"), table.indexOf("trigger")), true);
});

Deno.test("16 layers fit; the 16th has the top membership bit (unsigned groups)", () => {
  const extra = Array.from({ length: MAX_COLLISION_LAYERS - 6 }, (_, i) => `layer${i}`);
  const resolved = resolvePhysicsOptions({ layers: extra });
  const big = new LayerTable(resolved.layers, []);
  const groups = big.collisionGroups(15);
  assert(groups > 0);
  assertEquals(groups >>> 16, 1 << 15);
  assertEquals(groups & 0xffff, 0xffff);
});

Deno.test("solver class constants: static and driven pairs get no force", () => {
  assertEquals(SOLVER_CLASS.STATIC, 0x00010004);
  assertEquals(SOLVER_CLASS.DRIVEN, 0x00020004);
  assertEquals(SOLVER_CLASS.DEFAULT, 0x00040007);
  const interacts = (a: number, b: number) =>
    ((a >>> 16) & (b & 0xffff)) !== 0 && ((b >>> 16) & (a & 0xffff)) !== 0;
  assertEquals(interacts(SOLVER_CLASS.STATIC, SOLVER_CLASS.DRIVEN), false);
  assertEquals(interacts(SOLVER_CLASS.DRIVEN, SOLVER_CLASS.DRIVEN), false);
  assertEquals(interacts(SOLVER_CLASS.DEFAULT, SOLVER_CLASS.DRIVEN), true);
  assertEquals(interacts(SOLVER_CLASS.DEFAULT, SOLVER_CLASS.STATIC), true);
});

Deno.test("query masks: membership test only, cached by list content", () => {
  const layers = new LayerTable([...DEFAULT_COLLISION_LAYERS], DEFAULT_IGNORED_LAYER_PAIRS);
  const mask = layers.queryMask(["world", "pickup"], "test");
  assertEquals(mask, (1 << 0) | (1 << 4), "pickup is listed even though it ignores world");
  assertEquals(layers.queryMask(undefined, "test"), (1 << 6) - 1);
  // A different array with the same content hits the cache.
  assertEquals(layers.queryMask(["world", "pickup"] as CollisionLayer[], "test"), mask);
  // More than 16 distinct lists evict the least recently used one and stay correct.
  for (let i = 0; i < 20; i++) {
    const list = DEFAULT_COLLISION_LAYERS.slice(0, (i % 6) + 1).concat(i % 2 ? ["prop"] : []);
    layers.queryMask(list, "test");
  }
  assertEquals(layers.queryMask(["world", "pickup"], "test"), mask);
});

Deno.test("an unknown query layer throws TAE6101 with did-you-mean, on every call", () => {
  for (let i = 0; i < 2; i++) {
    const error = assertThrows(() =>
      table.queryMask(["plyer" as CollisionLayer], "physics.raycast()")
    ) as ToyArtError;
    assert(isToyArtError(error, "TAE6101"));
    assert(error.message.includes("player"));
  }
});
