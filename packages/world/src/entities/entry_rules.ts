/**
 * Structural rules of entity entries in Level and Prefab documents (M04 §5.1, §6.1, §7.1): entry
 * ids, reserved `$` keys, `null` removals, Prefab roots and parent chains, Level Portal targets.
 * Every problem is pushed with its code at the start of the message (the document loader throws one
 * TAE7201 listing them; ADR 0027). Internal module; the formats' `validate` and resolution use it.
 *
 * @module
 */

import { isAssetId } from "@toyart/assets";
import {
  didYouMean,
  ENTRY_ID_PATTERN,
  isLocalRef,
  isStableId,
  type RegistryView,
  type ValidationProblem,
} from "@toyart/core";
import { isRecord } from "./document_data.ts";
import { formerNameMap, isComponentKey } from "./migrate_entity_entries.ts";

/** Which document the entries belong to. */
export type EntryListKind = "level" | "prefab" | "variant" | "dump";

/** Options of {@link checkEntryStructure}. */
export interface EntryRulesOptions {
  readonly kind: EntryListKind;
  /** The Game's registry (Component names and flags); null in pure tools. */
  readonly registry: RegistryView | null;
  /** Ids no entry may use (`retiredIds`). */
  readonly retiredIds?: readonly string[];
  /** Prefix of problem paths. Default "entities". */
  readonly path?: string;
}

/** True for an instance entry (`$prefab` set). */
export function isInstanceEntry(entry: Readonly<Record<string, unknown>>): boolean {
  return Object.hasOwn(entry, "$prefab") && entry.$prefab !== undefined;
}

/** True for a Prefab Variant entry that adds an entity. */
export function isAddEntry(entry: Readonly<Record<string, unknown>>): boolean {
  return Object.hasOwn(entry, "$add") && entry.$add === true;
}

/** Pushes one problem. */
function report(problems: ValidationProblem[], path: string, message: string): void {
  problems.push({ path, message });
}

/**
 * Every structural problem of `entries` (not Component data, which needs migration first):
 * ids (TAE7301 missing, TAE7201 multi-segment, "root" or retired, TAE1009 duplicate, TAE7405 a
 * Prefab root), `$children` and unknown `$` keys (TAE7201), `$overrides` without `$prefab` and
 * `null` outside an instance or variant patch (TAE7408), unknown and runtime-derived Components
 * (TAE1001, TAE7201), Prefab parent chains (TAE7406), Level Portals with both or no target (TAE7201).
 */
export function checkEntryStructure(
  entries: unknown,
  problems: ValidationProblem[],
  options: EntryRulesOptions,
): void {
  const base = options.path ?? "entities";
  if (!Array.isArray(entries)) {
    report(problems, base, "TAE7201: `entities` must be an array of entity entries");
    return;
  }
  const retired = new Set(options.retiredIds ?? []);
  const seen = new Map<string, number>();
  const missingIds: string[] = [];
  entries.forEach((entry: unknown, index: number) => {
    const path = `${base}[${index}]`;
    if (!isRecord(entry)) {
      report(problems, path, "TAE7201: an entity entry must be an object");
      return;
    }
    const id = Object.hasOwn(entry, "id") ? entry.id : undefined;
    if (typeof id !== "string") {
      if (options.kind === "level" && id === undefined) missingIds.push(path);
      else report(problems, `${path}.id`, 'TAE7201: every entry needs a string "id"');
    } else {
      checkId(id, index, path, options, retired, problems);
      const first = seen.get(id);
      if (first !== undefined) {
        report(
          problems,
          `${path}.id`,
          `TAE1009: id "${id}" is used twice (${base}[${first}] and ${path}); ids are unique`,
        );
      } else seen.set(id, index);
    }
    checkReservedKeys(entry, path, options.kind, problems);
    checkComponents(entry, path, options, problems);
  });
  for (const path of missingIds) {
    report(problems, `${path}.id`, 'TAE7301: Level entries need an "id"');
  }
  if (options.kind === "prefab") checkPrefabTree(entries, base, problems);
}

/** Id rules per document kind. */
function checkId(
  id: string,
  index: number,
  path: string,
  options: EntryRulesOptions,
  retired: ReadonlySet<string>,
  problems: ValidationProblem[],
): void {
  if (options.kind === "dump") {
    if (!isStableId(id) && !isLocalRef(id)) {
      report(problems, `${path}.id`, `TAE1010: "${id}" is neither a Stable ID nor "~<n>"`);
    }
    return;
  }
  if (options.kind === "prefab" && index === 0) {
    if (id !== "root") {
      report(problems, `${path}.id`, `TAE7405: entities[0] of a Prefab must have "id": "root"`);
    }
    return;
  }
  if (!ENTRY_ID_PATTERN.test(id)) {
    report(
      problems,
      `${path}.id`,
      `TAE7201: "${id}" is not an entry id: one lower-case kebab segment ([a-z0-9][a-z0-9-]{0,39}), not "constructor" or "prototype"; "/" is reserved for Prefab child paths`,
    );
  } else if (id === "root" && options.kind !== "variant") {
    report(problems, `${path}.id`, `TAE7201: "root" is reserved for a Prefab's entities[0]`);
  }
  if (retired.has(id)) {
    report(problems, `${path}.id`, `TAE7201: "${id}" is listed in retiredIds and cannot be reused`);
  }
}

/** `$` keys: `$prefab`, `$add`, `$overrides` only, used where they belong. */
function checkReservedKeys(
  entry: Readonly<Record<string, unknown>>,
  path: string,
  kind: EntryListKind,
  problems: ValidationProblem[],
): void {
  for (const key of Object.keys(entry)) {
    if (!key.startsWith("$")) continue;
    if (key === "$children") {
      report(problems, `${path}.$children`, "TAE7201: reserved entry key `$children` (not in M04)");
    } else if (key !== "$prefab" && key !== "$add" && key !== "$overrides") {
      report(problems, `${path}.${key}`, `TAE7201: unknown entry key "${key}"`);
    }
  }
  if (Object.hasOwn(entry, "$prefab")) {
    const prefab = entry.$prefab;
    if (typeof prefab !== "string" || !isAssetId(prefab) || !prefab.startsWith("prefab.")) {
      report(problems, `${path}.$prefab`, 'TAE7201: `$prefab` must be a "prefab.*" Asset ID');
    }
    if (kind === "dump") report(problems, `${path}.$prefab`, "TAE7201: dumps hold no instances");
  }
  if (Object.hasOwn(entry, "$add")) {
    if (kind !== "variant") {
      report(problems, `${path}.$add`, "TAE7201: `$add` is valid only in a Prefab Variant");
    } else if (entry.$add !== true) {
      report(problems, `${path}.$add`, "TAE7201: `$add` must be true");
    }
  }
  if (Object.hasOwn(entry, "$overrides")) {
    if (!isInstanceEntry(entry)) {
      report(problems, `${path}.$overrides`, "TAE7408: `$overrides` needs `$prefab` (an instance)");
    }
    const overrides = entry.$overrides;
    if (!isRecord(overrides)) {
      report(problems, `${path}.$overrides`, "TAE7201: `$overrides` must be an object");
    } else {
      for (const childPath of Object.keys(overrides)) {
        const at = `${path}.$overrides.${childPath}`;
        if (!isStableId(childPath)) {
          report(problems, at, `TAE7201: "${childPath}" is not a child path ("lid", "gear/arm")`);
        }
        if (!isRecord(overrides[childPath])) {
          report(problems, at, "TAE7201: an override must be an object of Component patches");
        }
      }
    }
  }
}

/** Component keys: registered, authored, objects (or null where something is inherited). */
function checkComponents(
  entry: Readonly<Record<string, unknown>>,
  path: string,
  options: EntryRulesOptions,
  problems: ValidationProblem[],
): void {
  const patches = isInstanceEntry(entry) || (options.kind === "variant" && !isAddEntry(entry));
  const formerNames = options.registry === null ? null : formerNameMap(options.registry);
  const checkMap = (map: Readonly<Record<string, unknown>>, at: string, nullable: boolean) => {
    for (const key of Object.keys(map)) {
      if (!isComponentKey(key)) continue;
      const value = map[key];
      if (value === null) {
        if (!nullable) {
          report(
            problems,
            `${at}.${key}`,
            `TAE7408: ${at}.${key} is null outside a Prefab instance or variant`,
          );
        }
      } else if (!isRecord(value)) {
        report(problems, `${at}.${key}`, `TAE7201: Component "${key}" must be an object`);
      }
      if (options.registry === null) continue;
      const name = formerNames?.get(key) ?? key;
      const component = options.registry.component(name);
      if (component === undefined) {
        const hint = didYouMean(key, options.registry.components().map((c) => c.name));
        report(
          problems,
          `${at}.${key}`,
          `TAE1001: unknown Component "${key}"${
            hint.length > 0 ? `; did you mean "${hint[0]}"?` : ""
          }`,
        );
      } else if (!component.authored && options.kind !== "dump") {
        report(
          problems,
          `${at}.${key}`,
          `TAE7201: "${name}" is runtime-derived (authored: false) and never part of a Level or Prefab`,
        );
      }
    }
  };
  checkMap(entry, path, patches);
  const overrides = entry.$overrides;
  if (isRecord(overrides)) {
    for (const childPath of Object.keys(overrides)) {
      const patch = overrides[childPath];
      if (isRecord(patch)) checkMap(patch, `${path}.$overrides.${childPath}`, true);
    }
  }
  if (!patches) checkPortal(entry, path, problems);
}

/** A complete levelPortal names exactly one target. */
function checkPortal(
  entry: Readonly<Record<string, unknown>>,
  path: string,
  problems: ValidationProblem[],
): void {
  const portal = Object.hasOwn(entry, "levelPortal") ? entry.levelPortal : undefined;
  if (!isRecord(portal)) return;
  const level = typeof portal.level === "string" ? portal.level : "";
  const codeLevel = typeof portal.codeLevel === "string" ? portal.codeLevel : "";
  if ((level === "") === (codeLevel === "")) {
    report(
      problems,
      `${path}.levelPortal`,
      "TAE7201: a levelPortal sets exactly one of `level` (Asset ID) and `codeLevel`",
    );
  }
}

/** Prefab (non-variant): the root has no parent; every other entry reaches it through parent. */
function checkPrefabTree(
  entries: readonly unknown[],
  base: string,
  problems: ValidationProblem[],
): void {
  const parentOf = new Map<string, unknown>();
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.id !== "string") continue;
    const parent = isRecord(entry.parent) ? entry.parent.entity : undefined;
    parentOf.set(entry.id, parent);
  }
  const reaches = new Map<string, boolean>([["root", true]]);
  entries.forEach((entry, index) => {
    if (!isRecord(entry) || typeof entry.id !== "string") return;
    const path = `${base}[${index}]`;
    if (index === 0) {
      if (Object.hasOwn(entry, "parent")) {
        report(problems, `${path}.parent`, "TAE7405: a Prefab root has no `parent`");
      }
      return;
    }
    if (!reachesRoot(entry.id, parentOf, reaches)) {
      report(
        problems,
        `${path}.parent`,
        `TAE7406: Prefab entry "${entry.id}" does not reach the root through \`parent\``,
      );
    }
  });
}

/**
 * Follows parent references from `id`; child paths ("gear/arm") count through their first segment.
 * `reaches` remembers every answer (seeded with root = true), so all entries together take linear
 * time however long a parent chain is (D16).
 */
function reachesRoot(
  id: string,
  parentOf: ReadonlyMap<string, unknown>,
  reaches: Map<string, boolean>,
): boolean {
  const walked: string[] = [];
  let current: string | undefined = id;
  let ok = false;
  while (current !== undefined) {
    const known = reaches.get(current);
    if (known !== undefined) {
      ok = known;
      break;
    }
    reaches.set(current, false); // a cycle back to this id, or a missing parent, fails
    walked.push(current);
    const parent = parentOf.get(current);
    if (typeof parent !== "string" || parent.startsWith("/")) break;
    const segment = parent.split("/")[0];
    current = segment === "root" || parentOf.has(segment) ? segment : undefined;
  }
  for (const step of walked) reaches.set(step, ok);
  return ok;
}
