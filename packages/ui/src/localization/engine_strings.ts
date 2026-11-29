/**
 * The engine String Tables (`engine.*` keys plus the endonym language names, M05 contract §10.3,
 * I15): code-imported JSON like the shipped Style Presets (ADR 0039), so every Game has English and
 * German engine texts without loading an Asset. A Game table may override any key.
 *
 * @module
 */

import de from "../../strings/de.strings.json" with { type: "json" };
import en from "../../strings/en.strings.json" with { type: "json" };
import type { StringTableDocument } from "./string_table_format.ts";

/** The engine tables, English first (the last fallback of every lookup). */
export const ENGINE_STRING_TABLES: readonly StringTableDocument[] = Object.freeze([
  en as StringTableDocument,
  de as StringTableDocument,
]);

/** The engine table of the last fallback (English). */
export const ENGINE_FALLBACK_LOCALE = "en";
