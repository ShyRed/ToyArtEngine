/**
 * Floating Origin Recenters (M13 §6.2, WLD-07, ADR 0088): System `engine.recenter`, first in
 * `preTick`, moves the `floatingOrigin` Resource to the focus rounded to the tile once the focus is
 * more than the threshold away in x or z, at most once per Tick, and emits `recentered`. World
 * Positions never change: physics shifts its bodies in the same Tick's `physics.sync`, render
 * re-places its objects in the next Frame. A Level never triggers it (its Player stays near the
 * origin), but the code path is the same.
 *
 * Focus: `game.openWorld.focus` when set, else the first (lowest id) locally simulated Entity with
 * a `characterController` that is not a Remote Copy, else the active camera's Entity.
 *
 * Internal module.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  defineEvent,
  defineSystem,
  type Entity,
  type EventData,
  field,
  FLOATING_ORIGIN_TILE_M,
  type FloatingOrigin,
  type Vec3,
  type World,
} from "@toyart/core";
import type { FloatingOriginOptions } from "@toyart/world";
import { engineErrors } from "../engine_errors.ts";
import { openWorldRuntimeOf } from "./open_world_runtime.ts";
import { openWorldSourcesOf } from "./open_world_sources.ts";

/** Default distance from the origin in x or z that triggers a Recenter, m. */
export const DEFAULT_RECENTER_THRESHOLD_M = 1000;

/** Checked Floating Origin options (`createGame({ floatingOrigin })`). */
export interface ResolvedFloatingOrigin {
  readonly threshold: number;
  readonly tile: number;
}

/**
 * Fills the defaults and checks the options; TAE9024 when invalid (a tile that is not a positive
 * multiple of {@link FLOATING_ORIGIN_TILE_M}, or a threshold below half the tile).
 */
export function resolveFloatingOriginOptions(
  options: FloatingOriginOptions | undefined,
): ResolvedFloatingOrigin {
  const tile = options?.tile ?? FLOATING_ORIGIN_TILE_M;
  const threshold = options?.threshold ?? DEFAULT_RECENTER_THRESHOLD_M;
  // Shading and water are periodic over FLOATING_ORIGIN_TILE_M only (ADR 0088): a shift by any
  // other multiple of 64 m would move their patterns, so a Recenter would change pixels.
  if (!Number.isFinite(tile) || tile <= 0 || tile % FLOATING_ORIGIN_TILE_M !== 0) {
    throw engineErrors.invalidFloatingOrigin({
      reason: `tile ${tile} is not a positive multiple of ${FLOATING_ORIGIN_TILE_M} m`,
    });
  }
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold < tile / 2) {
    throw engineErrors.invalidFloatingOrigin({
      reason: `threshold ${threshold} must be > 0 and at least half the tile (${tile / 2} m)`,
    });
  }
  return { threshold, tile };
}

/** Event `recentered` (the contract's `engine.recentered`): the Floating Origin moved. */
export const Recentered = defineEvent("recentered", {
  doc:
    "The Floating Origin moved (a Recenter, M13 §6.2): World Positions are unchanged; physics and render state shifted by from − to.",
  fields: {
    from: field.vec3({ unit: "m", doc: "The previous origin." }),
    to: field.vec3({ unit: "m", doc: "The new origin (a multiple of the tile in x and z, y 0)." }),
    version: field.integer({ min: 0, doc: "The new floatingOrigin.version." }),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    recentered: EventData<typeof Recentered>;
  }
}

/** The pure target function (`@toyart/world`'s `recenterTarget`; tests swap it via the sources). */
export type RecenterTargetFunction = (
  origin: Readonly<Vec3>,
  focus: Readonly<Vec3>,
  options?: FloatingOriginOptions,
) => Vec3 | null;

const DOC =
  "Moves the Floating Origin to the focus rounded to the tile (1024 m) when the focus is more than the threshold (1000 m) away; physics shifts in this Tick, render in the next Frame.";

/** Creates `engine.recenter` for one Game. */
export function createRecenterSystem(resolved: ResolvedFloatingOrigin): AnySystemDefinition {
  const options = { threshold: resolved.threshold, tile: resolved.tile };
  return defineSystem({
    phase: "preTick",
    before: ["input.latch"],
    doc: DOC,
    queries: {
      characters: { with: ["characterController", "transform"] },
      cameras: { with: ["camera", "transform"] },
    },
    run(world, { queries, events }) {
      const focus = recenterFocus(world, queries.characters.entities, queries.cameras.entities);
      if (focus === null) return;
      const origin = world.resource("floatingOrigin");
      // The common case (and every Level): no Recenter is due, nothing is called or allocated.
      if (
        Math.abs(focus.x - origin.position.x) <= options.threshold &&
        Math.abs(focus.z - origin.position.z) <= options.threshold
      ) return;
      const next = openWorldSourcesOf(world).recenterTarget(origin.position, focus, options);
      if (next === null) return;
      const from = { x: origin.position.x, y: origin.position.y, z: origin.position.z };
      const version = moveOrigin(origin, next);
      openWorldRuntimeOf(world).recenters++;
      events.emit("recentered", { from, to: { x: next.x, y: next.y, z: next.z }, version });
    },
  });
}

/** Writes the new origin and increments the version; returns it. */
function moveOrigin(origin: FloatingOrigin, to: Readonly<Vec3>): number {
  const mutable = origin as { position: Vec3; version: number };
  mutable.position = { x: to.x, y: to.y, z: to.z };
  mutable.version++;
  return mutable.version;
}

/** The focus World Position of §6.2, or null when there is nothing to follow. */
export function recenterFocus(
  world: World,
  characters: readonly Entity[],
  cameras: readonly Entity[],
): Readonly<Vec3> | null {
  const chosen = openWorldRuntimeOf(world).focus;
  if (chosen !== null) {
    const position = world.get(chosen)?.transform?.position;
    if (position !== undefined) return position;
  }
  let character: Entity | null = null;
  for (let i = 0; i < characters.length; i++) {
    const entity = characters[i];
    if (entity.netRemote !== undefined) continue;
    if (character === null || entity.id < character.id) character = entity;
  }
  if (character !== null) return character.transform!.position;
  let camera: Entity | null = null;
  for (let i = 0; i < cameras.length; i++) {
    const entity = cameras[i];
    const data = entity.camera!;
    if (!data.active) continue;
    if (
      camera === null || data.priority > camera.camera!.priority ||
      (data.priority === camera.camera!.priority && entity.id < camera.id)
    ) camera = entity;
  }
  return camera === null ? null : camera.transform!.position;
}
