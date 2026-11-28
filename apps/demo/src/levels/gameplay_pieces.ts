/**
 * The demo's gameplay pieces: collectible gears and portals between Levels, plus the drawn arch of
 * a portal. Like the graybox kit, every function returns plain spawn data.
 *
 * Each piece carries a `readability` Readability Role, which is how the Style Preset knows what to
 * outline and what gets a blob shadow: gears are `collectible` (outlined in both presets, a blob
 * shadow under them), portal pads `interactive`.
 *
 * @module
 */

import type { SpawnData, Vec3 } from "@toyart/engine";
import { decor } from "./graybox.ts";

/** Options of {@link gear}. */
export interface GearOptions {
  /** Unique across the demo (progress remembers gears by name), e.g. "tabletopGear3". */
  readonly name: string;
  readonly at: Vec3;
  /** "flat" lies in the table plane (top-down view); "upright" faces a side camera. */
  readonly facing: "flat" | "upright";
}

/**
 * A collectible gear: a Trigger on layer `pickup` with the `gear` Component, in the `collectible`
 * Material Family (gold) with the `collectible` role.
 *
 * `idleMotion` spins and bobs it (checklist: "collectibles gold and spinning"). The spin turns
 * about an axis of the mesh after `mesh.offset`, and a torus spinning about its own axis looks
 * still, so the axis depends on the facing: an upright gear spins about its local Z (the world
 * vertical after the 90° offset), a flat gear tumbles about X.
 */
export function gear(options: GearOptions): SpawnData {
  const upright = options.facing === "upright";
  return {
    name: { value: options.name },
    transform: { position: { ...options.at } },
    mesh: {
      shape: "torus",
      size: { x: 0.6, y: 0.18, z: 0.6 },
      color: "collectible",
      family: "collectible",
      offset: { rotationDeg: { x: upright ? 90 : 0, y: 0, z: 0 } },
    },
    readability: { role: "collectible" },
    idleMotion: { spin: true, bob: true, spinAxis: upright ? "z" : "x" },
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
 * (`emissive`) floor pad with the `interactive` role. The pad lies on the floor, so it gets no blob
 * shadow. Pair it with {@link portalArch} for the frame.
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
    readability: { role: "interactive", blobShadow: "off" },
    collider: {
      shape: { kind: "box", size: { x: 1.2, y: 2, z: depth } },
      sensor: true,
      layer: "trigger",
    },
    portal: { target: options.target, gearsNeeded: options.gearsNeeded },
  };
}

/** The drawn frame of a portal at `at` (pad center): two `vinyl` posts and a lintel, no collider. */
export function portalArch(at: Vec3, depth = 2): SpawnData[] {
  const post = { x: 0.3, y: 2.4, z: 0.3 };
  const back = at.z - depth / 2;
  return [
    decor({
      at: { x: at.x - 1, y: at.y + 1.2, z: back },
      size: post,
      color: "lavender",
      family: "vinyl",
    }),
    decor({
      at: { x: at.x + 1, y: at.y + 1.2, z: back },
      size: post,
      color: "lavender",
      family: "vinyl",
    }),
    decor({
      at: { x: at.x, y: at.y + 2.55, z: back },
      size: { x: 2.3, y: 0.3, z: 0.3 },
      color: "lavender",
      family: "vinyl",
    }),
  ];
}
