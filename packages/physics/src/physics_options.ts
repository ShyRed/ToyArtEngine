/**
 * Options of the physics Plugin (M02 contract §4.1) and their eager resolution: defaults applied,
 * every problem collected into one TAE6003, so createGame throws before anything runs.
 *
 * @module
 */

import { didYouMean, formatDidYouMean, type ValidationProblem, type Vec3 } from "@toyart/core";
import {
  COLLISION_LAYER_NAME,
  type CollisionLayer,
  DEFAULT_COLLISION_LAYERS,
  DEFAULT_IGNORED_LAYER_PAIRS,
  MAX_COLLISION_LAYERS,
} from "./collision_layers.ts";
import { physicsErrors } from "./physics_errors.ts";

/** Options of createPhysicsPlugin / createGame({ physics }). */
export interface PhysicsOptions {
  /** World gravity for rigid bodies, m/s². Default { x: 0, y: -9.81, z: 0 }. Character Controllers use their own jump gravity (§5.4). */
  readonly gravity?: Vec3;
  /** Extra layer names appended to DEFAULT_COLLISION_LAYERS (at most 16 layers in total). */
  readonly layers?: readonly string[];
  /** Pairs that never collide or trigger each other (queries ignore this table, §4.2). Replaces DEFAULT_IGNORED_LAYER_PAIRS when given. */
  readonly ignoredLayerPairs?: readonly (readonly [CollisionLayer, CollisionLayer])[];
  /** Layers that block camera avoidance sphere casts (§8.3). Default ["world"]: props and characters never push the camera. */
  readonly cameraBlockingLayers?: readonly CollisionLayer[];
  /** Per capped event type (triggerEntered, contactStarted, contactImpact). Default 64. */
  readonly maxContactEventsPerTick?: number;
  /** Rapier solver iterations. Default 4 (Rapier's default; stacks of 10+ toy blocks stay stable at 60 Hz). */
  readonly solverIterations?: number;
}

/** The defaults of {@link PhysicsOptions}. */
export const defaultPhysicsOptions: {
  readonly gravity: { readonly x: 0; readonly y: -9.81; readonly z: 0 };
  readonly layers: readonly [];
  readonly ignoredLayerPairs: typeof DEFAULT_IGNORED_LAYER_PAIRS;
  readonly cameraBlockingLayers: readonly ["world"];
  readonly maxContactEventsPerTick: 64;
  readonly solverIterations: 4;
} = Object.freeze(
  {
    gravity: Object.freeze({ x: 0, y: -9.81, z: 0 } as const),
    layers: Object.freeze([] as const),
    ignoredLayerPairs: DEFAULT_IGNORED_LAYER_PAIRS,
    cameraBlockingLayers: Object.freeze(["world"] as const),
    maxContactEventsPerTick: 64,
    solverIterations: 4,
  } as const,
);

/** Internal: PhysicsOptions with every default applied and validated. */
export interface ResolvedPhysicsOptions {
  readonly gravity: Readonly<Vec3>;
  /** Every layer name in bit order: DEFAULT_COLLISION_LAYERS, then options.layers. */
  readonly layers: readonly CollisionLayer[];
  readonly ignoredLayerPairs: readonly (readonly [CollisionLayer, CollisionLayer])[];
  readonly cameraBlockingLayers: readonly CollisionLayer[];
  readonly maxContactEventsPerTick: number;
  readonly solverIterations: number;
}

/**
 * Internal: apply the defaults and validate eagerly. Every problem is collected into one TAE6003
 * (`site` names the caller, e.g. "createPhysicsPlugin").
 */
export function resolvePhysicsOptions(
  options: PhysicsOptions = {},
  site = "createPhysicsPlugin",
): ResolvedPhysicsOptions {
  const problems: ValidationProblem[] = [];
  const gravity = options.gravity ?? defaultPhysicsOptions.gravity;
  for (const axis of ["x", "y", "z"] as const) {
    if (!Number.isFinite(gravity[axis])) {
      problems.push({
        path: `physics.gravity.${axis}`,
        message: "must be a finite number",
        received: String(gravity[axis]),
      });
    }
  }
  const layers = resolveLayers(options.layers ?? [], problems);
  const known = (name: string, path: string): void => {
    if (layers.includes(name as CollisionLayer)) return;
    problems.push({
      path,
      message: `unknown Collision Layer "${name}"${formatDidYouMean(didYouMean(name, layers))}`,
      received: name,
    });
  };
  const ignoredLayerPairs = options.ignoredLayerPairs ?? defaultPhysicsOptions.ignoredLayerPairs;
  ignoredLayerPairs.forEach(([a, b], index) => {
    known(a, `physics.ignoredLayerPairs[${index}][0]`);
    known(b, `physics.ignoredLayerPairs[${index}][1]`);
  });
  const cameraBlockingLayers = options.cameraBlockingLayers ??
    defaultPhysicsOptions.cameraBlockingLayers;
  cameraBlockingLayers.forEach((name, index) =>
    known(name, `physics.cameraBlockingLayers[${index}]`)
  );
  const maxContactEventsPerTick = options.maxContactEventsPerTick ??
    defaultPhysicsOptions.maxContactEventsPerTick;
  checkInteger(maxContactEventsPerTick, 1, 4096, "physics.maxContactEventsPerTick", problems);
  const solverIterations = options.solverIterations ?? defaultPhysicsOptions.solverIterations;
  checkInteger(solverIterations, 1, 16, "physics.solverIterations", problems);
  if (problems.length > 0) throw physicsErrors.invalidPhysicsOptions({ site }, problems);
  return {
    gravity: { x: gravity.x, y: gravity.y, z: gravity.z },
    layers,
    ignoredLayerPairs,
    cameraBlockingLayers,
    maxContactEventsPerTick,
    solverIterations,
  };
}

/** Defaults then extra names; checks the name pattern, duplicates and the 16-layer limit. */
function resolveLayers(extra: readonly string[], problems: ValidationProblem[]): CollisionLayer[] {
  const layers: string[] = [...DEFAULT_COLLISION_LAYERS];
  extra.forEach((name, index) => {
    const path = `physics.layers[${index}]`;
    if (typeof name !== "string" || !COLLISION_LAYER_NAME.test(name)) {
      problems.push({
        path,
        message: "must be a camelCase name matching /^[a-z][a-zA-Z0-9]*$/",
        received: String(name),
      });
      return;
    }
    if (layers.includes(name)) {
      problems.push({ path, message: `duplicate Collision Layer "${name}"`, received: name });
      return;
    }
    layers.push(name);
  });
  if (DEFAULT_COLLISION_LAYERS.length + extra.length > MAX_COLLISION_LAYERS) {
    problems.push({
      path: "physics.layers",
      message:
        `at most ${MAX_COLLISION_LAYERS} Collision Layers in total (${DEFAULT_COLLISION_LAYERS.length} built in)`,
      received: String(DEFAULT_COLLISION_LAYERS.length + extra.length),
    });
  }
  return layers as CollisionLayer[];
}

function checkInteger(
  value: number,
  min: number,
  max: number,
  path: string,
  problems: ValidationProblem[],
): void {
  if (Number.isInteger(value) && value >= min && value <= max) return;
  problems.push({
    path,
    message: `must be an integer in ${min}..${max}`,
    expected: `${min}..${max}`,
    received: String(value),
  });
}
