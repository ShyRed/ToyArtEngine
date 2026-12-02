/**
 * `setKitCellsCommand` (M11 §13.1, exit criterion 5, editor half): a stroke inside one gesture is
 * one undo step, cells stay sorted and unique, invalid cells fail with TAE7913 without changing
 * the World, and a painted 20 × 20 area auto-tiles to 4 outer corners, 72 edges and 324 centres.
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { autoTile, tileShape } from "@toyart/procgen/generators";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { spawnEntitiesCommand } from "../commands/entity_commands.ts";
import { headlessGame } from "../editor_test_support.ts";
import type { KitCell } from "./kit_cells.ts";
import { kitGridEntry, setKitCellsCommand } from "./kit_commands.ts";

const GRID = "kit-stone-path-1";

const cell = (x: number, z: number, y = 0): KitCell => ({ x, y, z, piece: "auto", rotation: 0 });

/** A started game with an empty Kit Grid Entity and a command stack on its World. */
async function gridGame() {
  const game = await headlessGame();
  const stack = createCommandStack(game.world);
  stack.run(spawnEntitiesCommand([
    kitGridEntry({
      uid: GRID,
      kit: "kit.stone-path",
      plane: "xz",
      cellSize: 1,
      layerHeight: 0.5,
      depth: 0,
    }),
  ]));
  game.world.flush();
  const cells = () => entityByUid(game.world, GRID)!.kitGrid!.cells;
  return { game, stack, cells };
}

Deno.test("a stroke of merged cell edits is one undo step; redo repeats it", async () => {
  const { game, stack, cells } = await gridGame();
  try {
    const stroke = stack.beginGesture("Paint Kit Pieces");
    stack.run(setKitCellsCommand(GRID, [cell(2, 0)], []));
    stack.run(setKitCellsCommand(GRID, [cell(0, 0), cell(1, 0)], []));
    stack.run(setKitCellsCommand(GRID, [], [{ x: 2, y: 0, z: 0 }]));
    stroke.end();
    assertEquals(cells(), [cell(0, 0), cell(1, 0)]);
    assertEquals(stack.history(), ["Add kit-stone-path-1", "Paint Kit Pieces"]);

    stack.undo();
    assertEquals(cells(), []);
    stack.redo();
    assertEquals(cells(), [cell(0, 0), cell(1, 0)]);
  } finally {
    game.stop();
  }
});

Deno.test("separate strokes are separate steps; undo restores the previous cells", async () => {
  const { game, stack, cells } = await gridGame();
  try {
    stack.run(setKitCellsCommand(GRID, [cell(0, 0)], []));
    stack.run(setKitCellsCommand(GRID, [cell(0, 1), { ...cell(0, 0), piece: "wall" }], []));
    assertEquals(cells(), [{ ...cell(0, 0), piece: "wall" }, cell(0, 1)]);
    stack.undo();
    assertEquals(cells(), [cell(0, 0)]);
  } finally {
    game.stop();
  }
});

Deno.test("cells out of range fail with TAE7913 and leave the grid unchanged", async () => {
  const { game, stack, cells } = await gridGame();
  try {
    stack.run(setKitCellsCommand(GRID, [cell(0, 0)], []));
    const error = assertThrows(() => stack.run(setKitCellsCommand(GRID, [cell(5000, 0)], [])));
    const cause = (error as { cause?: unknown }).cause;
    assertEquals(isToyArtError(cause) && cause.code, "TAE7913");
    assertEquals(cells(), [cell(0, 0)]);
    assertThrows(() => stack.run(setKitCellsCommand("no-such-grid", [cell(0, 0)], [])));
  } finally {
    game.stop();
  }
});

Deno.test("exit criterion 5: a painted 20 x 20 area auto-tiles to 4/72/324 and undoes in one step", async () => {
  const { game, stack, cells } = await gridGame();
  try {
    const stroke = stack.beginGesture("Paint Kit Pieces");
    for (let z = 0; z < 20; z++) {
      const row: KitCell[] = [];
      for (let x = 0; x < 20; x++) row.push(cell(z % 2 === 0 ? x : 19 - x, z));
      stack.run(setKitCellsCommand(GRID, row, []));
    }
    stroke.end();
    const painted = cells();
    assertEquals(painted.length, 400);
    const counts: Record<string, number> = {};
    autoTile(painted, "xz", "area").forEach((sides) => {
      const shape = tileShape(sides, "area");
      counts[shape] = (counts[shape] ?? 0) + 1;
    });
    assertEquals(counts, { outerCorner: 4, edge: 72, center: 324 });
    stack.undo();
    assertEquals(cells(), []);
  } finally {
    game.stop();
  }
});
