/**
 * `prefabInstance` (WLD-03, M04 §7.2): provenance of an Entity spawned from a Prefab, so Levels save
 * back as instance + diff. Runtime-derived: written as the `$prefab` key, never as a Component key.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** "prefabInstance": which Prefab (and which child path of it) an Entity was spawned from. */
export const PrefabInstance = defineComponent("prefabInstance", {
  doc:
    'Provenance of an Entity spawned from a Prefab: the Prefab\'s Asset ID and the child path ("" for the instance root).',
  authored: false,
  fields: {
    prefab: field.assetId("prefab", { doc: "The Prefab the Entity was spawned from." }),
    path: field.string({
      maxLength: 512,
      doc: 'Child path inside the Prefab ("" = instance root, "lid", "gear/arm").',
    }),
    unresolved: field.boolean({
      doc: "True for the placeholder Entity of a missing or failed Prefab (saved back unchanged).",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    prefabInstance: ComponentData<typeof PrefabInstance>;
  }
}
