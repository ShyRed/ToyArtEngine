/**
 * The Target Assist Systems (INP-16, A11Y-07; M18 contract §12.6), both no-ops while
 * `game.targetAssist.active` is false:
 *
 * | System                    | Phase    | Work                                                       |
 * | ------------------------- | -------- | ---------------------------------------------------------- |
 * | `engine.targetAssistFace` | tick     | after `engine.playerIntent`: auto-face on an `autoFace` Action pressed without move input |
 * | `engine.targetAssistAim`  | postTick | sticky aim: the `look` Axis scale for the next latch      |
 *
 * **Auto-face** writes the Player Character's `characterIntent.move` for that Tick only, as a
 * vector of length {@link AUTO_FACE_MOVE} toward the nearest Assist Target within `rangeM`: the
 * Character Controller turns toward it as for move input, and the speed it asks for is negligible
 * (Character Intent has no facing field; this is the contract's "facing for that Tick").
 *
 * **Sticky aim** scales the `look` Axis of slot 0 by `1 − slowdown` while an Assist Target's
 * screen point lies within `radiusPx` of the canvas centre (the aim ray), through the Axis scale
 * cell, so camera rigs read the slowed value from the next latch. Browser Games only (it needs
 * the renderer's projection).
 *
 * Both allocate nothing per Tick (PERF-05).
 *
 * @module
 */

import { defineSystem, type EntityWith } from "@toyart/core";
import { type ActionName, axisScaleCell, type Input } from "@toyart/input";
import type { OverlayPoint } from "@toyart/ui";
import { assistTargetSources } from "./assist_target_sources.ts";
import { targetAssistOf } from "./target_assist.ts";

/** Length of the auto-face move vector: the controller turns, the Character barely moves. */
export const AUTO_FACE_MOVE = 1e-3;

const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });
const DEG = Math.PI / 180;
/** Projection scratch (reused). */
const point: OverlayPoint = { x: 0, y: 0, depth: 0 };
/** The scale cell of each Input seen (slot 0 in practice). */
const cells = new WeakMap<Input, Float64Array | null>();

/** System `engine.targetAssistFace`. */
export const targetAssistFaceSystem = defineSystem({
  phase: "tick",
  after: ["engine.playerIntent"],
  queries: { players: { with: ["playerInput", "characterIntent", "transform"] } },
  doc:
    "Target Assist auto-face: on an autoFace Action pressed without move input, turns the Player Character toward the nearest Assist Target for that Tick.",
  run(world, { queries }) {
    const assist = targetAssistOf(world);
    const players = queries.players.entities;
    if (assist === undefined || players.length === 0 || !assist.active) return;
    const actions = assist.options.autoFace.actions;
    if (actions.length === 0) return;
    const localPlayers = world.resource("localPlayers");
    for (let p = 0; p < players.length; p++) {
      const player = players[p];
      const input = localPlayers.input(player.playerInput.slot);
      if (input === null || !anyPressed(input, actions)) continue;
      const intent = player.characterIntent;
      if (intent.move.x !== 0 || intent.move.y !== 0) continue;
      const target = assist.nearestTarget(player, assist.options.autoFace.rangeM);
      if (target === null) continue;
      faceToward(player, target.transform!.position);
    }
  },
});

/** Writes a tiny move toward `at` in the frame of `intent.moveYawDeg`. */
function faceToward(
  player: EntityWith<"characterIntent" | "transform">,
  at: { readonly x: number; readonly z: number },
): void {
  const from = player.transform.position;
  const dx = at.x - from.x;
  const dz = at.z - from.z;
  const length = Math.sqrt(dx * dx + dz * dz);
  if (length === 0) return;
  const yaw = player.characterIntent.moveYawDeg * DEG;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  // The inverse of the move frame: right = (cos, 0, -sin), forward = (-sin, 0, -cos).
  const scale = AUTO_FACE_MOVE / length;
  player.characterIntent.move.x = (cos * dx - sin * dz) * scale;
  player.characterIntent.move.y = (-sin * dx - cos * dz) * scale;
}

function anyPressed(input: Input, actions: readonly ActionName[]): boolean {
  for (let i = 0; i < actions.length; i++) if (input.pressed(actions[i])) return true;
  return false;
}

/** System `engine.targetAssistAim`. */
export const targetAssistAimSystem = defineSystem({
  phase: "postTick",
  after: ["core.hierarchy"],
  doc:
    "Target Assist sticky aim: slows slot 0's look Axis while an Assist Target sits near the canvas centre.",
  run(world) {
    const input = world.resource("input");
    let cell = cells.get(input);
    if (cell === undefined) {
      cell = axisScaleCell(input, "look");
      cells.set(input, cell);
    }
    if (cell === null) return;
    const assist = targetAssistOf(world);
    const view = assist?.view ?? null;
    if (assist === undefined || view === null || !assist.active) {
      if (cell[0] !== 1) cell[0] = 1;
      return;
    }
    const sticky = assist.options.stickyAim;
    const centreX = view.viewportWidth() / 2;
    const centreY = view.viewportHeight() / 2;
    const radiusSq = sticky.radiusPx * sticky.radiusPx;
    let near = false;
    const sources = assistTargetSources(world);
    for (let s = 0; s < sources.length && !near; s++) {
      const source = sources[s];
      const entities = source.query.entities;
      for (let i = 0; i < entities.length; i++) {
        const entity = entities[i];
        if (source.explicit && !(entity.assistTarget!.weight > 0)) continue;
        if (!view.projectEntity(entity, ZERO, point)) continue;
        const dx = point.x - centreX;
        const dy = point.y - centreY;
        if (dx * dx + dy * dy <= radiusSq) {
          near = true;
          break;
        }
      }
    }
    const scale = near ? 1 - sticky.slowdown : 1;
    if (cell[0] !== scale) cell[0] = scale;
  },
});
