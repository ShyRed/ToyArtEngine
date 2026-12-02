/**
 * Component `criticalInput` (M12 contract §12.3): marks a runtime Entity whose `recipe` runs with a
 * Chunk's Critical Data as `input.critical`, and a runtime Kit Grid built from a layout output.
 * Runtime only: never authored in a Level and never saved (the engine rebuilds these Entities per
 * Critical Data revision, ADR 0085).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Which Chunk's Critical Data, at which revision, feeds the Entity's Recipe or Kit Grid. */
export const CriticalInputComponent = defineComponent("criticalInput", {
  doc: "Runtime only: the Chunk and Critical Data revision this Entity's recipe or Kit Grid uses.",
  version: 1,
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
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    criticalInput: ComponentData<typeof CriticalInputComponent>;
  }
}
