/**
 * JSON Schema of a Level's `settings.openWorld` (Level format v5, M13 §4): the shape only;
 * `readOpenWorldSetting` also checks the ring order, bounds order, the home Chunk and the Recipe
 * (TAE7503).
 *
 * @module
 */

import { MAX_STREAMING_RING_RADIUS } from "../level/open_world_setting.ts";

/** One ring radius in Chunks. */
const RADIUS = { type: "integer", minimum: 0, maximum: MAX_STREAMING_RING_RADIUS };

/** `settings.openWorld`: `{ rings?, bounds?, seaLevel? }` or null. */
export const OPEN_WORLD_SETTING_SCHEMA: Record<string, unknown> = {
  oneOf: [
    { type: "null" },
    {
      type: "object",
      additionalProperties: false,
      properties: {
        rings: {
          type: "object",
          additionalProperties: false,
          properties: { simulate: RADIUS, render: RADIUS, lowDetail: RADIUS },
        },
        bounds: {
          oneOf: [
            { type: "null" },
            {
              type: "object",
              additionalProperties: false,
              required: ["minX", "minZ", "maxX", "maxZ"],
              properties: {
                minX: { type: "integer" },
                minZ: { type: "integer" },
                maxX: { type: "integer" },
                maxZ: { type: "integer" },
              },
            },
          ],
        },
        seaLevel: { type: ["number", "null"] },
      },
    },
  ],
};
