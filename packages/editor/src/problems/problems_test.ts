/**
 * The Problems panel's checks (M08 §17): missing Assets, invalid data, missing Stable IDs, the
 * default spawn point, spawn points outside the Level and fields removed by a hot reload.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { defineComponent, definePlugin, field, type World } from "@toyart/core";
import { type EntityDocument, SpawnPoint } from "@toyart/world";
import { entityOf, loadTestLevel, testLevel, testWorld } from "../save/test_world.ts";
import { findReferences, unknownKeys } from "./field_walk.ts";
import { collectProblems } from "./problems.ts";

/** A test Component with every kind of reference. */
const Probe = defineComponent("editorProbe", {
  doc: "Test Component with references.",
  fields: {
    model: field.assetId("mesh"),
    target: field.stableId(),
    follow: field.entity(),
    tags: field.list(field.object({ icon: field.assetId("texture") }), { maxLength: 4 }),
    speed: field.number({ default: 1, min: 0 }),
  },
});

const plugin = definePlugin({ name: "editorProbes", components: [Probe, SpawnPoint] });
const knownAssets = { has: (id: string) => id === "mesh.crate" || id === "texture.star" };

/** A World loaded from `entries`. */
function worldWith(entries: readonly Record<string, unknown>[]): World {
  const world = testWorld([plugin]);
  loadTestLevel(world, testLevel(world, entries as unknown as EntityDocument[]));
  return world;
}

const codes = (world: World, settings = {}) =>
  collectProblems(world, world.registry, knownAssets, settings).map((p) => [p.code, p.uid]);

Deno.test("findReferences walks lists, objects and formats; unknownKeys finds removed fields", () => {
  const references = findReferences(Probe.fields as never, {
    model: "mesh.crate",
    target: "",
    follow: null,
    tags: [{ icon: "texture.star" }, { icon: "texture.moon" }],
    speed: 1,
  });
  assertEquals(references.map((r) => [r.kind, r.path, r.value]), [
    ["assetId", "model", "mesh.crate"],
    ["assetId", "tags[0].icon", "texture.star"],
    ["assetId", "tags[1].icon", "texture.moon"],
  ]);
  assertEquals(unknownKeys(Probe.fields as never, { speed: 1, oldSpeed: 2 }), ["oldSpeed"]);
});

Deno.test("a clean Level with a default spawn point has no problems", () => {
  const world = worldWith([
    { id: "start", spawnPoint: {}, transform: {} },
    { id: "crate", editorProbe: { model: "mesh.crate", target: "start" } },
  ]);
  assertEquals(codes(world), []);
});

Deno.test("missing Assets, missing Stable IDs and invalid data are errors on the Entity", () => {
  const world = worldWith([
    { id: "start", spawnPoint: {} },
    { id: "crate", editorProbe: { model: "mesh.ghost", target: "nobody" } },
  ]);
  (entityOf(world, "crate") as unknown as { editorProbe: { speed: number } }).editorProbe.speed =
    -3;
  const problems = collectProblems(world, world.registry, knownAssets, {});
  assertEquals(problems.map((p) => [p.code, p.uid, p.path]), [
    ["TAE1003", "crate", "speed"],
    ["TAE7004", "crate", "model"],
    ["TAE7206", "crate", "target"],
  ]);
  assertEquals(problems.every((p) => p.severity === "error"), true);
});

Deno.test("no spawn point named settings.spawnPoint is TAE9609", () => {
  const world = worldWith([{ id: "start", spawnPoint: { name: "front-door" } }]);
  assertEquals(codes(world), [["TAE9609", undefined]]);
  assertEquals(codes(world, { spawnPoint: "front-door" }), []);
});

Deno.test("a spawn point below killPlaneY or outside bounds is TAE9610", () => {
  const world = worldWith([
    { id: "start", spawnPoint: {}, transform: { position: { x: 0, y: -20, z: 0 } } },
  ]);
  assertEquals(codes(world, { killPlaneY: -10 }), [["TAE9610", "start"]]);
  const bounds = { min: { x: -5, y: -50, z: -5 }, max: { x: 5, y: 50, z: 5 } };
  assertEquals(codes(world, { bounds }), []);
  assertEquals(codes(world, { bounds: { ...bounds, min: { ...bounds.min, y: 0 } } }), [
    ["TAE9610", "start"],
  ]);
});

Deno.test("data keys the schema no longer has are TAE9607 warnings", () => {
  const world = worldWith([{ id: "start", spawnPoint: {} }]);
  const entity = entityOf(world, "start") as unknown as { spawnPoint: Record<string, unknown> };
  entity.spawnPoint.legacyRadius = 2;
  const problems = collectProblems(world, world.registry, knownAssets, {});
  assertEquals(problems.map((p) => [p.code, p.severity, p.path]), [
    ["TAE9607", "warning", "legacyRadius"],
  ]);
});
