/**
 * The impact System shell (AUD-12, M14 contract §12, §20.1): audio never names physics or render
 * Components or events, so the engine reads physics `contactImpact` events every `postTick`,
 * turns their Entity ids into Entities and hands them to the audio runtime together with an
 * {@link ImpactBodyInfo} (Material Family from `mesh.family`, dynamic from `rigidBody.kind`). The
 * runtime decides which side sounds, the rising edge, the cooldown and the mapping.
 *
 * It runs every Tick while the runtime exists, also without events (a pair counts as a new
 * contact when it had no event in the previous Tick). Allocation-free in steady state: event
 * records are pooled.
 *
 * @module
 */

import type { Entity, EventData, World } from "@toyart/core";
import type { AudioResource, ContactImpactEvent, ImpactBodyInfo } from "@toyart/audio";
import type { ContactImpact } from "@toyart/physics";
import type {} from "@toyart/render"; // the mesh Component type

/** A pooled, writable impact event. */
interface MutableImpact {
  a: Entity;
  b: Entity;
  force: number;
  direction: { x: number; y: number; z: number };
}

/** Body facts from `mesh.family` and `rigidBody.kind` (read by Component name). */
export const IMPACT_BODY_INFO: ImpactBodyInfo = {
  familyOf: (entity) => entity.mesh?.family ?? null,
  isDynamic: (entity) => entity.rigidBody?.kind === "dynamic",
};

/** Converts physics events into the audio runtime's events (pooled) and forwards them. */
export class ImpactGlue {
  readonly #pool: MutableImpact[] = [];
  readonly #events: MutableImpact[] = [];

  /**
   * Forwards one Tick's `contactImpact` events; events whose Entities are gone are skipped.
   * Call it every postTick while the runtime exists.
   */
  forward(
    world: World,
    raw: readonly Readonly<EventData<typeof ContactImpact>>[],
    audio: Pick<AudioResource, "handleImpacts">,
  ): void {
    const events = this.#events;
    let count = 0;
    for (let i = 0; i < raw.length; i++) {
      const event = raw[i];
      const a = event.a === null ? undefined : world.get(event.a);
      const b = event.b === null ? undefined : world.get(event.b);
      if (a === undefined || b === undefined) continue;
      const record = this.#record(count);
      record.a = a;
      record.b = b;
      record.force = event.force;
      record.direction.x = event.direction.x;
      record.direction.y = event.direction.y;
      record.direction.z = event.direction.z;
      events[count++] = record;
    }
    // Only a change of count touches the length (setting it to 0 every Tick would drop the backing
    // store and grow it again: an allocation per Tick).
    if (events.length !== count) events.length = count;
    audio.handleImpacts(world, events as readonly ContactImpactEvent[], IMPACT_BODY_INFO);
  }

  #record(index: number): MutableImpact {
    let record = this.#pool[index];
    if (record === undefined) {
      record = { a: null!, b: null!, force: 0, direction: { x: 0, y: 0, z: 0 } };
      this.#pool.push(record);
    }
    return record;
  }
}
