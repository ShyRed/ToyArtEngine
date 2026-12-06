/**
 * Asset IDs and asset types (AST-01, M04 §10.1): `<prefix>.<kebab-name>`, one prefix per type.
 *
 * @module
 */

import type { AssetTypeName } from "@toyart/core";
import { assetsErrors } from "./assets_errors.ts";

/**
 * The asset types the registry knows: core's names plus the M16 document types `dialogue` and
 * `worldTransformation` (§13.1, §15.1). The union stays valid once core's `AssetTypeName` lists them.
 */
export type AssetType = AssetTypeName | "dialogue" | "worldTransformation";

/** Every asset type, in a fixed order. */
export const ASSET_TYPES: readonly AssetType[] = Object.freeze([
  "mesh",
  "texture",
  "level",
  "prefab",
  "animationGraph",
  "data",
  "dataTable",
  "recipe",
  "audio",
  "midi",
  "dialogue",
  "worldTransformation",
]);

/** ID prefix per type. */
export const ASSET_ID_PREFIX: Readonly<Record<AssetType, string>> = Object.freeze({
  mesh: "mesh",
  texture: "texture",
  level: "level",
  prefab: "prefab",
  animationGraph: "anim",
  data: "data",
  dataTable: "table",
  recipe: "recipe",
  audio: "audio",
  midi: "midi",
  dialogue: "dialogue",
  worldTransformation: "transformation",
});

/** Source extensions the importer accepts per type (lower case); `data` uses registered fileSuffix values. */
export const ASSET_EXTENSIONS: Readonly<Record<AssetType, readonly string[]>> = Object.freeze({
  mesh: [".glb", ".gltf"],
  texture: [".ktx2", ".png", ".jpg", ".jpeg", ".webp"],
  level: [".level.json"],
  prefab: [".prefab.json"],
  animationGraph: [".animgraph.json"],
  data: [],
  dataTable: [".table.json"],
  recipe: [".recipe.json"],
  audio: [".ogg", ".mp3", ".wav"],
  midi: [".mid", ".midi"],
  dialogue: [".dialogue.json"],
  worldTransformation: [".transformation.json"],
});

/** An Asset ID: "<prefix>.<name>", name = kebab ([a-z0-9]+(-[a-z0-9]+)*), total <= 96. */
export type AssetId = string;

/** The Asset ID rule (the length limit of 96 is checked by {@link isAssetId}). */
export const ASSET_ID_PATTERN: RegExp =
  /^(mesh|texture|level|prefab|anim|data|table|recipe|audio|midi|dialogue|transformation)\.[a-z0-9]+(-[a-z0-9]+)*$/;

/** Longest Asset ID. */
const MAX_ASSET_ID_LENGTH = 96;

/** True when `text` is a valid Asset ID (pattern and length). */
export function isAssetId(text: string): boolean {
  return typeof text === "string" && text.length <= MAX_ASSET_ID_LENGTH &&
    ASSET_ID_PATTERN.test(text);
}

/** Type implied by the prefix, or null. */
export function assetTypeOf(id: string): AssetType | null {
  if (!isAssetId(id)) return null;
  const prefix = id.slice(0, id.indexOf("."));
  for (const type of ASSET_TYPES) if (ASSET_ID_PREFIX[type] === prefix) return type;
  return null;
}

/** Lower-case kebab form of free text ("Toy Car" -> "toy-car"). */
function kebab(text: string): string {
  return text.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** A corrected ID for the TAE7002 message, or "" when none can be guessed. */
function suggestAssetId(id: string): string {
  const dot = id.search(/[./]/);
  if (dot < 0) return "";
  const prefix = id.slice(0, dot).toLowerCase();
  const name = kebab(id.slice(dot + 1));
  const candidate = `${prefix === "animationgraph" ? "anim" : prefix}.${name}`;
  return isAssetId(candidate) ? candidate : "";
}

/** Validates and returns the ID (TAE7002 with the rule and a corrected suggestion). `asset("mesh.toy-car")` (AST-01). */
export function asset(id: string): AssetId {
  if (!isAssetId(id)) {
    throw assetsErrors.invalidAssetId({ id: String(id), suggestion: suggestAssetId(String(id)) });
  }
  return id;
}

/**
 * Derived ID of a source file: type prefix + file stem ("char-windup-toy.glb" -> "mesh.char-windup-toy").
 * The importer uses it exactly once per binary source, when it creates the sidecar (§10.2a); Data
 * Documents never use it (their "id" is required, and the importer only suggests this value in TAE7201).
 */
export function assetIdFromFile(file: string): AssetId | null {
  const base = file.replaceAll("\\", "/").split("/").pop()?.toLowerCase() ?? "";
  for (const type of ASSET_TYPES) {
    for (const extension of ASSET_EXTENSIONS[type]) {
      if (!base.endsWith(extension)) continue;
      const id = `${ASSET_ID_PREFIX[type]}.${kebab(base.slice(0, -extension.length))}`;
      return isAssetId(id) ? id : null;
    }
  }
  return null;
}
