/**
 * Gizmo drags (M08 §7, §21.1): a simulated drag of 30 moves is one undo step; moves snap to
 * MOVE_SNAP_M (not with snapping off); all selected Entities move by the primary's delta, children
 * of selected parents not twice; Esc (cancel) restores; the side-scroller centre handle moves on
 * XY; rotate turns about the pivot in ROTATE_SNAP_DEG steps.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { headlessGame } from "../editor_test_support.ts";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { syncHierarchy } from "../session/world_seams.ts";
import type { Ray } from "./gizmo_math.ts";
import { startGizmoDrag } from "./gizmo_drag.ts";

/** A ray from (0, 10, 10) through the ground point (x, 0, z). */
function rayTo(x: number, z: number): Ray {
  return { origin: { x: 0, y: 10, z: 10 }, direction: { x, y: -10, z: z - 10 } };
}

Deno.test("a 30-move drag is one undo step and snaps to the grid", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    const parent = world.spawn({ uid: { value: "a" }, transform: {} });
    world.spawn({ uid: { value: "b" }, transform: { position: { x: 5, y: 0, z: 0 } } });
    world.spawn({
      uid: { value: "child" },
      transform: {},
      parent: { entity: parent.id, position: { x: 0, y: 1, z: 0 } },
    });
    syncHierarchy(world);
    const commands = createCommandStack(world, { afterChange: () => syncHierarchy(world) });
    const before = commands.history().length;
    const drag = startGizmoDrag({
      world,
      commands,
      uids: ["b", "child", "a"],
      handle: { tool: "move", axis: "x" },
      ray: rayTo(0, 0),
      perspective: "full3d",
    });
    for (let i = 1; i <= 30; i++) drag.move(rayTo((2.1 * i) / 30, 0), true);
    drag.end();
    assertEquals(commands.history().length, before + 1);
    assertEquals(entityByUid(world, "a")!.transform!.position.x, 2);
    assertEquals(entityByUid(world, "b")!.transform!.position.x, 7);
    // The child follows its parent (local offset unchanged), not moved twice.
    assertEquals(entityByUid(world, "child")!.parent!.position, { x: 0, y: 1, z: 0 });
    assertEquals(entityByUid(world, "child")!.transform!.position.x, 2);
    commands.undo();
    assertEquals(entityByUid(world, "a")!.transform!.position.x, 0);
    assertEquals(entityByUid(world, "b")!.transform!.position.x, 5);
  } finally {
    game.stop();
  }
});

Deno.test("snapping off keeps the exact delta; cancel restores", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "a" }, transform: {} });
    const commands = createCommandStack(world);
    const drag = startGizmoDrag({
      world,
      commands,
      uids: ["a"],
      handle: { tool: "move", axis: "z" },
      ray: rayTo(0, 0),
      perspective: "full3d",
    });
    drag.move(rayTo(0, -1.1), false);
    assertAlmostEquals(entityByUid(world, "a")!.transform!.position.z, -1.1);
    drag.cancel();
    assertEquals(entityByUid(world, "a")!.transform!.position.z, 0);
    assertEquals(commands.history(), []);
  } finally {
    game.stop();
  }
});

Deno.test("side-scroller centre drags move on XY at the layer depth", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "a" }, transform: { position: { x: 0, y: 0, z: -6 } } });
    const commands = createCommandStack(world);
    // A side camera looking along -Z.
    const ray = (x: number, y: number): Ray => ({
      origin: { x, y, z: 20 },
      direction: { x: 0, y: 0, z: -1 },
    });
    const drag = startGizmoDrag({
      world,
      commands,
      uids: ["a"],
      handle: { tool: "move", axis: "plane" },
      ray: ray(0, 0),
      perspective: "sideScroller",
      layerDepth: -6,
    });
    drag.move(ray(1.3, 0.6), true);
    drag.end();
    assertEquals(entityByUid(world, "a")!.transform!.position, { x: 1.25, y: 0.5, z: -6 });
  } finally {
    game.stop();
  }
});

Deno.test("rotate turns about the pivot in 15 degree steps", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "pivot" }, transform: {} });
    world.spawn({ uid: { value: "other" }, transform: { position: { x: 2, y: 0, z: 0 } } });
    const commands = createCommandStack(world);
    const drag = startGizmoDrag({
      world,
      commands,
      uids: ["other", "pivot"],
      handle: { tool: "rotate", axis: "y" },
      ray: rayTo(5, 0),
      perspective: "full3d",
    });
    drag.move(rayTo(5, -5.2), true); // about 46 degrees: snaps to 45
    drag.end();
    const other = entityByUid(world, "other")!.transform!;
    assertAlmostEquals(other.position.x, 2 * Math.cos(Math.PI / 4), 1e-9);
    assertAlmostEquals(other.position.z, -2 * Math.sin(Math.PI / 4), 1e-9);
    assertAlmostEquals(
      entityByUid(world, "pivot")!.transform!.rotation.y,
      Math.sin(Math.PI / 8),
      1e-9,
    );
  } finally {
    game.stop();
  }
});
