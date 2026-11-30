/**
 * The schema-driven inspector model (EDT-06, M08 §10.1): every `FieldDef` kind of M01 §3.2 maps
 * to a widget (no "unsupported" case). Runtime fields (`tick` and `runtime: true`) are omitted;
 * `hex` edits as a colour without palette slots. A registered field editor replaces a widget by
 * Component field path ("myComponent.curve") or by kind ("kind:color", "kind:assetId").
 *
 * @module
 */

import {
  assertNever,
  type FieldDef,
  type Fields,
  type RegisteredComponent,
  type Unit,
} from "@toyart/core";
import type { AssetType } from "@toyart/assets";
import type { FieldEditorRegistry } from "../extensions/define_extension.ts";
import { joinFieldPath } from "../commands/field_path.ts";

/** One inspector widget; `path` is the field path inside the Component's data. */
export type FieldWidget =
  | {
    readonly kind: "number";
    readonly path: string;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly unit?: Unit;
  }
  | {
    readonly kind: "integer";
    readonly path: string;
    readonly min?: number;
    readonly max?: number;
  }
  | {
    readonly kind: "range";
    readonly path: string;
    readonly min?: number;
    readonly max?: number;
    readonly unit?: Unit;
  }
  | { readonly kind: "boolean"; readonly path: string }
  | { readonly kind: "text"; readonly path: string; readonly maxLength?: number }
  | { readonly kind: "assetId"; readonly path: string; readonly assetType?: AssetType }
  | { readonly kind: "stableId"; readonly path: string }
  | { readonly kind: "enum"; readonly path: string; readonly values: readonly string[] }
  | { readonly kind: "literal"; readonly path: string; readonly value: unknown }
  | { readonly kind: "color"; readonly path: string; readonly paletteSlots: boolean }
  | { readonly kind: "vec2" | "vec3"; readonly path: string; readonly unit?: Unit }
  | { readonly kind: "quat"; readonly path: string }
  | { readonly kind: "entity"; readonly path: string }
  | {
    readonly kind: "list";
    readonly path: string;
    readonly item: FieldWidget;
    readonly maxLength?: number;
  }
  | { readonly kind: "object"; readonly path: string; readonly fields: readonly NamedWidget[] }
  | {
    readonly kind: "record";
    readonly path: string;
    readonly value: FieldWidget;
    readonly keys?: readonly string[];
  }
  | {
    readonly kind: "variant";
    readonly path: string;
    readonly tag: string;
    readonly cases: Readonly<Record<string, readonly NamedWidget[]>>;
  }
  | { readonly kind: "optional"; readonly path: string; readonly field: FieldWidget }
  | { readonly kind: "custom"; readonly path: string; readonly editor: string };

/** A widget with its field name and doc line. */
export interface NamedWidget {
  readonly name: string;
  readonly doc?: string;
  readonly widget: FieldWidget;
}

/**
 * Path placeholder for list items and record values: an item's widget path is
 * `<list path>[]`, its fields `<list path>[].<field>`; the view substitutes the index or key.
 */
export const ITEM_PATH = "[]";

/** The widgets of a Component's authored fields (runtime fields omitted), custom editors applied. */
export function inspectorModel(
  component: RegisteredComponent,
  editors?: FieldEditorRegistry,
): readonly NamedWidget[] {
  return namedWidgets(component.name, component.fields, "", editors ?? new Map());
}

/** True for fields the inspector never shows. */
function isRuntime(def: FieldDef): boolean {
  return def.kind === "tick" || def.runtime === true;
}

function namedWidgets(
  component: string,
  fields: Fields,
  path: string,
  editors: FieldEditorRegistry,
): NamedWidget[] {
  const out: NamedWidget[] = [];
  for (const [name, def] of Object.entries(fields)) {
    if (isRuntime(def)) continue;
    const widget = widgetFor(component, def, joinFieldPath(path, name), editors);
    out.push(def.doc === undefined ? { name, widget } : { name, doc: def.doc, widget });
  }
  return out;
}

/** The custom editor that applies to this field, if any. */
function customEditor(
  component: string,
  def: FieldDef,
  path: string,
  editors: FieldEditorRegistry,
): string | null {
  const byPath = editors.get(`${component}.${path}`);
  if (byPath !== undefined) return byPath.name;
  if (def.kind === "string" && def.format !== undefined) {
    const byFormat = editors.get(`kind:${def.format}`);
    if (byFormat !== undefined) return byFormat.name;
  }
  return editors.get(`kind:${def.kind}`)?.name ?? null;
}

/** The widget of one field. */
function widgetFor(
  component: string,
  def: FieldDef,
  path: string,
  editors: FieldEditorRegistry,
): FieldWidget {
  const custom = customEditor(component, def, path, editors);
  if (custom !== null) return { kind: "custom", path, editor: custom };
  switch (def.kind) {
    case "number":
      return withDefined({
        kind: "number",
        path,
        min: def.min,
        max: def.max,
        step: def.step,
        unit: def.unit,
      });
    case "integer":
      return withDefined({ kind: "integer", path, min: def.min, max: def.max });
    case "range":
      return withDefined({ kind: "range", path, min: def.min, max: def.max, unit: def.unit });
    case "boolean":
      return { kind: "boolean", path };
    case "string":
      if (def.format === "assetId") {
        return withDefined({
          kind: "assetId",
          path,
          assetType: def.assetType === undefined || def.assetType === ""
            ? undefined
            : def.assetType as AssetType,
        });
      }
      if (def.format === "stableId") return { kind: "stableId", path };
      return withDefined({ kind: "text", path, maxLength: def.maxLength });
    case "enum":
      return { kind: "enum", path, values: [...def.values] };
    case "literal":
      return { kind: "literal", path, value: def.value };
    case "color":
      return { kind: "color", path, paletteSlots: true };
    case "hex":
      return { kind: "color", path, paletteSlots: false };
    case "vec2":
    case "vec3":
      return withDefined({ kind: def.kind, path, unit: def.unit });
    case "quat":
      return { kind: "quat", path };
    case "entity":
      return { kind: "entity", path };
    case "tick":
      // Runtime: filtered before; kept as a literal so the switch stays exhaustive.
      return { kind: "literal", path, value: -1 };
    case "list":
      return {
        kind: "list",
        path,
        item: widgetFor(component, def.item, `${path}${ITEM_PATH}`, editors),
        maxLength: def.maxLength,
      };
    case "object":
      return { kind: "object", path, fields: namedWidgets(component, def.fields, path, editors) };
    case "record":
      return withDefined({
        kind: "record",
        path,
        value: widgetFor(component, def.value, `${path}${ITEM_PATH}`, editors),
        keys: def.keys === undefined ? undefined : [...def.keys],
      });
    case "variant": {
      const cases: Record<string, readonly NamedWidget[]> = {};
      for (const [name, fields] of Object.entries(def.cases)) {
        cases[name] = namedWidgets(component, fields, path, editors);
      }
      return { kind: "variant", path, tag: def.tag, cases };
    }
    case "optional":
      return { kind: "optional", path, field: widgetFor(component, def.field, path, editors) };
    default:
      return assertNever(def);
  }
}

/** Drops keys whose value is undefined (exactOptionalPropertyTypes-friendly widgets). */
function withDefined<T extends Record<string, unknown>>(widget: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(widget)) if (value !== undefined) out[key] = value;
  return out as T;
}

/** The Components the inspector shows for an Entity: authored ones it has, in registry order. */
export function inspectedComponents(
  components: readonly RegisteredComponent[],
  entity: Readonly<Record<string, unknown>>,
): readonly RegisteredComponent[] {
  return components.filter((component) =>
    component.authored && component.name !== "uid" && Object.hasOwn(entity, component.name)
  );
}

/** The Add Component menu: authored Components not on the Entity, Behaviors first (§10.1). */
export function addableComponents(
  components: readonly RegisteredComponent[],
  entity: Readonly<Record<string, unknown>>,
  search = "",
): {
  readonly behaviors: readonly RegisteredComponent[];
  readonly components: readonly RegisteredComponent[];
} {
  const query = search.trim().toLowerCase();
  const candidates = components.filter((component) =>
    component.authored && component.name !== "uid" && !Object.hasOwn(entity, component.name) &&
    (query === "" || component.name.toLowerCase().includes(query))
  );
  return {
    behaviors: candidates.filter((component) => component.behavior),
    components: candidates.filter((component) => !component.behavior),
  };
}

/** True when `component` may be removed from an Entity (every authored Component but `uid`). */
export function canRemoveComponent(component: RegisteredComponent): boolean {
  return component.name !== "uid";
}
