/**
 * Plugin "kitBuilding" (M16 contract §14): its System `kitBuilding.update` (preRender) drives each
 * active Build Mode of the World: the default aim 2 m in front of the slot's Player Character (on
 * the ground below, by a physics raycast), the ghost (a tinted box: green within range, red
 * outside; only when the render `mesh` Component is registered), the palette strip in the `bottom`
 * slot, and the default input: `interact` places, `dash` removes, `menuLeft`/`menuRight` cycle,
 * `zoom` rotates. createBuildMode works without this Plugin.
 *
 * @module
 */

import {
  definePlugin,
  defineSystem,
  type EntityId,
  type Plugin,
  quat,
  type Vec3,
  type World,
} from "@toyart/core";
import type { UiElement } from "@toyart/ui";
import type { GameBase } from "../../game.ts";
import { linkedGame } from "../../game_link.ts";
import { localPlayerCharacter } from "../../local_coop/local_player_characters.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { hasResource } from "../npc/npc_world.ts";
import { type BuildModeImpl, buildModesOf } from "./build_mode.ts";

/** Distance of the default aim in front of the Character (m, TUNED). */
export const BUILD_AIM_AHEAD_M = 2;
/** Ghost colours (palette-independent hex: they mark validity, not style). */
export const BUILD_GHOST_COLORS = Object.freeze({ valid: "#7BC47F", invalid: "#E07A6A" });

/** What the System keeps per Build Mode. */
interface ModeRuntime {
  unmountStrip: (() => void) | null;
  items: UiElement[];
  zoomSign: number;
}

/** Plugin "kitBuilding": Build Mode support (createBuildMode works with or without this Plugin). */
export function createBuildingPlugin(_options: ResolvedKitOptions): Plugin {
  const runtimes = new WeakMap<BuildModeImpl, ModeRuntime>();
  const ahead: Vec3 = { x: 0, y: 0, z: 0 };
  return definePlugin({
    name: "kitBuilding",
    doc: "Build Mode support (createBuildMode works with or without this Plugin).",
    systems: {
      update: defineSystem({
        phase: "preRender",
        doc: "Drives active Build Modes: default aim, ghost, palette strip and input (M16 §14).",
        run(world) {
          const game = linkedGame(world);
          if (game === null) return;
          for (const mode of buildModesOf(world)) {
            let runtime = runtimes.get(mode);
            if (runtime === undefined) {
              runtimes.set(mode, runtime = { unmountStrip: null, items: [], zoomSign: 0 });
            }
            if (!mode.active) {
              clear(world, mode, runtime);
              continue;
            }
            mode.setDefaultAim(defaultAim(world, game, mode.slot, ahead));
            updateGhost(world, mode);
            updateStrip(game, mode, runtime);
            readInput(world, mode, runtime);
          }
        },
      }),
    },
  });
}

/** 2 m in front of the slot's Character, dropped onto the ground below; null without one. */
function defaultAim(world: World, game: GameBase, slot: number, out: Vec3): Vec3 | null {
  const id = localPlayerCharacter(world, slot);
  const transform = id === null ? undefined : world.get(id)?.transform;
  if (transform === undefined) return null;
  const yaw = quat.yawOf(transform.rotation);
  out.x = transform.position.x - Math.sin(yaw) * BUILD_AIM_AHEAD_M;
  out.y = transform.position.y;
  out.z = transform.position.z - Math.cos(yaw) * BUILD_AIM_AHEAD_M;
  if (hasResource(world, "physics")) {
    const origin = { x: out.x, y: out.y + 2, z: out.z };
    const hit = game.physics.raycast(origin, { x: 0, y: -1, z: 0 }, 6);
    if (hit !== null && hit.entity !== id) out.y = hit.point.y;
  }
  return out;
}

function updateGhost(world: World, mode: BuildModeImpl): void {
  if (!world.registry.components().some((component) => component.name === "mesh")) return;
  const target = mode.target;
  const ghost = mode.ghost === null ? undefined : world.get(mode.ghost);
  if (target === null) {
    if (ghost !== undefined) world.despawn(ghost);
    mode.ghost = null;
    return;
  }
  const color = target.inRange ? BUILD_GHOST_COLORS.valid : BUILD_GHOST_COLORS.invalid;
  const rotation = quat.fromYaw(quat.identity(), mode.turns * Math.PI / 2);
  if (ghost === undefined) {
    mode.ghost = world.spawn({
      transform: { position: { ...target.position }, rotation },
      mesh: {
        shape: "roundedBox",
        size: { x: 1, y: 0.5, z: 1 },
        color,
        castShadow: false,
        receiveShadow: false,
      },
    } as never).id as EntityId;
    return;
  }
  const transform = ghost.transform!;
  transform.position.x = target.position.x;
  transform.position.y = target.position.y;
  transform.position.z = target.position.z;
  transform.rotation.x = rotation.x;
  transform.rotation.y = rotation.y;
  transform.rotation.z = rotation.z;
  transform.rotation.w = rotation.w;
  const mesh = (ghost as unknown as { mesh?: { color: string } }).mesh;
  if (mesh !== undefined) mesh.color = color;
}

function updateStrip(game: GameBase, mode: BuildModeImpl, runtime: ModeRuntime): void {
  const document = game.ui.document;
  if (document === null) return;
  if (runtime.unmountStrip === null) {
    const strip = document.createElement("ol");
    strip.setAttribute("class", "toy-list toy-build-palette");
    strip.setAttribute("role", "list");
    runtime.items = mode.palette.map((entry) => {
      const item = document.createElement("li");
      item.setAttribute("class", "toy-chip");
      item.setAttribute("data-toy-text", entry.labelKey);
      strip.append(item);
      return item;
    });
    runtime.unmountStrip = game.ui.mount("bottom", strip);
  }
  runtime.items.forEach((item, index) => {
    if (index === mode.selected) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
  });
}

function readInput(world: World, mode: BuildModeImpl, runtime: ModeRuntime): void {
  if (!hasResource(world, "localPlayers")) return;
  const input = world.resource("localPlayers").input(mode.slot);
  if (input === null) return;
  if (input.pressed("menuLeft")) mode.select(mode.selected - 1);
  if (input.pressed("menuRight")) mode.select(mode.selected + 1);
  const zoom = input.axis("zoom") as unknown as number;
  const sign = zoom > 0.5 ? 1 : zoom < -0.5 ? -1 : 0;
  if (sign !== 0 && sign !== runtime.zoomSign) mode.rotate(sign);
  runtime.zoomSign = sign;
  if (input.pressed("interact")) mode.place().catch(() => {});
  if (input.pressed("dash")) mode.remove().catch(() => {});
}

function clear(world: World, mode: BuildModeImpl, runtime: ModeRuntime): void {
  if (mode.ghost !== null) {
    const ghost = world.get(mode.ghost);
    if (ghost !== undefined) world.despawn(ghost);
    mode.ghost = null;
  }
  runtime.unmountStrip?.();
  runtime.unmountStrip = null;
  runtime.items = [];
  runtime.zoomSign = 0;
}
