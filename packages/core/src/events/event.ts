/**
 * Event definitions (CORE-07): events carry plain data described by a payload schema.
 *
 * @module
 */

import type { Fields, FieldsData } from "../ecs/schema.ts";
import { assertValidName } from "../ecs/names.ts";

/** An event type: name, doc and payload schema. Registered through a Plugin's `events`. */
export interface EventDefinition<N extends string = string, F extends Fields = Fields> {
  readonly kind: "event";
  readonly name: N;
  readonly doc: string;
  /** Payload schema: events stay plain data that can be logged, recorded and (M09) replicated. */
  readonly fields: F;
}

/**
 * Define an event type. Register it through a Plugin's `events`. Throws TAE1004 when the name is not
 * camelCase; the `field.*` builders already reject invalid field options (TAE1005).
 */
export function defineEvent<const N extends string, const F extends Fields>(
  name: N,
  options: { readonly doc: string; readonly fields: F },
): EventDefinition<N, F> {
  assertValidName("Event", name);
  return { kind: "event", name, doc: options.doc, fields: options.fields };
}

/** Payload type: `EventData<typeof PropBumped>`. */
export type EventData<D extends EventDefinition> = FieldsData<D["fields"]>;
