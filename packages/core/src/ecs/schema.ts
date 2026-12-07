/**
 * Schemas (CORE-02): field definitions and the data types they describe. The `field.*` builders
 * live in `field_builders.ts` and are re-exported here.
 *
 * @module
 */

import type { EntityId } from "./entity.ts";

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
  /**
   * Runtime state (a spring's velocity, a cached last position): omitted from authored documents and
   * from Level/Prefab JSON Schemas; Saves and dumps keep it. `field.tick()` sets it by default
   * (M04 §4.2). Hashing, equality, copy and merge ignore it. Its doc starts with "State:" or "Runtime:".
   */
  readonly runtime?: boolean;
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
  /**
   * "assetId": an Asset ID (optionally of `assetType`); "stableId": a Stable ID. Drives validation,
   * JSON Schema patterns and the dependency walk (M04 §4.2). Built by field.assetId / field.stableId.
   */
  readonly format?: "assetId" | "stableId";
  /** With format "assetId": the required asset type ("mesh", "texture", ...). Empty value "" = none. */
  readonly assetType?: string;
  /**
   * With format "assetId": default true = the referenced Asset is a dependency (preloaded with the
   * document, manifest `deps`). false = a link (manifest `links`): checked to exist by the importer,
   * listed by `usages`, never preloaded (`levelPortal.level`).
   */
  readonly dependency?: boolean;
}

/** Core's view of asset types (string names; @toyart/assets owns the list and the ID prefixes). */
export type AssetTypeName =
  | "mesh"
  | "texture"
  | "level"
  | "prefab"
  | "animationGraph"
  | "data"
  | "dataTable"
  | "recipe"
  | "audio"
  | "midi"
  | "dialogue"
  | "worldTransformation";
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
/**
 * Absolute Tick number for timers and cooldowns; -1 = not set. Survives serialization. Runtime by
 * default (authored data never holds absolute Ticks, M04 §4.2).
 */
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

export type { FieldBuilders } from "./field_builders.ts";
export { field } from "./field_builders.ts";

/** Exhaustiveness helper for `switch (field.kind)` and other closed unions. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}
