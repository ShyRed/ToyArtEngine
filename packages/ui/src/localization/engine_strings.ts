/**
 * The engine String Tables (`engine.*` keys plus the endonym language names, M05 contract §10.3,
 * I15): code-imported JSON like the shipped Style Presets (ADR 0039), so every Game has English and
 * German engine texts without loading an Asset. A Game table may override any key.
 *
 * Since M22 (§2.3) only the English table is eager: it is the last fallback of every lookup. The
 * German table is a {@link LazyStringTable}: its locale is listed from the start, and the table
 * loads through `import()` once a lookup chain needs it (counted by the Work Queue `ui-modules`).
 *
 * @module
 */

import en from "../../strings/en.strings.json" with { type: "json" };
import type { StringTableDocument } from "./string_table_format.ts";

/** An engine table that loads on demand: its locale and its loader. */
export interface LazyStringTable {
  readonly locale: string;
  load(): Promise<StringTableDocument>;
}

/** The eager engine tables: English (the last fallback of every lookup). */
export const ENGINE_STRING_TABLES: readonly StringTableDocument[] = /* @__PURE__ */ Object.freeze([
  en as StringTableDocument,
]);

/** The texts of the English engine table, by key (engine code reads its fallbacks here). */
export const ENGINE_ENGLISH_STRINGS: Readonly<Record<string, string>> = ENGINE_STRING_TABLES[0]
  .strings;

/** The engine tables loaded on demand (German). */
export const ENGINE_LAZY_STRING_TABLES: readonly LazyStringTable[] = /* @__PURE__ */ Object.freeze([
  {
    locale: "de",
    load: () => import("./engine_strings_de.ts").then((module) => module.ENGINE_STRINGS_DE),
  },
]);

/** The engine table of the last fallback (English). */
export const ENGINE_FALLBACK_LOCALE = "en";
