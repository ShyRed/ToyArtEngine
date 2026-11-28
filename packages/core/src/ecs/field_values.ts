/**
 * Schema-driven operations on Component and event data: create, merge, validate, compare, copy
 * (CORE-02, §3.2 of the M01 contract).
 *
 * Every operation switches on the closed {@link FieldDef} union, so a new field kind fails to compile
 * until each one handles it. The work lives in one file per operation: `create_field_values.ts`,
 * `merge_field_values.ts`, `validate_field_values.ts` and `equals_copy_field_values.ts`.
 *
 * @module
 */

import type { ValidationProblem } from "../errors/toyart_error.ts";
import { createObject } from "./create_field_values.ts";
import type { DeepPartial } from "./entity.ts";
import { copyObject, equalsObject } from "./equals_copy_field_values.ts";
import { mergeObject } from "./merge_field_values.ts";
import type { FieldDef, Fields, FieldsData } from "./schema.ts";
import { validateField, validateObject } from "./validate_field_values.ts";

/** Full data from a partial init: schema defaults fill everything missing. Allocates fresh objects (setup-time). */
export function createData<F extends Fields>(
  fields: F,
  init?: DeepPartial<FieldsData<F>>,
): FieldsData<F> {
  return createObject(fields, init, undefined) as FieldsData<F>;
}

/**
 * Deep-merge a partial patch into existing data in place (automation `set`, Level overrides).
 * Objects merge field-wise, lists and primitives are replaced, a variant tag change replaces the
 * value. With `{ nullClearsOptional: true }` (patch contexts, M04 §4.2) a `null` on an `optional`
 * field unsets it.
 */
export function mergeData<F extends Fields>(
  fields: F,
  target: FieldsData<F>,
  patch: DeepPartial<FieldsData<F>>,
  options?: { readonly nullClearsOptional?: boolean },
): void {
  mergeObject(fields, target as Record<string, unknown>, patch, undefined, options);
}

/** Every problem in `value`; `path` prefixes problem paths ("entities[3].mesh"). Never throws. */
export function validateData(fields: Fields, value: unknown, path?: string): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  validateObject(fields, value, path ?? "", problems, undefined);
  return problems;
}

/** Schema-driven deep equality. Allocation-free. */
export function equalsData<F extends Fields>(
  fields: F,
  a: FieldsData<F>,
  b: FieldsData<F>,
): boolean {
  return equalsObject(fields, a as Record<string, unknown>, b as Record<string, unknown>);
}

/** Schema-driven deep copy into an existing object of the same schema. Allocation-free except for list growth. */
export function copyData<F extends Fields>(
  fields: F,
  from: FieldsData<F>,
  into: FieldsData<F>,
): void {
  copyObject(fields, from as Record<string, unknown>, into as Record<string, unknown>, undefined);
}

// ---------------------------------------------------------------------------------------------
// Internal helpers shared with field_definitions.ts.

/** Validate one field value, appending problems. `path` names the value. */
export function validateFieldValue(
  def: FieldDef,
  value: unknown,
  path: string,
  problems: ValidationProblem[],
): void {
  validateField(def, value, path, problems);
}

/** Keys of a schema, cached per schema object so hot-path comparisons never allocate. */
