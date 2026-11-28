/**
 * World hash (M02 contract §3.5): a 32-bit MurmurHash3 over a canonical encoding of every
 * Component of every live Entity, used to check determinism (State Hash, CONTEXT.md).
 *
 * The canonical encoding is the normative table of §3.5; `hash_world_encoding.ts` implements its
 * field rows. This file walks the World: live Entities in ascending id, each Entity's present
 * Components in ascending code-unit order of their names. Resources, events and time are not hashed.
 *
 * Allocation: none of its own after the first call per schema. V8 may still box the returned uint32
 * and float64 fields it stores unboxed and that are read by key (§3.5 implementation note).
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import type { RegistryView } from "../schedule/registry.ts";
import type { ComponentName } from "../../mod.ts";
import type { EntityId } from "./entity.ts";
import type { World } from "./world.ts";
import { type CompiledFields, compileFields, wordHasher } from "./hash_world_encoding.ts";

/** Options of {@link hashWorld}. */
export interface HashWorldOptions {
  /**
   * Exactly these Components, visual or not (default: every registered non-visual Component,
   * M03 §2.1). Unknown names: TAE1001.
   */
  readonly components?: readonly ComponentName[];
  /** Skip these Components from the default set (default: none). Unknown names: TAE1001. */
  readonly exclude?: readonly ComponentName[];
}

/** Where TAE1001 says the unknown name was used. */
const SITE = "hashWorld()";

/** The registered Components of one registry, sorted by name, with their compiled schemas. */
interface HashPlan {
  /** `registry.components().length` when the plan was built (registration can still grow it). */
  readonly componentCount: number;
  /** Component names in ascending code-unit order. */
  readonly names: readonly string[];
  /** Compiled schemas, aligned with `names`. */
  readonly schemas: readonly CompiledFields[];
  /** Visual-only flags (M03 §2.1), aligned with `names`. */
  readonly visual: readonly boolean[];
  /** Registered names, for the TAE1001 check of the options. */
  readonly known: ReadonlySet<string>;
}

const plans = new WeakMap<RegistryView, HashPlan>();

/** Live Entity ids, sorted in place each call; grown (doubled) only when the World outgrows it. */
let sortedIds = new Uint32Array(256);

/**
 * 32-bit MurmurHash3_x86_32 (seed 0, the M01 `murmur3.ts` implementation) over a canonical encoding
 * of the World (the §3.5 table). Returns an unsigned 32-bit integer. Allocation-free after the
 * first call per Component schema. Same value in browsers and Deno for the same data.
 *
 * @example
 * ```ts
 * const before = hashWorld(world);
 * const withoutCameras = hashWorld(world, { exclude: ["camera"] });
 * ```
 */
export function hashWorld(world: World, options?: HashWorldOptions): number {
  const plan = planFor(world.registry);
  const only = options?.components;
  const exclude = options?.exclude;
  if (only !== undefined) checkNames(world.registry, plan, only);
  if (exclude !== undefined) checkNames(world.registry, plan, exclude);

  const noOptions = only === undefined && exclude === undefined;

  const count = sortLiveIds(world);
  const hasher = wordHasher;
  hasher.begin();
  for (let i = 0; i < count; i++) {
    const id = sortedIds[i];
    const entity = world.get(id as EntityId) as unknown as Readonly<Record<string, unknown>>;
    if (noOptions && hasOnlyVisualComponents(plan, entity)) continue;
    hasher.word(id);
    for (let c = 0; c < plan.names.length; c++) {
      const name = plan.names[c];
      const data = entity[name];
      if (data === undefined) continue;
      if (only !== undefined) {
        if (!only.includes(name as ComponentName)) continue;
      } else if (plan.visual[c]) continue;
      if (exclude !== undefined && exclude.includes(name as ComponentName)) continue;
      hasher.string(name);
      hasher.fields(plan.schemas[c], data as Readonly<Record<string, unknown>>);
    }
  }
  return hasher.finish();
}

/** The cached plan of a registry, rebuilt when Components were registered since it was built. */
function planFor(registry: RegistryView): HashPlan {
  const components = registry.components();
  const cached = plans.get(registry);
  if (cached !== undefined && cached.componentCount === components.length) return cached;
  const sorted = [...components].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const plan: HashPlan = {
    componentCount: components.length,
    names: sorted.map((component) => component.name),
    schemas: sorted.map((component) => compileFields(component.fields, component.name)),
    visual: sorted.map((component) => component.visual === true),
    known: new Set(sorted.map((component) => component.name)),
  };
  plans.set(registry, plan);
  return plan;
}

/**
 * True when the Entity has at least one Component and every one of them is visual (M03 §2.1: such
 * Entities are skipped entirely by the no-options call). An Entity without Components is not skipped.
 */
function hasOnlyVisualComponents(
  plan: HashPlan,
  entity: Readonly<Record<string, unknown>>,
): boolean {
  let any = false;
  for (let c = 0; c < plan.names.length; c++) {
    if (entity[plan.names[c]] === undefined) continue;
    if (!plan.visual[c]) return false;
    any = true;
  }
  return any;
}

/** TAE1001 (with did-you-mean) for the first name in `names` that is not a registered Component. */
function checkNames(registry: RegistryView, plan: HashPlan, names: readonly string[]): void {
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (plan.known.has(name)) continue;
    const text = String(name);
    throw coreErrors.unknownComponent({
      name: text,
      site: SITE,
      candidates: [...registry.similarNames("component", text)],
    });
  }
}

/** Copy the live Entity ids into {@link sortedIds} in ascending order; returns how many there are. */
function sortLiveIds(world: World): number {
  const entities = world.entities;
  const count = entities.length;
  if (sortedIds.length < count) {
    let capacity = sortedIds.length;
    while (capacity < count) capacity *= 2;
    sortedIds = new Uint32Array(capacity);
  }
  let alreadySorted = true;
  for (let i = 0; i < count; i++) {
    sortedIds[i] = entities[i].id;
    if (i > 0 && sortedIds[i - 1] > sortedIds[i]) alreadySorted = false;
  }
  if (!alreadySorted) heapSort(sortedIds, count);
  return count;
}

/**
 * In-place heap sort of `ids[0, count)`: O(n log n), allocation-free, and it sorts only the used
 * part of the array (`TypedArray.sort` would need a subarray view or sort the whole capacity).
 */
function heapSort(ids: Uint32Array, count: number): void {
  for (let root = (count >> 1) - 1; root >= 0; root--) siftDown(ids, root, count);
  for (let end = count - 1; end > 0; end--) {
    const top = ids[0];
    ids[0] = ids[end];
    ids[end] = top;
    siftDown(ids, 0, end);
  }
}

/** Restore the max-heap property below `root` within `ids[0, end)`. */
function siftDown(ids: Uint32Array, root: number, end: number): void {
  const value = ids[root];
  let parent = root;
  for (;;) {
    let child = parent * 2 + 1;
    if (child >= end) break;
    if (child + 1 < end && ids[child + 1] > ids[child]) child++;
    if (ids[child] <= value) break;
    ids[parent] = ids[child];
    parent = child;
  }
  ids[parent] = value;
}
