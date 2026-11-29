/**
 * Code Levels (moved from `@toyart/engine` in M04 with the same signature, plus `id`; M04 §6.3):
 * plain spawn data plus an optional setup function, Perspective and style.
 *
 * @module
 */

import type { Logger, Perspective, SeededRandom, SpawnData, World } from "@toyart/core";
import type { StyleSpec, StyleTransitionOptions } from "@toyart/style";
import type { LevelDocument } from "./level_document.ts";

/** What a Level's setup (or Level Script) receives besides the World. */
export interface LevelContext {
  /** new SeededRandom(deriveSeed(world.seed, "level", level.name)). */
  readonly random: SeededRandom;
  /** Category "level". */
  readonly log: Logger;
  /** Spawn Point name of the request (default "default"). */
  readonly spawnPoint: string;
}

/** A Level in code: spawn data plus an optional setup function. */
export interface LevelDefinition {
  /** camelCase. */
  readonly name: string;
  readonly doc?: string;
  /** Optional Asset ID, shown as LevelControl.currentId. */
  readonly id?: string;
  /** Spawned in order before setup (no Stable IDs, so M02 Input Recordings keep their hashes). */
  readonly entities?: readonly SpawnData[];
  /** Runs after `entities`, outside phases (changes apply at once): references, tweens, seeded placement. */
  readonly setup?: (world: World, ctx: LevelContext) => void;
  /** Set on the perspective Resource before entities spawn. Omitted: the Perspective stays as it is. */
  readonly perspective?: Perspective;
  /** Applied at Level load after the Perspective, before entities spawn. Omitted: style unchanged. */
  readonly style?: StyleSpec;
  /** Omitted or durationS 0: style.set (instant). Otherwise style.transition with these options. */
  readonly styleTransition?: StyleTransitionOptions;
}

/** Define a Level (an identity helper that keeps the definition's type). */
export function defineLevel(definition: LevelDefinition): LevelDefinition {
  return definition;
}

/** Any Level a load or request accepts. */
export type LevelSource = LevelDefinition | LevelDocument | string; // string = Asset ID ("level.tabletop")

/** True when `level` is a code Level (not a Level document and not an Asset ID). */
export function isLevelDefinition(level: LevelSource): level is LevelDefinition {
  return typeof level === "object" && level !== null &&
    (level as { type?: unknown }).type !== "level";
}
