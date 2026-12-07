/**
 * Event capture of the Test World (M16 contract §19.1): copies of every event payload emitted
 * since capture started or since the last {@link EventCapture.clear}.
 *
 * One external reader per registered event type is opened when the capture starts (right after
 * the Game started, so Level load events count too); `drain()` copies what the readers hold
 * (`structuredClone`, so pooled or reused payload objects never change a captured value) and runs
 * after every Tick the Test World steps, which keeps every backlog far below its cap.
 *
 * @module
 */

import type { EventName, EventReader, EventTypes, World } from "@toyart/core";

/** Payload copies per event type, captured from a World (see the module doc). */
export class EventCapture {
  readonly #world: World;
  readonly #readers = new Map<string, EventReader<EventName>>();
  readonly #captured = new Map<string, unknown[]>();

  constructor(world: World) {
    this.#world = world;
  }

  /** Opens a reader for every registered event type. Call once, outside phases. */
  start(): void {
    for (const { name } of this.#world.registry.events()) this.#open(name as EventName);
  }

  /** Copies every unread payload into the capture. */
  drain(): void {
    for (const [name, reader] of this.#readers) {
      const payloads = reader.read();
      if (payloads.length === 0) continue;
      const list = this.#captured.get(name)!;
      for (const payload of payloads) list.push(structuredClone(payload));
    }
  }

  /**
   * Copies of the payloads of `name` (unknown names fail with TAE1204), oldest first; each call
   * returns fresh copies, so a test may change them freely.
   */
  events<K extends keyof EventTypes>(name: K): readonly EventTypes[K][] {
    if (!this.#readers.has(name)) this.#open(name as EventName); // TAE1204 for unknown names
    this.drain();
    return structuredClone(this.#captured.get(name)!) as EventTypes[K][];
  }

  /** Forgets everything captured so far (what is still unread is dropped too). */
  clear(): void {
    this.drain();
    for (const list of this.#captured.values()) list.length = 0;
  }

  /** Closes every reader. */
  dispose(): void {
    for (const reader of this.#readers.values()) reader.dispose();
    this.#readers.clear();
  }

  #open(name: EventName): void {
    this.#readers.set(name, this.#world.events.reader(name));
    this.#captured.set(name, []);
  }
}
