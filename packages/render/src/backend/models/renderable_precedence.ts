/**
 * One renderable per Entity (M04 §12.1): an Entity with more than one of `model`, `paperCutout` and
 * `mesh` draws one of them, by precedence `model` > `paperCutout` > `mesh` (the render sync, model
 * and cutout queries exclude the higher ones), and logs **TAE2015** (warning) once per Entity while
 * the conflict lasts. TAE2010 keeps its M03 meaning (an invalid Paper Cutout).
 *
 * @module
 */

import { type EntityId, getLogger, type Unsubscribe, type World } from "@toyart/core";
import { renderErrors } from "../../render_errors.ts";

/** The renderable Components, highest precedence first. */
export const RENDERABLES = ["model", "paperCutout", "mesh"] as const;

const log = getLogger("render");

/** The renderables an Entity has, highest precedence first. */
export function renderablesOf(entity: Readonly<Record<string, unknown>>): string[] {
  return RENDERABLES.filter((name) => entity[name] !== undefined);
}

/** Watches the three conflicting pairs and logs TAE2015 once per Entity (see the module doc). */
export class RenderablePrecedence {
  readonly #world: World;
  readonly #warned = new Set<EntityId>();
  readonly #unsubscribe: Unsubscribe[] = [];

  constructor(world: World) {
    this.#world = world;
  }

  /** Entities whose conflict was reported (tests). */
  get warned(): ReadonlySet<EntityId> {
    return this.#warned;
  }

  /** Subscribes to the pair queries (existing Entities are checked at once). Outside phases. */
  start(): void {
    const pairs = [["model", "mesh"], ["model", "paperCutout"], ["paperCutout", "mesh"]] as const;
    for (const pair of pairs) {
      const query = this.#world.query({ with: [...pair] });
      this.#unsubscribe.push(
        query.onEntityAdded((entity) => this.#check(entity.id)),
        query.onEntityRemoved((entity) => this.#forget(entity.id)),
      );
    }
  }

  /** Stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    this.#warned.clear();
  }

  #check(id: EntityId): void {
    if (this.#warned.has(id)) return;
    const entity = this.#world.get(id);
    if (entity === undefined) return;
    const components = renderablesOf(entity as unknown as Record<string, unknown>);
    if (components.length < 2) return;
    this.#warned.add(id);
    log.warn(renderErrors.severalRenderables({ entity: id, drawn: components[0], components }));
  }

  /** A pair query lost the Entity: forget it once no conflict is left. */
  #forget(id: EntityId): void {
    const entity = this.#world.get(id);
    if (
      entity === undefined || renderablesOf(entity as unknown as Record<string, unknown>).length < 2
    ) {
      this.#warned.delete(id);
    }
  }
}
