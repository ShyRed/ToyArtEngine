/**
 * The grass brush mode of the Kit brush and the Terrain brush on a headless session (M21 §12.4):
 * a stroke over a field paints its density as one undo step, Alt erases, and a first stroke
 * without a field asks `editor.grass.createField` and, on yes, adds a field and paints it.
 */

import { assert, assertEquals } from "@std/assert";
import type { HeadlessGame } from "@toyart/engine";
import { decodeGrassDensity } from "@toyart/procgen";
import { entityByUid } from "../commands/entity_values.ts";
import { spawnEntitiesCommand } from "../commands/entity_commands.ts";
import type { EditorPointerEvent, EditorTool } from "../extensions/define_extension.ts";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { kitBrushState } from "../kit_brush/kit_brush_state.ts";
import { KIT_BRUSH_TOOL } from "../kit_brush/kit_brush_tool.ts";
import { createEditorSession, type EditorSession } from "../session/editor_session.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { terrainBrushState } from "../terrain_brush/terrain_brush_state.ts";
import { TERRAIN_BRUSH_TOOL } from "../terrain_brush/terrain_brush_tool.ts";
import { GRASS_CREATE_FIELD } from "./grass_brush_state.ts";
import { grassFieldEntry } from "./grass_commands.ts";

const PX_PER_M = 10;

/** A session whose renderer casts straight-down rays: canvas (x, y) looks at (x/10, y/10). */
function topDownSession(game: HeadlessGame): EditorSession {
  const renderer = {
    backend: "none",
    canvas: null,
    screenRay(
      x: number,
      y: number,
      out: { origin: { x: number; y: number; z: number }; direction: typeof out.origin },
    ) {
      Object.assign(out.origin, { x: x / PX_PER_M, y: 50, z: y / PX_PER_M });
      Object.assign(out.direction, { x: 0, y: -1, z: 0 });
      return true;
    },
  };
  return createEditorSession(testHost(game, { renderer: renderer as never }));
}

function at(x: number, z: number, extra: Partial<EditorPointerEvent> = {}): EditorPointerEvent {
  return {
    x: x * PX_PER_M,
    y: z * PX_PER_M,
    buttons: 1,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    ...extra,
  };
}

function stroke(
  tool: EditorTool,
  session: EditorSession,
  points: readonly EditorPointerEvent[],
): void {
  const context = sessionInternals(session).context;
  tool.onPointerDown!(points[0], context);
  for (const point of points.slice(1)) tool.onPointerMove!(point, context);
  tool.onPointerUp!(points[points.length - 1], context);
}

function density(game: HeadlessGame, uid: string): Uint8Array {
  const decoded = decodeGrassDensity(entityByUid(game.world, uid)!.grassField!);
  if (!decoded.ok) throw new Error("decode");
  return decoded.grid.cells;
}

const sum = (cells: Uint8Array) => cells.reduce((total, value) => total + value, 0);

Deno.test("Kit brush grass mode: a stroke over a field is one undo step; Alt erases", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game);
    session.commands.run(
      spawnEntitiesCommand([grassFieldEntry("grass-1", { x: 4, y: 0, z: 4 }, 4)]),
    );
    game.world.flush();
    kitBrushState(session).mode.value = "grass";
    stroke(KIT_BRUSH_TOOL, session, [at(2, 4), at(3, 4), at(4, 4), at(5, 4), at(6, 4)]);
    const painted = sum(density(game, "grass-1"));
    assert(painted > 0);
    assertEquals(session.commands.history().at(-1), "Paint Grass");
    const steps = session.commands.history().length;

    stroke(KIT_BRUSH_TOOL, session, [at(4, 4, { altKey: true })]);
    assert(sum(density(game, "grass-1")) < painted);
    assertEquals(session.commands.history().at(-1), "Erase Grass");
    assertEquals(session.commands.history().length, steps + 1);
    session.commands.undo();
    assertEquals(sum(density(game, "grass-1")), painted);
  } finally {
    game.stop();
  }
});

Deno.test("Terrain brush grass mode: without a field the first stroke asks, then adds and paints one", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game);
    terrainBrushState(session).grass.value = true;
    const ui = sessionInternals(session).ui;
    const context = sessionInternals(session).context;
    TERRAIN_BRUSH_TOOL.onPointerDown!(at(10, -3), context);
    TERRAIN_BRUSH_TOOL.onPointerUp!(at(10, -3), context);
    const dialog = ui.dialog.peek() as
      | { name: string; title: string; resolve(v: boolean): void }
      | null;
    assertEquals(dialog?.name, "confirm");
    assert(dialog!.title.includes(GRASS_CREATE_FIELD));
    dialog!.resolve(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const field = entityByUid(game.world, "grass-1")?.grassField;
    assertEquals(field?.size, { x: 3, y: 3 });
    assert(sum(density(game, "grass-1")) > 0);
    assertEquals(session.commands.history(), ["Paint Grass"]);
    session.commands.undo();
    assertEquals(entityByUid(game.world, "grass-1"), undefined);
  } finally {
    game.stop();
  }
});

Deno.test("grass mode: declining the question or erasing on bare ground changes nothing", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game);
    kitBrushState(session).mode.value = "grass";
    const ui = sessionInternals(session).ui;
    stroke(KIT_BRUSH_TOOL, session, [at(1, 1, { altKey: true })]);
    assertEquals(ui.dialog.peek(), null);
    stroke(KIT_BRUSH_TOOL, session, [at(1, 1)]);
    (ui.dialog.peek() as { resolve(v: boolean): void }).resolve(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assertEquals(session.commands.history(), []);
  } finally {
    game.stop();
  }
});
