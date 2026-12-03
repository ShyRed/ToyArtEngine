/**
 * JSON Schemas of the world documents and of single Components (DEV-15, M04 §9.1): what
 * `tools/schemas.ts` writes under `schemas/` and into every project's `content/schemas/`.
 *
 * Component keys of entries reference `<componentSchemaBase><name>.schema.json` (instance patches
 * reference its `#/$defs/patch`, which allows `null` on optional fields, §4.2). With the base
 * `"#/$defs/"` every Component schema is inlined under `$defs` instead, so the file stays valid
 * outside the repo (project schemas). Every schema marks `componentVersions` required (R5) and
 * constrains entry ids (`ENTRY_ID_PATTERN` for Levels and Prefabs).
 *
 * @module
 */

import {
  ENTRY_ID_PATTERN,
  fieldsJsonSchema,
  PERSPECTIVES,
  type RegisteredComponent,
  type RegistryView,
} from "@toyart/core";
import { LEVEL_CAMERA_RIGS } from "../level/level_document.ts";
import {
  LEVEL_RECIPE_NAME_PATTERN,
  LEVEL_RECIPE_OVERRIDE_KEY_PATTERN,
  MAX_LEVEL_RECIPE_OVERRIDES,
  MAX_LEVEL_RECIPE_STRING_LENGTH,
} from "../level/level_recipe_setting.ts";
import { OPEN_WORLD_SETTING_SCHEMA } from "./open_world_schema.ts";

/** The JSON Schema dialect every generated schema declares. */
const DIALECT = "https://json-schema.org/draft/2020-12/schema";

/** Base that inlines Component schemas into the document schema's `$defs`. */
const INLINE_BASE = "#/$defs/";

/** A World Position or extent `{ x, y, z }` (Level `settings.bounds`). */
const VEC3_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["x", "y", "z"],
  properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } },
};

/** Level `settings.recipe` (v4, M12 §5.1): a Level Recipe or null (TAE7312). */
const LEVEL_RECIPE_SCHEMA = {
  oneOf: [
    { type: "null" },
    {
      type: "object",
      additionalProperties: false,
      required: ["name", "seed", "overrides"],
      properties: {
        name: { type: "string", pattern: LEVEL_RECIPE_NAME_PATTERN.source, maxLength: 128 },
        seed: { type: "integer", minimum: 0, maximum: 4294967295 },
        overrides: {
          type: "object",
          maxProperties: MAX_LEVEL_RECIPE_OVERRIDES,
          propertyNames: { pattern: LEVEL_RECIPE_OVERRIDE_KEY_PATTERN.source },
          additionalProperties: {
            oneOf: [
              { type: "number" },
              { type: "boolean" },
              { type: "string", maxLength: MAX_LEVEL_RECIPE_STRING_LENGTH },
            ],
          },
        },
      },
    },
  ],
};

/** A child path or Stable ID ("lid", "gear/arm", "crate-1/lid"). */
const PATH_PATTERN = "^[a-z0-9][a-z0-9-]{0,39}(/[a-z0-9][a-z0-9-]{0,39})*$";

/** schemas/components/<name>.schema.json content: authored form of one Component (runtime fields excluded). */
export function componentJsonSchema(component: RegisteredComponent): Record<string, unknown> {
  return {
    $id: `components/${component.name}.schema.json`,
    $schema: DIALECT,
    ...fieldsJsonSchema(component.fields, { doc: component.doc, authored: true }),
    $defs: {
      patch: fieldsJsonSchema(component.fields, {
        doc:
          `Patch of "${component.name}" in a Prefab instance or variant: null clears an optional field.`,
        authored: true,
        patch: true,
      }),
    },
  };
}

/** The authored Components of a registry, sorted by name. */
function authoredComponents(registry: RegistryView): RegisteredComponent[] {
  return registry.components()
    .filter((component) => component.authored && component.name !== "uid")
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** References to one Component's full and patch schemas, plus inlined definitions when asked. */
class ComponentRefs {
  readonly defs: Record<string, unknown> = {};

  constructor(readonly base: string) {}

  full(component: RegisteredComponent): Record<string, unknown> {
    if (this.base !== INLINE_BASE) return { $ref: `${this.base}${component.name}.schema.json` };
    this.defs[`component.${component.name}`] = fieldsJsonSchema(component.fields, {
      doc: component.doc,
      authored: true,
    });
    return { $ref: `${INLINE_BASE}component.${component.name}` };
  }

  patch(component: RegisteredComponent): Record<string, unknown> {
    if (this.base !== INLINE_BASE) {
      return { $ref: `${this.base}${component.name}.schema.json#/$defs/patch` };
    }
    this.defs[`patch.${component.name}`] = fieldsJsonSchema(component.fields, {
      doc: component.doc,
      authored: true,
      patch: true,
    });
    return { $ref: `${INLINE_BASE}patch.${component.name}` };
  }
}

/** Entry schemas shared by Levels and Prefabs. */
function entryDefs(
  components: readonly RegisteredComponent[],
  refs: ComponentRefs,
  idPattern: string,
): Record<string, unknown> {
  const full: Record<string, unknown> = {};
  const patch: Record<string, unknown> = {};
  for (const component of components) {
    full[component.name] = refs.full(component);
    patch[component.name] = { anyOf: [refs.patch(component), { type: "null" }] };
  }
  const id = { type: "string", pattern: idPattern };
  const prefabId = { type: "string", pattern: "^prefab\\.[a-z0-9][a-z0-9-]*$", maxLength: 96 };
  return {
    plainEntry: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id, ...full },
    },
    instanceEntry: {
      type: "object",
      additionalProperties: false,
      required: ["id", "$prefab"],
      properties: {
        id,
        $prefab: prefabId,
        $overrides: {
          type: "object",
          propertyNames: { pattern: PATH_PATTERN },
          additionalProperties: { $ref: "#/$defs/patchMap" },
        },
        ...patch,
      },
    },
    patchMap: { type: "object", additionalProperties: false, properties: patch },
    entry: {
      if: { type: "object", required: ["$prefab"] },
      then: { $ref: "#/$defs/instanceEntry" },
      else: { $ref: "#/$defs/plainEntry" },
    },
  };
}

/** The envelope and the keys every entry document shares. */
function envelope(
  type: string,
  formatVersion: number,
  idPrefix: string | null,
): Record<string, unknown> {
  const assetId = idPrefix === null
    ? null
    : { type: "string", pattern: `^${idPrefix}\\.[a-z0-9][a-z0-9-]*$`, maxLength: 96 };
  return {
    $schema: { type: "string" },
    type: { const: type },
    formatVersion: { const: formatVersion },
    ...(assetId === null ? {} : { id: assetId, formerIds: { type: "array", items: assetId } }),
    componentVersions: {
      type: "object",
      additionalProperties: { type: "integer", minimum: 1 },
    },
  };
}

/** Sorted, unique entry ids. */
const RETIRED_IDS = { type: "array", items: { type: "string", pattern: ENTRY_ID_PATTERN.source } };

/** Level document schema: envelope + LevelSettings + entity entries whose Component keys $ref the component schemas (null allowed for instance removals), "id"/"$prefab"/"$overrides" rules ("$children" and other "$" keys rejected), additionalProperties false. */
export function levelJsonSchema(
  registry: RegistryView,
  componentSchemaBase: string,
): Record<string, unknown> {
  const refs = new ComponentRefs(componentSchemaBase);
  const defs = entryDefs(authoredComponents(registry), refs, ENTRY_ID_PATTERN.source);
  return {
    $id: "level.schema.json",
    $schema: DIALECT,
    description:
      "A Level document (level v5): settings, Chunk Key, Level Script and entity entries.",
    type: "object",
    additionalProperties: false,
    required: ["type", "formatVersion", "id", "name", "componentVersions", "entities"],
    properties: {
      ...envelope("level", 5, "level"),
      name: { type: "string", pattern: "^[a-z][a-zA-Z0-9]*$", maxLength: 64 },
      doc: { type: "string", maxLength: 1000 },
      settings: {
        type: "object",
        additionalProperties: false,
        properties: {
          perspective: { enum: [...PERSPECTIVES] },
          style: { type: ["string", "object"] },
          styleTransition: {
            type: "object",
            additionalProperties: false,
            properties: { durationS: { type: "number", minimum: 0 }, ease: { type: "string" } },
          },
          recipe: LEVEL_RECIPE_SCHEMA,
          openWorld: OPEN_WORLD_SETTING_SCHEMA,
          bounds: {
            type: "object",
            additionalProperties: false,
            required: ["min", "max"],
            properties: { min: VEC3_SCHEMA, max: VEC3_SCHEMA },
          },
          killPlaneY: { type: "number" },
          cameraRig: { enum: [...LEVEL_CAMERA_RIGS] },
          music: { type: ["string", "null"], maxLength: 96 },
          spawnPoint: { type: "string", minLength: 1, maxLength: 64 },
        },
      },
      chunk: {
        type: "object",
        additionalProperties: false,
        required: ["x", "z"],
        properties: { x: { type: "integer" }, z: { type: "integer" } },
      },
      script: { type: "string", pattern: "^[a-z][a-zA-Z0-9]*$", maxLength: 64 },
      retiredIds: RETIRED_IDS,
      entities: { type: "array", items: { $ref: "#/$defs/entry" } },
    },
    $defs: { ...defs, ...refs.defs },
  };
}

/** Prefab document schema (prefab v1): like the Level schema, plus `base`, `renamed` and `$add`. */
export function prefabJsonSchema(
  registry: RegistryView,
  componentSchemaBase: string,
): Record<string, unknown> {
  const refs = new ComponentRefs(componentSchemaBase);
  const defs = entryDefs(authoredComponents(registry), refs, ENTRY_ID_PATTERN.source) as Record<
    string,
    Record<string, unknown>
  >;
  const addProperty = { $add: { const: true } };
  const plain = defs.plainEntry as { properties: Record<string, unknown> };
  const instance = defs.instanceEntry as { properties: Record<string, unknown> };
  const patchProperties = (defs.patchMap as { properties: Record<string, unknown> }).properties;
  return {
    $id: "prefab.schema.json",
    $schema: DIALECT,
    description:
      "A Prefab document (prefab v1): a root with children, optionally a Prefab Variant of a base.",
    type: "object",
    additionalProperties: false,
    required: ["type", "formatVersion", "id", "componentVersions", "entities"],
    properties: {
      ...envelope("prefab", 1, "prefab"),
      doc: { type: "string", maxLength: 1000 },
      base: { type: "string", pattern: "^prefab\\.[a-z0-9][a-z0-9-]*$", maxLength: 96 },
      renamed: {
        type: "object",
        propertyNames: { pattern: PATH_PATTERN },
        additionalProperties: { type: "string", pattern: PATH_PATTERN },
      },
      retiredIds: RETIRED_IDS,
      entities: { type: "array", minItems: 1 },
    },
    if: { required: ["base"] },
    then: { properties: { entities: { items: { $ref: "#/$defs/variantEntry" } } } },
    else: { properties: { entities: { items: { $ref: "#/$defs/entry" } } } },
    $defs: {
      ...defs,
      variantEntry: {
        if: { type: "object", required: ["$prefab"] },
        then: { $ref: "#/$defs/variantInstanceEntry" },
        else: {
          if: { type: "object", required: ["$add"] },
          then: { $ref: "#/$defs/addEntry" },
          else: { $ref: "#/$defs/patchEntry" },
        },
      },
      variantInstanceEntry: {
        ...instance,
        properties: { ...instance.properties, ...addProperty },
      },
      addEntry: {
        ...plain,
        required: ["id", "$add"],
        properties: { ...plain.properties, ...addProperty },
      },
      patchEntry: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: { type: "string", pattern: ENTRY_ID_PATTERN.source },
          ...patchProperties,
        },
      },
      ...refs.defs,
    },
  };
}

/** A copy of a schema in which every number schema also accepts the dump's non-finite strings. */
function allowNonFinite(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(allowNonFinite);
  if (schema === null || typeof schema !== "object") return schema;
  const record = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(record)) out[key] = allowNonFinite(record[key]);
  if (record.type === "number" || record.type === "integer") {
    return { anyOf: [out, { enum: ["NaN", "Infinity", "-Infinity"] }] };
  }
  return out;
}

/** Full (dump) form: every Component incl. authored: false, runtime fields included. */
export function worldDumpJsonSchema(
  registry: RegistryView,
  _componentSchemaBase: string,
): Record<string, unknown> {
  const components: Record<string, unknown> = {};
  for (const component of registry.components()) {
    if (component.name === "uid") continue;
    components[component.name] = allowNonFinite(
      fieldsJsonSchema(component.fields, { doc: component.doc, authored: false }),
    );
  }
  const paths = { type: "array", items: { type: "string", maxLength: 1024 } };
  return {
    $id: "world-dump.schema.json",
    $schema: DIALECT,
    description: "A World dump (worldDump v1): every Entity in dump (or save) form.",
    type: "object",
    additionalProperties: false,
    required: [
      "type",
      "formatVersion",
      "tick",
      "seed",
      "level",
      "purpose",
      "componentVersions",
      "droppedRefs",
      "nonFinite",
      "negativeZero",
      "entities",
    ],
    properties: {
      ...envelope("worldDump", 1, null),
      tick: { type: "integer", minimum: 0 },
      seed: { type: "number" },
      level: {
        type: "object",
        additionalProperties: false,
        required: ["name", "id"],
        properties: { name: { type: ["string", "null"] }, id: { type: ["string", "null"] } },
      },
      purpose: { enum: ["dump", "save"] },
      droppedRefs: paths,
      nonFinite: paths,
      negativeZero: paths,
      entities: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id"],
          properties: {
            id: {
              type: "string",
              pattern: "^([a-z0-9][a-z0-9-]{0,39}(/[a-z0-9][a-z0-9-]{0,39})*|~[1-9][0-9]*)$",
            },
            ...components,
          },
        },
      },
    },
  };
}
