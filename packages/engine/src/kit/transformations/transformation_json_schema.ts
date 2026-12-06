/**
 * The JSON Schema of a `worldTransformation` document (`schemas/world-transformation.schema.json`
 * and every Project's `content/schemas/`), returned by `worldTransformationFormat.jsonSchema`. The
 * order of `atS` and unique stage ids are checked by `transformationProblems`.
 *
 * @module
 */

/** The schema's title (a schema annotation for editors, not UI text). */
const SCHEMA_TITLE = "ToyArtEngine World Transformation";

/** A JSON Schema object. */
type Schema = Record<string, unknown>;

const NAME: Schema = { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" };
const FLAG_NAME: Schema = {
  type: "string",
  maxLength: 64,
  pattern: "^[a-z][A-Za-z0-9]*(\\.[a-z][A-Za-z0-9]*)*$",
};

const STAGE: Schema = {
  type: "object",
  properties: {
    id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,39}$" },
    atS: { type: "number", minimum: 0, maximum: 3600, description: "Seconds from the start." },
    style: {
      type: "object",
      description: "A Style spec ({ blend, overrides }) plus durationS, through style.transition.",
      properties: { durationS: { type: "number", minimum: 0 } },
    },
    music: {
      type: "object",
      properties: {
        intensity: { type: "number", minimum: 0, maximum: 1 },
        section: NAME,
        layers: {
          type: "object",
          propertyNames: NAME,
          additionalProperties: { type: ["boolean", "null"] },
        },
      },
      additionalProperties: false,
    },
    sfx: {
      type: "string",
      pattern: "^(audio|sfx|feel)\\.[A-Za-z0-9][A-Za-z0-9-]*$",
      description: "A Sound Reference, played 2D.",
    },
    particles: {
      type: "array",
      maxItems: 8,
      items: {
        type: "object",
        properties: {
          preset: NAME,
          position: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
          count: { type: "integer", minimum: 1, maximum: 1024 },
        },
        required: ["preset", "position"],
        additionalProperties: false,
      },
    },
    signals: {
      type: "object",
      propertyNames: FLAG_NAME,
      additionalProperties: { type: "boolean" },
    },
    patches: {
      type: "array",
      maxItems: 32,
      items: {
        type: "object",
        properties: {
          entity: { type: "string", description: "Stable ID of a non-networked Level Entity." },
          component: NAME,
          data: { type: "object" },
          remove: { const: true },
        },
        required: ["entity", "component"],
        oneOf: [{ required: ["data"] }, { required: ["remove"] }],
        additionalProperties: false,
      },
    },
  },
  required: ["id", "atS"],
  additionalProperties: false,
};

/** The whole `worldTransformation` document schema. */
export function transformationJsonSchema(): Schema {
  return {
    $id: "world-transformation.schema.json",
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: SCHEMA_TITLE,
    description:
      "A World Transformation Event (transformation.*): timed stages of style, music, SFX, particles, Signals and patches.",
    type: "object",
    properties: {
      $schema: { type: "string", description: "Path of this schema (ignored when loading)." },
      type: { const: "worldTransformation" },
      formatVersion: { const: 1 },
      id: { type: "string", pattern: "^transformation\\.[a-z0-9]+(-[a-z0-9]+)*$" },
      formerIds: { type: "array", items: { type: "string" } },
      flag: { ...FLAG_NAME, description: "The world Flag that records the transformation." },
      stages: { type: "array", minItems: 1, maxItems: 16, items: STAGE },
    },
    required: ["type", "formatVersion", "id", "flag", "stages"],
    additionalProperties: false,
  };
}
