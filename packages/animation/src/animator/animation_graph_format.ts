/**
 * The `animationGraph` format (v1, M04 §13.2).
 *
 * `fields` holds the body keys core Fields can express (`model`, `events`, `blink`); `params`
 * (param kinds are a union) and `layers` (weights, states and conditions are unions) are checked by
 * `validate` (`validate_graph_document.ts`). The JSON Schema that describes them for editors and the
 * committed `schemas/animation-graph.schema.json` is `animationGraphJsonSchema`, kept off this
 * format object so the schema builder stays out of browser bundles (tools/schemas.ts calls it, as
 * it calls world's `levelJsonSchema`).
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field } from "@toyart/core";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import { validateGraphStructure } from "./validate_graph_document.ts";

/** The `animationGraph` format (v1). */
export const animationGraphFormat: DocumentFormat<AnimationGraphDocument> = defineDocumentFormat<
  AnimationGraphDocument
>({
  type: "animationGraph",
  formatVersion: 1,
  doc:
    "An Animation Graph: params, layers of states with blend spaces and transitions, clip events and procedural blink.",
  assetType: "animationGraph",
  fileSuffix: ".animgraph.json",
  fields: {
    doc: field.optional(
      field.string({ maxLength: 1000, doc: "One or two sentences about the graph." }),
    ),
    model: field.assetId("mesh", {
      doc: "The mesh Asset whose clips, bones and morphs the graph uses (a dependency).",
    }),
    events: field.optional(
      field.list(
        field.object({
          clip: field.string({ maxLength: 48 }),
          timeS: field.number({ min: 0, unit: "s" }),
          name: field.string({
            maxLength: 32,
            doc: 'camelCase: "footstep"; optionally namespaced: "face.happy" (M21 §15.4).',
          }),
        }),
        { maxLength: 256, doc: "Clip-time events (animationEvent)." },
      ),
    ),
    blink: field.optional(
      field.object({
        morph: field.string({ maxLength: 64, doc: 'The morph target ("eyes-closed").' }),
        intervalS: field.range({
          default: [2, 6],
          min: 0,
          unit: "s",
          doc: "Seconds between blinks.",
        }),
        closedS: field.number({
          default: 0.12,
          min: 0,
          unit: "s",
          doc: "Seconds the eyes stay closed.",
        }),
      }, { doc: "Procedural blink on a morph target." }),
    ),
  },
  migrations: [],
  validate(body, _ctx, problems) {
    validateGraphStructure(body as unknown as Record<string, unknown>, problems);
  },
});
