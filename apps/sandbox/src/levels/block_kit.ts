/**
 * Graybox helpers for the sandbox's physics Levels (M02 contract §11.1): static blocks, ramps,
 * one-way caps, moving platforms, toy blocks, gears and trigger zones as plain spawn data.
 *
 * Every helper takes World Positions in meters and returns {@link SpawnData}, so a Level reads as a
 * list of shapes. Static pieces draw as rounded toy blocks but collide as sharp boxes
 * (`collider.shape.box` of the same size), so neighbouring blocks form one flat floor without
 * bumps at their seams. Box sizes are full sizes, like `mesh.size`.
 *
 * @module
 */

import { quat, type SpawnData, type Vec3 } from "@toyart/engine";
import "../physics_components.ts";

/** Looks of a static piece. */
export interface BlockLook {
  /** Palette slot id. Default "light-wood". */
  readonly color?: string;
  /** Material family. Default "wood". */
  readonly family?: "wood" | "vinyl" | "felt" | "clay" | "glossyPlastic" | "paper" | "fabric";
  /** Entity name (tests and scripts find pieces by name). */
  readonly name?: string;
}

function look(options: BlockLook, color: string, family: BlockLook["family"]) {
  return {
    color: options.color ?? color,
    family: options.family ?? family ?? "wood",
  };
}

function named(options: BlockLook): SpawnData {
  return options.name === undefined ? {} : { name: { value: options.name } };
}

/** A static block whose full size is `size`, centered at `center`. */
export function block(center: Vec3, size: Vec3, options: BlockLook = {}): SpawnData {
  return {
    ...named(options),
    transform: { position: { ...center } },
    mesh: {
      shape: "roundedBox",
      size: { ...size },
      cornerRadius: 0.06,
      ...look(options, "light-wood", "wood"),
    },
    collider: { shape: { kind: "box", size: { ...size } } },
  };
}

/**
 * A static block spanning `fromX..toX` and `bottomY..topY` on a side-scroller lane (`z`), `depth`
 * meters deep (default 3, the Storybook ground depth).
 */
export function span(
  fromX: number,
  toX: number,
  bottomY: number,
  topY: number,
  options: BlockLook & { readonly z?: number; readonly depth?: number } = {},
): SpawnData {
  return block(
    { x: (fromX + toX) / 2, y: (bottomY + topY) / 2, z: options.z ?? 0 },
    { x: toX - fromX, y: topY - bottomY, z: options.depth ?? 3 },
    options,
  );
}

/** Where a ramp starts and how it rises. */
export interface RampOptions extends BlockLook {
  /** Slope angle in degrees (0 < angle < 90). */
  readonly angleDeg: number;
  /** Height gained from the foot to the top edge, in meters. */
  readonly rise: number;
  /** Width across the slope, in meters. Default 3. */
  readonly width?: number;
  /** Direction the ramp rises toward, as a yaw about +Y: 0 = +X, 90 = -Z, 180 = -X. Default 0. */
  readonly towardYawDeg?: number;
}

/** Thickness of a ramp slab below its walking surface. */
const RAMP_THICKNESS = 0.4;

/**
 * A static ramp whose walking surface starts at `foot` (the low edge, on the floor) and rises
 * `rise` meters at `angleDeg`. The slab extends below the floor at the foot, so the floor and the
 * slope meet without a lip; the top edge ends exactly at `foot.y + rise`, ready for a block.
 */
export function ramp(foot: Vec3, options: RampOptions): SpawnData {
  const angle = (options.angleDeg * Math.PI) / 180;
  const yaw = ((options.towardYawDeg ?? 0) * Math.PI) / 180;
  const run = options.rise / Math.tan(angle);
  const slopeLength = options.rise / Math.sin(angle);
  const below = RAMP_THICKNESS / Math.tan(angle); // buried extension at the foot
  const length = slopeLength + below;
  // In the ramp's own vertical plane: u along the rise direction, v up.
  const topCenterU = run / 2;
  const topCenterV = options.rise / 2;
  const u = topCenterU + (RAMP_THICKNESS / 2) * Math.sin(angle) - (below / 2) * Math.cos(angle);
  const v = topCenterV - (RAMP_THICKNESS / 2) * Math.cos(angle) - (below / 2) * Math.sin(angle);
  const direction = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const tilt = quat.fromEulerDeg(quat.identity(), 0, 0, options.angleDeg);
  const turn = quat.fromYaw(quat.identity(), yaw);
  const rotation = quat.multiply(quat.identity(), turn, tilt);
  const size = { x: length, y: RAMP_THICKNESS, z: options.width ?? 3 };
  return {
    ...named(options),
    transform: {
      position: { x: foot.x + direction.x * u, y: foot.y + v, z: foot.z + direction.z * u },
      rotation,
    },
    mesh: { shape: "box", size: { ...size }, ...look(options, "sunflower", "wood") },
    collider: { shape: { kind: "box", size: { ...size } } },
  };
}

/** A static one-way cap (passable from below, droppable with down + jump) whose top is at `top`. */
export function oneWay(
  centerX: number,
  top: number,
  width: number,
  options: BlockLook = {},
): SpawnData {
  const size = { x: width, y: 0.3, z: 3 };
  return {
    ...named(options),
    transform: { position: { x: centerX, y: top - size.y / 2, z: 0 } },
    mesh: {
      shape: "roundedBox",
      size: { ...size },
      cornerRadius: 0.06,
      ...look(options, "coral", "vinyl"),
    },
    collider: { shape: { kind: "box", size: { ...size } }, oneWay: true },
  };
}

/** A moving platform's path, as `platformPath` data. */
export interface MovingPlatformOptions extends BlockLook {
  readonly size: Vec3;
  /** Waypoints (World Positions); fewer than 2 = spin only. */
  readonly points: readonly Vec3[];
  /** Start position. Default: the first waypoint. */
  readonly position?: Vec3;
  /** m/s along the path. Default 2. */
  readonly speed?: number;
  readonly mode?: "pingPong" | "loop" | "once";
  readonly ease?: "easeInOutSine" | "linear";
  /** Seconds at each waypoint. Default 0.5. */
  readonly pauseSeconds?: number;
  readonly spinDegPerS?: Vec3;
  readonly oneWay?: boolean;
  readonly shape?: "roundedBox" | "box" | "cylinder";
}

/** A `kinematicPosition` platform driven by `platformPath`, starting at `position` or its first point. */
export function movingPlatform(options: MovingPlatformOptions): SpawnData {
  const start = options.position ?? options.points[0] ?? { x: 0, y: 0, z: 0 };
  const isCylinder = options.shape === "cylinder";
  return {
    ...named(options),
    transform: { position: { ...start } },
    mesh: {
      shape: options.shape ?? "roundedBox",
      size: { ...options.size },
      cornerRadius: 0.06,
      ...look(options, "sky-blue", "glossyPlastic"),
    },
    rigidBody: { kind: "kinematicPosition" },
    collider: {
      shape: isCylinder
        ? { kind: "cylinder", height: options.size.y, radius: options.size.x / 2 }
        : { kind: "box", size: { ...options.size } },
      oneWay: options.oneWay ?? false,
    },
    platformPath: {
      points: options.points.map((point) => ({ ...point })),
      speed: options.speed ?? 2,
      mode: options.mode ?? "pingPong",
      ease: options.ease ?? "easeInOutSine",
      pauseSeconds: options.pauseSeconds ?? 0.5,
      spinDegPerS: { ...(options.spinDegPerS ?? { x: 0, y: 0, z: 0 }) },
    },
  };
}

/** `count` points on a circle of `radius` around `center` in the XY plane, counterclockwise from +X. */
export function circlePoints(center: Vec3, radius: number, count: number): Vec3[] {
  const points: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (2 * Math.PI * i) / count;
    points.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
      z: center.z,
    });
  }
  return points;
}

/** Edge length of a toy block, in meters. */
export const TOY_BLOCK_SIZE = 0.5;

const TOY_BLOCK_COLORS = ["tomato", "sunflower", "sky-blue", "mint", "lavender"] as const;

/** A dynamic 0.5 m toy block (layer `prop`), created asleep so a pile costs nothing until touched. */
export function toyBlock(position: Vec3, index = 0): SpawnData {
  const size = { x: TOY_BLOCK_SIZE, y: TOY_BLOCK_SIZE, z: TOY_BLOCK_SIZE };
  return {
    transform: { position: { ...position } },
    mesh: {
      shape: "roundedBox",
      size,
      cornerRadius: 0.06,
      color: TOY_BLOCK_COLORS[index % TOY_BLOCK_COLORS.length],
      family: "vinyl",
    },
    rigidBody: { startAsleep: true },
    collider: { shape: { kind: "box", size: { ...size } }, layer: "prop" },
  };
}

/** A gear pickup named `name`: a torus on a sensor sphere (layer `pickup`). */
export function gear(name: string, position: Vec3): SpawnData {
  return {
    name: { value: name },
    gear: {},
    transform: { position: { ...position } },
    mesh: {
      shape: "torus",
      size: { x: 0.6, y: 0.15, z: 0.6 },
      color: "collectible",
      family: "vinyl",
    },
    collider: { shape: { kind: "sphere", radius: 0.4 }, sensor: true, layer: "pickup" },
  };
}

/** An invisible sensor box (layer `trigger`) with extra Components (goal, pond, cameraZone, ...). */
export function triggerZone(
  name: string,
  center: Vec3,
  size: Vec3,
  extra: SpawnData = {},
): SpawnData {
  return {
    name: { value: name },
    transform: { position: { ...center } },
    collider: { shape: { kind: "box", size: { ...size } }, sensor: true, layer: "trigger" },
    ...extra,
  };
}

/** The goal flag: a pole with a flag and a sensor box around it (Component `goal`). */
export function goalFlag(position: Vec3): SpawnData[] {
  return [
    triggerZone("goal", { x: position.x, y: position.y + 1, z: position.z }, { x: 1, y: 2, z: 3 }, {
      goal: {},
      mesh: {
        shape: "cylinder",
        size: { x: 0.12, y: 2, z: 0.12 },
        color: "warm-gray",
        family: "wood",
      },
    }),
    {
      transform: { position: { x: position.x + 0.35, y: position.y + 1.7, z: position.z } },
      mesh: {
        shape: "box",
        size: { x: 0.6, y: 0.4, z: 0.05 },
        color: "hero-accent",
        family: "fabric",
      },
    },
  ];
}
