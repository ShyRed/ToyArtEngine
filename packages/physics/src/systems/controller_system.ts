/**
 * System `physics.controllers` (tick; labels `physics`, `phaseEnd`; after `physics.sync`; M02
 * contract §4.9, §5.5): every character in query order runs `stepCharacter` with its KCCs, writes
 * `characterState`, sets the body's next kinematic translation and emits character events.
 *
 * Per character it keeps a {@link CharacterRuntime} (derived caches and scratch only, keyed by the
 * Entity object), so the System allocates nothing per Tick besides event payloads (PERF-05).
 * Before the physics Plugin is ready it does nothing (`physics.sync` logs TAE6001). A Rapier throw
 * in a character move is recovered like in the other physics Systems (§7.5: TAE6004, rebuild,
 * settle); the remaining characters are not stepped in that Tick.
 *
 * @module
 */

import {
  type ComponentData,
  defineSystem,
  type Entity,
  type EntityId,
  type Vec3,
  type World,
} from "@toyart/core";
import { DEFAULT_PHYSICS_ASSISTS } from "../assists.ts";
import type { Collider } from "../components/collider.ts";
import { CharacterRuntime, type CharacterStepEnv } from "../controllers/step_context.ts";
import { stepCharacter } from "../controllers/feel_step.ts";
import type { PhysicsBackend } from "../backend/physics_backend.ts";
import type { PhysicsWorldState } from "../physics_world.ts";
import { FloatVec3 } from "../sync/float_vectors.ts";
import { toPhysicsPosition } from "../sync/origin_convert.ts";

const runtimes = new WeakMap<Entity, CharacterRuntime>();

/** The World of the running System (read by the one-way lookup, which is created once). */
let currentWorld: World | null = null;

/** Shared per-Tick environment, updated in place (no allocation). */
const env: {
  -readonly [K in keyof CharacterStepEnv]: CharacterStepEnv[K];
} = {
  time: { delta: 0, fixedDelta: 0, tick: 0, elapsed: 0 },
  dt: 0,
  mover: null as unknown as PhysicsBackend,
  events: { emit: () => {} },
  sideScroller: false,
  assists: DEFAULT_PHYSICS_ASSISTS,
  isOneWay: (entity: EntityId): boolean =>
    (currentWorld?.get(entity) as { collider?: ComponentData<typeof Collider> } | undefined)
      ?.collider?.oneWay === true,
};

/** One character's inputs and outputs, updated in place per character (no allocation). */
const io = {
  entity: 0 as unknown as EntityId,
  controller: null as unknown as Entity["characterController"] & object,
  intent: null as unknown as Entity["characterIntent"] & object,
  state: null as unknown as Entity["characterState"] & object,
  position: new FloatVec3() as Vec3,
  worldY: 0,
  nextPosition: new FloatVec3() as Vec3,
};

/** physics.controllers: the Character Controller state machine, once per character per Tick. */
export const controllerSystem = defineSystem({
  phase: "tick",
  after: ["physics.sync"],
  labels: ["physics", "phaseEnd"],
  queries: {
    characters: {
      with: ["transform", "characterController", "characterIntent", "characterState"],
    },
  },
  doc:
    "Steps every Character Controller from its intent (jump, coyote, buffer, wall, dash, stun) through the Rapier character controller.",
  run: (world, ctx) => {
    const state = world.resource("physics") as PhysicsWorldState;
    const backend = state.backend;
    if (backend === null || !backend.ready) return;
    currentWorld = world;
    env.time = ctx.time;
    env.dt = ctx.dt;
    env.mover = backend;
    env.events = ctx.events;
    env.sideScroller = world.resource("perspective").current === "sideScroller";
    try {
      stepCharacters(world, backend, state, ctx.queries.characters);
    } catch (cause) {
      state.handleFailure(ctx.time.tick, cause);
    } finally {
      currentWorld = null;
    }
  },
});

/**
 * True when a Player's input drives the character: the engine's `playerInput` Component (M05). Jump
 * Assist (M18 §13.6) applies to these only, never to NPCs and enemies.
 */
function isPlayerInput(entity: Entity): boolean {
  return (entity as { readonly playerInput?: unknown }).playerInput !== undefined;
}

/** Every character in query order: the state machine, then its next kinematic translation. */
function stepCharacters(
  world: World,
  backend: PhysicsBackend,
  physics: PhysicsWorldState,
  characters: Iterable<Entity>,
): void {
  const origin = world.resource("floatingOrigin").position;
  for (const entity of characters) {
    let runtime = runtimes.get(entity);
    if (runtime === undefined) {
      runtime = new CharacterRuntime(entity.id);
      runtimes.set(entity, runtime);
    }
    io.entity = entity.id;
    io.controller = entity.characterController!;
    io.intent = entity.characterIntent!;
    io.state = entity.characterState!;
    toPhysicsPosition(io.position, entity.transform!.position, origin);
    io.worldY = entity.transform!.position.y;
    env.assists = isPlayerInput(entity) ? physics.assists : DEFAULT_PHYSICS_ASSISTS;
    stepCharacter(io, runtime, env);
    backend.setCharacterNextPosition(entity.id, io.nextPosition);
  }
}
