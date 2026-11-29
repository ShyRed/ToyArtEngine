/**
 * Checking String Tables against each other (M05 contract §10.4): keys missing in a locale,
 * plural arguments lacking a category the locale needs, and messages whose arguments differ from
 * the default locale's (TAE9504 in `assets:check`).
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import { compileMessage } from "./message_format.ts";
import { type MessagePart, parseMessage } from "./message_parser.ts";
import type { StringTableDocument } from "./string_table_format.ts";

/** What compareStringTables found. */
export interface StringTableReport {
  /** Keys present in the default locale but missing in another locale (warnings). */
  readonly missing: readonly { readonly locale: string; readonly key: string }[];
  /**
   * `plural` / `selectordinal` arguments lacking a category the table's locale needs (from
   * `new Intl.PluralRules(locale, { type }).resolvedOptions().pluralCategories`; `=N` cases do not
   * count) (warnings): a Polish table without `few` and `many` is caught here.
   */
  readonly incompletePlurals: readonly {
    readonly locale: string;
    readonly key: string;
    readonly argument: string;
    readonly missingCategories: readonly string[];
  }[];
  /** Keys whose argument names or kinds differ from the default locale (errors, TAE9504). */
  readonly mismatched: readonly {
    readonly locale: string;
    readonly key: string;
    readonly expected: string;
    readonly actual: string;
  }[];
}

/** Category order of the reports (CLDR order). */
const CATEGORY_ORDER = ["zero", "one", "two", "few", "many", "other"];

/**
 * Compares every table with the default locale's tables. Several tables of one locale merge (a
 * later table wins per key). Messages that do not parse are skipped here: table validation
 * reports them (TAE9501 inside TAE7201).
 */
export function compareStringTables(
  tables: readonly StringTableDocument[],
  defaultLocale: string,
): StringTableReport {
  const byLocale = new Map<string, Map<string, string>>();
  for (const table of tables) {
    let strings = byLocale.get(table.locale);
    if (strings === undefined) byLocale.set(table.locale, strings = new Map());
    for (const [key, message] of Object.entries(table.strings)) strings.set(key, message);
  }
  const defaults = byLocale.get(defaultLocale) ?? new Map<string, string>();
  const locales = [...byLocale.keys()].sort();
  const missing: { locale: string; key: string }[] = [];
  const incompletePlurals: StringTableReport["incompletePlurals"][number][] = [];
  const mismatched: StringTableReport["mismatched"][number][] = [];

  for (const locale of locales) {
    const strings = byLocale.get(locale)!;
    for (const key of [...strings.keys()].sort()) {
      const message = strings.get(key)!;
      for (const gap of pluralGaps(message, locale)) {
        incompletePlurals.push({ locale, key, ...gap });
      }
      if (locale === defaultLocale || !defaults.has(key)) continue;
      const expected = signature(defaults.get(key)!);
      const actual = signature(message);
      if (expected !== null && actual !== null && expected !== actual) {
        mismatched.push({ locale, key, expected, actual });
      }
    }
    if (locale === defaultLocale) continue;
    for (const key of [...defaults.keys()].sort()) {
      if (!strings.has(key)) missing.push({ locale, key });
    }
  }
  return { missing, incompletePlurals, mismatched };
}

/** "count:plural, max:string" (sorted by name), or null for a message that does not parse. */
function signature(message: string): string | null {
  const args = tryParse(() => compileMessage(message).args);
  if (args === null) return null;
  return Object.keys(args).sort().map((name) => `${name}:${args[name]}`).join(", ");
}

/** Every plural / selectordinal argument of `message` missing a category `locale` needs. */
function pluralGaps(
  message: string,
  locale: string,
): { argument: string; missingCategories: string[] }[] {
  const parts = tryParse(() => parseMessage(message));
  if (parts === null) return [];
  const gaps: { argument: string; missingCategories: string[] }[] = [];
  const visit = (list: readonly MessagePart[]) => {
    for (const part of list) {
      if (typeof part === "string" || part.kind === "pound" || part.kind === "argument") continue;
      if (part.kind !== "select") {
        const type = part.kind === "plural" ? "cardinal" : "ordinal";
        const needed = new Intl.PluralRules(locale, { type }).resolvedOptions().pluralCategories;
        const missingCategories = CATEGORY_ORDER.filter((category) =>
          (needed as readonly string[]).includes(category) && !Object.hasOwn(part.cases, category)
        );
        if (missingCategories.length > 0) gaps.push({ argument: part.name, missingCategories });
        for (const body of part.exact.values()) visit(body);
      }
      for (const body of Object.values(part.cases)) visit(body);
    }
  };
  visit(parts);
  return gaps;
}

function tryParse<T>(parse: () => T): T | null {
  try {
    return parse();
  } catch (error) {
    if (isToyArtError(error)) return null;
    throw error;
  }
}
