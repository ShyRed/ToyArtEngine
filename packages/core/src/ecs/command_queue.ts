/**
 * Deferred structural changes (internal): spawn/despawn/add/remove made inside a phase are queued
 * here as pooled records and applied in FIFO order at the phase-end flush (§3.4 of the M01 contract).
 *
 * Records are reused across flushes, so a phase that queues the same number of changes every Tick
 * allocates no new records after the first one. Nothing outside `src/ecs/` uses this module.
 *
 * @module
 */

import type { Entity, EntityId } from "./entity.ts";

/** Placeholder held by idle records so they keep no despawned Entity alive. */
const NO_ENTITY: Entity = { id: 0 as EntityId };

/** Kinds of queued structural change. */
export type CommandKind = "spawn" | "despawn" | "add" | "remove";

/** One queued structural change. Read it during the flush; the record is reused afterwards. */
export interface Command {
  kind: CommandKind;
  /** The Entity the change applies to (for `spawn`, the pending Entity). */
  entity: Entity;
  /** Component name (`add`, `remove`); "" otherwise. */
  name: string;
  /** Component data (`add`); undefined otherwise. */
  data: unknown;
}

/** A FIFO of pooled {@link Command} records. Commands pushed while it is being drained run too. */
export class CommandQueue {
  readonly #records: Command[] = [];
  #length = 0;

  /** Number of queued commands. */
  get length(): number {
    return this.#length;
  }

  /** Queue a command at the end. */
  push(kind: CommandKind, entity: Entity, name: string, data: unknown): void {
    let record = this.#records[this.#length];
    if (record === undefined) {
      record = { kind, entity, name, data };
      this.#records.push(record);
    } else {
      record.kind = kind;
      record.entity = entity;
      record.name = name;
      record.data = data;
    }
    this.#length++;
  }

  /** The command at `index` (0 = oldest). */
  at(index: number): Command {
    return this.#records[index];
  }

  /** Forget every command; records keep no references to Entities or data. */
  clear(): void {
    for (let i = 0; i < this.#length; i++) {
      const record = this.#records[i];
      record.data = undefined;
      record.name = "";
      record.entity = NO_ENTITY;
    }
    this.#length = 0;
  }
}
