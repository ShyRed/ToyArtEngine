/**
 * The engine String Tables of the opt-in entries (M16 contract §2.3, I15): the texts of the kit's
 * prompts and dialogue and of the default Screens and the settings Screen. They ship with those
 * entries instead of the eager engine tables of `@toyart/ui`, so a Game that never imports
 * `@toyart/engine/kit` or `@toyart/engine/screens` does not download them. They rank with the engine
 * tables: a Game table may override any key.
 *
 * Internal: imported only by `src/kit/` and `src/screens/` (never by eager code).
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { StringTableDocument, UiRuntime } from "@toyart/ui";
import de from "../strings/de.strings.json" with { type: "json" };
import en from "../strings/en.strings.json" with { type: "json" };

/** The opt-in engine tables, English first. */
export const OPT_IN_STRING_TABLES: readonly StringTableDocument[] = /* @__PURE__ */ Object.freeze([
  en as StringTableDocument,
  de as StringTableDocument,
]);

/** Adds the opt-in engine tables to `ui` (idempotent: the tables replace themselves by id). */
export function addOptInStrings(ui: Pick<UiRuntime, "localization">): void {
  for (const table of OPT_IN_STRING_TABLES) ui.localization.addEngineTable(table);
}

/** {@link addOptInStrings} for the `ui` Resource of `world`; does nothing without one. */
export function addOptInStringsTo(world: World): void {
  if (!world.registry.resources().some((resource) => resource.name === "ui")) return;
  addOptInStrings(world.resource("ui"));
}
