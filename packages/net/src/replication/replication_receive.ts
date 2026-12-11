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
 * Seconds Snapshots may wait in the queue while the Game stops its Ticks on purpose (Edit Mode, a
 * pause, time scale 0, a Screen or another Tick hold) before the page drops them and
 * resynchronizes (TUNED 2 s). `net.clock` counts that time once per Frame
 * ({@link countBacklogFrame}): in full while the Ticks stop on purpose, however far apart the
 * Frames run (an idle Edit Mode works one Frame a second), but at most
 * {@link BACKLOG_STALL_GAP_MS} per Frame while Ticks are due, and none between `LevelChange` and
 * `LevelStart`: the Level load holds the Ticks then, the server's Level ready timeout bounds that
 * hold, and a resume in the middle of the change would only delay it. A page that runs no Frames
 * at all (a hidden tab; a main thread or GPU busy for seconds) is bounded by
 * {@link MAX_BACKLOG_SNAPSHOT_SECONDS} alone (M21 contract, implementation note "CI fix,
 * replication backlog").
 */
export const MAX_QUEUED_SNAPSHOT_SECONDS = 2;

/**
 * Seconds of Snapshots (at `Welcome.tickRateHz`) the queue holds at most, however they arrived
 * (TUNED 10 s): the memory bound behind {@link MAX_QUEUED_SNAPSHOT_SECONDS}.
 */
export const MAX_BACKLOG_SNAPSHOT_SECONDS = 10;

/**
 * While Ticks are due, a gap between two Frames longer than this counts as this long towards
 * {@link MAX_QUEUED_SNAPSHOT_SECONDS} (TUNED 250 ms). A stall blocks the Frames and with them the
 * Ticks: a long main-thread task (a Level load), or `requestAnimationFrame` starved while the GPU
 * works through shader compiles, bakes or a heavy Frame, during which the message callbacks keep
 * queueing Snapshots. The next Frame ticks and drains that backlog: a stall is not a page that
 * stopped ticking, so it must not count. A Game that stops its Ticks on purpose drains nothing at
 * its next Frame, so there the whole gap counts.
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

/** What {@link ticksStopped} reads of the `time` Resource. */
export interface TickStopTime {
  readonly paused: boolean;
  readonly scale: number;
  readonly holds: readonly string[];
}

/**
 * True while the Game stops its Ticks on purpose: `time.pause()`, time scale 0 or a Tick hold (Edit
 * Mode, a Screen, the hidden-page auto-pause, a Level switch). Allocation-free.
 */
export function ticksStopped(time: TickStopTime): boolean {
  return time.paused || time.scale === 0 || time.holds.length > 0;
}

/**
 * Once per Frame (`net.clock`, before the Frame's Ticks), with the client's server time: while
 * Snapshots wait in the queue (outside a Level change), the time since the previous Frame counts
 * towards {@link MAX_QUEUED_SNAPSHOT_SECONDS}: all of it when `stopped` ({@link ticksStopped}),
 * else at most {@link BACKLOG_STALL_GAP_MS}. A Frame that then ticks drains the queue and starts
 * the count again.
 */
export function countBacklogFrame(state: ReplicationState, nowMs: number, stopped: boolean): void {
  const last = state.backlogLastFrameMs;
  state.backlogLastFrameMs = nowMs;
  if (state.queuedSnapshots === 0 || state.levelPaused || Number.isNaN(last)) return;
  const gap = Math.max(nowMs - last, 0);
  state.backlogActiveMs += stopped ? gap : Math.min(gap, BACKLOG_STALL_GAP_MS);
}

/**
 * True when the queue must not take another Snapshot: Snapshots waited for
 * {@link MAX_QUEUED_SNAPSHOT_SECONDS} without a Tick (as {@link countBacklogFrame} counts), or the
 * queue holds {@link MAX_BACKLOG_SNAPSHOT_SECONDS} of them. Logs a warning then.
 */
function backlogIsFull(client: RealtimeClient, state: ReplicationState): boolean {
  const tickRateHz = client.welcome?.tickRateHz ?? 20;
  const waitedTooLong = state.backlogActiveMs >= MAX_QUEUED_SNAPSHOT_SECONDS * 1000;
  if (!waitedTooLong && state.queuedSnapshots < MAX_BACKLOG_SNAPSHOT_SECONDS * tickRateHz) {
    return false;
  }
  const why = waitedTooLong
    ? `over ${(state.backlogActiveMs / 1000).toFixed(1)} s without a Tick`
    : `without a Tick, the most the queue holds`;
  state.log.warn(
    `${state.queuedSnapshots} Snapshots queued ${why}; dropping the remote state and resuming the connection for a full Snapshot.`,
  );
  return true;
}

/**
 * M23 §3.3: a Room (or a Level of it) was entered or left here in the queue: only Snapshots
 * applied after this point are its content, whatever arrived before it.
 */
function enterRoom(state: ReplicationState): void {
  state.roomEntries += 1;
  state.snapshotsSinceRoomEntry = 0;
}

/** The queue was drained (or dropped): the backlog starts again from nothing. */
function resetBacklog(state: ReplicationState): void {
  state.queuedSnapshots = 0;
  state.backlogActiveMs = 0;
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
          if (!resync) {
            applySnapshot(world, state, message.snapshot);
            state.snapshotsApplied += 1;
            state.snapshotsSinceRoomEntry += 1;
          }
          break;
        case "correction":
          if (!resync) {
            beginCorrection(world, state, message.correction, ctx.time.fixedDelta * 1000);
          }
          break;
        case "roomChanged":
          forgetRoom(world, state, true);
          state.pendingSpawn = message.spawn;
          enterRoom(state);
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
          enterRoom(state);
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
