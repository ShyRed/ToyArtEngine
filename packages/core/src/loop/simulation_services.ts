/**
 * Per-Simulation services the core Resources hand out (internal).
 *
 * corePlugin's Resource definitions are module-level values, but each Simulation has its own clock
 * and debug draw buffers. createSimulation stores them here, keyed by the Simulation's registry
 * (which `world.registry` returns), before any Resource is created; the Resources' `create(world)`
 * looks them up. Keying by registry instead of World keeps this independent of when the World
 * creates its Resources.
 *
 * @module
 */

import type { DebugDrawInternal } from "../debug/debug_draw.ts";
import type { World } from "../ecs/world.ts";
import type { Perspective } from "../perspective.ts";
import type { RegistryView } from "../schedule/registry.ts";
import type { SimulationClock } from "./time.ts";

/** What the core Resources of one Simulation are built from. */
export interface SimulationServices {
  readonly clock: SimulationClock;
  readonly debugDraw: DebugDrawInternal;
  /** SimulationOptions.perspective (default "full3d"): the `perspective` Resource's start value. */
  readonly perspective: Perspective;
}

const servicesByRegistry = new WeakMap<RegistryView, SimulationServices>();

/** Register the services of a Simulation under its registry. */
export function provideSimulationServices(
  registry: RegistryView,
  services: SimulationServices,
): void {
  servicesByRegistry.set(registry, services);
}

/** The services of the Simulation that owns `world`. Throws when the World has none. */
export function simulationServicesOf(world: World): SimulationServices {
  const services = servicesByRegistry.get(world.registry);
  if (services === undefined) {
    throw new Error(
      "The core Resources (time, debugDraw) exist only in Worlds created by createSimulation().",
    );
  }
  return services;
}
