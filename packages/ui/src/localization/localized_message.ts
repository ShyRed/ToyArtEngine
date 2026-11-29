/**
 * `ui.message` (M05 contract §5.2): a Bound over a revision number that increments when any
 * argument selector's value or `localization.version` changes, and a watcher that writes the
 * formatted message into a Text node (or an element's single Text child) in the write pass, at
 * most once per flush (I1). The argument selectors are compared one by one into a preallocated
 * array, so an unchanged message allocates nothing per Frame.
 *
 * @module
 */

import type { Bound } from "../bindings/bound.ts";
import type { TextTarget } from "../dom/writers.ts";
import type { UiText } from "../dom/ui_dom.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import type { Localization, MessageArgSelectors } from "./localization.ts";

/** Binds `target` to the String Table message `key` with per-argument selectors. */
export function bindMessage(
  deps: UiPartDeps,
  localization: Localization,
  target: TextTarget,
  key: string,
  args: MessageArgSelectors | undefined,
): Bound<number> {
  const write = textWriter(target, deps.document);
  const names = Object.keys(args ?? {});
  const selectors = names.map((name) => args![name]);
  const last: (string | number | Date | undefined)[] = names.map(() => undefined);
  const values: Record<string, string | number | Date> = {};
  let revision = 0;
  let lastVersion = -1;
  const bound = deps.ui.bind(() => {
    let changed = localization.version !== lastVersion;
    for (let i = 0; i < selectors.length; i++) {
      const value = selectors[i](deps.world);
      if (!Object.is(value, last[i])) {
        last[i] = value;
        changed = true;
      }
    }
    if (changed) {
      lastVersion = localization.version;
      revision += 1;
    }
    return revision;
  });
  bound.watch(() => {
    for (let i = 0; i < names.length; i++) values[names[i]] = last[i]!;
    write(localization.t(key, values));
  }, { immediate: true });
  return bound;
}

/** Writes text into a Text node, or into an element's single Text child (created on first write). */
function textWriter(target: TextTarget, document: UiPartDeps["document"]): (text: string) => void {
  if (!("tagName" in target)) return (text) => (target.data = text);
  let node: UiText | null = null;
  return (text) => {
    if (node !== null) {
      if (node.data !== text) node.data = text;
      return;
    }
    if (document === null) {
      target.textContent = text;
      return;
    }
    node = document.createTextNode(text);
    target.replaceChildren(node);
  };
}
