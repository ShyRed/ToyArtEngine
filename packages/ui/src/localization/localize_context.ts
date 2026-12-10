/**
 * The per-runtime {@link LocalizeContext} of the declarative scan (M05 contract §10.5): message
 * lookup, argument names, the text fallback of Glyph arguments (the control label on the Active
 * Device) and TAE9508 once per element and attribute text.
 *
 * @module
 */

import type { BindingTarget } from "@toyart/input";
import type { ToyArtError } from "@toyart/core";
import type { UiPartDeps } from "../ui_runtime.ts";
import { uiErrors } from "../ui_errors.ts";
import type { Localization } from "./localization.ts";
import type { LocalizeContext } from "./localize_tree.ts";
import type { StringTables } from "./string_tables.ts";

const NO_NAMES: readonly string[] = /* @__PURE__ */ Object.freeze([]);

/** Builds the scan context of one runtime. */
export function createLocalizeContext(
  deps: UiPartDeps,
  localization: Localization,
  tables: StringTables,
  warn: (error: ToyArtError) => void,
): LocalizeContext {
  const reportedArgs = new WeakMap<object, string>();
  return {
    document: deps.document,
    t: (key, args) => localization.t(key, args),
    argumentNames(key) {
      const found = tables.lookup(key);
      return found === null ? NO_NAMES : Object.keys(found.message.args);
    },
    glyphLabel(action) {
      const input = deps.input;
      const device = input.device === "none" ? input.defaultDevice : input.device;
      const control = input.bindings.glyphControl(action as BindingTarget, device);
      return control === null
        ? localization.t("engine.glyph.unbound")
        : deps.ui.glyphs.label(control);
    },
    invalidArguments(element, key, text) {
      if (reportedArgs.get(element) === text) return;
      reportedArgs.set(element, text);
      warn(uiErrors.invalidStaticArguments({ key }));
    },
    richText: new WeakMap(),
  };
}
