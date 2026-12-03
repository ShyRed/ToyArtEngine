/**
 * The Level document (`level` v5, WLD-01, M04 §6.1, M08 §13.1, M12 §5.1, M13 §4): settings, Chunk Key, Level
 * Script, complete componentVersions and the entity entries (Chunk Content, absolute World
 * Positions).
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";
import type { Perspective, Vec3 } from "@toyart/core";
import type { StyleSpec, StyleTransitionOptions } from "@toyart/style";
import type { ChunkKey } from "../chunks/chunk_key.ts";
import type { EntityDocument } from "../entities/entity_document.ts";
import type { LevelRecipeSetting } from "./level_recipe_setting.ts";
import type { OpenWorldSetting } from "./open_world_setting.ts";

/**
 * A resolved Camera Rig name, as `settings.cameraRig` stores it: the same values as render's
 * `CameraRigName` (world does not import render).
 */
export type LevelCameraRig = "threeQuarter" | "sideScroller" | "follow" | "orbit" | "free";

/** The Camera Rig names `settings.cameraRig` accepts. */
export const LEVEL_CAMERA_RIGS: readonly LevelCameraRig[] = Object.freeze([
  "threeQuarter",
  "sideScroller",
  "follow",
  "orbit",
  "free",
]);

/** Level-wide values, applied before the Level's Entities spawn. */
export interface LevelSettings {
  /** Applied before Entities spawn; absent = keep the Game's current Perspective (M02 rule). */
  readonly perspective?: Perspective;
  /** M03 §12.3, applied after the Perspective; JSON form of StyleSpec (preset id, full preset, or { blend, overrides }). */
  readonly style?: StyleSpec;
  readonly styleTransition?: StyleTransitionOptions;
  /** The Level Recipe (M12 §5.1, format v4): Recipe name, world seed, overrides; null or absent: none. */
  readonly recipe?: LevelRecipeSetting | null;
  /** The Open World setting (M13 §4, format v5): the Level streams as an Open World; null or absent: a plain Level. Read it with `readOpenWorldSetting`. */
  readonly openWorld?: OpenWorldSetting | null;
  /** World-space box the camera and the editor's "frame Level" use (M08). */
  readonly bounds?: { readonly min: Vec3; readonly max: Vec3 };
  /** Entities with `atSpawnPoint` falling below this Y return to their spawn point (M08). */
  readonly killPlaneY?: number;
  /** Rig used where a camera's `rig` is "auto" (M08). */
  readonly cameraRig?: LevelCameraRig;
  /** Music Asset ID; stored now, played from M14 (AUD). */
  readonly music?: string | null;
  /** Name of the default spawn point (`spawnPoint.name`), default "default" (M08). */
  readonly spawnPoint?: string;
}

/** A Level document. */
export interface LevelDocument extends DocumentEnvelope {
  readonly type: "level";
  readonly formatVersion: 5;
  /** "level.<name>". */
  readonly id: string;
  /** camelCase; what LevelControl.current, recordings and logs show. */
  readonly name: string;
  readonly doc?: string;
  readonly settings?: LevelSettings;
  /** The Level's Chunk Key (§8); default { x: 0, z: 0 }. */
  readonly chunk?: ChunkKey;
  /** Name of a registered Level Script, run after spawning (like LevelDefinition.setup). */
  readonly script?: string;
  /** Required and complete: every Component key used in `entities` (patches included) -> its version (rule R5). */
  readonly componentVersions: Readonly<Record<string, number>>;
  /** Entry ids removed from this Level; no entry may use them again (TAE7201). Sorted, unique. */
  readonly retiredIds?: readonly string[];
  /** Chunk Content: every entry has an "id"; `transform.position` values are absolute World Positions (§8). */
  readonly entities: readonly EntityDocument[];
}
