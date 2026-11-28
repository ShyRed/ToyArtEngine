/**
 * The `field.*` builders (CORE-02, M04 §4.2): one builder per field kind plus `assetId` and
 * `stableId`, each returning a plain, JSON-serializable descriptor with its default filled in.
 * Split out of `schema.ts`, which re-exports `field` and `FieldBuilders`.
 *
 * @module
 */

import { checkFieldDefinition } from "./field_definitions.ts";
import type {
  AssetTypeName,
  BooleanField,
  ColorField,
  ColorRef,
  EntityField,
  EnumField,
  FieldData,
  FieldDef,
  Fields,
  Hex,
  HexField,
  IntegerField,
  ListField,
  LiteralField,
  NumberField,
  ObjectField,
  OptionalField,
  Quat,
  QuatField,
  RangeField,
  RecordField,
  StringField,
  TickField,
  Unit,
  VariantField,
  Vec2,
  Vec2Field,
  Vec3,
  Vec3Field,
} from "./schema.ts";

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
      runtime?: boolean;
    },
  ): NumberField;
  /** Default 0. */
  integer(
    options?: { default?: number; min?: number; max?: number; doc?: string; runtime?: boolean },
  ): IntegerField;
  /** Default false. */
  boolean(options?: { default?: boolean; doc?: string; runtime?: boolean }): BooleanField;
  /** Default "". */
  string(
    options?: { default?: string; maxLength?: number; doc?: string; runtime?: boolean },
  ): StringField;
  /** Default: the first value. */
  enum<const V extends string>(
    values: readonly [V, ...V[]],
    options?: { default?: V; doc?: string; runtime?: boolean },
  ): EnumField<V>;
  /** A constant value. */
  literal<const V extends string | number>(
    value: V,
    options?: { doc?: string; runtime?: boolean },
  ): LiteralField<V>;
  /** Default "cream". */
  color(options?: { default?: ColorRef; doc?: string; runtime?: boolean }): ColorField;
  /** Default "#000000". */
  hex(options?: { default?: Hex; doc?: string; runtime?: boolean }): HexField;
  /** Default {0,0}. */
  vec2(options?: { default?: Vec2; unit?: Unit; doc?: string; runtime?: boolean }): Vec2Field;
  /** Default {0,0,0}. */
  vec3(options?: { default?: Vec3; unit?: Unit; doc?: string; runtime?: boolean }): Vec3Field;
  /** Default identity. */
  quat(options?: { default?: Quat; doc?: string; runtime?: boolean }): QuatField;
  /** Default [0, 0]. */
  range(
    options?: {
      default?: readonly [number, number];
      min?: number;
      max?: number;
      unit?: Unit;
      doc?: string;
      runtime?: boolean;
    },
  ): RangeField;
  /** Always defaults to null. */
  entity(options?: { doc?: string; runtime?: boolean }): EntityField;
  /** Always defaults to -1. Runtime (`runtime: true`) unless called with `{ runtime: false }`. */
  tick(options?: { doc?: string; runtime?: boolean }): TickField;
  /** Default []. */
  list<const I extends FieldDef>(
    item: I,
    options: {
      maxLength: number;
      default?: readonly FieldData<I>[];
      doc?: string;
      runtime?: boolean;
    },
  ): ListField<I>;
  /** A nested object. */
  object<const F extends Fields>(
    fields: F,
    options?: { doc?: string; runtime?: boolean },
  ): ObjectField<F>;
  /** Default {} (or every key in `keys` with the value default). */
  record<const V extends FieldDef, const K extends string = string>(
    value: V,
    options?: { keys?: readonly K[]; doc?: string; runtime?: boolean },
  ): RecordField<V, K>;
  /** A tagged union; `default` names the default case. */
  variant<const T extends string, const C extends Readonly<Record<string, Fields>>>(
    tag: T,
    cases: C,
    options: { default: keyof C & string; doc?: string; runtime?: boolean },
  ): VariantField<T, C>;
  /** Default: absent. `field.optional(field.entity())` is rejected (TAE1005): null already means "no reference". */
  optional<const F extends FieldDef>(inner: F): OptionalField<F>;
  /**
   * An Asset ID string (default "", maxLength 96). Validation: "" or a valid Asset ID of `type`.
   * `dependency: false` marks a link (checked, never preloaded; M04 §4.2).
   */
  assetId(
    type?: AssetTypeName,
    options?: { default?: string; doc?: string; runtime?: boolean; dependency?: boolean },
  ): StringField;
  /** A Stable ID string (default "", maxLength 512). Validation: "" or a valid Stable ID. */
  stableId(options?: { default?: string; doc?: string }): StringField;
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
  tick: (options = {}) =>
    checked("tick", { ...options, kind: "tick", runtime: options.runtime ?? true }),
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
  assetId: (type, options = {}) =>
    checked("assetId", {
      ...options,
      kind: "string",
      default: options.default ?? "",
      maxLength: 96,
      format: "assetId",
      ...(type === undefined ? {} : { assetType: type }),
    }),
  stableId: (options = {}) =>
    checked("stableId", {
      ...options,
      kind: "string",
      default: options.default ?? "",
      maxLength: 512,
      format: "stableId",
    }),
};
