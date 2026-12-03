/**
 * The Terrain brush tool and panel on a headless session (M13 §16.1): the tool is built in with
 * shortcut T, a drag sends brushes centred on the terrain under the cursor through the seam,
 * without a seam or terrain the panel shows TAE9613, paint picks the Chunk's first material,
 * refusals reach the Problems list, the circle preview follows the cursor, and the panel says
 * strokes have no undo.
 */

import { assert, assertEquals } from "@std/assert";
import type { VNode } from "preact";
import type { HeadlessGame } from "@toyart/engine";
import type { EditorPointerEvent } from "../extensions/define_extension.ts";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { BUILT_IN_PANEL_NAMES } from "../extensions/extension_registry.ts";
import type { EditorOpenWorldSeam } from "../open_world_seam.ts";
import { fakeOpenWorldSeam, manualClock } from "../open_world_test_support.ts";
import { contentStateOf } from "../save/content_state.ts";
import { createEditorSession, type EditorSession } from "../session/editor_session.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { TERRAIN_NO_UNDO_NOTE, TerrainBrushView } from "./terrain_brush_panel.tsx";
import { terrainBrushState } from "./terrain_brush_state.ts";
import {
  currentTerrainStroke,
  setTerrainStrokeClock,
  TERRAIN_BRUSH_TOOL,
} from "./terrain_brush_tool.ts";

/** Pixels per meter of the fake top-down view: canvas (x, y) looks straight down at (x/10, y/10). */
const PX_PER_M = 10;

/** A session whose renderer casts straight-down rays and projects top-down. */
function topDownSession(game: HeadlessGame, seam?: EditorOpenWorldSeam): EditorSession {
  type Point = { x: number; y: number; z: number };
  const renderer = {
    backend: "none",
    canvas: null,
    screenRay(x: number, y: number, out: { origin: Point; direction: Point }) {
      Object.assign(out.origin, { x: x / PX_PER_M, y: 50, z: y / PX_PER_M });
      Object.assign(out.direction, { x: 0, y: -1, z: 0 });
      return true;
    },
    projectPoint(point: Point, out: { x: number; y: number }) {
      out.x = point.x * PX_PER_M;
      out.y = point.z * PX_PER_M;
      return true;
    },
  };
  return createEditorSession(
    testHost(game, {
      renderer: renderer as never,
      ...(seam === undefined ? {} : { openWorld: seam }),
    }),
  );
}

/** A pointer event over World (x, z). */
function at(x: number, z: number, buttons = 1): EditorPointerEvent {
  return {
    x: x * PX_PER_M,
    y: z * PX_PER_M,
    buttons,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
  };
}

/** Every string in a VNode tree (components are not rendered). */
function texts(node: unknown): string[] {
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node === null || typeof node !== "object") return [];
  const props = (node as VNode<{ children?: unknown }>).props;
  return props === undefined ? [] : texts(props.children);
}

Deno.test("the Terrain brush and the World Map are built in; T selects the brush", async () => {
  const game = await headlessGame();
  try {
    const { extensions } = sessionInternals(createEditorSession(testHost(game)));
    const tool = extensions.tools.find((candidate) => candidate.name === "terrainBrush");
    assertEquals([tool?.title, tool?.shortcut], ["Terrain", "KeyT"]);
    const panels = extensions.panels.map((panel) => panel.name);
    assert(panels.includes("terrain") && panels.includes("worldMap"), panels.join());
    // Reserved: extensions cannot reuse the names (TAE9604).
    assert(BUILT_IN_PANEL_NAMES.includes("terrain") && BUILT_IN_PANEL_NAMES.includes("worldMap"));
  } finally {
    game.stop();
  }
});

Deno.test("a drag sends brushes centred on the terrain under the cursor", async () => {
  const game = await headlessGame();
  try {
    const seam = fakeOpenWorldSeam({ height: () => 5 });
    const session = topDownSession(game, seam);
    const clock = manualClock();
    setTerrainStrokeClock(session, clock);
    const context = sessionInternals(session).context;
    TERRAIN_BRUSH_TOOL.onPointerDown!(at(10, 4), context);
    clock.advance(50);
    TERRAIN_BRUSH_TOOL.onPointerMove!(at(12, 4), context);
    clock.advance(50);
    TERRAIN_BRUSH_TOOL.onPointerMove!(at(14, 4), context);
    TERRAIN_BRUSH_TOOL.onPointerUp!(at(14, 4, 0), context);
    clock.advance(100);
    await currentTerrainStroke(session)!.settled();
    assertEquals(
      seam.brushes.map((brush) => [brush.mode, brush.center.x, brush.center.y, brush.center.z]),
      [["raise", 10, 5, 4], ["raise", 12, 5, 4], ["raise", 14, 5, 4]],
    );
    assertEquals(session.commands.history(), []); // Game World edits: no undo step
  } finally {
    game.stop();
  }
});

Deno.test("without a seam or terrain under the cursor the panel shows TAE9613", async () => {
  const game = await headlessGame();
  try {
    const offline = topDownSession(game);
    TERRAIN_BRUSH_TOOL.onPointerDown!(at(1, 1), sessionInternals(offline).context);
    assert(terrainBrushState(offline).notice.value?.startsWith("TAE9613"));

    const seam = fakeOpenWorldSeam({ height: () => null });
    const empty = topDownSession(game, seam);
    TERRAIN_BRUSH_TOOL.onPointerDown!(at(1, 1), sessionInternals(empty).context);
    const notice = terrainBrushState(empty).notice.value;
    assert(notice?.includes("no terrain under the cursor"), String(notice));
    assertEquals(seam.brushes, []);
  } finally {
    game.stop();
  }
});

Deno.test("paint starts with the Chunk's first material", async () => {
  const game = await headlessGame();
  try {
    const seam = fakeOpenWorldSeam({ materials: ["moss", "rock"] });
    const session = topDownSession(game, seam);
    terrainBrushState(session).mode.value = "paint";
    TERRAIN_BRUSH_TOOL.onPointerDown!(at(3, 3), sessionInternals(session).context);
    assertEquals(seam.brushes[0].material, "moss");
    assertEquals(terrainBrushState(session).material.value, "moss");
  } finally {
    game.stop();
  }
});

Deno.test("a refused brush shows in the Problems list", async () => {
  const game = await headlessGame();
  try {
    const seam = fakeOpenWorldSeam();
    seam.answers.push({
      ok: false,
      code: "TAE8951",
      key: "engine.errors.editNotAllowed",
      text: "You cannot build or sculpt here.",
    });
    const session = topDownSession(game, seam);
    const context = sessionInternals(session).context;
    TERRAIN_BRUSH_TOOL.onPointerDown!(at(3, 3), context);
    await currentTerrainStroke(session)!.settled();
    const state = contentStateOf(context);
    state.refreshProblems();
    const problem = state.problems.value.find((candidate) => candidate.code === "TAE8951");
    assertEquals(problem?.message, "You cannot build or sculpt here.");
  } finally {
    game.stop();
  }
});

Deno.test("the circle preview follows the cursor on the terrain", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game, fakeOpenWorldSeam());
    const context = sessionInternals(session).context;
    assertEquals(TERRAIN_BRUSH_TOOL.overlay!(context), null);
    terrainBrushState(session).radius.value = 2;
    TERRAIN_BRUSH_TOOL.onPointerMove!(at(10, 10, 0), context);
    const overlay = TERRAIN_BRUSH_TOOL.overlay!(context) as VNode<Record<string, unknown>>;
    assertEquals(overlay.props["data-editor-terrain-brush"], "raise");
    const first = String(overlay.props.points).split(" ")[0];
    assertEquals(first, "120,100"); // (10 + 2, 10) m at 10 px per m
  } finally {
    game.stop();
  }
});

Deno.test("the panel says brush strokes cannot be undone", async () => {
  const game = await headlessGame();
  try {
    const session = topDownSession(game, fakeOpenWorldSeam());
    const view = TerrainBrushView({ context: sessionInternals(session).context });
    assert(texts(view).includes(TERRAIN_NO_UNDO_NOTE));
  } finally {
    game.stop();
  }
});
