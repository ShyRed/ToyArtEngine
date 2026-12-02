/**
 * Kit Grid colliders in a headless Game (M11 contract §12.4): a `kitGrid` Entity gets runtime
 * child Entities (no `uid`, no `parent`) with a fixed body and a box collider that physics queries hit; they
 * follow cell edits, also while paused (Edit Mode runs no Ticks), go away with the grid, and an
 * unknown or non-`kitPiece` Kit Set logs TAE7905 / TAE7913 and adds none.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, type HeadlessGame } from "../../mod.ts";
import { KIT_GRID_COLLIDER_NAME } from "./kit_grid_colliders.ts";

async function startedGame(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, perspective: "full3d" });
  await game.start();
  return game;
}

/** A hedge line along x from 0 to `length − 1` at z = 0, grid origin at (10, 0, 0). */
function spawnHedge(game: HeadlessGame, length: number, kit = "kit.hedge") {
  const cells = Array.from(
    { length },
    (_, x) => ({ x, y: 0, z: 0, piece: "auto" as const, rotation: 0 }),
  );
  return game.world.spawn({
    transform: { position: { x: 10, y: 0, z: 0 } },
    kitGrid: { kit, cells },
  });
}

function colliderChildren(game: HeadlessGame) {
  return game.world.entities.filter((e) => e.name?.value === KIT_GRID_COLLIDER_NAME);
}

Deno.test("a kitGrid Entity gets runtime fixed box colliders that raycasts hit", async () => {
  const game = await startedGame();
  try {
    const grid = spawnHedge(game, 4);
    game.step(1); // the frame phases spawn the children
    game.step(1); // the next Tick builds their bodies
    const children = colliderChildren(game);
    assertEquals(children.length, 4, "one box per line cell of a straight hedge");
    for (const child of children) {
      assertEquals(child.uid, undefined, "never saved: no Stable ID");
      assertEquals(child.parent, undefined, "physics builds no body for an Entity with a parent");
      assertEquals(child.rigidBody?.kind, "fixed");
      assertEquals(child.collider?.shape.kind, "box");
    }
    // The hedge is 0.9 m tall at x 10..13 (cells centered on 10..13), so a ray down at x 11 hits it.
    const hit = game.physics.raycast({ x: 11, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 10);
    assert(hit !== null, "the ray hits the hedge");
    assert(hit.entity !== grid.id);
    assert(Math.abs(hit.point.y - 0.9) < 1e-3, `hit at y ${hit.point.y}`);
  } finally {
    game.stop();
  }
});

Deno.test("colliders follow cell edits while paused and leave with the grid", async () => {
  const game = await startedGame();
  try {
    const grid = spawnHedge(game, 2);
    game.time.pause();
    game.step(0); // frame phases only, as in Edit Mode
    assertEquals(colliderChildren(game).length, 2);
    grid.kitGrid.cells = [...grid.kitGrid.cells, { x: 0, y: 0, z: 1, piece: "auto", rotation: 0 }];
    game.step(0);
    // (0,0) now has an east and a south arm: two boxes; (1,0) and (0,1) one each.
    assertEquals(colliderChildren(game).length, 4);
    game.world.despawn(grid);
    game.step(0);
    assertEquals(colliderChildren(game).length, 0);
  } finally {
    game.stop();
  }
});

Deno.test("an unknown or non-kitPiece Kit Set logs and adds no colliders", async () => {
  const game = await startedGame();
  try {
    spawnHedge(game, 2, "kit.nope");
    spawnHedge(game, 2, "tree.round-oak");
    game.step(1);
    assertEquals(colliderChildren(game).length, 0);
    const codes = game.automation.errors().map((entry) => entry.code);
    assert(codes.includes("TAE7905"), `codes: ${codes.join(", ")}`);
    assert(codes.includes("TAE7913"), `codes: ${codes.join(", ")}`);
  } finally {
    game.stop();
  }
});

Deno.test("area Kit Sets merge row runs into one box each", async () => {
  const game = await startedGame();
  try {
    const cells = [];
    for (let z = 0; z < 3; z++) {
      for (let x = 0; x < 5; x++) cells.push({ x, y: 0, z, piece: "auto" as const, rotation: 0 });
    }
    game.world.spawn({ transform: {}, kitGrid: { kit: "kit.stone-path", cells } });
    game.step(1);
    const children = colliderChildren(game);
    assertEquals(children.length, 3);
    for (const child of children) {
      const shape = child.collider!.shape;
      assert(shape.kind === "box" && shape.size.x === 5, JSON.stringify(shape));
    }
  } finally {
    game.stop();
  }
});
