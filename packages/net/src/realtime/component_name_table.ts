/**
 * A Room's Component name table (M09 contract §7.1, §9.6): the ids the server gave the replicated
 * Component names, filled from `RoomJoined` and the `componentNames` of each Snapshot.
 *
 * Internal module.
 *
 * @module
 */

import type { ComponentName } from "../generated/protocol.g.ts";
import type { ComponentNameTable } from "./realtime_types.ts";

/** The client's copy of the table; only the realtime client changes it. */
export class MutableComponentNameTable implements ComponentNameTable {
  readonly #byName = new Map<string, number>();
  readonly #byId = new Map<number, string>();

  /** The id of a Component name, or undefined when the Room has none for it. */
  idOf(name: string): number | undefined {
    return this.#byName.get(name);
  }

  /** The Component name of an id, or undefined when unknown. */
  nameOf(id: number): string | undefined {
    return this.#byId.get(id);
  }

  /** Number of entries. */
  get size(): number {
    return this.#byId.size;
  }

  /** Adds entries; an id seen before takes the new name (entries are append-only on the server). */
  add(entries: readonly ComponentName[]): void {
    for (const entry of entries) {
      const previous = this.#byId.get(entry.componentId);
      if (previous !== undefined) this.#byName.delete(previous);
      this.#byId.set(entry.componentId, entry.name);
      this.#byName.set(entry.name, entry.componentId);
    }
  }

  /** Forgets every entry (left the Room, or a new Room). */
  clear(): void {
    this.#byId.clear();
    this.#byName.clear();
  }
}
