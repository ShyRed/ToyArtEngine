/**
 * Queries (CORE-03): cached, live result sets over Component names.
 *
 * Each Query keeps its members in a dense array plus an id -> slot map. Members leave by
 * swap-remove, so iteration is a plain array walk that never allocates (`for...of` goes through a
 * reused `QueryIterator`, see `query_iterator.ts`). Only the World changes
 * membership (`world.ts`), and inside a phase it does so only at the phase-end flush.
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import type { Entity, EntityWith } from "./entity.ts";
import { type QueryIterator, takeQueryIterator } from "./query_iterator.ts";
import type { ComponentName } from "../../mod.ts";

/** Entities having every `with` Component and none of the `without` Components. */
export interface QuerySpec<W extends ComponentName = ComponentName> {
  readonly with: readonly W[];
  readonly without?: readonly ComponentName[];
}

/** Removes a hook or listener it was returned for. */
export type Unsubscribe = () => void;

/**
 * A live, cached result set. Iteration never allocates (`for...of` included).
 *
 * Membership changes at the phase-end flush inside a phase, but at once outside a phase: there,
 * spawning, despawning or changing Components while looping over the Query changes the loop (a
 * despawn swap-removes, so the next member can be skipped). Loop over a copy
 * (`for (const e of [...query.entities])`) when you change membership outside a phase.
 *
 * `query[Symbol.iterator]()` hands out a reused iterator: read each result before the next
 * `next()`, and stop using the iterator once it reported `done` or was `return()`ed.
 */
export interface Query<K extends ComponentName> extends Iterable<EntityWith<K>, undefined> {
  /** A reused, allocation-free iterator with the built-in iterator helpers (`map`, `filter`, ...). */
  [Symbol.iterator](): IteratorObject<EntityWith<K>, undefined, unknown>;
  /** Canonical key, e.g. "mesh,transform!hidden" (names sorted). */
  readonly key: string;
  /**
   * Current members, dense. Unordered: the order is deterministic for a given sequence of operations
   * but changes when members leave (swap-remove). Never pick a specific Entity by position.
   */
  readonly entities: readonly EntityWith<K>[];
  readonly size: number;
  /** The only member, undefined if empty, throws TAE1008 if there are several (for singletons like the Player). */
  single(): EntityWith<K> | undefined;
  has(entity: Entity): boolean;
  /**
   * Runs `callback` when an Entity starts matching: at the flush inside a phase, at once outside.
   * `existing: "call"` (default) also calls it now for every current member, so derived state never
   * misses Entities that existed before subscribing.
   */
  onEntityAdded(
    callback: (entity: EntityWith<K>) => void,
    options?: { readonly existing?: "call" | "skip" },
  ): Unsubscribe;
  /**
   * Runs `callback` when an Entity stops matching or is despawned. Its Component data is still
   * readable, but it has already left this Query (`has` is false), so a hook that removes a sibling
   * Component does not run again for the same change.
   */
  onEntityRemoved(callback: (entity: EntityWith<K>) => void): Unsubscribe;
}

/** Sorted, de-duplicated names. */
function canonicalNames(names: readonly string[]): string[] {
  return [...new Set(names)].sort();
}

/** The canonical key of a spec: "mesh,transform!hidden" (each list sorted, `!` before `without`). */
export function queryKey(spec: QuerySpec): string {
  const withKey = canonicalNames(spec.with).join(",");
  const without = spec.without ?? [];
  return without.length === 0 ? withKey : `${withKey}!${canonicalNames(without).join(",")}`;
}

type Hook = (entity: Entity) => void;

/**
 * The Query implementation (internal to `src/ecs/`). The World calls the `insert`, `delete` and
 * `run*Hooks` methods while it applies structural changes; nothing else may.
 */
export class QueryImpl<K extends ComponentName> implements Query<K> {
  readonly key: string;
  /** `with` names, sorted. */
  readonly withNames: readonly string[];
  /** `without` names, sorted. */
  readonly withoutNames: readonly string[];
  readonly entities: EntityWith<K>[] = [];
  readonly #slots = new Map<number, number>();
  /** Finished iterators, handed out again by `[Symbol.iterator]()` (no allocation per loop). */
  readonly #idleIterators: QueryIterator<EntityWith<K>>[] = [];
  // Hook lists are replaced on (un)subscribe, so a running hook loop is never disturbed.
  #addedHooks: readonly Hook[] = [];
  #removedHooks: readonly Hook[] = [];

  constructor(spec: QuerySpec) {
    this.key = queryKey(spec);
    this.withNames = canonicalNames(spec.with);
    this.withoutNames = canonicalNames(spec.without ?? []);
  }

  get size(): number {
    return this.entities.length;
  }

  [Symbol.iterator](): QueryIterator<EntityWith<K>> {
    return takeQueryIterator(this.entities, this.#idleIterators);
  }

  single(): EntityWith<K> | undefined {
    const size = this.entities.length;
    if (size > 1) throw coreErrors.querySingleAmbiguous({ query: this.key, size });
    return size === 1 ? this.entities[0] : undefined;
  }

  has(entity: Entity): boolean {
    return this.#slots.has(entity.id);
  }

  onEntityAdded(
    callback: (entity: EntityWith<K>) => void,
    options?: { readonly existing?: "call" | "skip" },
  ): Unsubscribe {
    const hook = callback as Hook;
    this.#addedHooks = [...this.#addedHooks, hook];
    if ((options?.existing ?? "call") === "call") {
      // A snapshot: the callback may make structural changes that apply at once outside phases.
      for (const entity of [...this.entities]) {
        if (this.#slots.has(entity.id)) callback(entity);
      }
    }
    return () => {
      this.#addedHooks = this.#addedHooks.filter((h) => h !== hook);
    };
  }

  onEntityRemoved(callback: (entity: EntityWith<K>) => void): Unsubscribe {
    const hook = callback as Hook;
    this.#removedHooks = [...this.#removedHooks, hook];
    return () => {
      this.#removedHooks = this.#removedHooks.filter((h) => h !== hook);
    };
  }

  // --- World-only methods --------------------------------------------------------------------

  /** True when `name` appears in `with` or `without`, so changing it may change membership. */
  involves(name: string): boolean {
    return this.withNames.includes(name) || this.withoutNames.includes(name);
  }

  /** Does the Entity object currently match (by the Component keys on it)? */
  matches(entity: Entity): boolean {
    const data = entity as unknown as Record<string, unknown>;
    for (let i = 0; i < this.withNames.length; i++) {
      if (data[this.withNames[i]] === undefined) return false;
    }
    for (let i = 0; i < this.withoutNames.length; i++) {
      if (data[this.withoutNames[i]] !== undefined) return false;
    }
    return true;
  }

  /** Append a member. */
  insert(entity: Entity): void {
    if (this.#slots.has(entity.id)) return;
    this.#slots.set(entity.id, this.entities.length);
    this.entities.push(entity as EntityWith<K>);
  }

  /** Swap-remove a member. */
  delete(entity: Entity): void {
    const slot = this.#slots.get(entity.id);
    if (slot === undefined) return;
    const last = this.entities.length - 1;
    if (slot !== last) {
      const moved = this.entities[last];
      this.entities[slot] = moved;
      this.#slots.set(moved.id, slot);
    }
    this.entities.pop();
    this.#slots.delete(entity.id);
  }

  /** Run the added hooks for a new member (skipped if a hook already removed it again). */
  runAddedHooks(entity: Entity): void {
    const hooks = this.#addedHooks;
    for (let i = 0; i < hooks.length; i++) {
      if (!this.#slots.has(entity.id)) return;
      hooks[i](entity);
    }
  }

  /** Run the removed hooks for an Entity that just left (the World deleted it first; data still readable). */
  runRemovedHooks(entity: Entity): void {
    const hooks = this.#removedHooks;
    for (let i = 0; i < hooks.length; i++) hooks[i](entity);
  }
}
