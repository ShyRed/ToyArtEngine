/**
 * Example "world-transformation" headless: ringing the bell plays `transformation.bloom` (from the
 * examples content folder): the world Flag is set at stage 0, the flowers lose `hidden` at 1.5 s,
 * and the run finishes; a second ring does nothing.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { named, simulateUntil, startExample, stepUntil } from "../example_test_world.ts";
import { BLOOM, worldTransformationExample } from "./world_transformation.ts";

Deno.test("world-transformation: the bell blooms the garden once", async () => {
  const test = await startExample(worldTransformationExample);
  try {
    const flowers = [1, 2, 3].map((index) => named(test, `flower${index}`));
    assert(flowers.every((flower) => flower.hidden !== undefined));
    teleport(test.world, test.player(), { x: 0, y: 0.5, z: 0.2 });
    test.step(2);
    test.press("interact");
    assert(await stepUntil(test, () => test.events("transformationStarted").length > 0, 60));
    assertEquals(test.events("transformationStarted")[0].id, BLOOM);
    assertEquals(test.world.resource("flags").get("gardenBloomed"), 1, "Flag set at stage 0");
    assertEquals(flowers[0].hidden !== undefined, true, "not before 1.5 s");
    assert(simulateUntil(test, () => flowers.every((flower) => flower.hidden === undefined), 120));
    assert(await stepUntil(test, () => test.events("transformationFinished").length > 0, 240));

    test.press("interact");
    test.step(10);
    assertEquals(test.events("transformationStarted").length, 1, "played once");
  } finally {
    await test.dispose();
  }
});
