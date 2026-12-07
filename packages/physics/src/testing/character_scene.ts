/**
 * Test fixture for Character Controllers on real Rapier (M02 contract §15.0, §15.1): a headless
 * Simulation with the physics Plugin on `createRapierBackend`, graybox blocks (static, rotated,
 * one-way, moving), one or more characters, settled like a Level load, plus event collection and
 * a per-Tick spy on the backend's move results. Not exported from mod.ts; tests only.
 *
 * @module
 */

import {
  type DeepPartial,
  type Entity,
  type EntityId,
  type EventReader,
  type Perspective,
  type Plugin,
  type Quat,
  quat,
  type Simulation,
  type Vec3,
} from "@toyart/core";
import type {
  CharacterMoveRequest,
  CharacterMoveResult,
  PhysicsBackend,
  PhysicsBackendFactory,
} from "../backend/physics_backend.ts";
import { createRapierBackend } from "../backend/rapier_backend.ts";
import type { CharacterControllerData } from "../controllers/step_context.ts";
import type { PhysicsWorldState } from "../physics_world.ts";
import { physicsTestSimulation } from "./physics_test_plugin.ts";

/** A graybox block. */
export interface PhysicsTestBlock {
  /** Center (World Position). */
  readonly position: Readonly<Vec3>;
  /** Full size. */
  readonly size: Readonly<Vec3>;
  /** Euler rotation in degrees (XYZ). */
  readonly rotationDeg?: Readonly<Vec3>;
  readonly oneWay?: boolean;
  readonly name?: string;
  /** "kinematicPosition" makes a moving platform (with `platformPath`). */
  readonly kind?: "static" | "kinematicPosition" | "dynamic";
  readonly platformPath?: Record<string, unknown>;
  readonly mass?: number;
}

/** Options of {@link physicsTestCharacterScene}. */
export interface PhysicsTestSceneOptions {
  readonly perspective?: Perspective;
  readonly tickRate?: number;
  readonly blocks?: readonly PhysicsTestBlock[];
  /** Characters: Component data patch plus their start position (capsule center). */
  readonly characters?: readonly {
    readonly position: Readonly<Vec3>;
    readonly controller?: DeepPartial<CharacterControllerData>;
    readonly name?: string;
    /** More Component data to spawn with (registered by `plugins`). */
    readonly components?: Readonly<Record<string, unknown>>;
  }[];
  readonly createBackend?: PhysicsBackendFactory;
  /** More Plugins (test Components such as a stand-in `playerInput`). */
  readonly plugins?: readonly Plugin[];
}

/** One recorded move of the spied backend. */
export interface PhysicsTestMove {
  readonly entity: EntityId;
  readonly tick: number;
  readonly ground: EntityId | null;
  readonly kccGrounded: boolean;
  readonly laneClamped: boolean;
  readonly appliedZ: number;
}

/** A settled Rapier-backed scene. */
export interface PhysicsTestScene {
  readonly simulation: Simulation;
  readonly characters: readonly Entity[];
  readonly blocks: readonly Entity[];
  /** Kinds of characterJumped events, in order, per character id. */
  readonly jumps: Map<EntityId, string[]>;
  /** characterLanded events (entity, Tick of the step that emitted them). */
  readonly landings: { entity: EntityId; tick: number; speed: number }[];
  /** Every moveCharacter result since the scene was created. */
  readonly moves: PhysicsTestMove[];
  readonly backend: PhysicsBackend;
  /** The next Tick to run. */
  readonly tick: number;
  step(count?: number): void;
  /** Steps until `done()` holds after a Tick (at most `limit` Ticks); returns the Ticks run. */
  stepUntil(done: () => boolean, limit?: number): number;
  dispose(): void;
}

/** Builds and settles a Rapier-backed scene (spawned outside phases, then `physics.settle()`). */
export async function physicsTestCharacterScene(
  options: PhysicsTestSceneOptions,
): Promise<PhysicsTestScene> {
  const simulation = await physicsTestSimulation({
    createBackend: options.createBackend ?? createRapierBackend,
    perspective: options.perspective,
    tickRate: options.tickRate,
    plugins: options.plugins,
    load: true,
  });
  const world = simulation.world;
  const blocks = (options.blocks ?? []).map((block) => spawnBlock(simulation, block));
  const characters = (options.characters ?? []).map((spec) =>
    world.spawn({
      ...spec.components,
      ...(spec.name === undefined ? {} : { name: { value: spec.name } }),
      transform: { position: { ...spec.position } },
      characterController: spec.controller ?? {},
    }) as Entity
  );
  const physics = world.resource("physics") as PhysicsWorldState;
  physics.settle();
  const backend = physics.backend!;
  const moves: PhysicsTestMove[] = [];
  const move = backend.moveCharacter.bind(backend);
  backend.moveCharacter = (request: CharacterMoveRequest, out: CharacterMoveResult) => {
    move(request, out);
    moves.push({
      entity: request.entity,
      tick: simulation.time.tick,
      ground: out.ground,
      kccGrounded: out.kccGrounded,
      laneClamped: out.laneClamped,
      appliedZ: out.applied.z,
    });
  };
  const jumpedReader: EventReader<"characterJumped"> = world.events.reader("characterJumped");
  const landedReader: EventReader<"characterLanded"> = world.events.reader("characterLanded");
  const jumps = new Map<EntityId, string[]>();
  const landings: { entity: EntityId; tick: number; speed: number }[] = [];
  const drain = () => {
    for (const event of jumpedReader.read()) {
      if (event.entity === null) continue;
      const list = jumps.get(event.entity) ?? [];
      list.push(event.kind);
      jumps.set(event.entity, list);
    }
    for (const event of landedReader.read()) {
      if (event.entity === null) continue;
      landings.push({ entity: event.entity, tick: simulation.time.tick - 1, speed: event.speed });
    }
  };
  const scene: PhysicsTestScene = {
    simulation,
    characters,
    blocks,
    jumps,
    landings,
    moves,
    backend,
    get tick() {
      return simulation.time.tick;
    },
    step(count = 1) {
      for (let i = 0; i < count; i++) {
        simulation.step(1);
        drain();
      }
    },
    stepUntil(done, limit = 600) {
      for (let i = 1; i <= limit; i++) {
        scene.step(1);
        if (done()) return i;
      }
      throw new Error(`condition not reached within ${limit} Ticks`);
    },
    dispose() {
      jumpedReader.dispose();
      landedReader.dispose();
      simulation.dispose();
    },
  };
  return scene;
}

function spawnBlock(simulation: Simulation, block: PhysicsTestBlock): Entity {
  const rotation: Quat = block.rotationDeg === undefined ? quat.identity() : quat.fromEulerDeg(
    quat.identity(),
    block.rotationDeg.x,
    block.rotationDeg.y,
    block.rotationDeg.z,
  );
  const kind = block.kind ?? "static";
  const data: Record<string, unknown> = {
    transform: { position: { ...block.position }, rotation },
    collider: {
      shape: { kind: "box", size: { ...block.size } },
      oneWay: block.oneWay ?? false,
    },
  };
  if (block.name !== undefined) data.name = { value: block.name };
  if (kind !== "static") {
    data.rigidBody = { kind, ...(block.mass === undefined ? {} : { mass: block.mass }) };
  }
  if (block.platformPath !== undefined) data.platformPath = block.platformPath;
  return simulation.world.spawn(data as never) as Entity;
}
