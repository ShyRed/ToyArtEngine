/**
 * The JSON Schema of a `dialogue` document (`schemas/dialogue.schema.json` and every Project's
 * `content/schemas/`), returned by `dialogueFormat.jsonSchema`. It describes the shape; the
 * cross-references (`start`, `next`, unique ids) are checked by `dialogueProblems`.
 *
 * @module
 */

/** The schema's title (a schema annotation for editors, not UI text). */
const SCHEMA_TITLE = "ToyArtEngine dialogue";

/** A JSON Schema object. */
type Schema = Record<string, unknown>;

const ENTRY_ID: Schema = { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,39}$" };
const STRING_KEY: Schema = {
  type: "string",
  maxLength: 128,
  pattern: "^[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*$",
  description: "A String Table key.",
};
const FLAG_NAME: Schema = {
  type: "string",
  maxLength: 64,
  pattern: "^[a-z][A-Za-z0-9]*(\\.[a-z][A-Za-z0-9]*)*$",
};
const INT32: Schema = { type: "integer", minimum: -2147483648, maximum: 2147483647 };
const NEXT: Schema = {
  oneOf: [ENTRY_ID, { type: "null" }],
  description: "The next node's id, or null to end the dialogue.",
};

/** A condition or effect on a Flag with the given operators. */
function flagEntry(ops: readonly string[], max: number, description: string): Schema {
  return {
    type: "array",
    maxItems: max,
    description,
    items: {
      type: "object",
      properties: {
        flag: FLAG_NAME,
        scope: { enum: ["world", "player"], default: "world" },
        op: { enum: ops },
        value: INT32,
      },
      required: ["flag", "op", "value"],
      additionalProperties: false,
    },
  };
}

const CONDITIONS = flagEntry(["eq", "ne", "gte", "lte"], 8, "All must hold.");
const EFFECTS = flagEntry(["set", "add"], 8, "Applied in order (add saturates at int32).");

/** The whole `dialogue` document schema. */
export function dialogueJsonSchema(): Schema {
  return {
    $id: "dialogue.schema.json",
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: SCHEMA_TITLE,
    description:
      "A dialogue (dialogue.*): nodes with String Table keys, choices, conditions on Flags and effects on Flags.",
    type: "object",
    properties: {
      $schema: { type: "string", description: "Path of this schema (ignored when loading)." },
      type: { const: "dialogue" },
      formatVersion: { const: 1 },
      id: { type: "string", pattern: "^dialogue\\.[a-z0-9]+(-[a-z0-9]+)*$" },
      formerIds: { type: "array", items: { type: "string" } },
      start: { ...ENTRY_ID, description: "The id of the first node." },
      nodes: {
        type: "array",
        minItems: 1,
        maxItems: 64,
        items: {
          type: "object",
          properties: {
            id: ENTRY_ID,
            speakerKey: STRING_KEY,
            textKey: STRING_KEY,
            choices: {
              type: "array",
              minItems: 1,
              maxItems: 6,
              items: {
                type: "object",
                properties: {
                  id: ENTRY_ID,
                  textKey: STRING_KEY,
                  next: NEXT,
                  conditions: CONDITIONS,
                  effects: EFFECTS,
                },
                required: ["id", "textKey", "next"],
                additionalProperties: false,
              },
            },
            next: NEXT,
            conditions: { ...CONDITIONS, description: "A node whose conditions fail is skipped." },
          },
          required: ["id", "textKey"],
          oneOf: [{ required: ["choices"] }, { required: ["next"] }],
          additionalProperties: false,
        },
      },
    },
    required: ["type", "formatVersion", "id", "start", "nodes"],
    additionalProperties: false,
  };
}
