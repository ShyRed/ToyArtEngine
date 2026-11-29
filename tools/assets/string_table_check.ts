/**
 * The String Table check of `assets:import` / `assets:check` (M05 contract §10.4, UI-08): every
 * project's `stringTable` documents are compared with `compareStringTables` against the project's
 * default locale (`ui.defaultLocale`, default "en"). Mismatched arguments fail the import (one
 * TAE9504 listing every problem); keys missing in a locale and plural arguments lacking a category
 * the locale needs are warnings (TAE9502, one per key and locale).
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import { compareStringTables, type StringTableDocument, uiErrors } from "@toyart/ui";

/** The findings of one project's String Tables. */
export interface StringTableCheck {
  readonly warnings: readonly ToyArtError[];
  readonly errors: readonly ToyArtError[];
}

/** Compares the project's String Tables (none: nothing to report). */
export function checkStringTables(
  tables: readonly StringTableDocument[],
  defaultLocale: string,
): StringTableCheck {
  if (tables.length === 0) return { warnings: [], errors: [] };
  const report = compareStringTables(tables, defaultLocale);
  const warnings: ToyArtError[] = [];
  for (const { locale, key } of report.missing) {
    warnings.push(uiErrors.missingString({ key, locale }, [{
      path: `strings.${key}`,
      message: `present in the default locale "${defaultLocale}" but missing in "${locale}"`,
    }]));
  }
  for (const { locale, key, argument, missingCategories } of report.incompletePlurals) {
    warnings.push(uiErrors.missingString({ key, locale }, [{
      path: `strings.${key}`,
      message: `argument "${argument}" lacks the plural categories ${
        missingCategories.join(", ")
      } that "${locale}" needs`,
    }]));
  }
  const errors: ToyArtError[] = [];
  if (report.mismatched.length > 0) {
    errors.push(uiErrors.stringTableMismatch(
      { count: report.mismatched.length },
      report.mismatched.map(({ locale, key, expected, actual }) => ({
        path: `${locale}: strings.${key}`,
        message: `uses ${actual}; the default locale "${defaultLocale}" uses ${expected}`,
        expected,
        received: actual,
      })),
    ));
  }
  return { warnings, errors };
}
