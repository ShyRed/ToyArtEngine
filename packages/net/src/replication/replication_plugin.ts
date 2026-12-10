/**
 * Plugin "net" (M09 contract §10.2, §10.5): Components `netEntity`, `netRemote`, Resource
 * `netTime` (and, M12 §11.2, the `criticalData` Resource reads the client's Critical Data while the
 * Plugin is set up), and the Systems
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
 * The queue takes Snapshots while the Game stops its Ticks on purpose (Edit Mode, a pause, a Tick
 * hold) for at most {@link MAX_QUEUED_SNAPSHOT_SECONDS} (`net.clock` counts that time, however far
 * apart the Frames run; a stall without Frames while Ticks are due, such as a busy GPU, counts at
 * most {@link BACKLOG_STALL_GAP_MS} per Frame) and at most {@link MAX_BACKLOG_SNAPSHOT_SECONDS} of
 * Snapshots in all: past that the rest is dropped, and the next Tick drops the Remote Copies and
 * resumes the connection for a full Snapshot.
 * Tick Systems read time only through `netTime` and `ctx.time` (invariant 7). Without a Room every
 * System returns at once and allocates nothing (invariant 8).
 *
 * @module
 */

import {
  type ComponentName,
  definePlugin,
  defineSystem,
  type Plugin,
  type World,
} from "@toyart/core";
import { CriticalDataView } from "../critical/critical_store.ts";
import { ChunkSummaryView } from "../open_world/chunk_summary_store.ts";
import { EditLayerView } from "../open_world/edit_layer_store.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { stepCorrection } from "./corrections.ts";
import { NetEntity, NetRemote, NetTime } from "./net_components.ts";
import { sendOwnedUpdate } from "./owned_updates.ts";
import { stripRemoteCopy } from "./remote_copies.ts";
import {
  countBacklogFrame,
  receiveSystem,
  subscribeToClient,
  ticksStopped,
} from "./replication_receive.ts";
import {
  attachReplicationState,
  ReplicationState,
  replicationStateOf,
  resolveReplicationOptions,
} from "./replication_state.ts";
import type { ReplicationOptions } from "./replication_types.ts";
import { firstTickOffsetMs, followServerClock } from "./tick_render_time.ts";

export {
  BACKLOG_STALL_GAP_MS,
  MAX_BACKLOG_SNAPSHOT_SECONDS,
  MAX_QUEUED_SNAPSHOT_SECONDS,
} from "./replication_receive.ts";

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
      attachQueries(world, state);
      attachReplicationState(world, state);
      resolved.client.setDeclaredComponents(resolved.replicate);
      const critical = criticalViewOf(world);
      const summaries = viewOf(world, "chunkSummaries", ChunkSummaryView);
      const editLayers = viewOf(world, "editLayers", EditLayerView);
      // M24 §5.2: a deferred client swaps its empty stores for the loaded client's, so the views
      // follow the client's stores on every status change (attaching the same store is a no-op).
      const attachViews = () => {
        const client = resolved.client;
        critical?.attach(client.critical);
        summaries?.attach(client.chunks.summaries);
        editLayers?.attach(client.chunks.editLayers);
      };
      attachViews();
      const unsubscribers = [
        resolved.client.onStatus(attachViews),
        ...subscribeToClient(resolved.client, state),
        world.query({ with: ["netRemote"] }).onEntityAdded(
          (entity) => stripRemoteCopy(world, state, entity),
          { existing: "skip" },
        ),
      ];
      return () => {
        for (const unsubscribe of unsubscribers) unsubscribe();
        critical?.attach(null);
        summaries?.attach(null);
        editLayers?.attach(null);
        attachReplicationState(world, null);
      };
    },
  });
}

/** The `criticalData` Resource (M12 §11.2) when the `netSchema` Plugin registered it, else null. */
function criticalViewOf(world: World): CriticalDataView | null {
  if (!world.registry.resources().some((entry) => entry.name === "criticalData")) return null;
  const value: unknown = world.resource("criticalData");
  return value instanceof CriticalDataView ? value : null;
}

/** A Resource value of the view class when the `netSchema` Plugin registered it (M13 §7.2), else null. */
function viewOf<T>(
  world: World,
  name: string,
  type: abstract new (...args: never[]) => T,
): T | null {
  if (!world.registry.resources().some((entry) => entry.name === name)) return null;
  const value: unknown = world.resource(name as never);
  return value instanceof type ? value : null;
}

/**
 * The queries over the M10 Components (`networked`, `editPlaced`, registered by the `netSchema`
 * Plugin); null when a Game does not register them.
 */
function attachQueries(world: World, state: ReplicationState): void {
  const has = (name: string) => world.registry.component(name) !== undefined;
  if (has("networked")) {
    const networked = "networked" as ComponentName;
    state.unheldNetworked = world.query({
      with: [networked],
      without: ["netEntity", "netRemote"],
    });
    state.heldNetworked = world.query({ with: [networked, "netRemote"] });
  }
  if (has("editPlaced")) state.editPlaced = world.query({ with: ["editPlaced" as ComponentName] });
}

/** `net.clock`: the estimated server clock into `netTime`, once per Frame. */
const clockSystem = defineSystem({
  phase: "input",
  doc:
    "Writes the estimated server time and the render time of Remote Copies into netTime; counts Frames without a Tick towards the Snapshot backlog.",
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
    const serverNow = client.clock.serverNow();
    countBacklogFrame(state, serverNow, ticksStopped(world.resource("time")));
    const now = followServerClock(state.frameServerNowMs, ctx.time.realDelta, serverNow);
    state.frameServerNowMs = now;
    time.serverNowMs = now;
    time.renderTimeMs = now - state.options.interpolationDelayMs;
    time.connected = client.status === "connected";
    state.frameStartTick = ctx.time.tick;
    state.frameFirstTickOffsetMs = firstTickOffsetMs(ctx.time, state.options.maxCatchUpTicks);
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
    if (state === undefined || state.owned.size === 0 || state.options.client.room === null) {
      return;
    }
    sendOwnedUpdate(world, state, ctx.time.elapsed, ctx.dt * 1000);
  },
});
