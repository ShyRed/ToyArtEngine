/**
 * The Kit brush tool on a headless session (M11 §13.1): a stroke creates the grid Entity and fills
 * the cells along the pointer path as one undo step, Alt erases, R and the brackets change the
 * rotation and the layer, and the test hook reports the brush.
 */

import { assertEquals } from "@std/assert";
import type { HeadlessGame } from "@toyart/engine";
import { entityByUid } from "../commands/entity_values.ts";
import type { EditorPointerEvent } from "../extensions/define_extension.ts";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { createEditorSession, type EditorSession } from "../session/editor_session.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { kitBrushState } from "./kit_brush_state.ts";
import { KIT_BRUSH_TOOL } from "./kit_brush_tool.ts";

/** Pixels per meter of the fake top-down view: canvas (x, y) looks straight down at (x/10, y/10). */
const PX_PER_M = 10;

/** A session whose renderer casts straight-down rays (an orthographic top view). */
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

/** A pointer event at the centre of cell (x, z) of a 1 m grid. */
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

/** Presses at `from`, drags through `through` and releases. */
function stroke(session: EditorSession, points: readonly EditorPointerEvent[]): void {
  const context = sessionInternals(session).context;
  KIT_BRUSH_TOOL.onPointerDown!(points[0], context);
  for (const point of points.slice(1)) KIT_BRUSH_TOOL.onPointerMove!(point, context);
  KIT_BRUSH_TOOL.onPointerUp!(points[points.length - 1], context);
}

const UID = "kit-kit-stone-path-1";

Deno.test("a stroke creates the grid and fills the path between samples as one undo step", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game);
    kitBrushState(session).kit.value = "kit.stone-path";
    stroke(session, [at(0, 0), at(4, 0), at(4, 2)]);
    const grid = entityByUid(game.world, UID)?.kitGrid;
    assertEquals(grid?.kit, "kit.stone-path");
    assertEquals(grid?.plane, "xz");
    assertEquals(grid?.cells.map((c) => `${c.x},${c.z}`), [
      "0,0",
      "1,0",
      "2,0",
      "3,0",
      "4,0",
      "4,1",
      "4,2",
    ]);
    assertEquals(session.commands.history(), ["Paint Kit Pieces"]);
    assertEquals(session.testHooks.kitBrush().lastCells.length, 7);

    stroke(session, [at(1, 0, { altKey: true }), at(3, 0, { altKey: true })]);
    assertEquals(entityByUid(game.world, UID)?.kitGrid?.cells.length, 4);
    assertEquals(session.commands.history().length, 2);

    session.commands.undo();
    assertEquals(entityByUid(game.world, UID)?.kitGrid?.cells.length, 7);
    session.commands.undo();
    assertEquals(entityByUid(game.world, UID), undefined, "the stroke that created it is undone");
  } finally {
    game.stop();
  }
});

Deno.test("without a Kit Set or with erase on an empty Level the brush changes nothing", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game);
    stroke(session, [at(0, 0), at(2, 0)]);
    assertEquals(session.commands.history(), []);
    const state = kitBrushState(session);
    state.kit.value = "kit.hedge";
    state.mode.value = "erase";
    stroke(session, [at(0, 0), at(2, 0)]);
    assertEquals(session.commands.canUndo.value, false);
  } finally {
    game.stop();
  }
});

Deno.test("R rotates, brackets change the layer; painted cells carry them", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game);
    const context = sessionInternals(session).context;
    const key = (code: string, ctrlKey = false) =>
      KIT_BRUSH_TOOL.onKeyDown!(
        { code, ctrlKey, shiftKey: false, altKey: false, metaKey: false },
        context,
      );
    const state = kitBrushState(session);
    state.kit.value = "kit.stone-path";
    state.piece.value = "ramp";
    assertEquals([key("KeyR"), key("KeyR"), key("BracketRight"), key("KeyQ")], [
      true,
      true,
      true,
      false,
    ]);
    assertEquals(key("KeyR", true), false, "Control+R is not the brush's");
    stroke(session, [at(1, 1)]);
    const cells = entityByUid(game.world, UID)?.kitGrid?.cells;
    assertEquals(cells, [{ x: 1, y: 1, z: 1, piece: "ramp", rotation: 2 }]);
    key("BracketLeft");
    key("BracketLeft");
    assertEquals(session.testHooks.kitBrush(), {
      kit: "kit.stone-path",
      mode: "paint",
      layer: -1,
      plane: "xz",
      lastCells: [{ x: 1, y: 1, z: 1 }],
      hover: { x: 1, y: 1, z: 1 },
    });
  } finally {
    game.stop();
  }
});

Deno.test("moving without a pressed button only updates the hover cell", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game);
    const state = kitBrushState(session);
    state.kit.value = "kit.stone-path";
    KIT_BRUSH_TOOL.onPointerMove!(at(3, -2, { buttons: 0 }), sessionInternals(session).context);
    assertEquals(state.hover.value, { x: 3, y: 0, z: -2 });
    assertEquals(session.commands.canUndo.value, false);
  } finally {
    game.stop();
  }
});
