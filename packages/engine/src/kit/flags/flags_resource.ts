/**
 * The `flags` Resource's type (M16 contract §3.4, ADR 0104): server-tracked int32 Flags mirrored on
 * the client online (FlagsChanged), set locally offline.
 *
 * @module
 */

/** Where a Flag lives: per Game World, or per Player (in the Player Save). */
export type FlagScope = "world" | "player";

/** Resource "flags". */
export interface FlagsResource {
  /** The Flag's value; default scope "world"; a missing Flag is 0. */
  get(name: string, scope?: FlagScope): number;
  /** Offline: sets at once and emits flagChanged. Online: rejects with TAE9037 (Flags change through Game Actions). */
  set(name: string, value: number, scope?: FlagScope): void;
  /** Increments on every change. */
  readonly version: number;
  /** Every Flag of a scope. */
  entries(scope: FlagScope): ReadonlyMap<string, number>;
  /** Calls `listener` after each change; returns the unsubscribe. */
  onChange(listener: (name: string, scope: FlagScope, value: number) => void): () => void;
}
