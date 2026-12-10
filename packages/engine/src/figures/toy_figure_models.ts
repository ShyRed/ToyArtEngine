/**
 * Resource `toyFigureModels` (M21 contract §15.2): the generated Toy Figures by Entity, filled by
 * the lazy glue (`toy_figure_glue.ts`) and read by render's model slots through
 * `ToyFigureModelSource`. It also counts figures being generated, so tests and the warm-up can
 * wait for them (`whenIdle`), and the wall time any figure was being generated (`busyMs`, the
 * load report's `figuresMs`, M21 §18.1).
 *
 * Internal module.
 *
 * @module
 */

import { defineResource, type EntityId, type World } from "@toyart/core";
import type { ToyFigureModel, ToyFigureModelSource } from "@toyart/render";
import { TOY_FIGURE_MODELS_RESOURCE } from "@toyart/render";
import type { ToyFigureRequest } from "./toy_figure_request.ts";

/** The store behind the Resource. */
export class ToyFigureModels implements ToyFigureModelSource {
  readonly #models = new Map<EntityId, ToyFigureModel>();
  /** What each Entity's figure was last requested with (detail and `toyFigure` data). */
  readonly requested = new Map<EntityId, ToyFigureRequest>();
  #pending = 0;
  #completed = 0;
  #idle: (() => void)[] = [];
  #version = 0;
  readonly #now: () => number;
  #busySince = 0;
  #busyMs = 0;

  /** `now`: the wall clock of {@link busyMs}, ms. */
  constructor(now: () => number = () => performance.now()) {
    this.#now = now;
  }

  model(entity: EntityId): ToyFigureModel | undefined {
    return this.#models.get(entity);
  }

  /** Stores the Entity's figure under the next version (render rebuilds it). */
  set(entity: EntityId, model: Omit<ToyFigureModel, "version">): ToyFigureModel {
    const stored = { ...model, version: ++this.#version };
    this.#models.set(entity, stored);
    return stored;
  }

  /** Forgets the Entity (despawned or no longer a figure). */
  delete(entity: EntityId): void {
    this.#models.delete(entity);
    this.requested.delete(entity);
  }

  /** Figures being generated. */
  get pending(): number {
    return this.#pending;
  }

  /** Generations finished since the store was created (the `toy-figures` Work Queue, M24 §3.4). */
  get completed(): number {
    return this.#completed;
  }

  /** Counts a generation in; call {@link finished} when it settles. */
  started(): void {
    if (this.#pending++ === 0) this.#busySince = this.#now();
  }

  /** Wall time, ms, during which at least one figure was being generated (since start). */
  get busyMs(): number {
    return this.#pending > 0 ? this.#busyMs + this.#now() - this.#busySince : this.#busyMs;
  }

  /** Counts a generation out; resolves `whenIdle` waiters at 0. */
  finished(): void {
    if (this.#pending === 0) return;
    this.#pending--;
    this.#completed++;
    if (this.#pending > 0) return;
    this.#busyMs += this.#now() - this.#busySince;
    const waiters = this.#idle;
    this.#idle = [];
    for (const resolve of waiters) resolve();
  }

  /** Resolves when no figure is being generated. */
  whenIdle(): Promise<void> {
    if (this.#pending === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  /** Figures stored. */
  get size(): number {
    return this.#models.size;
  }
}

/** The Resource definition (the engine Plugin registers it). */
export const ToyFigureModelsResource = defineResource(TOY_FIGURE_MODELS_RESOURCE, {
  doc:
    'Generated Toy Figures by Entity (M21 §15.2), drawn as the built-in mesh "mesh.toy-figure" (Toy Rig bones, the shared clips) and animated by the built-in graph "anim.toy-figure".',
  create: (): ToyFigureModelSource => new ToyFigureModels(),
});

/** The World's store. */
export function toyFigureModelsOf(world: World): ToyFigureModels {
  return world.resource(TOY_FIGURE_MODELS_RESOURCE) as ToyFigureModels;
}
