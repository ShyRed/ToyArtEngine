/**
 * Level names and the New-Level document (EDT-24, M08 §13.2).
 *
 * A Level is named in kebab case ("toy-yard"): its document id is `level.<name>` and its `name`
 * field the camelCase form ("toyYard"). A new Level starts with a ground and a default spawn point.
 *
 * @module
 */

import { isAssetId } from "@toyart/assets";
import type { Perspective, RegistryView } from "@toyart/core";
import type { StylePresetId, StyleSpec } from "@toyart/style";
import type { EntityDocument, LevelDocument } from "@toyart/world";
import type { LevelSettingsV3 } from "../save/seams.ts";

/** The Level format version the editor writes (Level format v3, §13.1). */
export const LEVEL_FORMAT_VERSION = 3;

/** The Perspectives the New-Level dialog offers, in menu order. */
export const NEW_LEVEL_PERSPECTIVES: readonly Perspective[] = ["topDown", "sideScroller", "full3d"];

/** The id prefix of Level documents. */
export const LEVEL_ID_PREFIX = "level.";

/** Why `name` is not a valid Level name, or null when it is. */
export function levelNameProblem(name: string): string | null {
  if (name === "") return "Enter a name.";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
    return "Use lower-case letters, digits and single hyphens (for example toy-yard).";
  }
  if (!isAssetId(LEVEL_ID_PREFIX + name)) return "The name is too long.";
  return null;
}

/** "toy-yard" -> "level.toy-yard". */
export function levelIdOf(name: string): string {
  return LEVEL_ID_PREFIX + name;
}

/** "level.toy-yard" -> "toy-yard". */
export function levelNameOf(id: string): string {
  return id.startsWith(LEVEL_ID_PREFIX) ? id.slice(LEVEL_ID_PREFIX.length) : id;
}

/** "toy-yard" -> "toyYard" (the document's `name` field). */
export function camelNameOf(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

/**
 * Normalised weights (sum 1) without zero entries; null when every weight is 0 or invalid.
 * Keys keep their order.
 */
export function normalizeBlend(
  weights: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> | null {
  const entries = Object.entries(weights).filter(([, weight]) =>
    Number.isFinite(weight) && weight > 0
  );
  const sum = entries.reduce((total, [, weight]) => total + weight, 0);
  if (sum <= 0) return null;
  return Object.fromEntries(entries.map(([id, weight]) => [id, weight / sum]));
}

/** The Style setting of a blend: one preset id alone, or `{ blend }`. Null for an empty blend. */
export function styleOfBlend(weights: Readonly<Record<string, number>>): StyleSpec | null {
  const blend = normalizeBlend(weights);
  if (blend === null) return null;
  const ids = Object.keys(blend);
  return ids.length === 1 ? ids[0] as StylePresetId : { blend };
}

/** What the New-Level dialog asks for. */
export interface NewLevelOptions {
  /** Kebab case ({@link levelNameProblem} must be null). */
  readonly name: string;
  readonly perspective: Perspective;
  /** Style Preset id -> weight (normalised here). */
  readonly blend: Readonly<Record<string, number>>;
}

/**
 * A new Level document: v3 settings (Perspective, Style), a 20 x 20 m ground with a static box
 * collider and a default spawn point 1 m above it. Component versions come from the registry.
 */
export function newLevelDocument(options: NewLevelOptions, registry: RegistryView): LevelDocument {
  const problem = levelNameProblem(options.name);
  if (problem !== null) throw new RangeError(`Invalid Level name "${options.name}": ${problem}`);
  const style = styleOfBlend(options.blend);
  const settings: LevelSettingsV3 = {
    perspective: options.perspective,
    ...(style === null ? {} : { style }),
    spawnPoint: "default",
  };
  const ground = {
    id: "ground",
    transform: { position: { x: 0, y: -0.25, z: 0 } },
    mesh: { shape: "box", size: { x: 20, y: 0.5, z: 20 }, color: "felt-grass", family: "felt" },
    collider: { shape: { kind: "box", size: { x: 20, y: 0.5, z: 20 } } },
  };
  const spawn = {
    id: "spawn",
    transform: { position: { x: 0, y: 1, z: 0 } },
    spawnPoint: { name: "default" },
  };
  const entities = [ground, spawn] as unknown as EntityDocument[];
  const document = {
    type: "level",
    formatVersion: LEVEL_FORMAT_VERSION,
    id: levelIdOf(options.name),
    name: camelNameOf(options.name),
    settings,
    componentVersions: componentVersionsOf(entities, registry),
    entities,
  };
  return document as unknown as LevelDocument;
}

/** Component name -> registered version for every Component key the entries use (default 1). */
export function componentVersionsOf(
  entities: readonly EntityDocument[],
  registry: RegistryView,
): Readonly<Record<string, number>> {
  const versions: Record<string, number> = {};
  for (const entry of entities) {
    for (const key of Object.keys(entry)) {
      if (key === "id" || key.startsWith("$")) continue;
      versions[key] = registry.component(key)?.version ?? 1;
    }
  }
  return Object.fromEntries(Object.entries(versions).sort(([a], [b]) => a < b ? -1 : 1));
}
