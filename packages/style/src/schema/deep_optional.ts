/**
 * A schema whose every field is optional at every depth (internal): the field-schema form of
 * `DeepPartial`, used by the Lighting Mood sections (M21 contract §4.1). Objects recurse; every
 * other field (lists, enums, colors, unions) is kept whole, as `DeepPartial` keeps arrays.
 *
 * @module
 */

import {
  field,
  type FieldDef,
  type Fields,
  type ObjectField,
  type OptionalField,
} from "@toyart/core";

/** One field made optional, with its object fields made optional in turn. */
export type DeepOptionalField<F extends FieldDef> = OptionalField<
  DeepOptionalInner<F extends OptionalField<infer I> ? I : F>
>;

/** An object field with deep-optional fields; any other field as it is. */
type DeepOptionalInner<F extends FieldDef> = F extends ObjectField<infer S>
  ? ObjectField<DeepOptionalFields<S>>
  : F;

/** Every field of `S` deep-optional. */
export type DeepOptionalFields<S extends Fields> = {
  readonly [K in keyof S]: DeepOptionalField<S[K]>;
};

/** `fields` with every field optional at every depth (docs kept). */
export function deepOptionalFields<S extends Fields>(fields: S): DeepOptionalFields<S> {
  const result: Record<string, FieldDef> = {};
  for (const [name, def] of Object.entries(fields)) {
    result[name] = field.optional(deepOptionalInner(def.kind === "optional" ? def.field : def));
  }
  return result as DeepOptionalFields<S>;
}

function deepOptionalInner(def: FieldDef): FieldDef {
  if (def.kind !== "object") return def;
  return field.object(deepOptionalFields(def.fields), { doc: def.doc ?? "" });
}
