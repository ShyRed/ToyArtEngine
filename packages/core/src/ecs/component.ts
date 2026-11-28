/**
 * Component definitions (CORE-01, CORE-02).
 *
 * @module
 */

import { checkFields } from "./field_definitions.ts";
import { assertValidName } from "./names.ts";
import type { Fields, FieldsData } from "./schema.ts";

/** A Component definition: a pure value. It is registered per Game through a Plugin. */
export interface ComponentDefinition<N extends string = string, F extends Fields = Fields> {
  readonly kind: "component";
  /** camelCase, unique per Game, never "id". The key on Entity objects and in Level JSON. */
  readonly name: N;
  /** One sentence: what the Component means. Shown in the editor, the catalog and errors. */
  readonly doc: string;
  readonly fields: F;
  /** True for visual-only Components (ComponentOptions.visual). */
  readonly visual: boolean;
}

/** Options of {@link defineComponent}. */
export interface ComponentOptions<F extends Fields> {
  /** One sentence: what the Component means. */
  readonly doc: string;
  readonly fields: F;
  /**
   * Visual-only: the Component holds presentation state (feel, cutouts, particles, zones, readability).
   * It is excluded from the default hashWorld set and gameplay Tick Systems never read it. Default false.
   */
  readonly visual?: boolean;
}

/**
 * Define a Component. `fields: {}` defines a tag Component (data type `{}`).
 * Throws TAE1004 for an invalid name and TAE1005 for an invalid field definition.
 *
 * @example
 * ```ts
 * export const Mover = defineComponent("mover", {
 *   doc: "Moves the Entity along the ground with the move Axis.",
 *   fields: { speed: field.number({ default: 3, min: 0, unit: "m/s" }) },
 * });
 * ```
 */
export function defineComponent<const N extends string, const F extends Fields>(
  name: N,
  options: ComponentOptions<F>,
): ComponentDefinition<N, F> {
  assertValidName("Component", name);
  checkFields(options.fields, name);
  return {
    kind: "component",
    name,
    doc: options.doc,
    fields: options.fields,
    visual: options.visual ?? false,
  };
}

/** Data type of a Component definition: `ComponentData<typeof Mover>`. */
export type ComponentData<D extends ComponentDefinition> = FieldsData<D["fields"]>;
