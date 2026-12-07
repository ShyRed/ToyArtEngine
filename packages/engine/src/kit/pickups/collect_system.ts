/**
 * System `kitPickups.collect` (M16 contract §5; postTick after `physicsWriteback`, where this
 * Tick's positions and trigger events count): a collectible within `collectRadiusM` of a Player
 * Character the kit simulates here (or whose sensor that Character entered) is collected.
 *
 * - Offline, not `serverConfirmed`, or not networked: despawned (or, with `respawnS` > 0, hidden
 *   with its collider removed until it respawns at its authored position), the local tally adds
 *   `count`, `itemCollected { confirmed: true }` is emitted.
 * - Online on a networked Entity with `serverConfirmed`: hidden at once (optimistic),
 *   `itemCollected { confirmed: false }`, and `PickUp { netId }` is sent for the actor's Local
 *   Player; the answer is applied by `kitPickups.news` (§5, `pickup_online.ts`).
 *
 * Both play the VFX, the SFX and a `tick` rumble. An Entity awaiting an answer is not collected
 * again, nor one the server refused within the last `PICKUP_RETRY_S`. Allocation-free while nothing is collected (PERF-05).
 *
 * @module
 */

import { defineSystem, type EntityWith, type TickTime, timer, type World } from "@toyart/core";
import { playKitHaptic, playKitSfx, playKitVfx } from "../combat/kit_feedback.ts";
import { liveEntity } from "../combat/optional_events.ts";
import { linkedGame } from "../../game_link.ts";
import { isOnline, kitSimulatesHere } from "../kit_simulates_here.ts";
import { addToLocalTally, hideCollectible, showCollectible } from "./collectible_visibility.ts";
import { type PickupsRuntime, pickupsRuntimeOf, recordOf } from "./pickups_state.ts";
import { sendPickUp } from "./pickup_online.ts";
import { pruneDespawnedEvery } from "../prune_despawned.ts";

type Player = EntityWith<"playerInput" | "transform">;
type Collectible = EntityWith<"collectible" | "transform">;

/** System `kitPickups.collect`. */
export const collectSystem = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  queries: {
    players: { with: ["playerInput", "transform"] },
    collectibles: { with: ["collectible", "transform"] },
  },
  doc:
    "Collects collectibles touched by a local Player Character: locally offline, through the server-validated PickUp online.",
  run(world, ctx) {
    const runtime = pickupsRuntimeOf(world);
    respawnDue(world, runtime, ctx.time);
    const entered = ctx.events.read("triggerEntered");
    for (let i = 0; i < entered.length; i++) {
      const trigger = liveEntity(world, entered[i].trigger);
      const other = liveEntity(world, entered[i].other);
      if (trigger?.collectible === undefined || trigger.transform === undefined) continue;
      if (other?.playerInput === undefined || other.transform === undefined) continue;
      if (!kitSimulatesHere(world, other.id)) continue;
      collect(world, runtime, trigger as Collectible, other as Player, ctx.time);
    }
    const players = ctx.queries.players.entities;
    if (players.length === 0) return;
    const collectibles = ctx.queries.collectibles.entities;
    for (let i = collectibles.length - 1; i >= 0; i--) {
      const entity = collectibles[i];
      const actor = touchingPlayer(world, players, entity);
      if (actor !== null) collect(world, runtime, entity, actor, ctx.time);
    }
  },
});

/** The first local Player Character within the collectible's `collectRadiusM`, or null. */
function touchingPlayer(
  world: World,
  players: readonly Player[],
  entity: Collectible,
): Player | null {
  const radius = entity.collectible.collectRadiusM;
  const from = entity.transform.position;
  for (let p = 0; p < players.length; p++) {
    const at = players[p].transform.position;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    const dz = at.z - from.z;
    if (dx * dx + dy * dy + dz * dz > radius * radius) continue;
    if (kitSimulatesHere(world, players[p].id)) return players[p];
  }
  return null;
}

function collect(
  world: World,
  runtime: PickupsRuntime,
  entity: Collectible,
  actor: Player,
  time: TickTime,
): void {
  const data = entity.collectible;
  const position = entity.transform.position;
  const record = recordOf(runtime, entity.id, position);
  if (record.inactive || data.item === "") return;
  if (record.retryTick >= 0 && !timer.done(time, record.retryTick)) return; // refused just now
  const confirmOnline = isOnline(world) && data.serverConfirmed &&
    entity.networked !== undefined;
  const netId = entity.netEntity?.netId;
  const game = linkedGame(world);
  if (confirmOnline && (netId === undefined || game === null)) return; // not bound yet
  playKitVfx(world, data.vfx, position);
  playKitSfx(world, data.sfx, position);
  playKitHaptic(world, actor.id, "tick");
  record.item = data.item;
  record.count = data.count;
  if (confirmOnline) {
    hideCollectible(world, entity, record);
    world.events.emit("itemCollected", {
      entity: entity.id,
      actor: actor.id,
      item: data.item,
      count: data.count,
      confirmed: false,
    });
    sendPickUp(game!, runtime, entity.id, actor.id, netId!, actor.playerInput.slot);
    return;
  }
  addToLocalTally(world, data.item, data.count);
  world.events.emit("itemCollected", {
    entity: entity.id,
    actor: actor.id,
    item: data.item,
    count: data.count,
    confirmed: true,
  });
  if (data.respawnS > 0) {
    hideCollectible(world, entity, record);
    record.respawnTick = timer.start(time, data.respawnS);
    runtime.respawning.push(entity.id);
    return;
  }
  // The despawn is flushed at the end of the phase: until then the Entity is still in the query
  // and in later trigger events, so its record stays (inactive) and a second collect returns.
  record.inactive = true;
  runtime.awaitingDespawn.push(entity.id);
  world.despawn(entity);
}

/**
 * Forgets confirmed pickups replication despawned, and shows collectibles whose respawn Tick came,
 * back at their authored position.
 */
function respawnDue(
  world: World,
  runtime: PickupsRuntime,
  time: TickTime,
): void {
  const confirmed = runtime.awaitingDespawn;
  for (let i = confirmed.length - 1; i >= 0; i--) {
    if (world.get(confirmed[i]) !== undefined) continue;
    runtime.records.delete(confirmed[i]);
    confirmed.splice(i, 1);
  }
  // Collectibles despawned by a Level load or Game code leave their records behind.
  pruneDespawnedEvery(world, runtime.records, runtime, time.tick);
  const queue = runtime.respawning;
  for (let i = queue.length - 1; i >= 0; i--) {
    const id = queue[i];
    const record = runtime.records.get(id);
    const entity = world.get(id);
    if (record === undefined || entity === undefined) {
      queue.splice(i, 1);
      continue;
    }
    if (!timer.done(time, record.respawnTick)) continue;
    queue.splice(i, 1);
    const position = entity.transform?.position;
    if (position !== undefined) {
      position.x = record.home.x;
      position.y = record.home.y;
      position.z = record.home.z;
    }
    showCollectible(world, entity, record);
  }
}
