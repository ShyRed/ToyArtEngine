/**
 * `persistence` (WLD-15, M04 §0): per-Entity serialization flags.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** "persistence": whether an Entity is saved, replicated (M09) and spawned at runtime. */
export const Persistence = defineComponent("persistence", {
  doc:
    "Serialization flags of an Entity: saved in Saves, replicated (M09), or editor-only (kept in the document, not spawned at runtime).",
  fields: {
    save: field.boolean({ default: true, doc: "false = skipped by the save purpose." }),
    replicate: field.boolean({
      default: true,
      doc: "Reserved for networking (M09); carried, not read.",
    }),
    editorOnly: field.boolean({
      default: false,
      doc: "true = stays in the document but is not spawned at runtime.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    persistence: ComponentData<typeof Persistence>;
  }
}
