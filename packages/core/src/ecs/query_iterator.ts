/**
 * The allocation-free iterator behind `for (const entity of query)` (PERF-05).
 *
 * An array's own iterator returns a fresh `{ value, done }` object per step. V8 removes those
 * objects only when it inlines the whole loop, which depends on its optimization path: on Deno 2.9.5
 * about one process in 40 kept them, allocating ~32 bytes per Entity per loop. This iterator reuses
 * one result object, and the Query keeps finished iterators in a free list, so a loop costs no
 * allocation however V8 compiles it, nested loops over the same Query included.
 *
 * @module
 */

/** Set once by the class's static block: starts a pass on an iterator from the free list. */
let startPass: <T>(iterator: QueryIterator<T>) => QueryIterator<T>;

/**
 * Iterates a Query's dense member array. Handed out by the Query's `[Symbol.iterator]()` through
 * {@linkcode takeQueryIterator}; goes back to the Query's free list when it finishes or when a loop
 * exits early (`return()`). Extends the built-in `Iterator`, so iterator helpers (`map`, `filter`,
 * `take`, `toArray`, ...) work as they do on an array's iterator.
 *
 * The result object is reused, so read `value` before the next `next()`, as `for...of`, spread and
 * `Array.from` do. Stop using an iterator once it has reported `done` or been `return()`ed: the
 * Query hands it out again, and a stale `next()` or `return()` would drive that other loop.
 */
export class QueryIterator<T> extends Iterator<T, undefined, unknown> {
  readonly #entities: readonly T[];
  readonly #idle: QueryIterator<T>[];
  readonly #result: { value: T | undefined; done: boolean } = { value: undefined, done: false };
  #index = 0;
  #active = false;

  static {
    startPass = (iterator) => iterator.#start();
  }

  /**
   * @param entities The Query's live member array (read by index on every `next()`).
   * @param idle The Query's free list; this iterator puts itself there when it finishes.
   */
  constructor(entities: readonly T[], idle: QueryIterator<T>[]) {
    super();
    this.#entities = entities;
    this.#idle = idle;
  }

  /** The next member, or `done` (which also hands this iterator back to its Query). */
  override next(): IteratorResult<T, undefined> {
    const result = this.#result;
    if (this.#active && this.#index < this.#entities.length) {
      result.value = this.#entities[this.#index++];
      return result as IteratorYieldResult<T>;
    }
    return this.#finish();
  }

  /** Called by `for...of` when the loop exits early (`break`, `return`, `throw`). */
  override return(): IteratorResult<T, undefined> {
    return this.#finish();
  }

  /** Begins a new pass from the first member; only reached through {@linkcode takeQueryIterator}. */
  #start(): this {
    this.#index = 0;
    this.#active = true;
    this.#result.value = undefined;
    this.#result.done = false;
    return this;
  }

  #finish(): IteratorReturnResult<undefined> {
    const result = this.#result;
    result.value = undefined;
    result.done = true;
    if (this.#active) {
      this.#active = false;
      this.#idle.push(this);
    }
    return result as IteratorReturnResult<undefined>;
  }
}

/**
 * A started iterator over `entities`: a finished one from `idle` if there is one, else a new one
 * that will join `idle` when it finishes. Only the owning Query calls this.
 */
export function takeQueryIterator<T>(
  entities: readonly T[],
  idle: QueryIterator<T>[],
): QueryIterator<T> {
  return startPass(idle.pop() ?? new QueryIterator(entities, idle));
}
