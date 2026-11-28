/**
 * The shared spawner behind `spawnEntityDocuments`, Level loads, Prefab spawns and hot apply
 * (M04 §5.2, §5.4): validate everything first, then spawn in entry order. A Component whose
 * references all point at Entities that already exist is spawned with them in place; one with a
 * forward reference is added in a second pass, once every target exists, so query hooks always see
 * complete data. Internal module.
 *
 * @module
 */

import { assetsErrors } from "@toyart/assets";
import {
  applyHierarchy,
  coreErrors,
  createData,
  decodeComponentData,
  didYouMean,
  type DocumentPurpose,
  type EntityId,
  isLocalRef,
  isStableId,
  mergeData,
  setFieldAtPath,
  type SpawnData,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import { isRecord } from "./document_data.ts";

/** One Entity to spawn. */
export interface SpawnInput {
  /** Name other inputs of the batch reference it by (an id, "~<n>", a Prefab path); "" = none. */
  readonly key: string;
  /** Stable ID written as `uid` (must be valid, TAE1010); absent = no uid. */
  readonly uid?: string;
  /** Component data in document form (references as strings). */
  readonly components: Readonly<Record<string, unknown>>;
  /** Extra Components in runtime form (e.g. `prefabInstance`), added as they are. */
  readonly runtime?: SpawnData;
  /** Error path of the entry ("entities[3]", "entities[3]<prefab.toy-crate#lid>"). */
  readonly path: string;
  /**
   * A runtime-form patch (EntityIds allowed) merged over the decoded data after references are
   * patched (`spawnPrefab` options): objects field-wise, `null` on a Component removes it.
   */
  readonly patch?: SpawnData;
}

/** Options of {@link spawnInputs}. */
export interface SpawnInputsOptions {
  readonly purpose: DocumentPurpose;
  /** Where Stable IDs absent from the batch resolve: "live" (stableIds) or "error" (TAE7206). */
  readonly externalRefs: "live" | "error";
  /** Skip inputs whose `persistence.editorOnly` is true. */
  readonly skipEditorOnly: boolean;
  /** Reject Components with `authored: false` (TAE7201; purpose "authored" from documents). */
  readonly rejectRuntimeComponents: boolean;
  /** Site for error messages ("spawnEntityDocuments()", "loadLevel()"). */
  readonly site: string;
  /** Level name for TAE1003 details. */
  readonly level?: string;
}

/** A decoded input waiting to spawn. */
interface Decoded {
  readonly input: SpawnInput;
  readonly data: Record<string, Record<string, unknown>>;
  readonly refs: { component: string; fieldPath: (string | number)[]; ref: string; at: string }[];
  readonly skip: boolean;
}

/**
 * Validate every input (TAE1001, TAE1003, TAE7201, TAE1010, TAE1009, TAE7206), then spawn in
 * order and patch references; outside phases, applyHierarchy at the end. Returns the EntityIds in
 * input order (undefined for skipped inputs).
 */
export function spawnInputs(
  world: World,
  inputs: readonly SpawnInput[],
  options: SpawnInputsOptions,
): (EntityId | undefined)[] {
  const decoded = decodeInputs(world, inputs, options);
  const batch = indexBatch(world, decoded);
  const targets = resolveReferences(world, decoded, batch, options);

  const ids: (EntityId | undefined)[] = new Array(decoded.length).fill(undefined);
  const deferred: { index: number; component: string }[] = [];
  decoded.forEach((item, index) => {
    if (item.skip) return;
    const spawn: Record<string, unknown> = { ...item.input.runtime };
    const pendingComponents = new Set<string>();
    for (const ref of item.refs) {
      const target = targets.get(ref)!;
      if (typeof target === "number" && ids[target] === undefined) {
        pendingComponents.add(ref.component); // forward reference: second pass
      }
    }
    for (const ref of item.refs) {
      if (pendingComponents.has(ref.component)) continue;
      setFieldAtPath(item.data[ref.component], ref.fieldPath, entityOf(targets.get(ref)!, ids));
    }
    for (const name of Object.keys(item.data)) {
      if (pendingComponents.has(name)) deferred.push({ index, component: name });
      else spawn[name] = item.data[name];
    }
    const patch = item.input.patch as Readonly<Record<string, unknown>> | undefined;
    for (const name of Object.keys(patch ?? {})) {
      if (pendingComponents.has(name)) continue;
      const merged = applyRuntimePatch(world, name, spawn[name], patch![name]);
      if (merged === undefined) delete spawn[name];
      else spawn[name] = merged;
    }
    if (item.input.uid !== undefined) spawn.uid = { value: item.input.uid };
    ids[index] = world.spawn(spawn as SpawnData).id;
  });
  for (const { index, component } of deferred) {
    const item = decoded[index];
    const data = item.data[component];
    for (const ref of item.refs) {
      if (ref.component === component) {
        setFieldAtPath(data, ref.fieldPath, entityOf(targets.get(ref)!, ids));
      }
    }
    const patch = item.input.patch as Readonly<Record<string, unknown>> | undefined;
    const merged = patch !== undefined && Object.hasOwn(patch, component)
      ? applyRuntimePatch(world, component, data, patch[component])
      : data;
    if (merged === undefined) continue;
    const entity = world.get(ids[index]!)!;
    world.add(entity, component as never, merged as never);
  }
  if (world.phase === null) applyHierarchy(world);
  return ids;
}

/** `patch` (runtime form) merged over `current`; undefined = the Component is removed. */
function applyRuntimePatch(
  world: World,
  name: string,
  current: unknown,
  patch: unknown,
): Record<string, unknown> | undefined {
  if (patch === null) return undefined;
  if (patch === undefined) return current as Record<string, unknown> | undefined;
  const component = world.registry.component(name);
  if (component === undefined) {
    throw coreErrors.unknownComponent({
      name,
      site: "spawnPrefab() patch",
      candidates: world.registry.similarNames("component", name),
    });
  }
  const target = isRecord(current)
    ? current
    : createData(component.fields) as Record<string, unknown>;
  mergeData(component.fields, target as never, patch as never, { nullClearsOptional: true });
  return target;
}

/** A resolved target: a batch index, a live EntityId (as { live }), or null. */
type Target = number | { readonly live: EntityId } | null;

/** The EntityId a target stands for once the batch is spawned. */
function entityOf(target: Target, ids: readonly (EntityId | undefined)[]): EntityId | null {
  if (target === null) return null;
  if (typeof target === "number") return ids[target] ?? null;
  return target.live;
}

/** Decode every Component (TAE1001 thrown at once; TAE1003 and TAE7201 collected). */
function decodeInputs(
  world: World,
  inputs: readonly SpawnInput[],
  options: SpawnInputsOptions,
): Decoded[] {
  const problems: ValidationProblem[] = [];
  const runtimeProblems: ValidationProblem[] = [];
  const decoded = inputs.map((input): Decoded => {
    const data: Record<string, Record<string, unknown>> = {};
    const refs: Decoded["refs"] = [];
    for (const name of Object.keys(input.components)) {
      const value = input.components[name];
      if (value === undefined) continue;
      const component = world.registry.component(name);
      const at = `${input.path}.${name}`;
      if (component === undefined) {
        throw coreErrors.unknownComponent({
          name,
          site: `${options.site} ${input.path}`,
          candidates: world.registry.similarNames("component", name),
        });
      }
      if (name === "uid" || (options.rejectRuntimeComponents && !component.authored)) {
        runtimeProblems.push({
          path: at,
          message:
            `"${name}" is runtime-derived (authored: false) and never part of an authored document`,
        });
        continue;
      }
      data[name] = decodeComponentData(
        component,
        value,
        {
          purpose: options.purpose,
          onRef: (fieldPath, ref) => {
            refs.push({
              component: name,
              fieldPath: [...fieldPath],
              ref,
              at: joinPath(at, fieldPath),
            });
          },
        },
        problems,
        at,
      );
    }
    const persistence = data.persistence;
    const skip = options.skipEditorOnly && isRecord(persistence) && persistence.editorOnly === true;
    return { input, data, refs, skip };
  });
  if (runtimeProblems.length > 0) {
    throw assetsErrors.invalidDocument({ count: runtimeProblems.length }, runtimeProblems);
  }
  if (problems.length > 0) {
    throw coreErrors.invalidComponentData({
      site: options.site,
      ...(options.level === undefined ? {} : { level: options.level }),
    }, problems);
  }
  return decoded;
}

/** "a.b" + ["list", 2, "x"] -> "a.b.list[2].x". */
function joinPath(at: string, fieldPath: readonly (string | number)[]): string {
  let path = at;
  for (const step of fieldPath) path += typeof step === "number" ? `[${step}]` : `.${step}`;
  return path;
}

/** The batch's names: every key, and the inputs that carry a uid. */
interface BatchIndex {
  readonly byKey: ReadonlyMap<string, number>;
  readonly byUid: ReadonlyMap<string, number>;
}

/** Batch keys and uids -> index; TAE1010 for invalid uids, TAE1009 for duplicates in the batch or the World. */
function indexBatch(world: World, decoded: readonly Decoded[]): BatchIndex {
  const byKey = new Map<string, number>();
  const byUid = new Map<string, number>();
  const stableIds = world.resource("stableIds");
  decoded.forEach((item, index) => {
    const { key, uid } = item.input;
    if (uid !== undefined) {
      if (!isStableId(uid)) {
        throw coreErrors.invalidStableId({ value: uid, suggestion: suggestId(uid) });
      }
      if (byUid.has(uid)) throw coreErrors.duplicateStableId({ uid, entities: [] });
      const live = item.skip ? undefined : stableIds.get(uid);
      if (live !== undefined) throw coreErrors.duplicateStableId({ uid, entities: [live] });
      byUid.set(uid, index);
    }
    if (key !== "") {
      if (byKey.has(key)) throw coreErrors.duplicateStableId({ uid: key, entities: [] });
      byKey.set(key, index);
    }
  });
  return { byKey, byUid };
}

/** A Stable ID suggestion for invalid text. */
function suggestId(text: string): string {
  const kebab = text.toLowerCase().replace(/[^a-z0-9/]+/g, "-").replace(/^-+|-+$/g, "");
  return kebab === "" ? "entity-1" : kebab;
}

/** Every reference -> its target; one TAE7206 listing every unresolved path. */
function resolveReferences(
  world: World,
  decoded: readonly Decoded[],
  batch: BatchIndex,
  options: SpawnInputsOptions,
): Map<Decoded["refs"][number], Target> {
  const stableIds = world.resource("stableIds");
  const targets = new Map<Decoded["refs"][number], Target>();
  const problems: ValidationProblem[] = [];
  for (const item of decoded) {
    for (const ref of item.refs) {
      // "/x" names a Stable ID (of this batch, else the live World); a bare ref names a batch key
      // first; "~<n>" exists only in machine-written (save/dump) documents.
      const absolute = ref.ref.startsWith("/");
      const key = absolute ? ref.ref.slice(1) : ref.ref;
      const localAllowed = !isLocalRef(key) || (!absolute && options.purpose !== "authored");
      const local = absolute ? batch.byUid.get(key) : batch.byKey.get(key);
      if (local !== undefined && localAllowed) {
        targets.set(ref, decoded[local].skip ? null : local);
        continue;
      }
      const live = isStableId(key) && (absolute || options.externalRefs === "live")
        ? stableIds.get(key)
        : undefined;
      if (live !== undefined) {
        targets.set(ref, { live });
        continue;
      }
      const hint = didYouMean(key, [...batch.byKey.keys()]);
      problems.push({
        path: ref.at,
        message: `reference "${ref.ref}" points nowhere${
          hint.length > 0 ? `; did you mean "${hint[0]}"?` : ""
        }`,
        expected: "an id of this document or a live Stable ID",
        received: `"${ref.ref}"`,
      });
    }
  }
  if (problems.length > 0) {
    throw assetsErrors.unresolvedReference({ count: problems.length }, problems);
  }
  return targets;
}
