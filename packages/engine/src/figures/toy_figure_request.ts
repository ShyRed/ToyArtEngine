/**
 * What a Toy Figure was last requested with (M21 contract §15.2): the figure detail and a copy of
 * the `toyFigure` data the figure depends on. `engine.toyFigures` compares it every postTick, so an
 * in-place edit of `seed`, `archetype`, `graph` or `spec` (the editor's inspector, Game code)
 * regenerates the figure like a Quality switch does. The comparison allocates nothing.
 *
 * Internal module.
 *
 * @module
 */

import type { ComponentData } from "@toyart/core";
import type { ToyFigure } from "./toy_figure_component.ts";

/** The `toyFigure` data of one Entity. */
export type ToyFigureData = Readonly<ComponentData<typeof ToyFigure>>;

/** The detail and the `toyFigure` data a figure was last requested with. */
export interface ToyFigureRequest {
  /** Figure detail (`QualitySettings.figureDetail`). */
  readonly detail: number;
  readonly archetype: ToyFigureData["archetype"];
  readonly seed: number;
  readonly graph: string;
  /** A deep copy of `spec` (in-place edits of the Component never reach it). */
  readonly spec: ToyFigureData["spec"];
}

/** The request of `figure` at `detail` (copies the spec). */
export function toyFigureRequestOf(figure: ToyFigureData, detail: number): ToyFigureRequest {
  return {
    detail,
    archetype: figure.archetype,
    seed: figure.seed,
    graph: figure.graph,
    spec: figure.spec === undefined ? undefined : structuredClone(figure.spec),
  };
}

/** True when `request` was made at `detail` with the data `figure` holds now. Allocation-free. */
export function toyFigureRequestMatches(
  request: ToyFigureRequest | undefined,
  figure: ToyFigureData,
  detail: number,
): boolean {
  return request !== undefined &&
    request.detail === detail &&
    request.archetype === figure.archetype &&
    request.seed === figure.seed &&
    request.graph === figure.graph &&
    plainEqual(request.spec, figure.spec);
}

/** Deep equality of plain data (objects, arrays of plain data, primitives). */
function plainEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  let count = 0;
  for (const key in left) {
    if (!plainEqual(left[key], right[key])) return false;
    count++;
  }
  for (const _key in right) count--;
  return count === 0;
}
