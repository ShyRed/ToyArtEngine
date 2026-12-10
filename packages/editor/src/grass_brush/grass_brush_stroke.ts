/**
 * The grass brush mode (REN-38; M21 contract §12.4) as pointer handlers the Kit brush and the
 * Terrain brush delegate to while their mode is `grass`:
 *
 * - The pointer ray meets each `grassField`'s plane (the field's height); the nearest field whose
 *   area contains the hit is the one painted. Without one the ray meets the ground plane y = 0.
 * - A stroke (pointer down to up) on a field is one undo step: a gesture around mergeable
 *   `paintGrassCommand`s, one dab at pointer down and one each time the pointer has moved a
 *   quarter of the radius. `Alt` while pressing erases.
 * - Without a field under the brush, a painting stroke asks {@link GRASS_CREATE_FIELD}; on yes a
 *   new, empty field covering the brush area is added and painted with the first dab, as one undo
 *   step.
 *
 * @module
 */

import { h, type VNode } from "preact";
import { commandLabels } from "../commands/command_labels.ts";
import type { EditorContext } from "../extensions/define_extension.ts";
import { rendererProjection } from "../gizmos/current_gizmo.ts";
import type { Ray } from "../gizmos/gizmo_math.ts";
import { EDITOR_ACCENT } from "../gizmos/snapping.ts";
import { reservedIds } from "../prefab_editing/prefab_actions.tsx";
import { contentTools } from "../save/content_tools.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { type GrassDab, grassFieldEntry, paintGrassCommand } from "./grass_commands.ts";
import {
  GRASS_BRUSH_RADIUS,
  GRASS_BRUSH_STRENGTH,
  GRASS_CREATE_FIELD,
  type GrassBrushState,
  grassBrushState,
} from "./grass_brush_state.ts";

/** Colour of the brush circle while erasing. */
const ERASE_COLOR = "#E5484D";

/** What the ray hit: a field (with the field-local point) or the bare ground. */
export interface GrassHit {
  /** World point. */
  readonly point: { readonly x: number; readonly y: number; readonly z: number };
  /** The field's Stable ID and the point relative to its centre, or null on bare ground. */
  readonly field: { readonly uid: string; readonly x: number; readonly z: number } | null;
}

interface GrassStroke {
  readonly gesture: { end(): void; cancel(): void };
  readonly uid: string;
  readonly erase: boolean;
  lastX: number;
  lastZ: number;
}

const strokes = new WeakMap<object, GrassStroke>();

/** The field (or ground) under `ray` in `world`. */
export function grassUnderRay(context: EditorContext, ray: Ray): GrassHit | null {
  const world = context.host.world;
  let best: GrassHit | null = null;
  let bestT = Infinity;
  if (world.registry.component("grassField") !== undefined) {
    for (const entity of world.query({ with: ["transform", "grassField"] })) {
      const uid = (entity as { readonly uid?: { readonly value: string } }).uid?.value;
      const position = entity.transform.position;
      const t = planeT(ray, position.y);
      if (uid === undefined || t === null || t >= bestT) continue;
      const x = ray.origin.x + ray.direction.x * t - position.x;
      const z = ray.origin.z + ray.direction.z * t - position.z;
      const size = entity.grassField.size;
      if (Math.abs(x) > size.x / 2 || Math.abs(z) > size.y / 2) continue;
      bestT = t;
      best = {
        point: { x: position.x + x, y: position.y, z: position.z + z },
        field: { uid, x, z },
      };
    }
  }
  if (best !== null) return best;
  const t = planeT(ray, 0);
  if (t === null) return null;
  return {
    point: { x: ray.origin.x + ray.direction.x * t, y: 0, z: ray.origin.z + ray.direction.z * t },
    field: null,
  };
}

/** Distance along `ray` to the plane y = `height`, or null when it never meets it ahead. */
function planeT(ray: Ray, height: number): number | null {
  if (Math.abs(ray.direction.y) < 1e-9) return null;
  const t = (height - ray.origin.y) / ray.direction.y;
  return t > 0 ? t : null;
}

/** The World ray under canvas point (x, y), or null without the render seam. */
function rayAt(context: EditorContext, x: number, y: number): Ray | null {
  const out = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  return context.host.renderer.screenRay?.(x, y, out) === true ? out : null;
}

/** Updates the hover feedback; returns the hit. */
function hoverAt(context: EditorContext, state: GrassBrushState, x: number, y: number) {
  const ray = rayAt(context, x, y);
  const hit = ray === null ? null : grassUnderRay(context, ray);
  state.hover.value = hit?.point ?? null;
  state.hoverField.value = hit?.field?.uid ?? null;
  return hit;
}

/** A dab of the current settings at a field-local point. */
function dabAt(state: GrassBrushState, erase: boolean, x: number, z: number): GrassDab {
  const radius = clamp(state.radius.peek(), GRASS_BRUSH_RADIUS);
  const strength = clamp(state.strength.peek(), GRASS_BRUSH_STRENGTH);
  return { x, z, radius, strength: erase ? -strength : strength };
}

function clamp(
  value: number,
  range: { readonly min: number; readonly max: number; readonly default: number },
) {
  return Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : range.default;
}

/** Pointer down in grass mode: starts a stroke, or asks to create a field first. */
export function grassPointerDown(
  event: { readonly x: number; readonly y: number; readonly altKey: boolean },
  context: EditorContext,
): Promise<void> {
  const state = grassBrushState(context.session);
  const hit = hoverAt(context, state, event.x, event.y);
  const erase = state.mode.peek() === "erase" || event.altKey;
  if (hit === null) return Promise.resolve();
  strokes.get(context.session)?.gesture.end();
  strokes.delete(context.session);
  if (hit.field !== null) {
    const stroke: GrassStroke = {
      gesture: context.session.commands.beginGesture(commandLabels.paintGrass(erase)),
      uid: hit.field.uid,
      erase,
      lastX: hit.field.x,
      lastZ: hit.field.z,
    };
    strokes.set(context.session, stroke);
    context.session.commands.run(
      paintGrassCommand(stroke.uid, [dabAt(state, erase, hit.field.x, hit.field.z)]),
    );
    return Promise.resolve();
  }
  if (erase) return Promise.resolve(); // nothing to erase from
  return createFieldAt(context, state, hit.point);
}

/** Asks {@link GRASS_CREATE_FIELD}; on yes adds a field around `point` and paints it. */
async function createFieldAt(
  context: EditorContext,
  state: GrassBrushState,
  point: { readonly x: number; readonly y: number; readonly z: number },
): Promise<void> {
  const internals = sessionInternals(context.session);
  const yes = await internals.confirm(
    `Create a Grass Field? (${GRASS_CREATE_FIELD})`,
    "There is no Grass Field under the brush. Add one covering the brush area and paint it?",
  );
  if (!yes) return;
  const world = context.host.world;
  const uid = contentTools().allocateStableId(world, "grass", reservedIds(context));
  const gesture = context.session.commands.beginGesture(commandLabels.paintGrass(false));
  try {
    context.session.commands.run(
      contentTools().spawnEntitiesCommand(
        [grassFieldEntry(uid, point, clamp(state.radius.peek(), GRASS_BRUSH_RADIUS))],
        commandLabels.addGrassField(),
      ),
    );
    world.flush();
    context.session.commands.run(paintGrassCommand(uid, [dabAt(state, false, 0, 0)]));
  } finally {
    gesture.end();
  }
}

/** Pointer move in grass mode: hover feedback, and a dab every quarter radius while pressed. */
export function grassPointerMove(
  event: { readonly x: number; readonly y: number; readonly buttons: number },
  context: EditorContext,
): void {
  const state = grassBrushState(context.session);
  const hit = hoverAt(context, state, event.x, event.y);
  const stroke = strokes.get(context.session);
  if (stroke === undefined || hit?.field?.uid !== stroke.uid || (event.buttons & 1) === 0) return;
  const step = clamp(state.radius.peek(), GRASS_BRUSH_RADIUS) / 4;
  if (Math.hypot(hit.field.x - stroke.lastX, hit.field.z - stroke.lastZ) < step) return;
  stroke.lastX = hit.field.x;
  stroke.lastZ = hit.field.z;
  context.session.commands.run(
    paintGrassCommand(stroke.uid, [dabAt(state, stroke.erase, hit.field.x, hit.field.z)]),
  );
}

/** Pointer up in grass mode: ends the stroke (one undo step). */
export function grassPointerUp(context: EditorContext): void {
  const stroke = strokes.get(context.session);
  if (stroke === undefined) return;
  strokes.delete(context.session);
  stroke.gesture.end();
}

/** The brush circle on the ground under the pointer, projected to the screen. */
export function grassBrushOverlay(context: EditorContext): VNode | null {
  const internals = sessionInternals(context.session);
  const state = grassBrushState(context.session);
  const center = state.hover.value;
  void internals.camera.view.value; // redraw after camera moves
  if (center === null) return null;
  const project = rendererProjection(internals);
  if (project === null) return null;
  const radius = clamp(state.radius.value, GRASS_BRUSH_RADIUS);
  const points = [];
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2;
    points.push(project({
      x: center.x + Math.cos(angle) * radius,
      y: center.y,
      z: center.z + Math.sin(angle) * radius,
    }));
  }
  if (points.some((point) => point === null)) return null;
  const color = state.mode.value === "erase" ? ERASE_COLOR : EDITOR_ACCENT;
  const circle = h("polygon", {
    "data-editor-grass-brush": state.hoverField.value ?? "",
    points: points.map((point) => `${point!.x},${point!.y}`).join(" "),
    fill: color,
    "fill-opacity": state.hoverField.value === null ? 0.04 : 0.12,
    stroke: color,
    "stroke-width": 2,
  });
  return circle as unknown as VNode;
}
