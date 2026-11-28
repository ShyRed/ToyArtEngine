/**
 * System `physics.sync` (tick; labels `physics`, `phaseEnd`; first physics member; M02 contract
 * §4.9, §6.1, §7.2): not ready → TAE6001 once; Floating Origin shift; compare Components with slots
 * (rebuilds, teleports, velocity writes, lock and lane changes); refresh one-way tops on driven
 * bodies from the pose Rapier holds; advance `platformPath`s and set every driven body's target.
 *
 * @module
 */

import {
  defineSystem,
  type Quat,
  quat,
  type SystemContext,
  type Vec3,
  type World,
} from "@toyart/core";
import type { PhysicsBackend } from "../backend/physics_backend.ts";
import { physicsErrors } from "../physics_errors.ts";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import { stepPlatformPath } from "../platforms/platform_path_eval.ts";
import { syncAllEntities } from "../sync/body_sync.ts";
import { toPhysicsPosition } from "../sync/origin_convert.ts";
import { FloatQuat, FloatVec3 } from "../sync/float_vectors.ts";

const target: Vec3 = new FloatVec3();
const advanced: Vec3 = new FloatVec3();
const spin: Quat = new FloatQuat();
const targetRotation: Quat = new FloatQuat();
const axis: Vec3 = new FloatVec3();
/** Entities warned about with TAE6108 (once per Entity), per World. */
const warnedPlatforms = new WeakMap<World, Set<number>>();

/** physics.sync: Components -> Rapier, before the controllers and the step. */
export const syncSystem = defineSystem({
  phase: "tick",
  labels: ["physics", "phaseEnd"],
  doc:
    "Compares physics Components with the Rapier bodies built from them (rebuilds, teleports, velocity writes, Axis Locks) and advances platform paths.",
  run: (world, ctx) => {
    const state = world.resource("physics") as PhysicsWorldState;
    const backend = state.backend;
    if (backend === null) {
      if (!state.notReadyLogged) {
        state.notReadyLogged = true;
        ctx.log.warn(physicsErrors.physicsNotReady({ tick: ctx.time.tick }));
      }
      return;
    }
    try {
      syncTick(world, state, backend, ctx);
    } catch (cause) {
      state.handleFailure(ctx.time.tick, cause);
    }
  },
});

function syncTick(
  world: World,
  state: PhysicsWorldState,
  backend: PhysicsBackend,
  ctx: SystemContext<"tick">,
): void {
  const floatingOrigin = world.resource("floatingOrigin");
  state.origin.shiftIfChanged(floatingOrigin, backend);
  const queries = state.queries;
  syncAllEntities(queries, backend);
  backend.refreshOneWayTops();
  const origin = state.origin.position;
  const bodies = queries.bodies.entities;
  for (let i = 0; i < bodies.length; i++) {
    const entity = bodies[i];
    const body = entity.rigidBody;
    const transform = entity.transform;
    const path = entity.platformPath;
    if (body.kind === "kinematicPosition") {
      if (path !== undefined) stepPlatformPath(path, transform, ctx.time, ctx.dt);
      toPhysicsPosition(target, transform.position, origin);
      backend.setDrivenTarget(entity.id, target, transform.rotation);
    } else if (body.kind === "kinematicVelocity") {
      advanced.x = transform.position.x + body.velocity.x * ctx.dt;
      advanced.y = transform.position.y + body.velocity.y * ctx.dt;
      advanced.z = transform.position.z + body.velocity.z * ctx.dt;
      toPhysicsPosition(target, advanced, origin);
      integrateSpin(transform.rotation, body.angularVelocity, ctx.dt, targetRotation);
      backend.setDrivenTarget(entity.id, target, targetRotation);
    }
    if (path !== undefined && body.kind !== "kinematicPosition") {
      warnPlatform(world, ctx, entity.id, body.kind);
    }
  }
  const platforms = queries.platforms.entities;
  for (let i = 0; i < platforms.length; i++) {
    if (platforms[i].rigidBody === undefined) warnPlatform(world, ctx, platforms[i].id, "none");
  }
}

/** `rotation` turned by `degPerS` (World axes) for `dt` seconds, into `out`. */
function integrateSpin(
  rotation: Readonly<Quat>,
  degPerS: Readonly<Vec3>,
  dt: number,
  out: Quat,
): void {
  const rate = Math.hypot(degPerS.x, degPerS.y, degPerS.z);
  if (!(rate > 0)) {
    out.x = rotation.x;
    out.y = rotation.y;
    out.z = rotation.z;
    out.w = rotation.w;
    return;
  }
  axis.x = degPerS.x / rate;
  axis.y = degPerS.y / rate;
  axis.z = degPerS.z / rate;
  quat.fromAxisAngle(spin, axis, rate * dt * (Math.PI / 180));
  quat.multiply(out, spin, rotation);
  quat.normalize(out, out);
}

function warnPlatform(
  world: World,
  ctx: SystemContext<"tick">,
  entity: number,
  kind: string,
): void {
  let warned = warnedPlatforms.get(world);
  if (warned === undefined) warnedPlatforms.set(world, warned = new Set());
  if (warned.has(entity)) return;
  warned.add(entity);
  ctx.log.warn(physicsErrors.platformPathNeedsKinematicBody({ entity, kind }));
}
