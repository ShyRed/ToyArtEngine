/**
 * Plugin "net" (M09 contract §10.2, §10.5): Components `netEntity`, `netRemote`, Resource
 * `netTime`, and the Systems
 *
 * | System            | Phase      | Order                                    |
 * | ----------------- | ---------- | ---------------------------------------- |
 * | `net.clock`       | `input`    | (frame phase; fills `netTime`)            |
 * | `net.receive`     | `preTick`  | label `netReceive`                       |
 * | `net.interpolate` | `preTick`  | after `net.receive`                      |
 * | `net.correct`     | `preTick`  | after `net.interpolate`                  |
 * | `net.send`        | `postTick` | labels `netSend` and `phaseEnd` (last)   |
 *
 * The client callbacks only queue messages; World changes happen in `net.receive`, inside Ticks.
 * The queue holds at most {@link MAX_QUEUED_SNAPSHOT_SECONDS} of Snapshots: while Ticks do not run
 * (a hidden tab, Edit Mode, a pause) the rest is dropped, and the next Tick drops the Remote
 * Copies and resumes the connection for a full Snapshot.
 * Tick Systems read time only through `netTime` and `ctx.time` (invariant 7). Without a Room every
 * System returns at once and allocates nothing (invariant 8).
 *
 * @module
 */

import { definePlugin, defineSystem, type Plugin, type World } from "@toyart/core";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { beginCorrection, stepCorrection } from "./corrections.ts";
import { NetEntity, NetRemote, NetTime } from "./net_components.ts";
import {
  clearOwned,
  registerPlayerCharacter,
  resetOwnedBaseline,
  sendOwnedUpdate,
} from "./owned_updates.ts";
import { reconcileRemoteCopies, removeRemoteCopy, stripRemoteCopy } from "./remote_copies.ts";
import {
  attachReplicationState,
  ReplicationState,
  replicationStateOf,
  resolveReplicationOptions,
} from "./replication_state.ts";
import type { ReplicationOptions } from "./replication_types.ts";
import { applySnapshot } from "./snapshot_apply.ts";
import { firstTickOffsetMs, followServerClock } from "./tick_render_time.ts";

/**
 * Seconds of Snapshots (at `Welcome.tickRateHz`) the queue holds while no Tick drains it (TUNED 2 s).
 */
export const MAX_QUEUED_SNAPSHOT_SECONDS = 2;

/** Plugin "net" with the replication Systems of §10.5 for one realtime client. */
export function createReplicationPlugin(options: ReplicationOptions): Plugin {
  const resolved = resolveReplicationOptions(options);
  return definePlugin({
    name: "net",
    doc:
      "Replication over the realtime client: owned updates of the local Player Character, Remote Copies interpolated behind the server clock, Corrections.",
    components: [NetEntity, NetRemote],
    resources: [NetTime],
    systems: {
      clock: clockSystem,
      receive: receiveSystem,
      interpolate: interpolateSystem,
      correct: correctSystem,
      send: sendSystem,
    },
    setup(world) {
      const state = new ReplicationState(resolved);
      state.replicated = resolved.replicate.map((name) => {
        const component = world.registry.component(name);
        if (component === undefined) {
          throw realtimeErrors.unknownReplicatedComponent({
            name,
            known: world.registry.components().map((entry) => entry.name),
          });
        }
        return component;
      });
      state.hasPrefabs = world.registry.resources().some((entry) => entry.name === "prefabs");
      attachReplicationState(world, state);
      resolved.client.setDeclaredComponents(resolved.replicate);
      const unsubscribers = [
        resolved.client.on("Snapshot", (snapshot) => {
          if (state.needsResync) return;
          const tickRateHz = resolved.client.welcome?.tickRateHz ?? 20;
          if (state.queuedSnapshots >= MAX_QUEUED_SNAPSHOT_SECONDS * tickRateHz) {
            state.needsResync = true; // the next Tick asks for a full Snapshot
            return;
          }
          state.queuedSnapshots += 1;
          state.queue.push({ kind: "snapshot", snapshot });
        }),
        resolved.client.on("Correction", (correction) => {
          if (!state.needsResync) state.queue.push({ kind: "correction", correction });
        }),
        resolved.client.on("RoomJoined", () => state.queue.push({ kind: "roomChanged" })),
        resolved.client.on("RoomLeft", () => state.queue.push({ kind: "roomChanged" })),
        resolved.client.on("Welcome", () => state.queue.push({ kind: "welcome" })),
        world.query({ with: ["netRemote"] }).onEntityAdded(
          (entity) => stripRemoteCopy(world, state, entity),
          { existing: "skip" },
        ),
      ];
      return () => {
        for (const unsubscribe of unsubscribers) unsubscribe();
        attachReplicationState(world, null);
      };
    },
  });
}

/** `net.clock`: the estimated server clock into `netTime`, once per Frame. */
const clockSystem = defineSystem({
  phase: "input",
  doc: "Writes the estimated server time and the render time of Remote Copies into netTime.",
  run(world, ctx) {
    const state = replicationStateOf(world);
    if (state === undefined) return;
    const client = state.options.client;
    const time = world.resource("netTime");
    if (client.room === null || client.welcome === null) {
      if (time.connected) time.connected = false;
      state.frameServerNowMs = NaN;
      return;
    }
    const now = followServerClock(
      state.frameServerNowMs,
      ctx.time.realDelta,
      client.clock.serverNow(),
    );
    state.frameServerNowMs = now;
    time.serverNowMs = now;
    time.renderTimeMs = now - state.options.interpolationDelayMs;
    time.connected = client.status === "connected";
    state.frameStartTick = ctx.time.tick;
    state.frameFirstTickOffsetMs = firstTickOffsetMs(ctx.time, state.options.maxCatchUpTicks);
  },
});

/** `net.receive`: queued Snapshots and Corrections in arrival order, then registration and Levels. */
const receiveSystem = defineSystem({
  phase: "preTick",
  labels: ["netReceive"],
  doc:
    "Applies queued Snapshots and Corrections, registers the local Player Character and keeps Remote Copies in step with the Level.",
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
    for (let i = 0; i < queue.length; i++) {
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
          forgetRoom(world, state);
          break;
        case "welcome":
          resetOwnedBaseline(state);
          break;
      }
    }
    queue.length = 0;
    state.queuedSnapshots = 0;
    if (resync) resyncRemotes(world, state);
    registerPlayerCharacter(world, state);
    reconcileRemoteCopies(world, state);
  },
});

/** `net.interpolate`: Remote Copies' transforms at the render time. */
const interpolateSystem = defineSystem({
  phase: "preTick",
  after: ["receive"],
  doc: "Writes Remote Copies' transforms from their interpolation buffers at netTime.renderTimeMs.",
  run(world, ctx) {
    const state = replicationStateOf(world);
    if (state === undefined || state.options.client.room === null || state.remotes.size === 0) {
      return;
    }
    const time = world.resource("netTime");
    const renderTimeMs = time.renderTimeMs + state.frameFirstTickOffsetMs +
      (ctx.time.tick - state.frameStartTick) * ctx.time.fixedDelta * 1000;
    const limit = state.options.extrapolationLimitMs;
    for (const record of state.remotes.values()) {
      if (record.entity === null) continue;
      const transform = world.get(record.entity)?.transform;
      if (transform === undefined) continue;
      record.buffer.sample(renderTimeMs, limit, transform.position, transform.rotation);
    }
  },
});

/** `net.correct`: the next step of a pending Correction. */
const correctSystem = defineSystem({
  phase: "preTick",
  after: ["interpolate"],
  doc: "Applies the pending Correction step through applyCorrection.",
  run(world) {
    const state = replicationStateOf(world);
    if (state === undefined || state.correction === null) return;
    stepCorrection(world, state);
  },
});

/** `net.send`: one OwnedUpdate per server Tick period, after every other postTick System. */
const sendSystem = defineSystem({
  phase: "postTick",
  labels: ["netSend", "phaseEnd"],
  doc: "Sends the owned Entities' state at the server's tick rate (OwnedUpdate).",
  run(world, ctx) {
    const state = replicationStateOf(world);
    if (state === undefined || state.owned === null || state.options.client.room === null) return;
    sendOwnedUpdate(world, state, ctx.time.elapsed, ctx.dt * 1000);
  },
});

/** Everything of the old Room goes: copies, records, the owned registration, pending work. */
function forgetRoom(world: World, state: ReplicationState): void {
  forgetRemotes(world, state);
  clearOwned(world, state);
  state.correction = null;
}

/** The Remote Copies and their records go; the owned registration stays. */
function forgetRemotes(world: World, state: ReplicationState): void {
  for (const record of state.remotes.values()) removeRemoteCopy(world, state, record);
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
  state.queuedSnapshots = 0;
  state.needsResync = false;
  forgetRoom(world, state);
  state.active = false;
}
