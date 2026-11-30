/**
 * The Level settings panel's logic (EDT-24, M08 §13.2): checking a settings patch before it
 * becomes a `setLevelSettingsCommand`, and drawing bounds and the kill plane as editor lines.
 *
 * @module
 */

import { isAssetId } from "@toyart/assets";
import type { ColorRef, DebugDraw, Vec3 } from "@toyart/core";
import type { CommandFactories } from "../save/content_tools.ts";
import type { LevelSettings } from "@toyart/world";
import type { EditorCommandLike } from "../save/seams.ts";

/** Longest spawn point name (the `spawnPoint.name` field's limit). */
const MAX_SPAWN_POINT_NAME = 32;

/** Half the side of the kill plane square drawn when the Level has no bounds (TUNED). */
export const KILL_PLANE_DRAW_HALF_SIZE_M = 50;

/** Editor line colours of the Level settings (accent and a warning red). */
export const BOUNDS_COLOR: ColorRef = "#FFB020";
export const KILL_PLANE_COLOR: ColorRef = "#E5484D";

/** Problems of a settings patch, by setting name; empty when the patch can be applied. */
export function settingsPatchProblems(
  patch: Partial<LevelSettings>,
): Readonly<Record<string, string>> {
  const problems: Record<string, string> = {};
  const bounds = patch.bounds;
  if (bounds !== undefined) {
    const axes = ["x", "y", "z"] as const;
    if (axes.some((axis) => !Number.isFinite(bounds.min[axis] + bounds.max[axis]))) {
      problems.bounds = "Every bounds value must be a finite number.";
    } else if (axes.some((axis) => bounds.min[axis] > bounds.max[axis])) {
      problems.bounds = "Each min must be at most its max.";
    }
  }
  if (patch.killPlaneY !== undefined && !Number.isFinite(patch.killPlaneY)) {
    problems.killPlaneY = "The kill plane height must be a finite number.";
  }
  const spawn = patch.spawnPoint;
  if (spawn !== undefined && (spawn === "" || spawn.length > MAX_SPAWN_POINT_NAME)) {
    problems.spawnPoint = `Enter a spawn point name of 1 to ${MAX_SPAWN_POINT_NAME} characters.`;
  }
  // Music is stored now and played from M14 (AUD): any Asset ID or none.
  if (patch.music !== undefined && patch.music !== null && !isAssetId(patch.music)) {
    problems.music = "Pick a music Asset ID or none.";
  }
  return problems;
}

/**
 * The command for a settings patch, or the problems that prevent it. One command per change, so
 * every edit in the panel is one undo step.
 */
export function levelSettingsCommand(
  factories: Pick<CommandFactories, "setLevelSettingsCommand">,
  patch: Partial<LevelSettings>,
):
  | { readonly ok: true; readonly command: EditorCommandLike }
  | { readonly ok: false; readonly problems: Readonly<Record<string, string>> } {
  const problems = settingsPatchProblems(patch);
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return { ok: true, command: factories.setLevelSettingsCommand(patch) };
}

/** Draws the Level bounds box and the kill plane (a square at killPlaneY) as debug lines. */
export function drawLevelSettings(
  debug: Pick<DebugDraw, "box" | "line">,
  settings: LevelSettings,
): void {
  const bounds = settings.bounds;
  if (bounds !== undefined) {
    const center: Vec3 = {
      x: (bounds.min.x + bounds.max.x) / 2,
      y: (bounds.min.y + bounds.max.y) / 2,
      z: (bounds.min.z + bounds.max.z) / 2,
    };
    const size: Vec3 = {
      x: bounds.max.x - bounds.min.x,
      y: bounds.max.y - bounds.min.y,
      z: bounds.max.z - bounds.min.z,
    };
    debug.box(center, size, BOUNDS_COLOR);
  }
  const y = settings.killPlaneY;
  if (y === undefined) return;
  const half = KILL_PLANE_DRAW_HALF_SIZE_M;
  const minX = bounds?.min.x ?? -half;
  const maxX = bounds?.max.x ?? half;
  const minZ = bounds?.min.z ?? -half;
  const maxZ = bounds?.max.z ?? half;
  const corners: Vec3[] = [
    { x: minX, y, z: minZ },
    { x: maxX, y, z: minZ },
    { x: maxX, y, z: maxZ },
    { x: minX, y, z: maxZ },
  ];
  corners.forEach((corner, index) => {
    debug.line(corner, corners[(index + 1) % corners.length], KILL_PLANE_COLOR);
  });
}
