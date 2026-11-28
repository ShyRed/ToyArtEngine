/**
 * JSON Schemas of Data Document formats that ship no `jsonSchema` of their own (M04 §3.2, §9.1):
 * the default "envelope + fieldsJsonSchema(fields)" schema, plus the Asset Manifest rules core
 * `Fields` cannot express (Asset ID keys, the safe `file` pattern of §3.3 R6). Used by
 * `tools/schemas.ts`.
 *
 * @module
 */

import { ASSET_ID_PREFIX, type DocumentFormat, type DocumentSchemaContext } from "@toyart/assets";
import { fieldsJsonSchema } from "@toyart/core";

type JsonSchema = Record<string, unknown>;

/** The JSON Schema dialect every generated schema declares. */
export const SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";

/** Asset ID body after the prefix (the rule of `isAssetId`). */
const ASSET_NAME = "[a-z0-9]+(-[a-z0-9]+)*";
/** Every Asset ID, any type. */
const ANY_ASSET_ID = `^(${Object.values(ASSET_ID_PREFIX).join("|")})\\.${ASSET_NAME}$`;
/** Manifest `file` values (§3.3 R6): relative, no "..", lower-case safe characters. */
export const MANIFEST_FILE_PATTERN = "^(?!/)(?!.*\\.\\.)[a-z0-9._/-]+$";

/**
 * The default schema of a format: the envelope (`$schema`, `type`, `formatVersion`, and for Asset
 * formats `id` and `formerIds`), then the body keys of `format.fields` in their full form (every
 * non-optional field required), unknown keys rejected. A format with its own `jsonSchema` uses that.
 */
export function documentFormatSchema(
  format: DocumentFormat<unknown>,
  ctx: DocumentSchemaContext,
  schemaId: string,
): JsonSchema {
  if (format.jsonSchema !== undefined) return format.jsonSchema(ctx);
  const body = fieldsJsonSchema(format.fields, { authored: false });
  const bodyRequired = Array.isArray(body.required) ? body.required as string[] : [];
  const assetId = format.assetType === undefined ? null : {
    type: "string",
    pattern: `^${ASSET_ID_PREFIX[format.assetType]}\\.${ASSET_NAME}$`,
  };
  const schema: JsonSchema = {
    $id: schemaId,
    $schema: SCHEMA_DIALECT,
    description: format.doc,
    type: "object",
    properties: {
      $schema: { type: "string", description: "Path of this schema (ignored when loading)." },
      type: { const: format.type },
      formatVersion: { const: format.formatVersion },
      ...(assetId === null ? {} : {
        id: assetId,
        formerIds: { type: "array", items: assetId, description: "IDs before a rename." },
      }),
      ...(body.properties as JsonSchema),
    },
    required: [
      ...new Set(["type", "formatVersion", ...(assetId === null ? [] : ["id"]), ...bodyRequired]),
    ],
    additionalProperties: false,
  };
  return format.type === "assetManifest" ? withManifestRules(schema) : schema;
}

/** The manifest schema plus Asset ID keys and the safe `file` pattern (§3.3 R6, TAE7011). */
function withManifestRules(schema: JsonSchema): JsonSchema {
  const properties = schema.properties as Record<string, JsonSchema>;
  const assets = properties.assets;
  const entry = assets.additionalProperties as JsonSchema;
  const entryProperties = entry.properties as Record<string, JsonSchema>;
  return {
    ...schema,
    properties: {
      ...properties,
      assets: {
        ...assets,
        propertyNames: { pattern: ANY_ASSET_ID },
        additionalProperties: {
          ...entry,
          properties: {
            ...entryProperties,
            file: { ...entryProperties.file, pattern: MANIFEST_FILE_PATTERN },
          },
        },
      },
    },
  };
}
