/**
 * Graybox pieces shared by the examples: a ground slab, static blocks, a Player Character with a
 * following camera, and small toy markers. Every helper returns plain spawn data (or spawns in a
 * Level's `setup`), so each example reads as a list of shapes plus the kit Components it shows.
 *
 * @module
 */

import type { ComponentTypes, EntityId, SpawnData, Vec3, World } from "@toyart/engine";
import type {} from "@toyart/engine/kit"; // the npcBrain Component type

/** A static ground slab whose top is at y = 0 (`sizeX` × `sizeZ` metres). */
export function ground(sizeX = 24, sizeZ = 24, color = "felt-grass"): SpawnData {
  return block("ground", { x: 0, y: -0.5, z: 0 }, { x: sizeX, y: 1, z: sizeZ }, color, "felt");
}

/** A static rounded block of full size `size` centred at `center`, colliding as a box. */
export function block(
  name: string,
  center: Vec3,
  size: Vec3,
  color = "light-wood",
  family: "wood" | "felt" | "clay" | "vinyl" | "paper" = "wood",
): SpawnData {
  return {
    name: { value: name },
    transform: { position: { ...center } },
    mesh: { shape: "roundedBox", size: { ...size }, cornerRadius: 0.06, color, family },
    collider: { shape: { kind: "box", size: { ...size } } },
  };
}

/** A small drawn marker (no collider): a sphere of `color` at `position`. */
export function marker(name: string, position: Vec3, color: string, radius = 0.25): SpawnData {
  const size = { x: radius * 2, y: radius * 2, z: radius * 2 };
  return {
    name: { value: name },
    transform: { position: { ...position } },
    mesh: { shape: "sphere", size, color, family: "glossyPlastic" },
  };
}

/** One state of an `npcBrain` (spawn data lists take whole items, so the helpers fill defaults). */
export type NpcState = ComponentTypes["npcBrain"]["states"][number];
/** One transition of an {@link NpcState}. */
export type NpcTransition = NpcState["transitions"][number];

/** An `npcBrain` state with the Component's defaults for every field `options` leaves out. */
export function npcState(
  name: string,
  steer: NpcState["steer"],
  options: Partial<Omit<NpcState, "name" | "steer">> = {},
): NpcState {
  return {
    name,
    steer,
    target: "none",
    point: { x: 0, y: 0, z: 0 },
    entity: null,
    speed: 0.6,
    transitions: [],
    ...options,
  };
}

/** A transition to state `to` when `when` holds for `value` (metres, seconds or a Flag value). */
export function transition(
  to: string,
  when: NpcTransition["when"],
  value = 0,
  name = "",
): NpcTransition {
  return { to, when, value, name };
}

/** How {@link spawnPlayer} builds the Player Character. */
export interface PlayerOptions {
  /** Where the Character's centre starts. */
  readonly position: Vec3;
  /** Character Controller movement mode; default "topDown". */
  readonly mode?: "topDown" | "platformer";
  /** Extra Components (kit Components such as `respawner` or `health`). */
  readonly extra?: SpawnData;
}

/** Spawns the Player Character (named "player") and a camera that follows it; returns its id. */
export function spawnPlayer(world: World, options: PlayerOptions): EntityId {
  const player = world.spawn({
    name: { value: "player" },
    transform: { position: { ...options.position } },
    mesh: {
      shape: "capsule",
      size: { x: 0.6, y: 1, z: 0.6 },
      color: "hero-primary",
      family: "vinyl",
    },
    characterController: { movement: { mode: options.mode ?? "topDown" } },
    playerInput: {},
    squash: {},
    readability: { role: "player" },
    ...options.extra,
  });
  world.spawn({ name: { value: "camera" }, camera: { follow: player.id, rig: "auto" } });
  return player.id;
}
