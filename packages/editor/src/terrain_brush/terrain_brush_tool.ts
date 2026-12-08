/**
 * The Terrain brush (EDT-10, M13 contract §16.1): an {@link EditorTool} `terrainBrush` (toolbar
 * "Terrain", shortcut `T`) that sculpts and paints the Game World's terrain through
 * `EditorOpenWorldSeam.editTerrain`.
 *
 * - The point under the pointer comes from the screen ray marched against the seam's edited
 *   terrain height (`terrain_pick.ts`); the overlay draws the brush circle on the terrain.
 * - A drag is one stroke (`terrain_stroke.ts`): applied at most every 100 ms, flatten's target
 *   taken at pointer down.
 * - Strokes are Game World edits the server computes; they are not Level document edits, so they
 *   have no undo step.
 * - Without an Open World seam or terrain under the cursor the panel shows TAE9613.
 * - In `grass` mode (M21 §12.4) the brush paints a Level's Grass Field density through undoable
 *   Editor Commands instead (`grass_brush/grass_brush_stroke.ts`); it needs no Open World.
 *
 * @module
 */

import { h, type VNode } from "preact";
import type { Vec3 } from "@toyart/core";
import type { EditorContext, EditorTool } from "../extensions/define_extension.ts";
import { rendererProjection } from "../gizmos/current_gizmo.ts";
import type { Ray } from "../gizmos/gizmo_math.ts";
import { EDITOR_ACCENT } from "../gizmos/snapping.ts";
import type { EditorOpenWorldSeam } from "../open_world_seam.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { type TerrainBrushState, terrainBrushState } from "./terrain_brush_state.ts";
import { brushCircle, terrainUnderRay } from "./terrain_pick.ts";
import {
  grassBrushOverlay,
  grassPointerDown,
  grassPointerMove,
  grassPointerUp,
} from "../grass_brush/grass_brush_stroke.ts";
import {
  beginTerrainStroke,
  BROWSER_STROKE_CLOCK,
  showUnavailable,
  type StrokeClock,
  type TerrainStroke,
} from "./terrain_stroke.ts";

/** Colour of the circle while lowering. */
const LOWER_COLOR = "#E5484D";

const strokes = new WeakMap<object, TerrainStroke>();
const clocks = new WeakMap<object, StrokeClock>();

/** Replaces the stroke clock of `session` (tests drive time by hand). */
export function setTerrainStrokeClock(session: object, clock: StrokeClock): void {
  clocks.set(session, clock);
}

/** The stroke in progress in `session`, or null (tests await its answers). */
export function currentTerrainStroke(session: object): TerrainStroke | null {
  return strokes.get(session) ?? null;
}

/** The World ray under canvas point (x, y), or null without the render seam. */
function rayAt(context: EditorContext, x: number, y: number): Ray | null {
  const out = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  return context.host.renderer.screenRay?.(x, y, out) === true ? out : null;
}

/** The terrain point under (x, y), or null. */
function terrainAt(
  context: EditorContext,
  seam: EditorOpenWorldSeam,
  x: number,
  y: number,
): Vec3 | null {
  const ray = rayAt(context, x, y);
  return ray === null ? null : terrainUnderRay(ray, (px, pz) => seam.heightAt(px, pz));
}

/** Updates the hover point; returns it (null without a seam or terrain). */
function hoverAt(context: EditorContext, state: TerrainBrushState, x: number, y: number) {
  const seam = context.host.openWorld;
  const point = seam === undefined ? null : terrainAt(context, seam, x, y);
  state.hover.value = point;
  return point;
}

/** The brush circle projected to the screen. */
function brushOverlay(context: EditorContext): VNode | null {
  const internals = sessionInternals(context.session);
  const state = terrainBrushState(context.session);
  const seam = context.host.openWorld;
  const center = state.hover.value;
  void internals.camera.view.value; // redraw after camera moves
  if (seam === undefined || center === null) return null;
  const project = rendererProjection(internals);
  if (project === null) return null;
  const points = brushCircle(center, state.radius.value, (x, z) => seam.heightAt(x, z))
    .map(project);
  if (points.some((point) => point === null)) return null;
  const color = state.mode.value === "lower" ? LOWER_COLOR : EDITOR_ACCENT;
  const circle = h("polygon", {
    "data-editor-terrain-brush": state.mode.value,
    points: points.map((point) => `${point!.x},${point!.y}`).join(" "),
    fill: color,
    "fill-opacity": 0.12,
    stroke: color,
    "stroke-width": 2,
  });
  return circle as unknown as VNode;
}

/** The Terrain brush tool. */
export const TERRAIN_BRUSH_TOOL: EditorTool = {
  name: "terrainBrush",
  title: "Terrain",
  shortcut: "KeyT",
  onPointerDown(event, context) {
    const state = terrainBrushState(context.session);
    if (state.grass.value) {
      void grassPointerDown(event, context);
      return;
    }
    const seam = context.host.openWorld;
    if (seam === undefined) {
      showUnavailable(state, "the Game is not in a Room");
      return;
    }
    const point = hoverAt(context, state, event.x, event.y);
    if (point === null) {
      showUnavailable(state, "there is no terrain under the cursor");
      return;
    }
    if (state.mode.peek() === "paint" && state.material.peek() === "") {
      state.material.value = seam.materialsAt(point.x, point.z)[0] ?? "";
    }
    strokes.get(context.session)?.end();
    strokes.set(
      context.session,
      beginTerrainStroke({
        seam,
        state,
        start: point,
        clock: clocks.get(context.session) ?? BROWSER_STROKE_CLOCK,
      }),
    );
  },
  onPointerMove(event, context) {
    const state = terrainBrushState(context.session);
    if (state.grass.value) {
      grassPointerMove(event, context);
      return;
    }
    const point = hoverAt(context, state, event.x, event.y);
    const stroke = strokes.get(context.session);
    if (stroke === undefined || point === null || (event.buttons & 1) === 0) return;
    stroke.move(point);
  },
  onPointerUp(_event, context) {
    grassPointerUp(context);
    const stroke = strokes.get(context.session);
    if (stroke === undefined) return;
    stroke.end();
  },
  overlay: (context) =>
    terrainBrushState(context.session).grass.value
      ? grassBrushOverlay(context)
      : brushOverlay(context),
};
