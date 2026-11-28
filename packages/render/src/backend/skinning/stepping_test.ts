/**
 * Stop-motion stepping on the render side (ANI-08, M04 §12.6): a stepped Entity's transform keeps
 * interpolating by alpha (camera follow never judders) while `feelPose` shows the current snapshot;
 * with `holdTransform` the drawn transform holds the step Tick's value until the next step.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { modelSyncSetup } from "../models/model_sync_kit.ts";
import { holdsTransform, refreshesTransform, steppedAlpha, transformAlpha } from "./stepping.ts";

Deno.test("the stepped snapshot rule as pure functions", () => {
  assertEquals(steppedAlpha(0, 0.3), 0.3);
  assertEquals(steppedAlpha(12, 0.3), 1);
  assertEquals(transformAlpha(12, false, 0.3), 0.3, "transform interpolates by default");
  assertEquals(transformAlpha(12, true, 0.3), 1);
  assertEquals(holdsTransform(0, true), false, "holdTransform needs stepping");
  assertEquals(refreshesTransform(12, true, 5, 5), false);
  assertEquals(refreshesTransform(12, true, 6, 5), true);
  assertEquals(refreshesTransform(12, false, 5, 5), true);
});

async function steppedToy(holdTransform: boolean) {
  const setup = await modelSyncSetup();
  const world = setup.simulation.world;
  const toy = world.spawn({
    transform: {},
    model: { asset: "mesh.char-windup-toy" },
    animatorPose: { stepFps: 12, holdTransform, steppedAtTick: 0 },
    feelPose: { position: { x: 0, y: 0, z: 0 } },
  } as never);
  setup.run();
  await setup.settle();
  return { setup, world, toy, slot: () => setup.sync.models.slotOf(toy.id)! };
}

Deno.test("stepped: the transform interpolates by alpha, feelPose does not", async () => {
  const { setup, world, toy, slot } = await steppedToy(false);
  world.get(toy.id)!.transform!.position.x = 2;
  (world.get(toy.id) as unknown as { feelPose: { position: { y: number } } }).feelPose.position.y =
    1;
  setup.run(0.5);
  assertAlmostEquals(slot().worldPosition.x, 1, 1e-9, "transform halfway at alpha 0.5");
  assertAlmostEquals(slot().object.position.y, 1, 1e-9, "feelPose shows the current snapshot");
});

Deno.test("holdTransform: the drawn transform holds until the next step Tick", async () => {
  const { setup, world, toy, slot } = await steppedToy(true);
  const entity = world.get(toy.id)! as unknown as {
    transform: { position: { x: number } };
    animatorPose: { steppedAtTick: number };
  };
  entity.transform.position.x = 2;
  setup.run(0.5);
  assertAlmostEquals(slot().worldPosition.x, 0, 1e-9, "held at the last step");
  entity.animatorPose.steppedAtTick = 3;
  setup.run(0.5);
  assertAlmostEquals(slot().worldPosition.x, 2, 1e-9, "a new step shows the new transform at once");
});
