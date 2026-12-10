/**
 * The inspector's search (EDT-30, M22 §9): filters fields by label and path, case-insensitively.
 * An object field stays when it or one of its fields matches (keeping only the matching fields);
 * a section without a match hides.
 *
 * @module
 */

import type { NamedWidget } from "./inspector_model.ts";

/** The widgets of a section that match `query` (all of them for an empty query). */
export function filterWidgets(
  widgets: readonly NamedWidget[],
  query: string,
): readonly NamedWidget[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return widgets;
  const out: NamedWidget[] = [];
  for (const named of widgets) {
    const own = named.name.toLowerCase().includes(needle) ||
      named.widget.path.toLowerCase().includes(needle);
    if (own) {
      out.push(named);
      continue;
    }
    if (named.widget.kind === "object") {
      const fields = filterWidgets(named.widget.fields, query);
      if (fields.length > 0) out.push({ ...named, widget: { ...named.widget, fields } });
    }
  }
  return out;
}
