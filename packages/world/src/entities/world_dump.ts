/**
 * The World dump (`worldDump` v1, DEV-16, M04 §5.5): every Entity in dump (or save) form, JSON-safe,
 * the bug-report form of a running Game.
 *
 * `fields` holds the body keys core Fields can express; `level` (nullable values) and `entities`
 * (Component keys come from the registry) are checked by `validate`.
 *
 * @module
 */

import { defineDocumentFormat, type DocumentEnvelope, type DocumentFormat } from "@toyart/assets";
import {
  type ComponentName,
  type EntityId,
  field,
  rebaseTickFields,
  type RegisteredComponent,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import { cloneJson, replaceAtPath } from "./document_paths.ts";
import { isRecord } from "./document_data.ts";
import type { EntityDocument } from "./entity_document.ts";
import { serializeEntities } from "./serialize_entities.ts";
import { spawnEntityDocuments } from "./spawn_entity_documents.ts";
import { validateEntityEntries } from "./validate_entries.ts";

/** A World dump document. */
export interface WorldDumpDocument extends DocumentEnvelope {
  readonly type: "worldDump";
  readonly formatVersion: 1;
  readonly tick: number;
  readonly seed: number;
  /** LevelControl.current (name) and currentId at dump time. */
  readonly level: { readonly name: string | null; readonly id: string | null };
  /** "dump" or "save". */
  readonly purpose: "dump" | "save";
  readonly componentVersions: Readonly<Record<string, number>>;
  readonly droppedRefs: readonly string[];
  /** "dump" only: paths ("entities[4].lean.angleDeg") whose non-finite number was written as a string. Empty for "save". */
  readonly nonFinite: readonly string[];
  /** Paths whose value was -0 (written as 0); loadWorldDump restores -0. */
  readonly negativeZero: readonly string[];
  readonly entities: readonly EntityDocument[];
}

/** Options of {@link dumpWorld}. */
export interface DumpWorldOptions {
  readonly select?: readonly EntityId[];
  /** Only these Components (plus id). */
  readonly components?: readonly ComponentName[];
  /** Default "dump". */
  readonly purpose?: "dump" | "save";
}

/** Longest path list of a dump. */
const MAX_PATHS = 1_000_000;

/** Body keys outside `fields`, checked by `validate`. */
const VALIDATED_KEYS = new Set(["level", "entities"]);

/** The `worldDump` format (v1). */
export const worldDumpFormat: DocumentFormat<WorldDumpDocument> = defineDocumentFormat<
  WorldDumpDocument
>({
  type: "worldDump",
  formatVersion: 1,
  doc:
    "A World dump: every Entity of a running Game in dump (or save) form, for bug reports and tests.",
  fileSuffix: ".dump.json",
  fields: {
    tick: field.integer({ min: 0, doc: "The Tick the dump was taken at." }),
    seed: field.number({ doc: "The Game Seed." }),
    purpose: field.enum(["dump", "save"], { doc: "Serialization purpose of the entries." }),
    componentVersions: field.record(field.integer({ default: 1, min: 1 }), {
      doc: "Every written Component -> its version (rule R5).",
    }),
    droppedRefs: field.list(field.string({ maxLength: 1024 }), {
      maxLength: MAX_PATHS,
      doc: "Paths of references written as null.",
    }),
    nonFinite: field.list(field.string({ maxLength: 1024 }), {
      maxLength: MAX_PATHS,
      doc: "dump only: paths whose non-finite number was written as a string.",
    }),
    negativeZero: field.list(field.string({ maxLength: 1024 }), {
      maxLength: MAX_PATHS,
      doc: "Paths whose value was -0 (written as 0).",
    }),
  },
  migrations: [],
  validate(body, ctx, problems) {
    const record = body as unknown as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (key === "$schema" || key === "type" || key === "formatVersion") continue;
      if (Object.hasOwn(worldDumpFormat.fields, key) || VALIDATED_KEYS.has(key)) continue;
      problems.push({ path: key, message: `TAE7201: unknown key "${key}"` });
    }
    checkLevel(record.level, problems);
    if (!Array.isArray(record.entities)) {
      problems.push({ path: "entities", message: "TAE7201: `entities` must be an array" });
      return;
    }
    // Values listed in `nonFinite` are a captured bug, not a schema problem: check them as 0.
    const entities = withNonFiniteNumbers(body.entities, body.nonFinite ?? [], true);
    validateEntityEntries(entities, record.componentVersions, problems, {
      kind: "dump",
      registry: ctx.registry,
    });
  },
});

/** `level`: { name: string | null, id: string | null }. */
function checkLevel(level: unknown, problems: ValidationProblem[]): void {
  if (!isRecord(level)) {
    problems.push({ path: "level", message: "TAE7201: `level` must be { name, id }" });
    return;
  }
  for (const key of Object.keys(level)) {
    if (key !== "name" && key !== "id") {
      problems.push({ path: `level.${key}`, message: `TAE7201: unknown key "${key}"` });
    }
  }
  for (const key of ["name", "id"]) {
    const value = level[key];
    if (value !== null && typeof value !== "string") {
      problems.push({ path: `level.${key}`, message: "TAE7201: expected a string or null" });
    }
  }
}

/** The non-finite numbers a dump spells as strings. */
const NON_FINITE: Readonly<Record<string, number>> = {
  NaN: Number.NaN,
  Infinity: Number.POSITIVE_INFINITY,
  "-Infinity": Number.NEGATIVE_INFINITY,
};

/**
 * A copy of `entities` with the strings listed in `nonFinite` turned back into numbers (or into 0
 * with `asZero`, for schema checks).
 */
function withNonFiniteNumbers(
  entities: readonly EntityDocument[],
  nonFinite: readonly string[],
  asZero = false,
): EntityDocument[] {
  if (nonFinite.length === 0) return entities as EntityDocument[];
  const root = { entities: cloneJson(entities) as EntityDocument[] };
  for (const path of nonFinite) {
    replaceAtPath(
      root,
      path,
      (current) =>
        typeof current === "string" && Object.hasOwn(NON_FINITE, current)
          ? (asZero ? 0 : NON_FINITE[current])
          : current,
    );
  }
  return root.entities;
}

/** A World dump of `world` (DEV-16): `dump` spells non-finite numbers as strings; `save` throws TAE7208. */
export function dumpWorld(world: World, options: DumpWorldOptions = {}): WorldDumpDocument {
  const purpose = options.purpose ?? "dump";
  const serialized = serializeEntities(world, {
    purpose,
    ...(options.select === undefined ? {} : { select: options.select }),
    nonFiniteAsStrings: purpose === "dump",
  });
  const only = options.components === undefined ? null : new Set<string>(options.components);
  const entities = only === null ? serialized.entities : serialized.entities.map((entry) => {
    const kept: Record<string, unknown> = { id: entry.id };
    for (const name of Object.keys(entry)) {
      if (only.has(name)) kept[name] = (entry as Record<string, unknown>)[name];
    }
    return kept as EntityDocument;
  });
  const keptPaths = (paths: readonly string[]) =>
    only === null ? paths : paths.filter((path) => only.has(componentOfPath(path)));
  const componentVersions: Record<string, number> = {};
  for (const [name, version] of Object.entries(serialized.componentVersions)) {
    if (only === null || only.has(name)) componentVersions[name] = version;
  }
  const level = world.registry.resources().some((resource) => resource.name === "level")
    ? world.resource("level")
    : null;
  return {
    type: "worldDump",
    formatVersion: 1,
    tick: world.resource("time").tick,
    seed: typeof world.seed === "number" ? world.seed : 0,
    level: { name: level?.current ?? null, id: level?.currentId ?? null },
    purpose,
    componentVersions,
    droppedRefs: keptPaths(serialized.droppedRefs),
    nonFinite: keptPaths(serialized.nonFinite),
    negativeZero: keptPaths(serialized.negativeZero),
    entities,
  };
}

/** The value at a dotted path of the dump's entities ("entities[4].lean.angleDeg"). */
function valueAt(entities: readonly EntityDocument[], path: string): unknown {
  let found: unknown;
  replaceAtPath({ entities: cloneJson(entities) }, path, (current) => {
    found = current;
    return current;
  });
  return found;
}

/** "entities[4].lean.angleDeg" -> "lean". */
function componentOfPath(path: string): string {
  const match = /^entities\[\d+\]\.([^.[]+)/.exec(path);
  return match === null ? "" : match[1];
}

/** True when the dump entry wrote `component` (under its name or a former name). */
function fromEntry(
  entry: Readonly<Record<string, unknown>>,
  component: RegisteredComponent,
): boolean {
  return Object.hasOwn(entry, component.name) ||
    component.formerNames.some((name) => Object.hasOwn(entry, name));
}

/**
 * Spawn a dump into a World (tests, bug repro). Does not despawn existing Entities. Every `tick`
 * field value >= 0 (lists and nested objects included) of the Components the dump wrote is rebased
 * by `world tick − dump.tick`, so timers keep their remaining time; -1 ("none") stays -1, and a
 * Tick that would fall below 0 (a dump from a later Tick loaded into an earlier World) becomes 0.
 * Stable IDs absent from the dump resolve in the live World (§5.2).
 */
export function loadWorldDump(
  world: World,
  dump: WorldDumpDocument,
): readonly (EntityId | undefined)[] {
  // Non-finite numbers do not pass schema validation: spawn with 0, then write them in place.
  const entities = withNonFiniteNumbers(dump.entities, dump.nonFinite ?? [], true);
  const ids = spawnEntityDocuments(world, entities, {
    purpose: dump.purpose,
    componentVersions: dump.componentVersions,
    negativeZero: dump.negativeZero,
    externalRefs: "live",
    skipEditorOnly: false,
  });
  for (const path of dump.nonFinite ?? []) {
    const match = /^entities\[(\d+)\]\.(.+)$/.exec(path);
    const id = match === null ? undefined : ids[Number(match[1])];
    const entity = id === undefined ? undefined : world.get(id);
    const original = match === null ? undefined : valueAt(dump.entities, path);
    if (
      entity === undefined || typeof original !== "string" || !Object.hasOwn(NON_FINITE, original)
    ) {
      continue;
    }
    replaceAtPath(entity, match![2], () => NON_FINITE[original]);
  }
  const delta = world.resource("time").tick - dump.tick;
  if (delta !== 0) {
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const entity = id === undefined ? undefined : world.get(id);
      if (entity === undefined) continue;
      const entry = dump.entities[i] as Readonly<Record<string, unknown>>;
      for (const name of Object.keys(entity)) {
        const component = world.registry.component(name);
        const data = (entity as unknown as Record<string, unknown>)[name];
        // Only data from the dump is rebased: Components that spawn hooks added are already live.
        if (component === undefined || !isRecord(data) || !fromEntry(entry, component)) continue;
        rebaseTickFields(component, data, delta);
      }
    }
  }
  return ids;
}
