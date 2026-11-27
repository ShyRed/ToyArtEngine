/**
 * Event delivery (CORE-07): per-reader cursors, exactly-once reads, a hard backlog cap (§3.7).
 *
 * Each event type has one channel: a ring buffer of payloads numbered by a running sequence number,
 * and the cursors reading it. A cursor remembers the next sequence number it has not seen. A read
 * returns everything from there to the newest event and moves the cursor; an event is freed once
 * every cursor of its channel has passed it. Events of a type nobody reads are dropped at emit.
 *
 * @module
 */

import type { Fields } from "../ecs/schema.ts";
import { coreErrors } from "../errors/core_errors.ts";
import { validateData } from "../ecs/field_values.ts";
import { getLogger } from "../log/logger.ts";
import type { EventName, EventTypes } from "../../mod.ts";

/** World-level event access (world.events, game.events). */
export interface EventBus {
  /** Queue an event. Unknown names throw TAE1204. With validation on, the payload is validated (TAE1003). */
  emit<N extends EventName>(name: N, payload: EventTypes[N]): void;
  /** An external reader (tests, tools) with its own cursor, starting after the newest event. Dispose it. */
  reader<N extends EventName>(name: N): EventReader<N>;
}
/** An external event reader with its own cursor. */
export interface EventReader<N extends EventName> {
  /** Events not yet seen by this reader, oldest first. The array is reused until the next read. */
  read(): readonly EventTypes[N][];
  dispose(): void;
}
/** ctx.events: reads are limited to the System's declared `reads`; any registered event may be emitted. */
export interface SystemEvents<R extends EventName> {
  /** Events of this type the System has not seen yet, oldest first. Reused array: valid until the System returns. */
  read<N extends R>(name: N): readonly EventTypes[N][];
  emit<N extends EventName>(name: N, payload: EventTypes[N]): void;
}

/** Internal: what the bus needs to know about one registered event type. */
export interface EventTypeInfo {
  readonly name: string;
  readonly fields: Fields;
}

/** Internal options of {@link createEventBus}. */
export interface EventBusOptions {
  /** Every registered event type. */
  readonly events: readonly EventTypeInfo[];
  /** Validate payloads at emit (TAE1003). */
  readonly validate: boolean;
  /** Most unread events kept per type; older ones are dropped with one TAE1109 warning per type. */
  readonly maxEventBacklog: number;
  /** "Did you mean" candidates for an unknown event name. */
  readonly similarNames: (name: string) => readonly string[];
}

/** Internal: the bus plus what the scheduler needs (declared-reader cursors, diagnostics). */
export interface EventBusInternal extends EventBus {
  /** ctx.events for one System: one cursor per declared read, created now. */
  createSystemEvents(system: string, reads: readonly string[]): SystemEvents<EventName>;
  /** Event types emitted while they had no reader at all (each dropped at emit), in registration order. */
  typesEmittedWithoutReader(): readonly string[];
}

/** Returned by reads that find nothing new; never written to. */
const NO_EVENTS: readonly never[] = Object.freeze([]);

const log = getLogger("events");

/** One event type's ring buffer and its cursors. */
class EventChannel {
  readonly name: string;
  readonly fields: Fields;
  readonly capacity: number;
  /** Ring buffer: the payload with sequence number s lives at slots[s % capacity]. */
  readonly slots: unknown[];
  /** Sequence number of the oldest retained event. */
  head = 0;
  /** Sequence number the next emitted event gets. */
  tail = 0;
  readonly cursors: EventCursor[] = [];
  overflowWarned = false;
  emittedWithoutReader = false;

  constructor(info: EventTypeInfo, capacity: number) {
    this.name = info.name;
    this.fields = info.fields;
    this.capacity = capacity;
    this.slots = [];
  }

  push(payload: unknown): void {
    if (this.tail - this.head >= this.capacity) {
      // Overflow: drop the oldest event; lagging cursors skip it on their next read.
      this.slots[this.head % this.capacity] = undefined;
      this.head++;
      if (!this.overflowWarned) {
        this.overflowWarned = true;
        log.warn(coreErrors.eventBacklogOverflow({ event: this.name, max: this.capacity }));
      }
    }
    this.slots[this.tail % this.capacity] = payload;
    this.tail++;
  }

  /** Free every event all cursors have passed. */
  release(): void {
    let oldestNeeded = this.tail;
    for (let i = 0; i < this.cursors.length; i++) {
      const next = this.cursors[i].next;
      if (next < oldestNeeded) oldestNeeded = next;
    }
    while (this.head < oldestNeeded) {
      this.slots[this.head % this.capacity] = undefined;
      this.head++;
    }
  }
}

/** One reader's position in a channel, with its reused result array. */
class EventCursor {
  readonly channel: EventChannel;
  /** Sequence number of the next event this cursor has not seen. */
  next: number;
  readonly #out: unknown[] = [];

  constructor(channel: EventChannel) {
    this.channel = channel;
    this.next = channel.tail;
  }

  read(): readonly unknown[] {
    const channel = this.channel;
    if (this.next < channel.head) this.next = channel.head;
    const count = channel.tail - this.next;
    if (count === 0) return NO_EVENTS;
    const out = this.#out;
    for (let i = 0; i < count; i++) out[i] = channel.slots[(this.next + i) % channel.capacity];
    if (out.length !== count) out.length = count;
    this.next = channel.tail;
    channel.release();
    return out;
  }
}

/** Internal: create a World's event bus. createSimulation is the only caller. */
export function createEventBus(options: EventBusOptions): EventBusInternal {
  const channels = new Map<string, EventChannel>();
  for (const info of options.events) {
    channels.set(info.name, new EventChannel(info, options.maxEventBacklog));
  }

  const channelFor = (name: string, site: string): EventChannel => {
    const channel = channels.get(name);
    if (channel === undefined) {
      throw coreErrors.unknownEvent({ name, site, candidates: options.similarNames(name) });
    }
    return channel;
  };

  const emit = (name: string, payload: unknown): void => {
    const channel = channelFor(name, "events.emit()");
    if (options.validate) {
      const problems = validateData(channel.fields, payload, name);
      if (problems.length > 0) {
        throw coreErrors.invalidComponentData({ site: `events.emit("${name}")` }, problems);
      }
    }
    if (channel.cursors.length === 0) {
      channel.emittedWithoutReader = true;
      if (log.enabled("debug")) log.debug("event emitted with no reader", { event: name, payload });
      return;
    }
    channel.push(payload);
  };

  const bus: EventBusInternal = {
    emit: emit as EventBus["emit"],

    reader<N extends EventName>(name: N): EventReader<N> {
      const channel = channelFor(name, "events.reader()");
      const cursor = new EventCursor(channel);
      channel.cursors.push(cursor);
      let disposed = false;
      return {
        read: () => (disposed ? NO_EVENTS : cursor.read()) as readonly EventTypes[N][],
        dispose: () => {
          if (disposed) return;
          disposed = true;
          channel.cursors.splice(channel.cursors.indexOf(cursor), 1);
          channel.release();
        },
      };
    },

    createSystemEvents(system: string, reads: readonly string[]): SystemEvents<EventName> {
      const cursors = new Map<string, EventCursor>();
      for (const name of reads) {
        if (cursors.has(name)) continue;
        const channel = channelFor(name, `the \`reads\` of ${system}`);
        const cursor = new EventCursor(channel);
        channel.cursors.push(cursor);
        cursors.set(name, cursor);
      }
      return {
        read<N extends EventName>(name: N): readonly EventTypes[N][] {
          const cursor = cursors.get(name);
          if (cursor === undefined) throw coreErrors.undeclaredEventRead({ system, event: name });
          return cursor.read() as readonly EventTypes[N][];
        },
        emit: emit as EventBus["emit"],
      };
    },

    typesEmittedWithoutReader(): readonly string[] {
      const names: string[] = [];
      for (const channel of channels.values()) {
        if (channel.emittedWithoutReader) names.push(channel.name);
      }
      return names;
    },
  };
  return bus;
}
