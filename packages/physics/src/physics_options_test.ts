/**
 * Physics options (M02 contract §4.1): defaults and eager validation with every problem in one
 * TAE6003.
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { createPhysicsPlugin } from "./physics_plugin.ts";
import { defaultPhysicsOptions, resolvePhysicsOptions } from "./physics_options.ts";
import { DEFAULT_COLLISION_LAYERS, DEFAULT_IGNORED_LAYER_PAIRS } from "./collision_layers.ts";
import type { CollisionLayer } from "./collision_layers.ts";

Deno.test("resolvePhysicsOptions applies every default", () => {
  const resolved = resolvePhysicsOptions();
  assertEquals(resolved.gravity, { x: 0, y: -9.81, z: 0 });
  assertEquals(resolved.layers, [...DEFAULT_COLLISION_LAYERS]);
  assertEquals(resolved.ignoredLayerPairs, DEFAULT_IGNORED_LAYER_PAIRS);
  assertEquals(resolved.cameraBlockingLayers, ["world"]);
  assertEquals(resolved.maxContactEventsPerTick, 64);
  assertEquals(resolved.solverIterations, defaultPhysicsOptions.solverIterations);
});

Deno.test("extra layers are appended after the defaults in bit order", () => {
  const resolved = resolvePhysicsOptions({ layers: ["water", "ghost"] });
  assertEquals(resolved.layers.slice(6), ["water", "ghost"]);
});

Deno.test("every invalid option is reported in one TAE6003", () => {
  const error = assertThrows(
    () =>
      createPhysicsPlugin({
        gravity: { x: 0, y: Number.NaN, z: Infinity },
        layers: ["Water", "player", "ok1", ...Array.from({ length: 10 }, (_, i) => `extra${i}`)],
        ignoredLayerPairs: [["wrold" as CollisionLayer, "player"]],
        cameraBlockingLayers: ["walls" as CollisionLayer],
        maxContactEventsPerTick: 0,
        solverIterations: 17,
      }),
  ) as ToyArtError;
  assertEquals(isToyArtError(error, "TAE6003"), true);
  const paths = error.problems.map((problem) => problem.path);
  assertEquals(paths.includes("physics.gravity.y"), true);
  assertEquals(paths.includes("physics.gravity.z"), true);
  assertEquals(paths.includes("physics.layers[0]"), true); // not camelCase
  assertEquals(paths.includes("physics.layers[1]"), true); // duplicate of a default
  assertEquals(paths.includes("physics.layers"), true); // more than 16
  assertEquals(paths.includes("physics.ignoredLayerPairs[0][0]"), true);
  assertEquals(paths.includes("physics.cameraBlockingLayers[0]"), true);
  assertEquals(paths.includes("physics.maxContactEventsPerTick"), true);
  assertEquals(paths.includes("physics.solverIterations"), true);
  const unknownPair = error.problems.find((p) => p.path === "physics.ignoredLayerPairs[0][0]")!;
  assertEquals(unknownPair.message.includes("world"), true, "did-you-mean names the close layer");
});

Deno.test("an ignored pair may name an extra layer", () => {
  const resolved = resolvePhysicsOptions({
    layers: ["water"],
    ignoredLayerPairs: [["water" as CollisionLayer, "world"]],
  });
  assertEquals(resolved.ignoredLayerPairs.length, 1);
});
