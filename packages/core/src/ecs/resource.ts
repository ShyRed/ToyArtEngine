/**
 * Resources (CORE-11): typed World singletons that are not Entities.
 *
 * @module
 */

import { assertValidName } from "./names.ts";
import type { World } from "./world.ts";

/** A World singleton (not an Entity): config, input state, time, active style. */
export interface ResourceDefinition<N extends string = string, T = unknown> {
  readonly kind: "resource";
  readonly name: N;
  readonly doc: string;
  /** Builds the value once per World (never share module-level state between Games). */
  readonly create: (world: World) => T;
}

/**
 * Define a Resource. Register it through a Plugin's `resources`.
 *
 * Throws TAE1004 for an invalid name.
 */
export function defineResource<const N extends string, T>(
  name: N,
  options: { readonly doc: string; readonly create: (world: World) => T },
): ResourceDefinition<N, T> {
  assertValidName("Resource", name);
  return { kind: "resource", name, doc: options.doc, create: options.create };
}

/** Value type of a Resource definition: `ResourceData<typeof Board>`. */
export type ResourceData<D> = D extends ResourceDefinition<string, infer T> ? T : never;
