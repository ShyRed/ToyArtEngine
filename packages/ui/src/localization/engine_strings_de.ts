/**
 * The German engine String Table (M05 contract §10.3, I15), loaded on demand by
 * `ENGINE_LAZY_STRING_TABLES` (M22 §2.3) so a Game whose Player never picks German does not
 * download it.
 *
 * @module
 */

import de from "../../strings/de.strings.json" with { type: "json" };
import type { StringTableDocument } from "./string_table_format.ts";

/** The German engine table. */
export const ENGINE_STRINGS_DE: StringTableDocument = de as StringTableDocument;
