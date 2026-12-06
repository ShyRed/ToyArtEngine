/**
 * The receiving side of the `net` Plugin (M09 contract §10.5; M10 §11.2, §12.3): the client
 * callbacks only queue messages (in arrival order), and the System `net.receive` applies them
 * inside Ticks: Snapshots, Corrections, Room changes with their spawn, ownership answers, Edit
 * ops, Entity message deliveries and the Level flow; then it registers the local Player Character,
 * teleports it to a pending spawn, binds networked Entities and holds the unbound ones.
 *
 * @module
 */

import { defineSystem, type World } from "@toyart/core";
import type { RealtimeClient } from "../realtime/realtime_types.ts";
import { beginCorrection } from "./corrections.ts";
import { applyPendingEditOps } from "./edit_ops_apply.ts";
import { deliverEntityMessage } from "./entity_messages.ts";
import {
  holdNetworked,
  releaseNetworked,
  removeNetEntity,
  unbindRemote,
} from "./networked_entities.ts";
import {
  clearOwned,
  registerPlayerCharacter,
  resendOwnedDeltas,
  resetOwnedBaseline,
} from "./owned_updates.ts";
import { registerLocalPlayerCharacters } from "./local_player_characters.ts";
import { applyOwnershipChanged, releaseVanishedOwners } from "./ownership_changes.ts";
import { dequantizePosition, dequantizeRotation } from "./quantize.ts";
import { reconcileRemoteCopies, removeRemoteCopy } from "./remote_copies.ts";
import { type ReplicationState, replicationStateOf } from "./replication_state.ts";
import { applySnapshot } from "./snapshot_apply.ts";

/**
 * Seconds the page may keep receiving Snapshots while no Tick drains the queue (a hidden tab, Edit
 * Mode, a pause) before it drops them and resynchronizes (TUNED 2 s). Only time in which the page
 * was dispatching messages counts (see {@link BACKLOG_STALL_GAP_MS}), and none between `LevelChange`
 * and `LevelStart`: the Level load holds the Ticks then, the server's Level ready timeout bounds
 * that hold, and a resume in the middle of the change would only delay it.
 */
export const MAX_QUEUED_SNAPSHOT_SECONDS = 2;

/**
 * Seconds of Snapshots (at `Welcome.tickRateHz`) the queue holds at most, however they arrived
 * (TUNED 10 s): the memory bound behind {@link MAX_QUEUED_SNAPSHOT_SECONDS}.
 */
export const MAX_BACKLOG_SNAPSHOT_SECONDS = 10;

/**
 * A gap between two Snapshot arrivals longer than this counts as this long (TUNED 250 ms). A
 * main-thread stall (a Level load, the first Frame's shader compiles) blocks the Ticks and the
 * message callbacks alike; afterwards the browser hands over the whole backlog at once, often
 * right after the next Frame's Tick. That backlog is not a page that stopped ticking, so the stall
 * itself must not count towards {@link MAX_QUEUED_SNAPSHOT_SECONDS}.
 */
export const BACKLOG_STALL_GAP_MS = 250;

/** Subscribes the queue to the client's messages; returns the unsubscribe functions. */
export function subscribeToClient(
  client: RealtimeClient,
  state: ReplicationState,
): (() => void)[] {
  const queue = state.queue;
  return [
    client.on("Snapshot", (snapshot) => {
      if (state.needsResync) return;
      if (backlogIsFull(client, state)) {
        state.needsResync = true; // the next Tick asks for a full Snapshot
        return;
      }
      state.queuedSnapshots += 1;
      queue.push({ kind: "snapshot", snapshot });
    }),
    client.on("Correction", (correction) => {
      if (!state.needsResync) queue.push({ kind: "correction", correction });
    }),
    client.on("RoomJoined", (joined) => {
      // A Player joining during a Level change sends nothing until LevelStart (M10 §11.1).
      state.levelPaused = joined.levelChangeId !== 0;
      queue.push({ kind: "roomChanged", spawn: joined.spawn });
    }),
    client.on("RoomLeft", () => {
      state.levelPaused = false;
      queue.push({ kind: "roomChanged", spawn: null });
    }),
    client.on("Welcome", () => queue.push({ kind: "welcome" })),
    client.on("OwnershipChanged", (changed) => queue.push({ kind: "ownership", changed })),
    client.on("EditOps", (editOps) => queue.push({ kind: "editOps", editOps })),
    client.on("ChunkEdits", (editOps) => queue.push({ kind: "editOps", editOps })), // M13 §7.2
    client.on(
      "EntityMessageDelivery",
      (delivery) => queue.push({ kind: "entityMessage", delivery }),
    ),
    client.on("LevelChange", () => {
      state.levelPaused = true; // no owned update leaves after a LevelChange (M10 §11.2)
      queue.push({ kind: "levelChange" });
    }),
    client.on("LevelStart", (start) => queue.push({ kind: "levelStart", start })),
  ];
}

/**
 * Counts one arriving Snapshot towards the backlog; true when the queue must not take it: the page
 * kept dispatching Snapshots for {@link MAX_QUEUED_SNAPSHOT_SECONDS} without a Tick (outside a
 * Level change), or the queue holds {@link MAX_BACKLOG_SNAPSHOT_SECONDS} of them. Logs a warning
 * then.
 */
function backlogIsFull(client: RealtimeClient, state: ReplicationState): boolean {
  const now = client.clock.serverNow();
  const gap = Number.isNaN(state.backlogLastArrivalMs) ? 0 : now - state.backlogLastArrivalMs;
  state.backlogLastArrivalMs = now;
  if (!state.levelPaused) {
    state.backlogActiveMs += Math.min(Math.max(gap, 0), BACKLOG_STALL_GAP_MS);
  }
  const tickRateHz = client.welcome?.tickRateHz ?? 20;
  const full = state.backlogActiveMs >= MAX_QUEUED_SNAPSHOT_SECONDS * 1000 ||
    state.queuedSnapshots >= MAX_BACKLOG_SNAPSHOT_SECONDS * tickRateHz;
  if (full) {
    state.log.warn(
      `${state.queuedSnapshots} Snapshots arrived over ${
        (state.backlogActiveMs / 1000).toFixed(1)
      } s without a Tick; dropping the remote state and resuming the connection for a full Snapshot.`,
    );
  }
  return full;
}

/** The queue was drained (or dropped): the backlog starts again from nothing. */
function resetBacklog(state: ReplicationState): void {
  state.queuedSnapshots = 0;
  state.backlogActiveMs = 0;
  state.backlogLastArrivalMs = NaN;
}

/** `net.receive`: the queued messages in arrival order, then registration, binding and holding. */
export const receiveSystem = defineSystem({
  phase: "preTick",
  labels: ["netReceive"],
  doc:
    "Applies queued Snapshots, Corrections, ownership changes, Edit ops, Entity messages and the Level flow; registers the local Player Character, binds networked Entities and holds unbound ones.",
  run(world, ctx) {
    const state = replicationStateOf(world);
    if (state === undefined) return;
    if (state.options.client.room === null) {
      if (state.active || state.queue.length > 0) endRoom(world, state);
      return;
    }
    state.active = true;
    const queue = state.queue;
    const resync = state.needsResync;
    // Messages queued while this runs (a local Entity message delivery) wait for the next Tick.
    const count = queue.length;
    for (let i = 0; i < count; i++) {
      const message = queue[i];
      switch (message.kind) {
        case "snapshot":
          if (!resync) applySnapshot(world, state, message.snapshot);
          break;
        case "correction":
          if (!resync) {
            beginCorrection(world, state, message.correction, ctx.time.fixedDelta * 1000);
          }
          break;
        case "roomChanged":
          forgetRoom(world, state, true);
          state.pendingSpawn = message.spawn;
          break;
        case "welcome":
          resetOwnedBaseline(state);
          break;
        case "ownership":
          applyOwnershipChanged(world, state, message.changed);
          break;
        case "editOps":
          state.pendingEditOps.push(message.editOps);
          break;
        case "entityMessage":
          deliverEntityMessage(world, state, message.delivery);
          break;
        case "levelChange":
          forgetNetworkedOwned(world, state);
          break;
        case "levelStart":
          state.levelPaused = false;
          state.pendingSpawn = message.start.spawn;
          // The server despawned the Player Character for the change: send everything again.
          if (state.character !== null) resendOwnedDeltas(state.character);
          break;
      }
    }
    if (count === queue.length) queue.length = 0;
    else {
      queue.copyWithin(0, count);
      queue.length -= count;
    }
    resetBacklog(state);
    if (resync) resyncRemotes(world, state);
    registerPlayerCharacter(world, state);
    registerLocalPlayerCharacters(world, state);
    releaseVanishedOwners(world, state);
    applyPendingSpawn(world, state);
    applyPendingEditOps(world, state);
    reconcileRemoteCopies(world, state);
    holdNetworked(world, state);
  },
});

/**
 * `RoomJoined.spawn` / `LevelStart.spawn` (M10 §5.4, §12.3): the Player Character is teleported
 * there (`applyCorrection`) before it sends its first update, which then starts from the server's
 * placement without a teleport hint. Waits while there is no Player Character, and while the
 * current Level is not the Room's (a `RoomJoined` into a Room on another Level, a Level change
 * loading): the spawn belongs to the Player Character of the Room's Level.
 */
function applyPendingSpawn(world: World, state: ReplicationState): void {
  const spawn = state.pendingSpawn;
  const character = state.character;
  const welcome = state.options.client.welcome;
  const room = state.options.client.room;
  if (spawn === null || character === null || character.entity === null || welcome === null) {
    return;
  }
  if (room === null || state.options.currentLevel(world) !== room.info.level) return;
  state.pendingSpawn = null;
  const position = dequantizePosition(spawn, welcome.chunkSizeMeters, { x: 0, y: 0, z: 0 });
  const rotation = dequantizeRotation(spawn.rotation, { x: 0, y: 0, z: 0, w: 1 });
  state.options.applyCorrection(world, character.entity, position, rotation);
  character.teleportNext = false; // the server placed it there: no hint, even after a resume
  character.hasLastPosition = true;
  character.lastPosition.x = position.x;
  character.lastPosition.y = position.y;
  character.lastPosition.z = position.z;
  if (state.correction !== null && state.correction.entity === character.entity) {
    state.correction = null;
  }
}

/**
 * A Level change started: the server despawns every networked Entity, so the owned ones go (their
 * Entities belong to the old Level); grants and ops of the old Level are dropped.
 */
function forgetNetworkedOwned(world: World, state: ReplicationState): void {
  for (const record of [...state.ownedOthers]) {
    removeNetEntity(world, record.entity);
    state.removeOwned(record.netId);
  }
  state.pendingOwnership.clear();
  state.pendingEditOps.length = 0;
}

/**
 * Everything of the old Room goes: copies, records, owned registrations, pending work. With
 * `keepHeld` (another Room follows) bound networked Entities keep `netRemote` and stay held;
 * without it (no Room) every networked Entity simulates locally again.
 */
function forgetRoom(world: World, state: ReplicationState, keepHeld: boolean): void {
  forgetRemotes(world, state);
  clearOwned(world, state);
  state.correction = null;
  state.pendingOwnership.clear();
  state.pendingEditOps.length = 0;
  state.pendingSpawn = null;
  if (!keepHeld) releaseNetworked(world, state);
}

/** The remote records go: Remote Copies are despawned, bound Entities unbound (held). */
function forgetRemotes(world: World, state: ReplicationState): void {
  for (const record of state.remotes.values()) {
    if (record.stableId === "") removeRemoteCopy(world, state, record);
    else unbindRemote(world, state, record);
  }
  state.remotes.clear();
  state.remotesByEntity.clear();
}

/**
 * Snapshots were dropped (the queue was full while no Tick ran): the remote state is unknown.
 * Drop it and resume the connection, which brings a Welcome and then a full Snapshot.
 */
function resyncRemotes(world: World, state: ReplicationState): void {
  state.needsResync = false;
  forgetRemotes(world, state);
  state.options.client.dropConnection();
}

/** The client left its Room (or the connection closed for good): clean up once. */
function endRoom(world: World, state: ReplicationState): void {
  state.queue.length = 0;
  resetBacklog(state);
  state.needsResync = false;
  state.levelPaused = false;
  forgetRoom(world, state, false);
  state.active = false;
}
