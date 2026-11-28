/**
 * World -> entity entries through the Component schemas (WLD-04, M04 §5.3), per serialization
 * purpose: `authored` (documents, compact), `save` and `dump` (all fields).
 *
 * References to live Entities with a `uid` are written as their Stable ID; references to uid-less
 * Entities inside the written set as `"~<EntityId>"`; every other reference (a dead target, or a
 * uid-less target outside the written set) as null, listed in `droppedRefs` (§5.2).
 *
 * @module
 */

import {
  type DocumentPurpose,
  encodeComponentData,
  type Entity,
  type EntityId,
  type RegisteredComponent,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import { assetsErrors } from "@toyart/assets";
import { isRecord, setOwn } from "./document_data.ts";
import type { EntityDocument } from "./entity_document.ts";

/** Options of {@link serializeEntities}. */
export interface SerializeEntitiesOptions {
  readonly purpose: DocumentPurpose;
  /** Default: every live Entity in ascending EntityId order. Entities with only skipped Components are still written (id only). */
  readonly select?: readonly EntityId[];
  /** Default: true for "authored", false otherwise. */
  readonly compact?: boolean;
  /** Purpose "dump" only: spell non-finite numbers as strings (§5.5). Default false (TAE7208). */
  readonly nonFiniteAsStrings?: boolean;
}

/** The entries and bookkeeping {@link serializeEntities} returns. */
export interface SerializedEntities {
  readonly entities: readonly EntityDocument[];
  /** Name -> current version for every written Component (complete, rule R5). */
  readonly componentVersions: Readonly<Record<string, number>>;
  /** Dotted paths of references written as null: dead targets, or uid-less targets outside the written set. */
  readonly droppedRefs: readonly string[];
  /** Paths of non-finite numbers written as strings (only with nonFiniteAsStrings). */
  readonly nonFinite: readonly string[];
  /** "save" and "dump": paths of -0 values written as 0 (loading restores -0). Empty for "authored". */
  readonly negativeZero: readonly string[];
}

/** True when `purpose` writes a Component with these flags (never `uid`, which is the entry id). */
export function writesComponent(purpose: DocumentPurpose, component: RegisteredComponent): boolean {
  if (component.name === "uid") return false;
  if (purpose === "authored") return component.authored;
  if (purpose === "save") return component.persist;
  return true;
}

/** The document id of a live Entity: its Stable ID, else "~<EntityId>". */
export function entryIdOf(entity: Entity): string {
  const uid = entity.uid?.value;
  return typeof uid === "string" && uid !== "" ? uid : `~${entity.id}`;
}

/** Stand-in reference for a dropped target: replaced by null (and its path recorded) after encoding. */
const DROPPED = "\u0000toyart-dropped-reference";

/**
 * World -> entity entries through the schemas (no Prefab grouping; Levels use levelDocumentFromWorld).
 * Throws TAE7208 for non-finite numbers unless `nonFiniteAsStrings` (purpose "dump").
 */
export function serializeEntities(
  world: World,
  options: SerializeEntitiesOptions,
): SerializedEntities {
  const purpose = options.purpose;
  const compact = options.compact ?? purpose === "authored";
  const candidates: Entity[] = options.select === undefined
    ? [...world.entities].sort((a, b) => a.id - b.id)
    : options.select.map((id) => world.get(id)).filter((entity) => entity !== undefined);
  const selected = candidates.filter((entity) =>
    purpose !== "save" || entity.persistence?.save !== false
  );
  const written = new Set<EntityId>(selected.map((entity) => entity.id));
  const refOf = (target: EntityId): string | null => {
    const entity = world.get(target);
    if (entity === undefined) return DROPPED;
    const uid = entity.uid?.value;
    if (typeof uid === "string" && uid !== "") return uid;
    return written.has(target) ? `~${target}` : DROPPED;
  };

  const problems: ValidationProblem[] = [];
  const negativeZero: string[] = [];
  const nonFinite: string[] = [];
  const droppedRefs: string[] = [];
  const used = new Set<string>();
  const components = world.registry.components().filter((c) => writesComponent(purpose, c));
  const entities = selected.map((entity, index) => {
    const entry: Record<string, unknown> = { id: entryIdOf(entity) };
    for (const component of components) {
      const data = (entity as unknown as Record<string, unknown>)[component.name];
      if (data === undefined) continue;
      const path = `entities[${index}].${component.name}`;
      const encoded = encodeComponentData(
        component,
        data,
        {
          purpose,
          compact,
          refOf,
          ...(purpose === "authored" ? {} : { negativeZeroPaths: negativeZero }),
          ...(purpose === "dump" && options.nonFiniteAsStrings === true
            ? { nonFinitePaths: nonFinite }
            : {}),
        },
        problems,
        path,
      );
      replaceDropped(encoded, path, compact, droppedRefs);
      setOwn(entry, component.name, encoded);
      used.add(component.name);
    }
    return entry as EntityDocument;
  });
  if (problems.length > 0) {
    const first = problems[0];
    throw assetsErrors.nonSerializableValue({ path: first.path, value: first.message }, problems);
  }
  const componentVersions: Record<string, number> = {};
  for (const name of [...used].sort()) {
    componentVersions[name] = world.registry.component(name)?.version ?? 1;
  }
  return { entities, componentVersions, droppedRefs, nonFinite, negativeZero };
}

/** Replaces every DROPPED stand-in under `value` with null (compact objects: removed), recording paths. */
function replaceDropped(
  value: Record<string, unknown> | unknown[],
  path: string,
  compact: boolean,
  dropped: string[],
): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      if (item === DROPPED) {
        value[i] = null;
        dropped.push(`${path}[${i}]`);
      } else if (typeof item === "object" && item !== null) {
        replaceDropped(item as Record<string, unknown>, `${path}[${i}]`, compact, dropped);
      }
    });
    return;
  }
  for (const key of Object.keys(value)) {
    const item = value[key];
    const at = `${path}.${key}`;
    if (item === DROPPED) {
      dropped.push(at);
      if (compact) delete value[key];
      else value[key] = null;
    } else if (Array.isArray(item) || isRecord(item)) {
      replaceDropped(item, at, compact, dropped);
    }
  }
}
