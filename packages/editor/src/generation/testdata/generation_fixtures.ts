/**
 * Fixtures of the Generation section tests: a critical catalog answer shaped like
 * `GET /api/critical-generators` (M12 §9.2) and a step Recipe with a critical and a cosmetic step.
 *
 * @module
 */

import type { RecipeDocument } from "@toyart/procgen";

/** A catalog answer: `terrain@1` with one param of every kind, and `layout@1`. */
export const CATALOG_FIXTURE = {
  generators: [
    {
      name: "layout",
      version: 1,
      doc: "Rooms and corridors on a grid.",
      dataTag: 201,
      output: "layout",
      params: [
        { name: "rooms", kind: "integer", doc: "Room count.", default: 6, min: 1, max: 24 },
      ],
    },
    {
      name: "terrain",
      version: 1,
      doc: "Heights and materials.",
      dataTag: 200,
      output: "terrain",
      params: [
        {
          name: "amplitude",
          kind: "number",
          doc: "Hill height.",
          default: 4,
          min: 0,
          max: 20,
          unit: "m",
        },
        { name: "octaves", kind: "integer", doc: "Noise octaves.", default: "3", min: 1, max: 6 },
        { name: "islands", kind: "boolean", doc: "Water around.", default: false },
        {
          name: "material",
          kind: "enum",
          doc: "Ground.",
          default: "felt",
          values: ["felt", "cork", "wood"],
        },
        { name: "label", kind: "string", doc: "A name.", default: "yard" },
        { name: "curve", kind: "json", doc: "Height curve.", default: "[0,1]" },
        { name: "baseHeight", kind: "number", doc: "Base height.", default: 0 },
      ],
    },
  ],
} as const;

/** A step Recipe: critical `ground` (terrain), cosmetic `grass` (decorScatter). */
export const YARD_RECIPE: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "yard.test",
  doc: "Test yard.",
  tags: [],
  generator: null,
  generatorVersion: null,
  extends: null,
  seed: null,
  params: {},
  steps: [
    {
      id: "ground",
      side: "critical",
      generator: "terrain",
      generatorVersion: 1,
      params: { octaves: 5 },
      input: { points: null, avoid: [] },
      place: [],
    },
    {
      id: "grass",
      side: "cosmetic",
      generator: "decorScatter",
      generatorVersion: 1,
      params: {},
      input: { points: null, avoid: [] },
      place: [],
    },
  ],
};
