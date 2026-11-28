/**
 * The demo's graybox kit: small functions that return spawn data for the static toy shapes both
 * Levels are built from (wooden blocks, sloped boards, one-way shelf edges, drawers, drawn decor).
 * The gameplay pieces (gears, portals) live in `gameplay_pieces.ts`.
 *
 * Every piece takes a {@link BlockLook}: a Palette Slot and a Material Family (M03 toy materials:
 * lacquered `wood`, `felt`, `paper`, `fabric`, `vinyl`, `paintedMetal`, ...). Use only slots of
 * `SHARED_PALETTE_SLOTS`, so a Level renders under the Diorama and the Storybook preset and every
 * blend of the two without a missing-slot warning (TAE4002).
 *
 * Every function returns plain data, so a Level stays a readable list. The demo keeps its own kit
 * (it never imports `apps/sandbox`), the way a Game Developer's game would.
 *
 * @module
 */

import { type MaterialFamilyId, quat, type SpawnData, type Vec3 } from "@toyart/engine";

/** A Palette Slot id of the active Style Preset ("light-wood", "felt-grass", ...). */
export type PaletteColor = string;

/** How a piece looks: its Palette Slot and its Material Family. Each piece has its own defaults. */
export interface BlockLook {
  readonly color?: PaletteColor;
  readonly family?: MaterialFamilyId;
}

/** Options of {@link block}. */
export interface BlockOptions extends BlockLook {
  /** Center of the block (World Position). */
  readonly at: Vec3;
  /** Full size in meters. */
  readonly size: Vec3;
  /** Optional name (for tests and automation). */
  readonly name?: string;
}

/**
 * A solid block, by default lacquered `light-wood`: drawn as a rounded toy block, but it collides
 * as a sharp box of the same size, so neighbouring blocks (a ramp meeting a plateau, stacked books)
 * form one flat surface without bumps at their seams. An auto-fit collider would be a rounded box
 * with that corner radius.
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
      family: options.family ?? "wood",
    },
    collider: { shape: { kind: "box", size: { ...options.size } } }, // no rigidBody = static
  };
}

/** Options of {@link decor}. */
export interface DecorOptions extends BlockLook {
  readonly at: Vec3;
  readonly size: Vec3;
  readonly color: PaletteColor;
  readonly shape?: "box" | "roundedBox" | "cylinder" | "torus";
}

/** A shape that is only drawn, by default `felt`: no collider (a rug, train sleepers, a wall). */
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
export interface RampOptions extends BlockLook {
  /** Low end of the walkable top surface, at its center line. */
  readonly from: Vec3;
  /** High end of the walkable top surface, at its center line. */
  readonly to: Vec3;
  /** Width across the slope in meters. */
  readonly width: number;
  /** Default 0.3 m. */
  readonly thickness?: number;
  readonly name?: string;
}

/**
 * A sloped board (a book spine, a plank; by default lacquered `wood`) whose top surface runs
 * exactly from `from` to `to`. The slope angle is `atan(rise / run)`: Character Controllers walk up
 * to 45°.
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
      family: options.family ?? "wood",
    },
    collider: {},
  };
}

/** Options of {@link oneWayEdge}. */
export interface OneWayEdgeOptions extends BlockLook {
  /** Center of the top surface. */
  readonly top: Vec3;
  /** Length along the shelf. */
  readonly width: number;
  /** Depth across the lane. Default 3 m. */
  readonly depth?: number;
}

/**
 * A thin shelf edge (by default `warm-paper` card) you can jump up through and drop down through
 * (down + jump).
 */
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
      family: options.family ?? "paper",
    },
    collider: { oneWay: true },
  };
}

/** Options of {@link drawer}. */
export interface DrawerOptions extends BlockLook {
  /** Waypoints of the drawer's center (World Positions); it starts at the first one. */
  readonly points: readonly Vec3[];
  readonly size: Vec3;
  /** m/s along the path. Default 2. */
  readonly speed?: number;
  readonly name?: string;
}

/**
 * A Moving Platform: a drawer (by default lacquered `dark-wood`) that slides back and forth along
 * its waypoints, pausing at each.
 */
export function drawer(options: DrawerOptions): SpawnData {
  return {
    ...(options.name === undefined ? {} : { name: { value: options.name } }),
    transform: { position: { ...options.points[0] } },
    mesh: {
      shape: "roundedBox",
      size: { ...options.size },
      cornerRadius: 0.06,
      color: options.color ?? "dark-wood",
      family: options.family ?? "wood",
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
