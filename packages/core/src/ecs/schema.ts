/**
 * Schemas (CORE-02): field definitions, the data types they describe, and the `field.*` builders.
 *
 * @module
 */

import type { EntityId } from "./entity.ts";
import { checkFieldDefinition } from "./field_definitions.ts";

/** Plain vectors. World Positions use Vec3 with float64 components. */
export interface Vec2 {
  x: number;
  y: number;
}
/** Plain 3D vector; World Positions are float64 Vec3s. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
/** Unit quaternion. Never tweened component-wise. */
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}
/** sRGB hex color "#RRGGBB". */
export type Hex = `#${string}`;
/** A Style Preset palette slot id ("felt-grass") or a Hex. Render resolves it against the active Style Preset. */
export type ColorRef = string;

/** Units shown by the editor inspector and in validation messages. */
export type Unit =
  | "m"
  | "m/s"
  | "m/s2"
  | "deg"
  | "deg/s"
  | "rad"
  | "1/s"
  | "s"
  | "kg"
  | "px"
  | "ratio"
  | "N"
  | "N*s"
  | "kg/m3";

interface FieldBase {
  /** One line shown in the inspector, the catalog and validation errors. */
  readonly doc?: string;
}
/** A finite float64. */
export interface NumberField extends FieldBase {
  readonly kind: "number";
  readonly default: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: Unit;
}
/** Safe integer. */
export interface IntegerField extends FieldBase {
  readonly kind: "integer";
  readonly default: number;
  readonly min?: number;
  readonly max?: number;
}
/** true / false. */
export interface BooleanField extends FieldBase {
  readonly kind: "boolean";
  readonly default: boolean;
}
/** Text, optionally length-limited. */
export interface StringField extends FieldBase {
  readonly kind: "string";
  readonly default: string;
  readonly maxLength?: number;
}
/** One of a fixed set of strings. */
export interface EnumField<V extends string = string> extends FieldBase {
  readonly kind: "enum";
  readonly values: readonly V[];
  readonly default: V;
}
/** Exactly one constant value (variant tags, versions). */
export interface LiteralField<V extends string | number = string | number> extends FieldBase {
  readonly kind: "literal";
  readonly value: V;
}
/** ColorRef: palette slot id or Hex. */
export interface ColorField extends FieldBase {
  readonly kind: "color";
  readonly default: ColorRef;
}
/** Hex only (Style Preset colors). */
export interface HexField extends FieldBase {
  readonly kind: "hex";
  readonly default: Hex;
}
/** A {@link Vec2}. */
export interface Vec2Field extends FieldBase {
  readonly kind: "vec2";
  readonly default: Vec2;
  readonly unit?: Unit;
}
/** A {@link Vec3}. */
export interface Vec3Field extends FieldBase {
  readonly kind: "vec3";
  readonly default: Vec3;
  readonly unit?: Unit;
}
/** A unit {@link Quat}. */
export interface QuatField extends FieldBase {
  readonly kind: "quat";
  readonly default: Quat;
}
/** [min, max] pair with min <= max. */
export interface RangeField extends FieldBase {
  readonly kind: "range";
  readonly default: readonly [number, number];
  readonly min?: number;
  readonly max?: number;
  readonly unit?: Unit;
}
/** Reference to another Entity: `EntityId | null`, default null. Remapped on Level load (M04) and to net ids (M09). */
export interface EntityField extends FieldBase {
  readonly kind: "entity";
}
/** Absolute Tick number for timers and cooldowns; -1 = not set. Survives serialization. */
export interface TickField extends FieldBase {
  readonly kind: "tick";
}
/** An array of one item kind with a hard length limit. */
export interface ListField<I extends FieldDef = FieldDef> extends FieldBase {
  readonly kind: "list";
  readonly item: I;
  readonly maxLength: number;
  readonly default: readonly unknown[];
}
/** A nested object with its own fields. */
export interface ObjectField<F extends Fields = Fields> extends FieldBase {
  readonly kind: "object";
  readonly fields: F;
}
/** String-keyed map. With `keys`, exactly those keys exist. */
export interface RecordField<V extends FieldDef = FieldDef, K extends string = string>
  extends FieldBase {
  readonly kind: "record";
  readonly value: V;
  readonly keys?: readonly K[];
}
/** Tagged union: `{ [tag]: caseName, ...case fields }`. */
export interface VariantField<
  T extends string = string,
  C extends Readonly<Record<string, Fields>> = Readonly<Record<string, Fields>>,
> extends FieldBase {
  readonly kind: "variant";
  readonly tag: T;
  readonly cases: C;
  readonly default: keyof C & string;
}
/** May be absent (`?:` in the data type, omitted in JSON). */
export interface OptionalField<F extends FieldDef = FieldDef> extends FieldBase {
  readonly kind: "optional";
  readonly field: F;
}

/** Every field kind. Closed on purpose: consumers switch on `kind` and end with assertNever. */
export type FieldDef =
  | NumberField
  | IntegerField
  | BooleanField
  | StringField
  | EnumField
  | LiteralField
  | ColorField
  | HexField
  | Vec2Field
  | Vec3Field
  | QuatField
  | RangeField
  | EntityField
  | TickField
  | ListField
  | ObjectField
  | RecordField
  | VariantField
  | OptionalField;

/** A schema: field name -> field definition. */
export type Fields = { readonly [name: string]: FieldDef };

/** TS type of one field's value. (Checked with `deno check` on Deno 2.9.5 against the §14.2 type tests.) */
export type FieldData<F extends FieldDef> = F extends NumberField | IntegerField | TickField
  ? number
  : F extends BooleanField ? boolean
  : F extends EnumField<infer V> ? V
  : F extends LiteralField<infer V> ? V
  : F extends HexField ? Hex
  : F extends StringField | ColorField ? string
  : F extends Vec2Field ? Vec2
  : F extends Vec3Field ? Vec3
  : F extends QuatField ? Quat
  : F extends RangeField ? [number, number]
  : F extends EntityField ? EntityId | null
  : F extends ListField<infer I> ? (FieldDef extends I ? unknown : FieldData<I>)[]
  : F extends ObjectField<infer S> ? FieldsData<S>
  : F extends RecordField<infer V, infer K> ? Record<K, FieldDef extends V ? unknown : FieldData<V>>
  : F extends VariantField<infer T, infer C>
    ? { [N in keyof C & string]: { [P in T]: N } & FieldsData<C[N]> }[keyof C & string]
  : F extends OptionalField<infer I> ? (FieldDef extends I ? unknown : FieldData<I>) | undefined
  : never;

// `& {}` makes editors print the flattened object type instead of the intersection.
// deno-lint-ignore ban-types
type Simplify<T> = { [K in keyof T]: T[K] } & {};
type OptionalKeys<F extends Fields> = {
  [K in keyof F]: F[K] extends OptionalField ? K : never;
}[keyof F];

/**
 * The data type a schema describes: mutable fields, optional fields become `?:`. The
 * `string extends keyof F` guard returns `{ [name: string]: unknown }` for the wide `Fields` type,
 * which prevents TS2589. A schema that should keep its literal type is never annotated `: Fields`;
 * use `satisfies Fields` instead.
 */
export type FieldsData<F extends Fields> = string extends keyof F ? { [name: string]: unknown }
  : Simplify<
    & { -readonly [K in Exclude<keyof F, OptionalKeys<F>>]: FieldData<F[K]> }
    & {
      -readonly [K in OptionalKeys<F>]?: F[K] extends OptionalField<infer I> ? FieldData<I> : never;
    }
  >;

/** The `field` builder object's type: one builder per field kind. */
export interface FieldBuilders {
  /** Default 0. */
  number(
    options?: {
      default?: number;
      min?: number;
      max?: number;
      step?: number;
      unit?: Unit;
      doc?: string;
    },
  ): NumberField;
  /** Default 0. */
  integer(options?: { default?: number; min?: number; max?: number; doc?: string }): IntegerField;
  /** Default false. */
  boolean(options?: { default?: boolean; doc?: string }): BooleanField;
  /** Default "". */
  string(options?: { default?: string; maxLength?: number; doc?: string }): StringField;
  /** Default: the first value. */
  enum<const V extends string>(
    values: readonly [V, ...V[]],
    options?: { default?: V; doc?: string },
  ): EnumField<V>;
  /** A constant value. */
  literal<const V extends string | number>(value: V, options?: { doc?: string }): LiteralField<V>;
  /** Default "cream". */
  color(options?: { default?: ColorRef; doc?: string }): ColorField;
  /** Default "#000000". */
  hex(options?: { default?: Hex; doc?: string }): HexField;
  /** Default {0,0}. */
  vec2(options?: { default?: Vec2; unit?: Unit; doc?: string }): Vec2Field;
  /** Default {0,0,0}. */
  vec3(options?: { default?: Vec3; unit?: Unit; doc?: string }): Vec3Field;
  /** Default identity. */
  quat(options?: { default?: Quat; doc?: string }): QuatField;
  /** Default [0, 0]. */
  range(
    options?: {
      default?: readonly [number, number];
      min?: number;
      max?: number;
      unit?: Unit;
      doc?: string;
    },
  ): RangeField;
  /** Always defaults to null. */
  entity(options?: { doc?: string }): EntityField;
  /** Always defaults to -1. */
  tick(options?: { doc?: string }): TickField;
  /** Default []. */
  list<const I extends FieldDef>(
    item: I,
    options: { maxLength: number; default?: readonly FieldData<I>[]; doc?: string },
  ): ListField<I>;
  /** A nested object. */
  object<const F extends Fields>(fields: F, options?: { doc?: string }): ObjectField<F>;
  /** Default {} (or every key in `keys` with the value default). */
  record<const V extends FieldDef, const K extends string = string>(
    value: V,
    options?: { keys?: readonly K[]; doc?: string },
  ): RecordField<V, K>;
  /** A tagged union; `default` names the default case. */
  variant<const T extends string, const C extends Readonly<Record<string, Fields>>>(
    tag: T,
    cases: C,
    options: { default: keyof C & string; doc?: string },
  ): VariantField<T, C>;
  /** Default: absent. */
  optional<const F extends FieldDef>(inner: F): OptionalField<F>;
}

/** Validate a freshly built descriptor (TAE1005) and return it. */
function checked<D extends FieldDef>(builder: string, def: D): D {
  checkFieldDefinition(def, `field.${builder}()`);
  return def;
}

/**
 * Field builders. Each returns a plain, JSON-serializable descriptor with its default filled in.
 *
 * Builders validate their own options eagerly and throw TAE1005 (a default outside min/max, an
 * empty enum, a negative maxLength, ...). A builder does not know the key it will be stored under,
 * so its error names the builder (`field.number()`); `defineComponent` checks whole schemas
 * again with full paths (`mover.speed`).
 */
export const field: FieldBuilders = {
  number: (options = {}) =>
    checked("number", { ...options, kind: "number", default: options.default ?? 0 }),
  integer: (options = {}) =>
    checked("integer", { ...options, kind: "integer", default: options.default ?? 0 }),
  boolean: (options = {}) =>
    checked("boolean", { ...options, kind: "boolean", default: options.default ?? false }),
  string: (options = {}) =>
    checked("string", { ...options, kind: "string", default: options.default ?? "" }),
  enum: (values, options = {}) =>
    checked("enum", {
      ...options,
      kind: "enum",
      values: Array.isArray(values) ? [...values] : values,
      default: options.default ?? values[0],
    }),
  literal: (value, options = {}) => checked("literal", { ...options, kind: "literal", value }),
  color: (options = {}) =>
    checked("color", { ...options, kind: "color", default: options.default ?? "cream" }),
  hex: (options = {}) =>
    checked("hex", { ...options, kind: "hex", default: options.default ?? "#000000" }),
  vec2: (options = {}) =>
    checked("vec2", {
      ...options,
      kind: "vec2",
      default: { ...(options.default ?? { x: 0, y: 0 }) },
    }),
  vec3: (options = {}) =>
    checked("vec3", {
      ...options,
      kind: "vec3",
      default: { ...(options.default ?? { x: 0, y: 0, z: 0 }) },
    }),
  quat: (options = {}) =>
    checked("quat", {
      ...options,
      kind: "quat",
      default: { ...(options.default ?? { x: 0, y: 0, z: 0, w: 1 }) },
    }),
  range: (options = {}) =>
    checked("range", {
      ...options,
      kind: "range",
      default: [...(options.default ?? [0, 0])] as [number, number],
    }),
  entity: (options = {}) => checked("entity", { ...options, kind: "entity" }),
  tick: (options = {}) => checked("tick", { ...options, kind: "tick" }),
  list: (item, options) =>
    checked("list", {
      ...options,
      kind: "list",
      item,
      default: structuredClone([...(options.default ?? [])]),
    }),
  object: (fields, options = {}) => checked("object", { ...options, kind: "object", fields }),
  record: (value, options = {}) =>
    checked("record", {
      ...options,
      kind: "record",
      value,
      ...(options.keys === undefined ? {} : { keys: [...options.keys] }),
    }),
  variant: (tag, cases, options) => checked("variant", { ...options, kind: "variant", tag, cases }),
  optional: (inner) => checked("optional", { kind: "optional", field: inner }),
};

/** Exhaustiveness helper for `switch (field.kind)` and other closed unions. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}
