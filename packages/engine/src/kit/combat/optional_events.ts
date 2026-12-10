/**
 * Reading an event another kit feature registers. Kit features install separately
 * (`kitPlugins.checkpoints()` without `kitPlugins.combat()`), and a System's declared `reads` must
 * name registered events, so a feature that only reacts to another feature's event (`died`,
 * `interacted`) reads it through an external reader created on first use, or not at all when the
 * event is not registered.
 *
 * @module
 */

import type { Entity, EntityId, EventName, EventReader, EventTypes, World } from "@toyart/core";

/** The live Entity of an event's Entity field (which may be null), or undefined. */
export function liveEntity(world: World, id: EntityId | null): Entity | undefined {
  return id === null ? undefined : world.get(id);
}

/** An external reader of one event, created lazily when the event is registered. */
export class OptionalEventReader<N extends EventName> {
  readonly #name: N;
  #reader: EventReader<N> | null = null;
  #checked = false;

  constructor(name: N) {
    this.#name = name;
  }

  /** Creates the reader now when the event is registered (Plugin setup), so no event is missed. */
  attach(world: World): void {
    if (this.#checked) return;
    this.#checked = true;
    if (isEventRegistered(world, this.#name)) this.#reader = world.events.reader(this.#name);
  }

  /** Events since the last read, oldest first (reused array); empty when the event is not registered. */
  read(world: World): readonly EventTypes[N][] {
    this.attach(world);
    return this.#reader === null ? NONE : this.#reader.read();
  }

  /** Disposes the reader. */
  dispose(): void {
    this.#reader?.dispose();
    this.#reader = null;
    this.#checked = false;
  }
}

const NONE: readonly never[] = /* @__PURE__ */ Object.freeze([]);

/**
 * True when `name` is a registered event. A plain loop outside the class: a closure over `this` in
 * {@link OptionalEventReader.attach} would allocate a context on every call (PERF-05).
 */
function isEventRegistered(world: World, name: string): boolean {
  const events = world.registry.events();
  for (let i = 0; i < events.length; i++) if (events[i].name === name) return true;
  return false;
}
