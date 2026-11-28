/**
 * The demo's graybox kit: small functions that return spawn data for the toy shapes both Levels
 * are built from (wooden blocks, ramps, one-way shelf edges, drawers, gears, portals).
 *
 * Plain shapes in flat palette colours until M03 brings the toy materials. Every function returns
 * plain data, so a Level stays a readable list. The demo keeps its own kit (it never imports
 * `apps/sandbox`), the way a Game Developer's game would.
 *
 * @module
 */

import { quat, type SpawnData, type Vec3 } from "@toyart/engine";

/** A palette slot id of the active Style Preset ("light-wood", "felt-grass", ...). */
export type PaletteColor = string;

/** Options of {@link block}. */
export interface BlockOptions {
  /** Center of the block (World Position). */
  readonly at: Vec3;
  /** Full size in meters. */
  readonly size: Vec3;
  readonly color?: PaletteColor;
  /** Optional name (for tests and automation). */
  readonly name?: string;
}

/**
 * A solid wooden block: drawn as a rounded toy block, but it collides as a sharp box of the same
 * size, so neighbouring blocks (a ramp meeting a plateau, stacked books) form one flat surface
 * without bumps at their seams. An auto-fit collider would be a rounded box with that corner radius.
 */
export function block(options: BlockOptions): SpawnData {
  return {
    ...(options.name === undefined ? {} : { name: { value: options.name } }),
    transform: { position: { ...options.at } },
    mesh: {
      shape: "roundedBox",
      size: { ...options.size },
      cornerRadius: 0.04,
      color: options.color ?? "light-wood",
      family: "wood",
    },
    collider: { shape: { kind: "box", size: { ...options.size } } }, // no rigidBody = static
  };
}

/** Options of {@link decor}. */
export interface DecorOptions {
  readonly at: Vec3;
  readonly size: Vec3;
  readonly color: PaletteColor;
  readonly shape?: "box" | "roundedBox" | "cylinder" | "torus";
  readonly family?: "felt" | "wood" | "paper" | "vinyl";
}

/** A shape that is only drawn: no collider (a felt rug, train sleepers, a portal arch top). */
export function decor(options: DecorOptions): SpawnData {
  return {
    transform: { position: { ...options.at } },
    mesh: {
      shape: options.shape ?? "box",
      size: { ...options.size },
      color: options.color,
      family: options.family ?? "felt",
      castShadow: false,
    },
  };
}

/** Options of {@link ramp}. */
export interface RampOptions {
  /** Low end of the walkable top surface, at its center line. */
  readonly from: Vec3;
  /** High end of the walkable top surface, at its center line. */
  readonly to: Vec3;
  /** Width across the slope in meters. */
  readonly width: number;
  /** Default 0.3 m. */
  readonly thickness?: number;
  readonly color?: PaletteColor;
  readonly name?: string;
}

/**
 * A sloped board (a book spine, a plank) whose top surface runs exactly from `from` to `to`.
 * The slope angle is `atan(rise / run)`: Character Controllers walk up to 45°.
 */
export function ramp(options: RampOptions): SpawnData {
  const thickness = options.thickness ?? 0.3;
  const dx = options.to.x - options.from.x;
  const dy = options.to.y - options.from.y;
  const dz = options.to.z - options.from.z;
  const run = Math.hypot(dx, dz);
  const length = Math.hypot(run, dy);
  const yaw = Math.atan2(-dz, dx); // turns the board's local +X toward the run direction
  const pitch = Math.atan2(dy, run); // then tilts it up about its local Z
  const rotation = quat.multiply(
    quat.identity(),
    quat.fromYaw(quat.identity(), yaw),
    quat.fromAxisAngle(quat.identity(), { x: 0, y: 0, z: 1 }, pitch),
  );
  // The board's up axis after the rotation, to sink the center half a thickness below the top.
  const upX = -Math.sin(pitch) * Math.cos(yaw);
  const upY = Math.cos(pitch);
  const upZ = Math.sin(pitch) * Math.sin(yaw);
  const half = thickness / 2;
  return {
    ...(options.name === undefined ? {} : { name: { value: options.name } }),
    transform: {
      position: {
        x: (options.from.x + options.to.x) / 2 - upX * half,
        y: (options.from.y + options.to.y) / 2 - upY * half,
        z: (options.from.z + options.to.z) / 2 - upZ * half,
      },
      rotation,
    },
    mesh: {
      shape: "box",
      size: { x: length, y: thickness, z: options.width },
      color: options.color ?? "wood",
      family: "wood",
    },
    collider: {},
  };
}

/** Options of {@link oneWayEdge}. */
export interface OneWayEdgeOptions {
  /** Center of the top surface. */
  readonly top: Vec3;
  /** Length along the shelf. */
  readonly width: number;
  /** Depth across the lane. Default 3 m. */
  readonly depth?: number;
  readonly color?: PaletteColor;
}

/** A thin shelf edge you can jump up through and drop down through (down + jump). */
export function oneWayEdge(options: OneWayEdgeOptions): SpawnData {
  const thickness = 0.3;
  return {
    transform: {
      position: { x: options.top.x, y: options.top.y - thickness / 2, z: options.top.z },
    },
    mesh: {
      shape: "box",
      size: { x: options.width, y: thickness, z: options.depth ?? 3 },
      color: options.color ?? "warm-paper",
      family: "paper",
    },
    collider: { oneWay: true },
  };
}

/** Options of {@link drawer}. */
export interface DrawerOptions {
  /** Waypoints of the drawer's center (World Positions); it starts at the first one. */
  readonly points: readonly Vec3[];
  readonly size: Vec3;
  /** m/s along the path. Default 2. */
  readonly speed?: number;
  readonly color?: PaletteColor;
  readonly name?: string;
}

/** A Moving Platform: a drawer that slides back and forth along its waypoints, pausing at each. */
export function drawer(options: DrawerOptions): SpawnData {
  return {
    ...(options.name === undefined ? {} : { name: { value: options.name } }),
    transform: { position: { ...options.points[0] } },
    mesh: {
      shape: "roundedBox",
      size: { ...options.size },
      cornerRadius: 0.06,
      color: options.color ?? "coral",
      family: "wood",
    },
    rigidBody: { kind: "kinematicPosition" },
    collider: {},
    platformPath: {
      points: options.points.map((point) => ({ ...point })),
      speed: options.speed ?? 2,
      mode: "pingPong",
      pauseSeconds: 0.5,
    },
  };
}

/** Options of {@link gear}. */
export interface GearOptions {
  /** Unique across the demo (progress remembers gears by name), e.g. "tabletopGear3". */
  readonly name: string;
  readonly at: Vec3;
  /** "flat" lies in the table plane (top-down view); "upright" faces a side camera. */
  readonly facing: "flat" | "upright";
}

/** A collectible gear: a Trigger on layer `pickup` with the `gear` Component. */
export function gear(options: GearOptions): SpawnData {
  return {
    name: { value: options.name },
    transform: { position: { ...options.at } },
    mesh: {
      shape: "torus",
      size: { x: 0.6, y: 0.18, z: 0.6 },
      color: "collectible",
      family: "collectible",
      offset: { rotationDeg: { x: options.facing === "upright" ? 90 : 0, y: 0, z: 0 } },
    },
    collider: { shape: { kind: "sphere", radius: 0.45 }, sensor: true, layer: "pickup" },
    gear: {},
  };
}

/** Options of {@link portal}. */
export interface PortalOptions {
  readonly name: string;
  /** Center of the floor pad (World Position of its top surface). */
  readonly at: Vec3;
  /** A key of demoLevels. */
  readonly target: string;
  readonly gearsNeeded: number;
  /** Depth of the pad along Z. Default 2 m. */
  readonly depth?: number;
}

/**
 * A doorway: a 2 m tall Trigger on layer `trigger` with the `portal` Component, drawn as a glowing
 * floor pad. Pair it with {@link portalArch} for the frame.
 */
export function portal(options: PortalOptions): SpawnData {
  const depth = options.depth ?? 2;
  return {
    name: { value: options.name },
    transform: { position: { x: options.at.x, y: options.at.y + 1, z: options.at.z } },
    mesh: {
      shape: "box",
      size: { x: 1.6, y: 0.04, z: depth },
      color: "mint",
      family: "emissive",
      offset: { position: { x: 0, y: -0.98, z: 0 } }, // the pad sits on the floor
      castShadow: false,
    },
    collider: {
      shape: { kind: "box", size: { x: 1.2, y: 2, z: depth } },
      sensor: true,
      layer: "trigger",
    },
    portal: { target: options.target, gearsNeeded: options.gearsNeeded },
  };
}

/** The drawn frame of a portal at `at` (pad center): two posts and a lintel, no colliders. */
export function portalArch(at: Vec3, depth = 2): SpawnData[] {
  const post = { x: 0.3, y: 2.4, z: 0.3 };
  return [
    decor({
      at: { x: at.x - 1, y: at.y + 1.2, z: at.z - depth / 2 },
      size: post,
      color: "lavender",
      family: "vinyl",
    }),
    decor({
      at: { x: at.x + 1, y: at.y + 1.2, z: at.z - depth / 2 },
      size: post,
      color: "lavender",
      family: "vinyl",
    }),
    decor({
      at: { x: at.x, y: at.y + 2.55, z: at.z - depth / 2 },
      size: { x: 2.3, y: 0.3, z: 0.3 },
      color: "lavender",
      family: "vinyl",
    }),
  ];
}
