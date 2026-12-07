/**
 * `kitNpc.brain` (M16 contract §9): runs each `npcBrain` the kit simulates here. On first sight a
 * brain with no state starts in `initial` (home = its position); each Tick the current state's
 * transitions are checked in order (the first match switches state and emits `npcStateChanged`),
 * then the state's steering writes `characterIntent.move` (with a Character Controller) or moves
 * the transform (without one, at {@link NPC_FREE_SPEED_MPS} × speed).
 *
 * A brain naming an unknown state logs TAE9034 once and is skipped. `patrol` steering leaves the
 * Entity to the enemies feature's patrol System when it has a `patrol` Component (else it idles).
 * Steady state allocates nothing; path searches do.
 *
 * @module
 */

import {
  defineSystem,
  deriveSeed,
  type EntityId,
  type EventReader,
  SeededRandom,
  type Vec3,
  type World,
} from "@toyart/core";
import type { NavMap } from "@toyart/world";
import { kitErrors } from "../kit_errors.ts";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import type { FlagsResource } from "../flags/flags_resource.ts";
import type { Signals } from "../signals/signals_resource.ts";
import {
  createNearestPlayer,
  entityLabel,
  findNearestPlayer,
  optionalResource,
} from "./npc_world.ts";
import {
  firstTransition,
  type NpcBrainData,
  type NpcStateData,
  stateIndex,
  type TransitionInputs,
  unknownStateOf,
} from "./npc_transitions.ts";
import { followPath, PATH_FOLLOWER_DEFAULTS, PathFollowerState } from "./path_follower.ts";
import { arrive, flee, seek, wander } from "./steering.ts";

/** Speed of an NPC without a Character Controller at `speed` 1 (m/s, TUNED). */
export const NPC_FREE_SPEED_MPS = 3;
/** `wander`'s heading jitter per Tick (radians, TUNED). */
export const NPC_WANDER_JITTER_RAD = 0.35;
/** `arrive` steering slows down within this distance (m, TUNED). */
export const NPC_ARRIVE_SLOW_RADIUS_M = 1.5;

/** One NPC's client-side runtime (not simulation state: rebuilt after a handover). */
interface NpcRuntime {
  readonly random: SeededRandom;
  headingRad: number;
  readonly follower: PathFollowerState;
  invalid: boolean;
}

/** The reusable transition inputs of one brain evaluation. */
class Inputs implements TransitionInputs {
  playerDistance = Infinity;
  secondsInState = 0;
  damaged = false;
  arrived = false;
  signals: Signals | null = null;
  flags: FlagsResource | null = null;
  signal(name: string): boolean {
    return this.signals?.get(name) ?? false;
  }
  flag(name: string): number {
    return this.flags?.get(name) ?? 0;
  }
}

/** The `kitNpc.brain` System (one per Plugin instance; its runtime is kept per World). */
export function createNpcBrainSystem() {
  const runtimes = new WeakMap<World, Map<EntityId, NpcRuntime>>();
  const damagedReaders = new WeakMap<World, EventReader<"damaged"> | null>();
  const damaged = new Set<EntityId>();
  const inputs = new Inputs();
  const nearest = createNearestPlayer();
  const steer = { x: 0, y: 0 };
  const target: Vec3 = { x: 0, y: 0, z: 0 };

  /** Fills `damaged` from the combat feature's events (none without it). */
  const collectDamaged = (world: World): void => {
    damaged.clear();
    if (!damagedReaders.has(world)) {
      const registered = world.registry.events().some((event) => event.name === "damaged");
      damagedReaders.set(world, registered ? world.events.reader("damaged") : null);
    }
    const reader = damagedReaders.get(world);
    if (reader == null) return;
    const events = reader.read();
    for (let i = 0; i < events.length; i++) damaged.add(events[i].target as EntityId);
  };

  return defineSystem({
    phase: "tick",
    after: ["physicsWriteback"],
    doc: "Runs NPC state machines (npcBrain) and writes their steering (M16 §9).",
    queries: {
      npcs: { with: ["npcBrain", "transform"] },
      players: { with: ["playerInput", "transform"] },
      characters: { with: ["characterState", "transform"] }, // Remote Copies of Characters
    },
    run(world, ctx) {
      let map = runtimes.get(world);
      if (map === undefined) runtimes.set(world, map = new Map());
      collectDamaged(world);
      inputs.signals = optionalResource<Signals>(world, "signals");
      inputs.flags = optionalResource<FlagsResource>(world, "flags");
      const navMap = optionalResource<NavMap>(world, "navMap");
      const tick = ctx.time.tick;
      const tickRateHz = 1 / ctx.time.fixedDelta;
      const npcs = ctx.queries.npcs.entities;
      for (let i = 0; i < npcs.length; i++) {
        const npc = npcs[i];
        if (!kitSimulatesHere(world, npc.id)) continue;
        const brain = npc.npcBrain;
        let runtime = map.get(npc.id);
        if (runtime === undefined) {
          runtime = {
            random: new SeededRandom(deriveSeed(world.seed, "npcWander", entityLabel(npc))),
            headingRad: 0,
            follower: new PathFollowerState(),
            invalid: false,
          };
          map.set(npc.id, runtime);
          const unknown = unknownStateOf(brain);
          if (unknown !== null) {
            runtime.invalid = true;
            ctx.log.error(kitErrors.unknownNpcState({ entity: entityLabel(npc), ...unknown }));
          } else if (stateIndex(brain, brain.state) < 0) {
            enter(brain, brain.initial, tick, npc.transform.position);
          }
        }
        if (runtime.invalid) continue;
        const position = npc.transform.position;
        let state = brain.states[stateIndex(brain, brain.state)];
        findNearestPlayer(ctx.queries.players, ctx.queries.characters, position, nearest);
        const hasTarget = resolveTarget(world, state, brain, target);
        inputs.playerDistance = nearest.distance;
        inputs.secondsInState = Math.max(0, tick - brain.stateEnteredTick) / tickRateHz;
        inputs.damaged = damaged.has(npc.id);
        inputs.arrived = hasTarget &&
          Math.hypot(target.x - position.x, target.z - position.z) <= arriveRadius(npc);
        const transition = firstTransition(state, inputs);
        if (transition !== null && transition.to !== brain.state) {
          const from = brain.state;
          brain.state = transition.to;
          brain.stateEnteredTick = tick;
          runtime.follower.reset();
          ctx.events.emit("npcStateChanged", { entity: npc.id, from, to: transition.to });
          state = brain.states[stateIndex(brain, brain.state)];
          resolveTarget(world, state, brain, target);
        }
        if (state.steer === "patrol" && npc.patrol !== undefined) continue;
        steerState(world, npc.id, state, brain, runtime, navMap, tick, tickRateHz);
        applySteering(world, npc.id, ctx.dt);
      }
      if ((tick & 63) === 0) {
        for (const id of map.keys()) if (world.get(id) === undefined) map.delete(id);
      }
    },
  });

  /** Writes the target of `state` into `out`; false for target "none" (or a missing one). */
  function resolveTarget(world: World, state: NpcStateData, brain: NpcBrainData, out: Vec3) {
    switch (state.target) {
      case "nearestPlayer":
        if (nearest.entity === null) return false;
        copy(out, nearest.position);
        return true;
      case "home":
        copy(out, brain.home);
        return true;
      case "point":
        copy(out, state.point);
        return true;
      case "entity": {
        const other = state.entity === null ? undefined : world.get(state.entity as EntityId);
        const position = (other as { transform?: { position: Vec3 } } | undefined)?.transform
          ?.position;
        if (position === undefined) return false;
        copy(out, position);
        return true;
      }
      case "none":
        return false;
    }
  }

  /** The state's steering into `steer` (zero for idle or without a target). */
  function steerState(
    world: World,
    id: EntityId,
    state: NpcStateData,
    brain: NpcBrainData,
    runtime: NpcRuntime,
    navMap: NavMap | null,
    tick: number,
    tickRateHz: number,
  ): void {
    steer.x = 0;
    steer.y = 0;
    const npc = world.get(id)!;
    const position = npc.transform!.position;
    const speed = state.speed;
    const hasTarget = state.target !== "none" && resolveTarget(world, state, brain, target);
    switch (state.steer) {
      case "wander":
        wander(steer, position, hasTarget ? target : brain.home, {
          speed,
          random: runtime.random,
          jitterRad: NPC_WANDER_JITTER_RAD,
          headingRad: runtime.headingRad,
        });
        if (steer.x !== 0 || steer.y !== 0) runtime.headingRad = Math.atan2(steer.y, steer.x);
        return;
      case "seek":
        if (hasTarget) seek(steer, position, target, { speed });
        return;
      case "flee":
        if (hasTarget) flee(steer, position, target, { speed });
        return;
      case "arrive":
        if (hasTarget) {
          arrive(steer, position, target, {
            speed,
            slowRadiusM: NPC_ARRIVE_SLOW_RADIUS_M,
            arriveRadiusM: arriveRadius(npc),
          });
        }
        return;
      case "pathTo":
        if (hasTarget) {
          const params = npc.pathFollower ?? PATH_FOLLOWER_DEFAULTS;
          followPath(
            steer,
            runtime.follower,
            navMap,
            position,
            target,
            speed,
            params,
            tick,
            tickRateHz,
          );
        }
        return;
      case "idle":
      case "patrol":
        return;
    }
  }

  /** Writes `steer` to the controller's intent, or moves the transform without a controller. */
  function applySteering(world: World, id: EntityId, dt: number): void {
    const npc = world.get(id)!;
    if (npc.characterController !== undefined) {
      const intent = world.ensure(npc, "characterIntent");
      const planar = npc.characterController.movement.mode !== "platformer";
      intent.move.x = steer.x;
      intent.move.y = planar ? -steer.y : 0;
      intent.moveYawDeg = 0;
      return;
    }
    const position = npc.transform!.position;
    position.x += steer.x * NPC_FREE_SPEED_MPS * dt;
    position.z += steer.y * NPC_FREE_SPEED_MPS * dt;
  }
}

/** Enters `name` (also the first state): records the Tick and, the first time, home. */
function enter(brain: NpcBrainData, name: string, tick: number, position: Vec3): void {
  brain.state = name;
  brain.stateEnteredTick = tick;
  copy(brain.home, position);
}

/** The arrive radius of an NPC: its pathFollower's, else the default. */
function arriveRadius(npc: { pathFollower?: { arriveRadiusM: number } }): number {
  return npc.pathFollower?.arriveRadiusM ?? PATH_FOLLOWER_DEFAULTS.arriveRadiusM;
}

function copy(out: Vec3, from: Vec3): void {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
}
