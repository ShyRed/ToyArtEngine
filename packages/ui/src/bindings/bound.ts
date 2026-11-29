/**
 * Bound Values (UI-02, M05 contract §3.1): a selector over game state and its last result,
 * re-evaluated by `ui.flush` once per Frame; watchers run in the write pass only when the value
 * changed.
 *
 * @module
 */

import type { ComponentName, Query, World } from "@toyart/core";

/** Reads state and returns the value to show. Pure: no writes, no DOM access. Runs once per Frame. */
export type Selector<T> = (world: World) => T;
/** Like Selector, with the live Query of `spec` (iterate it; do not keep it). */
export type QuerySelector<T> = (entities: Query<ComponentName>, world: World) => T;
/** Equality used to decide "changed". Default Object.is. */
export type Equality<T> = (previous: T, next: T) => boolean;

/** Options of ui.bind. */
export interface BindOptions<T> {
  /** Default Object.is. Use shallowEqual for arrays and plain objects a selector rebuilds. */
  readonly equals?: Equality<T>;
  /** Name in logs, TAE9401 and automation write counts (default "bound#<n>"). */
  readonly label?: string;
}

/**
 * A Bound Value: a selector and its last result, re-evaluated by ui.flush once per Frame.
 * `value` is evaluated once at bind() time (watchers do not run then).
 */
export interface Bound<T> {
  /** The result of the latest evaluation. */
  readonly value: T;
  readonly label: string;
  /** Number of flushes in which the value changed (tests and automation). */
  readonly changes: number;
  /** Number of watcher calls made for this Bound (equals `changes` × watcher count). */
  readonly writes: number;
  /**
   * Calls `apply` in the write pass of every flush in which the value changed. With
   * `{ immediate: true }` also once in the next flush's write pass, even without a change
   * (initial render). Returns an unsubscribe function.
   */
  watch(
    apply: (value: T, previous: T) => void,
    options?: { readonly immediate?: boolean },
  ): () => void;
  /** Stops evaluation and drops every watcher. Idempotent. */
  dispose(): void;
  readonly disposed: boolean;
}

/** Element-wise Object.is for arrays, own-key Object.is for plain objects; Object.is otherwise. */
export function shallowEqual<T>(previous: T, next: T): boolean {
  if (Object.is(previous, next)) return true;
  if (Array.isArray(previous) && Array.isArray(next)) {
    if (previous.length !== next.length) return false;
    for (let i = 0; i < previous.length; i++) if (!Object.is(previous[i], next[i])) return false;
    return true;
  }
  if (!isPlainObject(previous) || !isPlainObject(next)) return false;
  const keys = Object.keys(previous);
  if (keys.length !== Object.keys(next).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(next, key) || !Object.is(previous[key], next[key])) return false;
  }
  return true;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

interface Watcher<T> {
  readonly apply: (value: T, previous: T) => void;
  /** Runs once in the next write pass even without a change. */
  immediate: boolean;
  active: boolean;
}

/**
 * The Bound implementation the bindings part registers. `evaluate` runs in the evaluate pass,
 * `write` in the write pass; a failing selector calls `onError` once and keeps the last value.
 */
export class BoundValue<T> implements Bound<T> {
  value: T;
  previous: T;
  readonly label: string;
  changes = 0;
  writes = 0;
  disposed = false;
  /** The value changed in the current flush's evaluate pass. */
  changed = false;
  /** Not evaluated before (bound inside a flush: first evaluated in the next one). */
  fresh = true;
  readonly #select: Selector<T>;
  readonly #world: World;
  /** The given equality, or null for Object.is (called directly: the hot path). */
  readonly #equals: Equality<T> | null;
  readonly #watchers: Watcher<T>[] = [];
  /** True while write() walks the watchers: an unsubscribe then only deactivates (no splice). */
  #writing = false;
  /** A watcher unsubscribed during write(): compact the list when the walk ends. */
  #compact = false;
  readonly #onError: (bound: BoundValue<T>, error: unknown) => void;
  readonly #onDispose: (bound: BoundValue<T>) => void;
  #failed = false;
  /** Watchers waiting for their immediate first call (the write pass skips a Bound at 0). */
  pendingImmediate = 0;

  constructor(
    select: Selector<T>,
    world: World,
    label: string,
    equals: Equality<T> | undefined,
    onError: (bound: BoundValue<T>, error: unknown) => void,
    onDispose: (bound: BoundValue<T>) => void,
  ) {
    this.#select = select;
    this.#world = world;
    this.label = label;
    this.#equals = equals === undefined || equals === Object.is ? null : equals;
    this.#onError = onError;
    this.#onDispose = onDispose;
    this.value = this.#initial();
    this.previous = this.value;
  }

  /** Evaluate pass: run the selector and mark the Bound changed when the result differs. */
  evaluate(): void {
    if (this.disposed) return;
    let next: T;
    try {
      next = this.#select(this.#world);
    } catch (error) {
      this.#fail(error);
      return;
    }
    const equals = this.#equals;
    if (equals === null ? Object.is(this.value, next) : equals(this.value, next)) return;
    this.previous = this.value;
    this.value = next;
    this.changed = true;
    this.changes += 1;
  }

  /** Write pass: call the watchers when the value changed (or an immediate watcher is pending). */
  write(): void {
    const changed = this.changed;
    if (!changed && this.pendingImmediate === 0) return; // the common case: nothing to do
    this.changed = false;
    this.pendingImmediate = 0;
    const watchers = this.#watchers;
    this.#writing = true;
    try {
      for (let i = 0; i < watchers.length && !this.disposed; i++) {
        const watcher = watchers[i];
        if (!watcher.active || (!changed && !watcher.immediate)) continue;
        watcher.immediate = false;
        this.writes += 1;
        watcher.apply(this.value, changed ? this.previous : this.value);
      }
    } finally {
      this.#writing = false;
      if (this.#compact) this.#compactWatchers();
    }
  }

  /** Drops the watchers unsubscribed during the last write pass (in place, order kept). */
  #compactWatchers(): void {
    this.#compact = false;
    const watchers = this.#watchers;
    let kept = 0;
    for (let i = 0; i < watchers.length; i++) {
      if (watchers[i].active) watchers[kept++] = watchers[i];
    }
    watchers.length = kept;
  }

  watch(
    apply: (value: T, previous: T) => void,
    options?: { readonly immediate?: boolean },
  ): () => void {
    const watcher: Watcher<T> = { apply, immediate: options?.immediate === true, active: true };
    if (watcher.immediate) this.pendingImmediate++;
    this.#watchers.push(watcher);
    return () => {
      if (!watcher.active) return;
      watcher.active = false;
      if (this.#writing) {
        this.#compact = true; // a splice now would shift the later watchers under the loop
        return;
      }
      const index = this.#watchers.indexOf(watcher);
      if (index >= 0) this.#watchers.splice(index, 1);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.#watchers.length = 0;
    this.#onDispose(this);
  }

  /** The first evaluation (bind time): a throwing selector leaves the value undefined. */
  #initial(): T {
    try {
      return this.#select(this.#world);
    } catch (error) {
      this.#fail(error);
      return undefined as T;
    }
  }

  /** Reports a throwing selector once (TAE9401); the last value stays. */
  #fail(error: unknown): void {
    if (this.#failed) return;
    this.#failed = true;
    this.#onError(this, error);
  }
}
