/**
 * The decal lifecycle (M16 contract §16), headless over a real World: `lifetimeS` starts the fade,
 * `fadeOutS` lowers it to 0 and the Entity is despawned; over the Quality's limit the oldest decal
 * starts its fade at once; permanent decals stay; `decal` is visual, so the State Hash ignores
 * decal Entities; steady Frames allocate nothing they keep.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, hashWorld } from "@toyart/core";
import { createRenderPlugin } from "../render_plugin.ts";
import { DECAL_LIMITS } from "./decal_component.ts";
import { DecalLifecycle, type DecalLifeSubject } from "./decal_lifecycle.ts";

function setup() {
  const sim = createSimulation({ plugins: [createRenderPlugin({ mode: "headless" })] });
  const lifecycle = new DecalLifecycle();
  const query = sim.world.query({ with: ["transform", "decal"] });
  query.onEntityAdded((entity) => lifecycle.add(entity));
  query.onEntityRemoved((entity) => lifecycle.remove(entity.id));
  const despawn = (subject: DecalLifeSubject) => sim.world.despawn(sim.world.get(subject.id)!);
  const spawn = (decal: Record<string, unknown> = {}) =>
    sim.world.spawn({ transform: {}, decal: { texture: "texture.splat", ...decal } });
  return { sim, lifecycle, despawn, spawn };
}

Deno.test("lifetimeS starts the fade, fadeOutS ends it and the Entity is despawned", () => {
  const { sim, lifecycle, despawn, spawn } = setup();
  const decal = spawn({ lifetimeS: 1, fadeOutS: 0.5 });
  const permanent = spawn();
  lifecycle.update(0.5, 64, despawn);
  assertEquals(lifecycle.lifeOf(decal.id)!.fade, 1);
  lifecycle.update(0.75, 64, despawn);
  assertAlmostEquals(lifecycle.lifeOf(decal.id)!.fade, 0.5, 1e-9, "fading since age 1");
  assertEquals(lifecycle.active, 1);
  lifecycle.update(0.25, 64, despawn);
  assertEquals(sim.world.isAlive(decal), false, "despawned when the fade ended");
  assertEquals(lifecycle.count, 1);
  lifecycle.update(1000, 64, despawn);
  assertEquals(sim.world.isAlive(permanent), true, "lifetimeS 0 is permanent");
  assertEquals(lifecycle.lifeOf(permanent.id)!.fade, 1);
});

Deno.test("over the Quality's limit the oldest decal starts its fade at once", () => {
  const { sim, lifecycle, despawn, spawn } = setup();
  const limit = DECAL_LIMITS.low;
  const decals = Array.from({ length: limit + 2 }, () => spawn({ fadeOutS: 1 }));
  lifecycle.update(0.1, limit, despawn);
  assertEquals(lifecycle.active, limit);
  assertEquals(lifecycle.lifeOf(decals[0].id)!.fadeStartAge, 0.1, "oldest first");
  assertEquals(lifecycle.lifeOf(decals[1].id)!.fadeStartAge, 0.1);
  assertEquals(lifecycle.lifeOf(decals[2].id)!.fadeStartAge, -1);
  lifecycle.update(1, limit, despawn);
  assertEquals(sim.world.isAlive(decals[0]), false);
  assertEquals(sim.world.isAlive(decals[1]), false);
  assertEquals(lifecycle.count, limit);
  // A higher Quality limit lets more decals stay.
  spawn();
  lifecycle.update(0.1, DECAL_LIMITS.high, despawn);
  assertEquals(lifecycle.active, limit + 1);
});

Deno.test("fadeOutS 0 ends a decal in the Frame its lifetime is over", () => {
  const { sim, lifecycle, despawn, spawn } = setup();
  const decal = spawn({ lifetimeS: 0.2, fadeOutS: 0 });
  lifecycle.update(0.25, 64, despawn);
  assertEquals(sim.world.isAlive(decal), false);
});

Deno.test("decal is visual: the decal Component leaves the State Hash unchanged", () => {
  const { sim } = setup();
  const entity = sim.world.spawn({ transform: { position: { x: 1, y: 2, z: 3 } } });
  const before = hashWorld(sim.world);
  sim.world.add(entity, "decal", { texture: "texture.splat", lifetimeS: 3 });
  assertEquals(hashWorld(sim.world), before);
  assert(sim.world.registry.component("decal")!.visual);
});
