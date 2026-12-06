/**
 * System `kitPickups.magnet` (M16 contract §5; tick, before physics, so a kinematic body follows
 * the transform it writes): a collectible within `magnetRadiusM` of a Player Character the kit
 * simulates here moves toward the nearest such Character at `magnetSpeedMps`; a body is made
 * `kinematicPosition` while pulled and gets its kind back when released. Remote Characters pull
 * only on their own client. Allocation-free in steady state (PERF-05).
 *
 * @module
 */

import { defineSystem, type EntityWith, type World } from "@toyart/core";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import { type CollectibleRecord, pickupsRuntimeOf, recordOf } from "./pickups_state.ts";

/** System `kitPickups.magnet`. */
export const magnetSystem = defineSystem({
  phase: "tick",
  queries: {
    players: { with: ["playerInput", "transform"] },
    collectibles: { with: ["collectible", "transform"] },
  },
  doc:
    "Pulls collectibles within magnetRadiusM toward the nearest local Player Character at magnetSpeedMps (bodies kinematic while pulled).",
  run(world, ctx) {
    const collectibles = ctx.queries.collectibles.entities;
    if (collectibles.length === 0) return;
    const runtime = pickupsRuntimeOf(world);
    const players = ctx.queries.players.entities;
    const dt = ctx.time.fixedDelta;
    for (let i = 0; i < collectibles.length; i++) {
      const entity = collectibles[i];
      const data = entity.collectible;
      const position = entity.transform.position;
      const record = recordOf(runtime, entity.id, position);
      const target = record.inactive || data.magnetRadiusM <= 0
        ? null
        : nearestPlayer(world, players, entity, data.magnetRadiusM);
      if (target === null) {
        release(entity, record);
        continue;
      }
      pull(entity, record);
      const at = target.transform.position;
      const dx = at.x - position.x;
      const dy = at.y - position.y;
      const dz = at.z - position.z;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (distance === 0) continue;
      const step = data.magnetSpeedMps * dt;
      const t = step >= distance ? 1 : step / distance;
      position.x += dx * t;
      position.y += dy * t;
      position.z += dz * t;
    }
  },
});

/** The nearest Player Character simulated here within `radius` of `entity` (ties: lower id). */
function nearestPlayer(
  world: World,
  players: readonly EntityWith<"playerInput" | "transform">[],
  entity: EntityWith<"transform">,
  radius: number,
): EntityWith<"playerInput" | "transform"> | null {
  const from = entity.transform.position;
  let best: EntityWith<"playerInput" | "transform"> | null = null;
  let bestSq = radius * radius;
  for (let p = 0; p < players.length; p++) {
    const player = players[p];
    const at = player.transform.position;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    const dz = at.z - from.z;
    const distanceSq = dx * dx + dy * dy + dz * dz;
    if (distanceSq > bestSq || (distanceSq === bestSq && best !== null && player.id > best.id)) {
      continue;
    }
    if (!kitSimulatesHere(world, player.id)) continue;
    best = player;
    bestSq = distanceSq;
  }
  return best;
}

/** Makes a pulled body kinematic (once). */
function pull(entity: EntityWith<"transform">, record: CollectibleRecord): void {
  const body = entity.rigidBody;
  if (body === undefined || record.pulledKind !== null) return;
  record.pulledKind = body.kind;
  if (body.kind !== "kinematicPosition") body.kind = "kinematicPosition";
}

/** Gives a released body its kind back. */
export function release(entity: EntityWith<"transform">, record: CollectibleRecord): void {
  if (record.pulledKind === null) return;
  const body = entity.rigidBody;
  if (body !== undefined && body.kind !== record.pulledKind) body.kind = record.pulledKind;
  record.pulledKind = null;
}
