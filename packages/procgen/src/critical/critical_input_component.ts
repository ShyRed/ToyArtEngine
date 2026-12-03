/**
 * Component `criticalInput` (M12 contract §12.3): marks a runtime Entity whose `recipe` runs with a
 * Chunk's Critical Data as `input.critical`, and a runtime Kit Grid built from a layout output.
 * Runtime only: never authored in a Level and never saved (the engine rebuilds these Entities per
 * Critical Data revision, ADR 0085). Version 2 (M13 §8.3) adds `detail`: `"low"` runs only the
 * Recipe's `terrainDressing` steps from a Chunk Summary (low-detail ring), and `lod` (Chunk LOD,
 * §10.2): the engine sets 1 for render-ring Chunks at distance ≥ 2 from the ring centre, which run
 * their Recipe with mesh lod 1 and half the decor density.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Which Chunk's Critical Data, at which revision, feeds the Entity's Recipe or Kit Grid. */
export const CriticalInputComponent = defineComponent("criticalInput", {
  doc: "Runtime only: the Chunk and Critical Data revision this Entity's recipe or Kit Grid uses.",
  version: 2,
  migrations: [{
    from: 1,
    doc: 'Adds detail (default "full": the whole Recipe, as in version 1).',
    migrate: (data) => data,
  }],
  authored: false,
  persist: false,
  fields: {
    chunkX: field.integer({ default: 0, doc: "Chunk Key x of the Critical Data." }),
    chunkZ: field.integer({ default: 0, doc: "Chunk Key z of the Critical Data." }),
    revision: field.integer({
      default: 0,
      min: 0,
      doc: "Critical Data revision it was built from; a change regenerates the content.",
    }),
    lod: field.integer({
      default: 0,
      min: 0,
      max: 2,
      doc:
        "Chunk LOD (M13 §10.2): the Recipe's mesh level of detail; 1 or more also halves its decor density. Low detail always uses 2.",
    }),
    detail: field.enum(["full", "low"], {
      default: "full",
      doc:
        '"full": the whole Recipe from full Critical Data; "low": only terrainDressing steps from a Chunk Summary (M13 §8.3).',
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    criticalInput: ComponentData<typeof CriticalInputComponent>;
  }
}
