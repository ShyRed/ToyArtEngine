/**
 * TAE9028 (M14 contract §12, §18): an Entity with `impactSound` whose `collider.impactThreshold`
 * is 0 never receives `contactImpact` events, so it never sounds. Audio does not write physics
 * Components (ADR 0017 split; §0.2), so the engine warns once per Entity instead.
 *
 * @module
 */

import { getLogger, type Logger, type Query, type World } from "@toyart/core";
import "@toyart/audio"; // the impactSound Component type
import "@toyart/physics"; // the collider Component type
import { engineErrors } from "../engine_errors.ts";

/** Warns TAE9028 once per Entity (checked every Tick; allocation-free once warned). */
export class ImpactWarnings {
  readonly #log: Logger;
  readonly #warned = new Set<number>();
  #world: World | null = null;
  #query: Query<"impactSound" | "collider"> | null = null;

  constructor(log: Logger = getLogger("engine")) {
    this.#log = log;
  }

  /** Checks every `impactSound` Entity with a collider of `world`. */
  check(world: World): void {
    if (this.#world !== world) {
      this.#world = world;
      this.#query = world.query({ with: ["impactSound", "collider"] });
    }
    const entities = this.#query!.entities;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (entity.collider.impactThreshold > 0 || this.#warned.has(entity.id)) continue;
      this.#warned.add(entity.id);
      const uid = entity.uid?.value;
      this.#log.warn(engineErrors.impactSoundWithoutEvents({
        entity: uid === undefined ? `Entity ${entity.id}` : `Entity "${uid}"`,
      }));
    }
  }
}
