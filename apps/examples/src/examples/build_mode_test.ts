/**
 * Example "build-mode" headless: Build Mode is active after setup; `interact` places a crate 2 m in
 * front of the Player Character (offline: a `build-<n>` Stable ID), `dash` removes it, and the
 * hedge entry adds a cell to the hedge Kit Grid.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { TestWorld } from "@toyart/engine/testing";
import { startExample, stepUntil } from "../example_test_world.ts";
import { buildModeExample, buildModeOf } from "./build_mode.ts";

/** Roots placed by Build Mode (Stable IDs `build-<n>`; their children are `build-<n>/<id>`). */
function builds(test: TestWorld) {
  return test.world.entities.filter((entity) =>
    entity.uid?.value.startsWith("build-") && !entity.uid.value.includes("/")
  );
}

Deno.test("build-mode: interact places a crate in front of the Player, dash removes it", async () => {
  const test = await startExample(buildModeExample);
  try {
    const mode = buildModeOf(test.world)!;
    assertEquals([mode.active, mode.selected], [true, 0]);
    test.step(2);
    assertEquals(mode.target?.inRange, true);
    test.press("interact");
    assert(await stepUntil(test, () => builds(test).length === 1, 30), "placed");
    const crate = builds(test)[0];
    const player = test.world.get(test.player())!.transform!.position;
    assert(crate.transform!.position.z < player.z - 1, "in front of the Player (forward is -Z)");

    test.press("dash");
    assert(await stepUntil(test, () => builds(test).length === 0, 30), "removed");
  } finally {
    await test.dispose();
  }
});

Deno.test("build-mode: the hedge entry adds a cell to the hedge Kit Grid", async () => {
  const test = await startExample(buildModeExample);
  try {
    const mode = buildModeOf(test.world)!;
    mode.select(1);
    test.step(2);
    await mode.place();
    test.step(1);
    const grid = test.world.entities.find((entity) => entity.kitGrid?.kit === "kit.hedge");
    assertEquals(grid?.kitGrid?.cells.length, 1);
  } finally {
    await test.dispose();
  }
});
