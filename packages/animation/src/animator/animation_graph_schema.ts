/**
 * JSON Schema of an Animation Graph document (M04 §9.1, §13.2): the envelope, the `fields` keys
 * (from core `fieldsJsonSchema`) and hand-written rules for `params` and `layers`, the unions core
 * `Fields` cannot express. Mirrors `validate_graph_document.ts`; editors and the committed-document
 * test (ajv) read it.
 *
 * @module
 */

import { type Fields, fieldsJsonSchema } from "@toyart/core";
import type { DocumentSchemaContext } from "@toyart/assets";
import { animationGraphFormat } from "./animation_graph_format.ts";
import { CONDITION_OPS, MAX_LAYERS } from "./compiled_graph.ts";

type Schema = Record<string, unknown>;

const NAME = { type: "string", pattern: "^[a-zA-Z][a-zA-Z0-9_-]{0,31}$" };
const STATE_NAME = { type: "string", minLength: 1, maxLength: 32 };
const CLIP = { type: "string", minLength: 1, maxLength: 48 };
const NATIVE_SPEED = {
  type: "number",
  exclusiveMinimum: 0,
  description:
    "Movement speed at which this clip's feet do not slide; rate = clamp(speed / nativeSpeed, 0.5, 1.6).",
};

const PARAM: Schema = {
  oneOf: [
    {
      type: "object",
      description: "A number param.",
      properties: {
        kind: { const: "number" },
        default: { type: "number" },
        source: { type: "string", description: 'A Component value: "characterState.velocity".' },
        measure: {
          enum: ["value", "length", "lengthXZ", "x", "y", "z"],
          description:
            "How a vector source becomes a number: its value, length, length in XZ, or one axis.",
        },
      },
      additionalProperties: false,
    },
    {
      type: "object",
      description: "A boolean param (0/1).",
      properties: {
        kind: { const: "boolean" },
        default: { type: "boolean" },
        source: { type: "string" },
        equals: { type: "string", description: "Enum member the source is compared with." },
      },
      required: ["kind"],
      additionalProperties: false,
    },
    {
      type: "object",
      description: "A trigger: 1 until a transition consumes it.",
      properties: { kind: { const: "trigger" } },
      required: ["kind"],
      additionalProperties: false,
    },
  ],
};

const COMMON_STATE = {
  loop: { type: "boolean", description: "Default true." },
  speed: { type: "number", minimum: 0, maximum: 10, description: "Default 1." },
};

const STATE: Schema = {
  oneOf: [
    {
      type: "object",
      properties: { clip: CLIP, ...COMMON_STATE },
      required: ["clip"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        blend1d: {
          type: "object",
          properties: {
            param: NAME,
            points: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                properties: { at: { type: "number" }, clip: CLIP, nativeSpeed: NATIVE_SPEED },
                required: ["clip", "at"],
                additionalProperties: false,
              },
            },
          },
          required: ["param", "points"],
          additionalProperties: false,
        },
        ...COMMON_STATE,
      },
      required: ["blend1d"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        blend2d: {
          type: "object",
          properties: {
            points: {
              type: "array",
              minItems: 2,
              items: {
                type: "object",
                properties: {
                  at: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
                  clip: CLIP,
                  nativeSpeed: NATIVE_SPEED,
                },
                required: ["clip", "at"],
                additionalProperties: false,
              },
            },
            x: NAME,
            y: NAME,
          },
          required: ["x", "y", "points"],
          additionalProperties: false,
        },
        ...COMMON_STATE,
      },
      required: ["blend2d"],
      additionalProperties: false,
    },
  ],
};

const TRANSITION: Schema = {
  type: "object",
  properties: {
    atEnd: { type: "boolean" },
    fadeS: { type: "number", minimum: 0, maximum: 10, description: "Default 0.15." },
    from: { type: "string", minLength: 1, maxLength: 32, description: 'State name or "*".' },
    to: STATE_NAME,
    when: {
      type: "array",
      items: {
        type: "array",
        prefixItems: [NAME, { enum: [...CONDITION_OPS] }, { type: ["number", "boolean"] }],
        minItems: 3,
        maxItems: 3,
      },
    },
  },
  required: ["from", "to"],
  additionalProperties: false,
};

const LAYER: Schema = {
  type: "object",
  properties: {
    blend: { enum: ["override", "additive"] },
    entry: STATE_NAME,
    mask: { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
    name: { type: "string", minLength: 1, maxLength: 32 },
    states: {
      type: "object",
      minProperties: 1,
      propertyNames: { maxLength: 32 },
      additionalProperties: STATE,
    },
    transitions: { type: "array", items: TRANSITION },
    weight: {
      oneOf: [{ type: "number", minimum: 0, maximum: 1 }, NAME],
      description: "Constant 0..1 or a number param name; default 1.",
    },
  },
  required: ["name", "entry", "states"],
  additionalProperties: false,
};

/** The whole `animationGraph` document schema (`fields`: the format's `fields`). */
export function animationGraphBodySchema(fields: Fields, _ctx: DocumentSchemaContext): Schema {
  const body = fieldsJsonSchema(fields, { authored: false });
  const bodyRequired = Array.isArray(body.required) ? body.required as string[] : [];
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "animation-graph.schema.json",
    title: "ToyArtEngine Animation Graph",
    description:
      "An Animation Graph (anim.*): params, layers of states with blend spaces and transitions, clip events and procedural blink.",
    type: "object",
    properties: {
      $schema: { type: "string", description: "Path of this schema (ignored when loading)." },
      type: { const: "animationGraph" },
      formatVersion: { const: 1 },
      id: { type: "string", pattern: "^anim\\.[a-z0-9]+(-[a-z0-9]+)*$" },
      formerIds: { type: "array", items: { type: "string" } },
      ...(body.properties as Schema),
      params: {
        type: "object",
        propertyNames: NAME,
        additionalProperties: PARAM,
        description:
          "Graph params: numbers, booleans and triggers, optionally sourced from a Component value.",
      },
      layers: { type: "array", minItems: 1, maxItems: MAX_LAYERS, items: LAYER },
    },
    required: [
      ...new Set(["type", "formatVersion", "id", "model", "params", "layers", ...bodyRequired]),
    ],
    additionalProperties: false,
  };
}

/**
 * The JSON Schema of an `animationGraph` document (`schemas/animation-graph.schema.json`). Tool
 * side: not attached to `animationGraphFormat`, so browser bundles leave the builder out.
 */
export function animationGraphJsonSchema(ctx: DocumentSchemaContext): Schema {
  return animationGraphBodySchema(animationGraphFormat.fields, ctx);
}
