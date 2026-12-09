/**
 * The grass brush commands (M21 §12.4): a stroke of dabs inside one gesture is one undo step,
 * paint and erase change the density grid, undo and redo restore it exactly, and a new field
 * covers the brush area and starts empty.
 */

import { assert, assertEquals } from "@std/assert";
import { decodeGrassDensity } from "@toyart/procgen";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { spawnEntitiesCommand } from "../commands/entity_commands.ts";
import { headlessGame } from "../editor_test_support.ts";
import { grassFieldEntry, paintGrassCommand } from "./grass_commands.ts";

const FIELD = "grass-1";

/** A started game with a new 4 × 4 m Grass Field at (2, 0, 3) and a command stack. */
async function fieldGame() {
  const game = await headlessGame();
  const stack = createCommandStack(game.world);
  stack.run(
    spawnEntitiesCommand([grassFieldEntry(FIELD, { x: 2, y: 0, z: 3 }, 1.6)], `Add ${FIELD}`),
  );
  game.world.flush();
  const field = () => entityByUid(game.world, FIELD)!.grassField!;
  const cells = () => {
    const decoded = decodeGrassDensity(field());
    if (!decoded.ok) throw new Error("decode");
    return decoded.grid.cells;
  };
  return { game, stack, field, cells };
}

const sum = (cells: Uint8Array) => cells.reduce((total, value) => total + value, 0);

Deno.test("a new Grass Field covers the brush area and starts empty", async () => {
  const { game, field, cells } = await fieldGame();
  try {
    assertEquals(field().size, { x: 4, y: 4 });
    assertEquals(field().density.cellM, 0.5);
    assertEquals(cells().length, 64);
    assertEquals(sum(cells()), 0);
  } finally {
    game.stop();
  }
});

Deno.test("a stroke of merged dabs is one undo step; undo and redo restore the grid exactly", async () => {
  const { game, stack, field, cells } = await fieldGame();
  try {
    const before = field().density.data;
    const stroke = stack.beginGesture("Paint Grass");
    stack.run(paintGrassCommand(FIELD, [{ x: -1, z: 0, radius: 1, strength: 1 }]));
    stack.run(paintGrassCommand(FIELD, [{ x: 0, z: 0, radius: 1, strength: 1 }]));
    stack.run(paintGrassCommand(FIELD, [{ x: 1, z: 0, radius: 1, strength: 1 }]));
    stroke.end();
    const painted = field().density.data;
    assert(sum(cells()) > 0);
    assertEquals(stack.history(), [`Add ${FIELD}`, "Paint Grass"]);
    stack.undo();
    assertEquals(field().density.data, before);
    stack.redo();
    assertEquals(field().density.data, painted);
  } finally {
    game.stop();
  }
});

Deno.test("erasing lowers the density under the brush only; separate strokes are separate steps", async () => {
  const { game, stack, field, cells } = await fieldGame();
  try {
    stack.run(paintGrassCommand(FIELD, [{ x: 0, z: 0, radius: 3, strength: 1 }]));
    const full = cells().slice();
    stack.run(paintGrassCommand(FIELD, [{ x: -1.5, z: -1.5, radius: 0.6, strength: -1 }]));
    const erased = cells();
    assert(erased[0] < full[0], "the −X −Z corner cell lost grass");
    assertEquals(erased[63], full[63], "the far corner kept its grass");
    assertEquals(stack.history(), [`Add ${FIELD}`, "Paint Grass", "Erase Grass"]);
    stack.undo();
    assertEquals(cells(), full);
    assertEquals(field().density.cellM, 0.5);
  } finally {
    game.stop();
  }
});
