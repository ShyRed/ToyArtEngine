/**
 * The `flags` Resource (M16 contract §3.4, ADR 0104): server-tracked int32 Flags mirrored on the
 * client online (`FlagsChanged`), set locally offline.
 *
 * Offline `set` changes the value at once. Online the Resource mirrors the server: a `full` update
 * replaces a scope, a partial one changes the listed names, and `set` fails with TAE9037. Entering
 * a Room keeps the offline values aside and starts an empty mirror; leaving it drops the mirror and
 * restores the offline values (the session's own progress comes back, the Room's does not).
 *
 * Every change is reported to `onChange` listeners at once and queued as a `flagChanged` event,
 * which the kitFlags Plugin emits in the next Tick (or the current one, when `set` runs inside a
 * Tick System), so Tick readers see it deterministically.
 *
 * @module
 */

import { kitErrors } from "../kit_errors.ts";
import { isFlagName } from "./flag_names.ts";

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

/** One queued `flagChanged` payload. */
export interface FlagChange {
  readonly name: string;
  readonly scope: FlagScope;
  readonly value: number;
}

/** The kit's side of the Resource: the online mirror, the offline snapshot and the event queue. */
export interface FlagsControl extends FlagsResource {
  /** True while the Resource mirrors a Room. */
  readonly online: boolean;
  /** Enter a Room: keep the offline values aside and start an empty mirror. */
  enterOnline(): void;
  /** Leave the Room: drop the mirror and restore the offline values (changes are reported). */
  leaveOnline(): void;
  /** Apply a `FlagsChanged` event: `full` replaces the scope, else the listed names change. */
  applyServer(
    scope: FlagScope,
    full: boolean,
    flags: readonly { readonly name: string; readonly value: number }[],
  ): void;
  /**
   * Takes the changes not yet emitted as events (oldest first). The returned array is reused by
   * the next drain (no allocation per Tick, PERF-05): read it before draining again.
   */
  drainChanges(): readonly FlagChange[];
}

/** Clamps a number to int32 (truncating fractions; NaN is 0). */
export function toInt32(value: number): number {
  if (!Number.isFinite(value)) {
    return Number.isNaN(value) ? 0 : value > 0 ? 2147483647 : -2147483648;
  }
  return Math.max(-2147483648, Math.min(2147483647, Math.trunc(value)));
}

/**
 * Creates the Resource value. `emitNow` may emit a change as an event at once (inside a Tick
 * phase) and return true; otherwise the change is queued for {@link FlagsControl.drainChanges}.
 */
export function createFlags(emitNow?: (change: FlagChange) => boolean): FlagsControl {
  return new Flags(emitNow ?? (() => false));
}

class Flags implements FlagsControl {
  readonly #emitNow: (change: FlagChange) => boolean;
  #version = 0;
  #online = false;
  #values: Record<FlagScope, Map<string, number>> = { world: new Map(), player: new Map() };
  #offline: Record<FlagScope, Map<string, number>> | null = null;
  readonly #listeners = new Set<(name: string, scope: FlagScope, value: number) => void>();
  #queue: FlagChange[] = [];
  /** The array the last drain returned; becomes the queue at the next drain. */
  #drained: FlagChange[] = [];

  constructor(emitNow: (change: FlagChange) => boolean) {
    this.#emitNow = emitNow;
  }

  get version(): number {
    return this.#version;
  }

  get online(): boolean {
    return this.#online;
  }

  get(name: string, scope: FlagScope = "world"): number {
    return this.#values[scope]?.get(name) ?? 0;
  }

  set(name: string, value: number, scope: FlagScope = "world"): void {
    if (this.#online) throw kitErrors.flagsServerOwned({ name: String(name) });
    if (!isFlagName(name)) throw kitErrors.invalidFlagName({ name: String(name), kind: "Flag" });
    this.#write(scope === "player" ? "player" : "world", name, toInt32(value));
  }

  entries(scope: FlagScope): ReadonlyMap<string, number> {
    return this.#values[scope];
  }

  onChange(listener: (name: string, scope: FlagScope, value: number) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  enterOnline(): void {
    if (this.#online) return;
    this.#offline = this.#values;
    this.#values = { world: new Map(), player: new Map() };
    this.#online = true;
    this.#reportDifferences(this.#offline, this.#values);
  }

  leaveOnline(): void {
    if (!this.#online) return;
    const mirror = this.#values;
    this.#values = this.#offline ?? { world: new Map(), player: new Map() };
    this.#offline = null;
    this.#online = false;
    this.#reportDifferences(mirror, this.#values);
  }

  applyServer(
    scope: FlagScope,
    full: boolean,
    flags: readonly { readonly name: string; readonly value: number }[],
  ): void {
    if (!this.#online) this.enterOnline();
    if (full) {
      const incoming = new Set(flags.map((flag) => flag.name));
      for (const name of [...this.#values[scope].keys()].sort()) {
        if (!incoming.has(name)) this.#write(scope, name, 0);
      }
    }
    for (const flag of flags) this.#write(scope, flag.name, toInt32(flag.value));
  }

  drainChanges(): readonly FlagChange[] {
    if (this.#queue.length === 0) return this.#queue;
    const changes = this.#queue;
    this.#drained.length = 0;
    this.#queue = this.#drained;
    this.#drained = changes;
    return changes;
  }

  /** Sets one value (0 removes it) and reports a real change. */
  #write(scope: FlagScope, name: string, value: number): void {
    const map = this.#values[scope];
    if ((map.get(name) ?? 0) === value) return;
    if (value === 0) map.delete(name);
    else map.set(name, value);
    this.#report(scope, name, value);
  }

  #report(scope: FlagScope, name: string, value: number): void {
    this.#version += 1;
    const change: FlagChange = { name, scope, value };
    if (!this.#emitNow(change)) this.#queue.push(change);
    for (const listener of [...this.#listeners]) listener(name, scope, value);
  }

  /** Reports every name whose value differs between two value sets (sorted, world first). */
  #reportDifferences(
    before: Record<FlagScope, Map<string, number>>,
    after: Record<FlagScope, Map<string, number>>,
  ): void {
    for (const scope of ["world", "player"] as const) {
      const names = new Set([...before[scope].keys(), ...after[scope].keys()]);
      for (const name of [...names].sort()) {
        const value = after[scope].get(name) ?? 0;
        if ((before[scope].get(name) ?? 0) !== value) this.#report(scope, name, value);
      }
    }
  }
}
