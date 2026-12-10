/**
 * The Kit brush (EDT-09, M11 contract §13.1, ADR 0080): an {@link EditorTool} `kitBrush`
 * (toolbar "Kit brush", shortcut `B`) that paints and erases cells of a `kitGrid` Component.
 *
 * - The cell under the pointer comes from the screen ray and the paint plane (`brush_plane.ts`).
 * - A stroke (pointer down to up) is one undo step: `commands.beginGesture("Paint Kit Pieces")`
 *   around mergeable `setKitCellsCommand`s; a drag fills the cells between samples (Bresenham).
 * - Without a grid for the Kit Set and plane (and depth layer), the first painting stroke creates
 *   one with `allocateStableId(world, "kit-<kit name>")`.
 * - `Alt` while pressing erases; `R` cycles the rotation; `[` and `]` change the height layer.
 *
 * - Mode `grass` (M21 §12.4) delegates to the grass brush (`grass_brush/grass_brush_stroke.ts`).
 *
 * The brush edits `kitGrid` and `grassField` Component data only, never render state.
 *
 * @module
 */

import { h, type VNode } from "preact";
import type { KitCellKey } from "@toyart/procgen";
import { commandLabels } from "../commands/command_labels.ts";
import type { EditorContext, EditorTool } from "../extensions/define_extension.ts";
import { rendererProjection } from "../gizmos/current_gizmo.ts";
import type { Ray } from "../gizmos/gizmo_math.ts";
import { EDITOR_ACCENT } from "../gizmos/snapping.ts";
import { reservedIds } from "../prefab_editing/prefab_actions.tsx";
import { contentTools } from "../save/content_tools.ts";
import { type SessionInternals, sessionInternals } from "../session/editor_state.ts";
import {
  cellCorners,
  cellUnderRay,
  DEFAULT_LAYER_HEIGHT_M,
  findKitGrid,
  type KitGridTarget,
  planeOfPerspective,
} from "./brush_plane.ts";
import { type KitBrushState, kitBrushState, kitCellSize } from "./kit_brush_state.ts";
import { cellKey, cellLine, type KitCell, type KitPlane, sortedCellKeys } from "./kit_cells.ts";
import { kitGridEntry, setKitCellsCommand } from "./kit_commands.ts";
import {
  grassBrushOverlay,
  grassPointerDown,
  grassPointerMove,
  grassPointerUp,
} from "../grass_brush/grass_brush_stroke.ts";

/** Colour of the hover outline while erasing. */
const ERASE_COLOR = "#E5484D";

/** One stroke in progress. */
interface Stroke {
  readonly gesture: { end(): void; cancel(): void };
  readonly erase: boolean;
  /** The grid painted into; null until the first painted cell creates one. */
  target: KitGridTarget | null;
  last: KitCellKey;
  readonly touched: Map<string, KitCellKey>;
}

const strokes = new WeakMap<SessionInternals, Stroke>();

/** The paint plane and depth of the Edit State. */
function planeOf(internals: SessionInternals): { plane: KitPlane; depth: number } {
  const plane = planeOfPerspective(internals.perspective());
  return { plane, depth: plane === "xy" ? internals.ui.layerDepth.value : 0 };
}

/** The grid the brush paints into, or where a new one would be (not yet created). */
function brushTarget(internals: SessionInternals, kit: string): {
  readonly target: KitGridTarget;
  readonly exists: boolean;
} {
  const world = internals.host.world;
  const { plane, depth } = planeOf(internals);
  const found = findKitGrid(world, kit, plane, depth);
  if (found !== null) return { target: found, exists: true };
  return {
    exists: false,
    target: {
      uid: "",
      origin: { x: 0, y: 0, z: depth },
      plane,
      cellSize: kitCellSize(world, kit),
      layerHeight: DEFAULT_LAYER_HEIGHT_M,
    },
  };
}

/** The World ray under canvas point (x, y), or null without the render seam. */
function rayAt(internals: SessionInternals, x: number, y: number): Ray | null {
  const out = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  return internals.host.renderer.screenRay?.(x, y, out) === true ? out : null;
}

/** The cell under (x, y) for the current Kit Set, or null. */
function cellAt(internals: SessionInternals, state: KitBrushState, x: number, y: number) {
  const kit = state.kit.value;
  const ray = rayAt(internals, x, y);
  if (kit === null || ray === null) return null;
  const { target } = brushTarget(internals, kit);
  return cellUnderRay(ray, target, state.layer.value);
}

/** Creates the grid of the stroke's Kit Set (one command inside the stroke's gesture). */
function createGrid(context: EditorContext, internals: SessionInternals, kit: string) {
  const { target } = brushTarget(internals, kit);
  const uid = contentTools().allocateStableId(
    internals.host.world,
    `kit-${kit}`,
    reservedIds(context),
  );
  context.session.commands.run(
    contentTools().spawnEntitiesCommand(
      [kitGridEntry({ ...target, uid, kit, depth: target.origin.z })],
      commandLabels.addKitGrid(),
    ),
  );
  return { ...target, uid };
}

/** Paints or erases `cells` in the stroke's grid. */
function applyCells(
  context: EditorContext,
  internals: SessionInternals,
  state: KitBrushState,
  stroke: Stroke,
  cells: readonly KitCellKey[],
): void {
  const kit = state.kit.value;
  if (kit === null || cells.length === 0) return;
  if (stroke.target === null) {
    if (stroke.erase) return; // nothing to erase from
    stroke.target = createGrid(context, internals, kit);
  }
  for (const cell of cells) stroke.touched.set(cellKey(cell), cell);
  if (stroke.erase) {
    context.session.commands.run(setKitCellsCommand(stroke.target.uid, [], cells));
    return;
  }
  const painted: KitCell[] = cells.map((cell) => ({
    ...cell,
    piece: state.piece.value,
    rotation: state.rotation.value,
  }));
  context.session.commands.run(setKitCellsCommand(stroke.target.uid, painted, []));
}

/** The hover outline: the cell's square projected to the screen. */
function hoverOutline(context: EditorContext): VNode | null {
  const internals = sessionInternals(context.session);
  const state = kitBrushState(context.session);
  const cell = state.hover.value;
  const kit = state.kit.value;
  void internals.camera.view.value; // redraw after camera moves
  void internals.changes.value; // and after commands (a grid may have been created)
  if (cell === null || kit === null) return null;
  const project = rendererProjection(internals);
  if (project === null) return null;
  const corners = cellCorners(cell, brushTarget(internals, kit).target).map(project);
  if (corners.some((corner) => corner === null)) return null;
  const color = state.mode.value === "erase" ? ERASE_COLOR : EDITOR_ACCENT;
  const outline = h("polygon", {
    "data-editor-kit-cell": cellKey(cell),
    points: corners.map((corner) => `${corner!.x},${corner!.y}`).join(" "),
    fill: color,
    "fill-opacity": 0.18,
    stroke: color,
    "stroke-width": 2,
  });
  return outline as unknown as VNode;
}

/** The Kit brush tool. */
export const KIT_BRUSH_TOOL: EditorTool = {
  name: "kitBrush",
  title: "Kit brush",
  shortcut: "KeyB",
  capturesAltDrag: true,
  onPointerDown(event, context) {
    const internals = sessionInternals(context.session);
    const state = kitBrushState(context.session);
    if (state.mode.value === "grass") {
      void grassPointerDown(event, context);
      return;
    }
    const kit = state.kit.value;
    const cell = cellAt(internals, state, event.x, event.y);
    state.hover.value = cell;
    if (kit === null || cell === null) return;
    const { target, exists } = brushTarget(internals, kit);
    const stroke: Stroke = {
      gesture: context.session.commands.beginGesture(commandLabels.paintKitPieces()),
      erase: state.mode.value === "erase" || event.altKey,
      target: exists ? target : null,
      last: cell,
      touched: new Map(),
    };
    strokes.set(internals, stroke);
    applyCells(context, internals, state, stroke, [cell]);
  },
  onPointerMove(event, context) {
    const internals = sessionInternals(context.session);
    const state = kitBrushState(context.session);
    if (state.mode.value === "grass") {
      grassPointerMove(event, context);
      return;
    }
    const cell = cellAt(internals, state, event.x, event.y);
    state.hover.value = cell;
    const stroke = strokes.get(internals);
    if (stroke === undefined || cell === null || (event.buttons & 1) === 0) return;
    if (cellKey(cell) === cellKey(stroke.last)) return;
    const line = cellLine(stroke.last, cell, planeOf(internals).plane).slice(1);
    stroke.last = cell;
    applyCells(context, internals, state, stroke, line);
  },
  onPointerUp(_event, context) {
    grassPointerUp(context);
    const internals = sessionInternals(context.session);
    const stroke = strokes.get(internals);
    if (stroke === undefined) return;
    strokes.delete(internals);
    stroke.gesture.end();
    kitBrushState(context.session).lastCells.value = sortedCellKeys([...stroke.touched.values()]);
  },
  onKeyDown(event, context) {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const state = kitBrushState(context.session);
    switch (event.code) {
      case "KeyR":
        state.rotation.value = (state.rotation.peek() + 1) % 4;
        return true;
      case "BracketLeft":
        state.layer.value = state.layer.peek() - 1;
        return true;
      case "BracketRight":
        state.layer.value = state.layer.peek() + 1;
        return true;
      default:
        return false;
    }
  },
  overlay: (context) =>
    kitBrushState(context.session).mode.value === "grass"
      ? grassBrushOverlay(context)
      : hoverOutline(context),
};

/** The plane the brush paints on in `context`'s Edit State (the test hook reports it). */
export function kitBrushPlane(context: EditorContext): KitPlane {
  return planeOf(sessionInternals(context.session)).plane;
}
