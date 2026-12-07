/**
 * The value of the `physics` Resource (M02 contract §4.5, §4.11, §7.5): queries with argument
 * validation and World Position conversion, `settle()`, `reset()`, stats, and the runtime state the
 * physics Systems share (backend, queries, event delivery, Floating Origin tracking, failure
 * recovery).
 *
 * @module
 */

import { DEFAULT_PHYSICS_ASSISTS, type PhysicsAssists } from "./assists.ts";
import {
  coreErrors,
  getLogger,
  isToyArtError,
  type Logger,
  type Unsubscribe,
  type Vec3,
  type World,
} from "@toyart/core";
import type { BackendHit, PhysicsBackend } from "./backend/physics_backend.ts";
import { type CollisionLayer, LayerTable } from "./collision_layers.ts";
import { physicsErrors } from "./physics_errors.ts";
import type { ResolvedPhysicsOptions } from "./physics_options.ts";
import type {
  PhysicsStats,
  PhysicsWorld,
  QueryOptions,
  QueryShape,
  RaycastHit,
  ShapeCastHit,
} from "./physics_world.ts";
import {
  physicsEntityCount,
  type PhysicsQueries,
  physicsQueries,
  subscribeBodyHooks,
  syncAllEntities,
} from "./sync/body_sync.ts";
import { OriginTracker } from "./sync/origin_shift.ts";
import { toPhysicsPosition, toWorldPosition } from "./sync/origin_convert.ts";
import { writeBackAll } from "./sync/writeback.ts";
import { EventDelivery } from "./systems/event_delivery.ts";
import { castProblems, overlapProblems } from "./query_arguments.ts";

/** A second failure within this many Ticks is not recovered from (§7.5). */
export const POISON_WINDOW_TICKS = 60;

type MutableStats = { -readonly [K in keyof PhysicsStats]: PhysicsStats[K] };

interface MutableHit {
  entity: BackendHit["entity"];
  distance: number;
  readonly point: Vec3;
  readonly normal: Vec3;
}

function createHit(): MutableHit {
  return {
    entity: 0 as BackendHit["entity"],
    distance: 0,
    point: { x: 0, y: 0, z: 0 },
    normal: { x: 0, y: 0, z: 0 },
  };
}

const NO_OPTIONS: QueryOptions = Object.freeze({});
const origin: Vec3 = { x: 0, y: 0, z: 0 };
const direction: Vec3 = { x: 0, y: 0, z: 0 };

/** Internal: the `physics` Resource and the state the physics Systems share. */
export class PhysicsWorldState implements PhysicsWorld {
  readonly options: ResolvedPhysicsOptions;
  readonly layers: readonly CollisionLayer[];
  readonly layerNames: readonly string[];
  readonly layerTable: LayerTable;
  readonly gravity: Vec3;
  debugView = false;
  assists: PhysicsAssists = DEFAULT_PHYSICS_ASSISTS;
  readonly stats: MutableStats = {
    bodies: 0,
    awakeBodies: 0,
    colliders: 0,
    characters: 0,
    joints: 0,
    stepMs: 0,
    steps: 0,
    droppedEvents: 0,
    streamedColliderMs: 0,
  };
  /** Streamed collider work since the last step (M13 §8.2); published by {@link endTickStats}. */
  streamedColliderPendingMs = 0;
  /** The backend once load() resolved, else null. */
  backend: PhysicsBackend | null = null;
  /** Set by the Plugin's disposer; a load that resolves afterwards frees its backend at once. */
  disposed = false;
  readonly delivery = new EventDelivery();
  readonly origin = new OriginTracker();
  /** TAE6001 is logged once per Game. */
  notReadyLogged = false;
  /** Tick of the last recovered failure (§7.5). */
  lastFailureTick = Number.NEGATIVE_INFINITY;
  log: Logger = getLogger("physics");
  readonly #world: World;
  #queries: PhysicsQueries | null = null;
  #unsubscribe: Unsubscribe | null = null;
  readonly #backendHit: BackendHit = createHit();
  readonly #rayHit: MutableHit = createHit();
  readonly #shapeHit: MutableHit = createHit();

  constructor(options: ResolvedPhysicsOptions, world: World) {
    this.options = options;
    this.layers = options.layers;
    this.layerNames = options.layers;
    this.layerTable = new LayerTable(options.layers, options.ignoredLayerPairs);
    this.gravity = { x: options.gravity.x, y: options.gravity.y, z: options.gravity.z };
    this.#world = world;
  }

  get ready(): boolean {
    return this.backend?.ready ?? false;
  }

  /** The physics queries of this World (resolved on first use). */
  get queries(): PhysicsQueries {
    return this.#queries ??= physicsQueries(this.#world);
  }

  /** Load: take the backend, subscribe the body hooks (existing Entities get bodies now). */
  attach(backend: PhysicsBackend, log: Logger): void {
    this.backend = backend;
    this.log = log;
    backend.attach(this.#world, log);
    this.origin.reset(this.#world.resource("floatingOrigin"));
    this.#unsubscribe = subscribeBodyHooks(this.#world, backend, log, this);
    this.copyStats();
  }

  /** Disposer: unsubscribe the hooks and free the backend. */
  detach(): void {
    this.disposed = true;
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.backend?.dispose();
    this.backend = null;
  }

  setGravity(gravity: Readonly<Vec3>): void {
    this.gravity.x = gravity.x;
    this.gravity.y = gravity.y;
    this.gravity.z = gravity.z;
  }

  raycast(
    rayOrigin: Readonly<Vec3>,
    rayDirection: Readonly<Vec3>,
    maxDistance: number,
    options: QueryOptions = NO_OPTIONS,
  ): Readonly<RaycastHit> | null {
    const problems = castProblems(rayOrigin, rayDirection, maxDistance, null);
    if (problems !== null) {
      throw physicsErrors.invalidQueryArguments({ query: "raycast" }, problems);
    }
    const mask = this.layerTable.queryMask(options.layers, "physics.raycast()");
    const backend = this.backend;
    if (backend === null) return null;
    this.#prepareCast(rayOrigin, rayDirection);
    const hit = this.#backendHit;
    if (
      !backend.castRay(
        origin,
        direction,
        maxDistance,
        mask,
        options.exclude ?? null,
        options.includeSensors ?? false,
        hit,
      )
    ) return null;
    return this.#toWorldHit(hit, this.#rayHit);
  }

  shapeCast(
    shape: QueryShape,
    castOrigin: Readonly<Vec3>,
    castDirection: Readonly<Vec3>,
    maxDistance: number,
    options: QueryOptions = NO_OPTIONS,
  ): Readonly<ShapeCastHit> | null {
    const problems = castProblems(castOrigin, castDirection, maxDistance, shape);
    if (problems !== null) {
      throw physicsErrors.invalidQueryArguments({ query: "shapeCast" }, problems);
    }
    const mask = this.layerTable.queryMask(options.layers, "physics.shapeCast()");
    const backend = this.backend;
    if (backend === null) return null;
    this.#prepareCast(castOrigin, castDirection);
    const hit = this.#backendHit;
    if (
      !backend.castShape(
        shape,
        origin,
        direction,
        maxDistance,
        mask,
        options.exclude ?? null,
        options.includeSensors ?? false,
        hit,
      )
    ) return null;
    return this.#toWorldHit(hit, this.#shapeHit);
  }

  overlap(
    shape: QueryShape,
    position: Readonly<Vec3>,
    out: BackendHit["entity"][],
    options: QueryOptions = NO_OPTIONS,
  ): number {
    const problems = overlapProblems(shape, position);
    if (problems !== null) {
      throw physicsErrors.invalidQueryArguments({ query: "overlap" }, problems);
    }
    const mask = this.layerTable.queryMask(options.layers, "physics.overlap()");
    const backend = this.backend;
    if (backend === null) {
      out.length = 0;
      return 0;
    }
    toPhysicsPosition(origin, position, this.origin.position);
    return backend.overlap(
      shape,
      origin,
      mask,
      options.exclude ?? null,
      options.includeSensors ?? false,
      out,
    );
  }

  settle(): void {
    this.#outsidePhases("physics.settle()");
    const backend = this.backend;
    if (backend === null) return;
    try {
      this.#settleNow(backend);
    } catch (cause) {
      this.handleFailure(this.#world.resource("time").tick, cause);
    }
    this.copyStats();
  }

  syncNow(): void {
    this.#outsidePhases("physics.syncNow()");
    this.applyComponentsNow();
  }

  /**
   * The comparison of `physics.sync` (Floating Origin shift, body and collider rebuilds,
   * teleports, one-way tops) without stepping and without the phase check: `syncNow()` and the
   * held-Ticks debug view (`debug/debug_while_held.ts`) call it. No-op before ready.
   */
  applyComponentsNow(): void {
    const backend = this.backend;
    if (backend === null) return;
    try {
      this.origin.shiftIfChanged(this.#world.resource("floatingOrigin"), backend);
      syncAllEntities(this.queries, backend);
      backend.refreshOneWayTops();
    } catch (cause) {
      this.handleFailure(this.#world.resource("time").tick, cause);
    }
    this.copyStats();
  }

  reset(): void {
    this.#outsidePhases("physics.reset()");
    const entities = physicsEntityCount(this.queries);
    if (entities > 0) throw physicsErrors.physicsResetWithBodies({ entities });
    this.layerTable.clearCache();
    const backend = this.backend;
    if (backend === null) return;
    try {
      backend.reset();
    } catch (cause) {
      this.handleFailure(this.#world.resource("time").tick, cause);
    }
    this.origin.reset(this.#world.resource("floatingOrigin"));
    this.copyStats();
  }

  /**
   * A Rapier call threw (§7.5): log TAE6004, rebuild every slot from Component data in a fresh
   * World and settle. Our own errors, and a second failure within 60 Ticks, are rethrown (the
   * System's onSystemError policy turns them into TAE1107).
   */
  handleFailure(tick: number, cause: unknown): void {
    const backend = this.backend;
    if (backend === null || isToyArtError(cause)) throw cause;
    if (tick - this.lastFailureTick < POISON_WINDOW_TICKS) throw cause;
    this.lastFailureTick = tick;
    this.log.error(physicsErrors.physicsWorldPoisoned({ tick, cause }));
    backend.recover();
    this.origin.reset(this.#world.resource("floatingOrigin"));
    this.#settleNow(backend);
    this.copyStats();
  }

  /** Copy the backend's counters into `stats`. */
  copyStats(): void {
    const from = this.backend?.stats;
    const stats = this.stats;
    stats.droppedEvents = this.delivery.dropped;
    if (from === undefined) return;
    stats.bodies = from.bodies;
    stats.awakeBodies = from.awakeBodies;
    stats.colliders = from.colliders;
    stats.characters = from.characters;
    stats.joints = from.joints;
    stats.stepMs = from.stepMs;
    stats.steps = from.steps;
  }

  /** End of a Tick's step: publish the streamed collider time and start a new measurement. */
  endTickStats(): void {
    this.stats.streamedColliderMs = this.streamedColliderPendingMs;
    this.streamedColliderPendingMs = 0;
  }

  /** The comparison of physics.sync, one held step, then writeback (§4.11 step 4). */
  #settleNow(backend: PhysicsBackend): void {
    const queries = this.queries;
    const floatingOrigin = this.#world.resource("floatingOrigin");
    this.origin.shiftIfChanged(floatingOrigin, backend);
    syncAllEntities(queries, backend);
    backend.refreshOneWayTops();
    backend.settle();
    writeBackAll(queries, backend, this.origin.position);
  }

  #outsidePhases(method: string): void {
    const phase = this.#world.phase;
    if (phase !== null) throw coreErrors.calledInsidePhase({ method, phase });
  }

  /** Origin-relative cast origin and unit direction into the module scratch vectors. */
  #prepareCast(castOrigin: Readonly<Vec3>, castDirection: Readonly<Vec3>): void {
    toPhysicsPosition(origin, castOrigin, this.origin.position);
    const length = Math.hypot(castDirection.x, castDirection.y, castDirection.z);
    direction.x = castDirection.x / length;
    direction.y = castDirection.y / length;
    direction.z = castDirection.z / length;
  }

  #toWorldHit(hit: BackendHit, out: MutableHit): MutableHit {
    out.entity = hit.entity;
    out.distance = hit.distance;
    toWorldPosition(out.point, hit.point, this.origin.position);
    out.normal.x = hit.normal.x;
    out.normal.y = hit.normal.y;
    out.normal.z = hit.normal.z;
    return out;
  }
}
