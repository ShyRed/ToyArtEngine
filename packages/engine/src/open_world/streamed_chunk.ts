/**
 * Component `streamedChunk` (M13 §8.2, WLD-11): marks a runtime Entity the Open World built for one
 * Chunk (its Recipe Entity, proxies, Kit Grids, `place` Prefabs, colliders), so lifecycle units can
 * find, rebuild and despawn a Chunk's Entities. Runtime only: never authored, never saved.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** The Chunk a runtime Open World Entity belongs to, and the detail it was built at. */
export const StreamedChunk = defineComponent("streamedChunk", {
  doc: "Runtime only: the Open World Chunk this Entity was built for and its detail.",
  version: 1,
  authored: false,
  persist: false,
  fields: {
    x: field.integer({ default: 0, doc: "Chunk Key x." }),
    z: field.integer({ default: 0, doc: "Chunk Key z." }),
    detail: field.enum(["low", "render", "simulate"], {
      default: "render",
      doc:
        '"low": summary terrain; "render": full content; "simulate": full content with colliders.',
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    streamedChunk: ComponentData<typeof StreamedChunk>;
  }
}
