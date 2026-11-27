/**
 * corePlugin: the built-in Components, the core Resources (`time`, `floatingOrigin`, `debugDraw`)
 * and the System `core.hierarchy`. createSimulation always registers it first.
 *
 * @module
 */

import type { DebugDraw } from "./debug/debug_draw.ts";
import { type FloatingOrigin, Hidden, Name, Parent, Transform } from "./ecs/builtin_components.ts";
import { hierarchySystem } from "./ecs/hierarchy_system.ts";
import { defineResource } from "./ecs/resource.ts";
import { simulationServicesOf } from "./loop/simulation_services.ts";
import type { TimeControl } from "./loop/time.ts";
import { definePlugin } from "./schedule/plugin.ts";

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

/** Plugin "core": built-ins every Game has. */
export const corePlugin = definePlugin({
  name: "core",
  doc: "Built-in Components (transform, parent, name, hidden), core Resources and core.hierarchy.",
  components: [Transform, Parent, Name, Hidden],
  resources: [TimeResource, FloatingOriginResource, DebugDrawResource],
  systems: { hierarchy: hierarchySystem },
});

declare module "./ecs/type_maps.ts" {
  interface ResourceTypes {
    time: TimeControl;
    floatingOrigin: FloatingOrigin;
    debugDraw: DebugDraw;
  }
}
