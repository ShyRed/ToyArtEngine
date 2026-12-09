/**
 * What render reads of the current Level (M21 contract §8.1, §9.2): its name (TAE2023) and whether
 * it is an Open World (the cascaded shadow rig class). Read from the `level` Resource by name:
 * render does not import `@toyart/world`, and a World without the world Plugin (render tests) has
 * no Level.
 *
 * @module
 */

import type { World } from "@toyart/core";

/** The `level` Resource fields read here (world's `LevelControl`). */
interface LevelView {
  readonly current?: string | null;
  readonly currentId?: string | null;
  readonly document?: { readonly settings?: { readonly openWorld?: unknown } } | null;
}

function levelOf(world: World): LevelView | null {
  try {
    return (world.resource as (name: string) => unknown)("level") as LevelView;
  } catch {
    return null; // a World without the world Plugin
  }
}

/** True when the current Level is an Open World (`settings.openWorld` set). */
export function isOpenWorldLevel(world: World): boolean {
  const openWorld = levelOf(world)?.document?.settings?.openWorld;
  return openWorld !== undefined && openWorld !== null;
}

/** The current Level's Asset ID (`level.currentId`), `""` before the first load or without Levels. */
export function currentLevelId(world: World): string {
  return levelOf(world)?.currentId ?? "";
}

/** The current Level's name (or Asset ID), `"(none)"` before the first load or without Levels. */
export function currentLevelName(world: World): string {
  const level = levelOf(world);
  return level?.current ?? level?.currentId ?? "(none)";
}
