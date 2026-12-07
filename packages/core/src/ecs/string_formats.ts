/**
 * String field formats (M04 §4.2): validation of `format: "assetId"` and `format: "stableId"`
 * values. Internal module; `validateData` calls {@link stringFormatProblem}.
 *
 * Core does not depend on `@toyart/assets`, so the Asset ID rule is restated here; the assets
 * package owns the public `ASSET_ID_PATTERN` and keeps the same rule.
 *
 * @module
 */

import type { StringField } from "./schema.ts";
import { isStableId } from "./stable_ids.ts";

/** "<prefix>.<kebab-name>" with the M04, M15 and M16 prefixes; total length <= 96. */
const ASSET_ID_RULE =
  /^(mesh|texture|level|prefab|anim|data|table|recipe|audio|midi|dialogue|transformation)\.[a-z0-9]+(-[a-z0-9]+)*$/;
/** Longest Asset ID. */
const MAX_ASSET_ID_LENGTH = 96;
/** ID prefix per asset type name. */
const PREFIX_OF_TYPE: Readonly<Record<string, string>> = {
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
};

/**
 * The message of the first format problem of a string value, or undefined when it is fine. The
 * empty string is always fine (no reference).
 */
export function stringFormatProblem(def: StringField, value: string): string | undefined {
  if (value === "" || def.format === undefined) return undefined;
  if (def.format === "stableId") {
    return isStableId(value)
      ? undefined
      : `"${value}" is not a Stable ID: lower-case kebab segments joined by "/"`;
  }
  if (value.length > MAX_ASSET_ID_LENGTH || !ASSET_ID_RULE.test(value)) {
    return `"${value}" is not an Asset ID: <prefix>.<kebab-name> with prefixes mesh, texture, level, prefab, anim, data, table, recipe, audio, midi`;
  }
  const type = def.assetType;
  if (type === undefined || type === "") return undefined;
  const prefix = PREFIX_OF_TYPE[type] ?? type;
  if (!value.startsWith(`${prefix}.`)) {
    return `wants a ${type} Asset ("${prefix}.*"); "${value}" is another type`;
  }
  return undefined;
}
