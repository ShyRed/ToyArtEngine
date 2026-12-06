/**
 * Example "decals" headless: the setup lays seven permanent decals (kept by the headless Game,
 * drawn by nothing); `interact` stamps one more under the Player Character with a lifetime.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { TestWorld } from "@toyart/engine/testing";
import { startExample } from "../example_test_world.ts";
import { decalsExample, DOT_TEXTURE, STAMP_LIFETIME_S } from "./decals.ts";

/** Every decal Entity. */
function decals(test: TestWorld) {
  return test.world.entities.filter((entity) => entity.decal !== undefined);
}

Deno.test("decals: a permanent trail, and interact stamps a fading dot", async () => {
  const test = await startExample(decalsExample);
  try {
    assertEquals(decals(test).length, 7);
    assertEquals(decals(test).every((entity) => entity.decal!.lifetimeS === 0), true);
    test.press("interact");
    test.step(2);
    const stamped = decals(test).filter((entity) => entity.decal!.lifetimeS > 0);
    assertEquals(stamped.length, 1);
    assertEquals(stamped[0].decal!.texture, DOT_TEXTURE);
    assertEquals(stamped[0].decal!.lifetimeS, STAMP_LIFETIME_S);
    const player = test.world.get(test.player())!.transform!.position;
    assertAlmostEquals(stamped[0].transform!.position.x, player.x, 0.2);
  } finally {
    await test.dispose();
  }
});
