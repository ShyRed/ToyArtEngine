/**
 * corePlugin: the built-in Components, the core Resources (`time`, `floatingOrigin`, `debugDraw`,
 * `perspective`, `stableIds`, `workQueues`) and the System `core.hierarchy`. createSimulation always registers it
 * first.
 *
 * @module
 */

import type { DebugDraw } from "./debug/debug_draw.ts";
import {
  type FloatingOrigin,
  Hidden,
  Name,
  Parent,
  Transform,
  Uid,
} from "./ecs/builtin_components.ts";
import { hierarchySystem } from "./ecs/hierarchy_system.ts";
import { defineResource } from "./ecs/resource.ts";
import { createStableIds, type StableIds } from "./ecs/stable_ids.ts";
import { simulationServicesOf } from "./loop/simulation_services.ts";
import type { TimeControl } from "./loop/time.ts";
import { createPerspectiveState, type PerspectiveState } from "./perspective.ts";
import { definePlugin } from "./schedule/plugin.ts";
import type { WorkQueues } from "./work/work_queue.ts";
import { createWorkQueues, workQueuesSeams } from "./work/work_queues.ts";

/** Resource "time": the Simulation's clock (read it; setScale, pause, resume). Same object as `simulation.time`. */
export const TimeResource = defineResource("time", {
  doc: "Simulation time: Ticks, Frames, interpolation alpha, time scale and pause.",
  create: (world): TimeControl => simulationServicesOf(world).clock,
});

/** Resource "floatingOrigin": zero in M01; M13 Recenters move it. */
export const FloatingOriginResource = defineResource("floatingOrigin", {
  doc: "The Floating Origin that render positions are relative to (zero until M13).",
  create: (): FloatingOrigin => ({ position: { x: 0, y: 0, z: 0 }, version: 0 }),
});

/** Resource "debugDraw": the World's debug shape buffers (`ctx.debug` is the same object). */
export const DebugDrawResource = defineResource("debugDraw", {
  doc: "Immediate-mode debug shapes; a no-op unless debug drawing is on.",
  create: (world): DebugDraw => simulationServicesOf(world).debugDraw,
});

/** Resource "perspective": the current Perspective, starting at SimulationOptions.perspective (default "full3d"). */
export const PerspectiveResource = defineResource("perspective", {
  doc: "The current Perspective (full3d, topDown, sideScroller) and a version that counts changes.",
  create: (world): PerspectiveState =>
    createPerspectiveState(simulationServicesOf(world).perspective),
});

/** Resource "stableIds": the index of live Entities with a `uid` (M04 §4.3). */
export const StableIdsResource = defineResource("stableIds", {
  doc: "The index of live Entities by Stable ID (the uid Component): get(uid), uidOf(entity).",
  create: (world): StableIds => createStableIds(world),
});

/** Resource "workQueues": the Work Queue Registry (QA-24, M24 §3.3); `game.work` is the same object. */
export const WorkQueuesResource = defineResource("workQueues", {
  doc: "The Work Queue Registry: named sources of asynchronous engine work and the settle signal.",
  create: (): WorkQueues => createWorkQueues(),
});

/** Plugin "core": built-ins every Game has. */
export const corePlugin = definePlugin({
  name: "core",
  doc:
    "Built-in Components (transform, parent, name, hidden, uid), core Resources and core.hierarchy.",
  components: [Transform, Parent, Name, Hidden, Uid],
  resources: [
    TimeResource,
    FloatingOriginResource,
    DebugDrawResource,
    PerspectiveResource,
    StableIdsResource,
    WorkQueuesResource,
  ],
  systems: { hierarchy: hierarchySystem },
  // M24 §3.1: a settle still waiting when the Game is disposed rejects with TAE1111.
  setup: (world) => () => workQueuesSeams(world.resource("workQueues")).dispose(),
});

declare module "./ecs/type_maps.ts" {
  interface ResourceTypes {
    time: TimeControl;
    floatingOrigin: FloatingOrigin;
    debugDraw: DebugDraw;
    perspective: PerspectiveState;
    stableIds: StableIds;
    workQueues: WorkQueues;
  }
}
