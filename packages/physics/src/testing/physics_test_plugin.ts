/**
 * Test entry points of the physics package (M02 contract §16.2), internal (not exported from
 * mod.ts): `createPhysicsPluginWithBackend` and fixtures, all prefixed `physicsTest`.
 *
 * Physics tests build a Simulation with the fake backend (`createFakeBackend`) or a failing factory;
 * engine tests never import physics `src/`.
 *
 * @module
 */

import {
  createSimulation,
  type DeepPartial,
  type EntityWith,
  type EventName,
  type EventTypes,
  type Perspective,
  type Plugin,
  type Simulation,
  type SimulationOptions,
  type SpawnData,
  type Vec3,
  type World,
} from "@toyart/core";
import { createRapierBackend } from "../backend/rapier_backend.ts";
import type { PhysicsBackend, PhysicsBackendFactory } from "../backend/physics_backend.ts";
import { physicsErrors } from "../physics_errors.ts";
import type { PhysicsOptions } from "../physics_options.ts";
import { createPhysicsPluginWithBackend } from "../physics_plugin.ts";
import { createFakeBackend } from "./fake_backend.ts";

export { createPhysicsPluginWithBackend };

/** Options of {@link physicsTestSimulation}. */
export interface PhysicsTestSimulationOptions {
  readonly physics?: PhysicsOptions;
  /** Default: the fake backend. */
  readonly createBackend?: PhysicsBackendFactory;
  /** Registered after the physics Plugin. */
  readonly plugins?: readonly Plugin[];
  readonly perspective?: Perspective;
  readonly tickRate?: number;
  /** Default false: return before Simulation.load() ran (to test the not-ready path). */
  readonly load?: boolean;
  readonly simulation?: Omit<SimulationOptions, "plugins" | "perspective" | "tickRate">;
}

/** A headless Simulation with the physics Plugin on an injected backend (fake by default), loaded when `load` is true. */
export async function physicsTestSimulation(
  options: PhysicsTestSimulationOptions = {},
): Promise<Simulation> {
  const simulation = createSimulation({
    ...options.simulation,
    ...(options.perspective === undefined ? {} : { perspective: options.perspective }),
    ...(options.tickRate === undefined ? {} : { tickRate: options.tickRate }),
    plugins: [
      createPhysicsPluginWithBackend(
        options.physics,
        options.createBackend ?? createFakeBackend,
      ),
      ...(options.plugins ?? []),
    ],
  });
  if (options.load === true) await simulation.load();
  return simulation;
}

/** A backend factory that rejects like a failed Rapier import (TAE6002 with `cause`). */
export function physicsTestFailingBackend(
  cause: unknown = new Error("import failed"),
): PhysicsBackendFactory {
  return (): Promise<PhysicsBackend> =>
    Promise.reject(physicsErrors.rapierLoadFailed({ reason: String(cause), cause }));
}

/** {@link physicsTestSimulation} on real Rapier, loaded. */
export function physicsTestRapierSimulation(
  options: Omit<PhysicsTestSimulationOptions, "createBackend" | "load"> = {},
): Promise<Simulation> {
  return physicsTestSimulation({ ...options, createBackend: createRapierBackend, load: true });
}

/** A static floor box (layer world) whose top is at `top`, 40 m wide, centered on x = z = 0. */
export function physicsTestFloor(
  world: World,
  top = 0,
  size = 40,
): EntityWith<"transform" | "collider"> {
  return world.spawn({
    name: { value: "floor" },
    transform: { position: { x: 0, y: top - 0.5, z: 0 } },
    collider: { shape: { kind: "box", size: { x: size, y: 1, z: size } } },
  });
}

/** A dynamic 1 m box (layer prop) at `position`; `extra` overrides any spawned Component. */
export function physicsTestBox(
  world: World,
  position: Readonly<Vec3>,
  extra: DeepPartial<SpawnData> = {},
): EntityWith<"transform" | "collider" | "rigidBody"> {
  return world.spawn({
    transform: { position: { x: position.x, y: position.y, z: position.z } },
    collider: { shape: { kind: "box", size: { x: 1, y: 1, z: 1 } }, layer: "prop" },
    rigidBody: { kind: "dynamic" },
    ...extra,
  } as SpawnData) as EntityWith<"transform" | "collider" | "rigidBody">;
}

/** Collects every emitted event of `name` with the Tick it was emitted in (read after each step). */
export function physicsTestEventLog<N extends EventName>(
  world: World,
  name: N,
): { readonly events: { tick: number; event: EventTypes[N] }[]; collect(tick: number): void } {
  const reader = world.events.reader(name);
  const events: { tick: number; event: EventTypes[N] }[] = [];
  return {
    events,
    collect(tick: number): void {
      for (const event of reader.read()) events.push({ tick, event: structuredClone(event) });
    },
  };
}
