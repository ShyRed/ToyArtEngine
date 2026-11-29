/**
 * Locale resolution (UI-08, M05 contract §10.3): the first requested locale that is available,
 * exactly or by its language subtag, else the fallback. Comparison ignores case (browsers report
 * "de-DE", hand-written settings may say "de-de"); the result is spelled as in `available`.
 *
 * @module
 */

/** The language subtag of a locale ("de-AT" -> "de"), lowercased. */
export function languageOf(locale: string): string {
  const dash = locale.indexOf("-");
  return (dash < 0 ? locale : locale.slice(0, dash)).toLowerCase();
}

/**
 * First match of `requested` in `available` (exact, then by language subtag), else `fallback`.
 * For each requested locale in order: an exact match, then the available locale that is its
 * language ("de-AT" -> "de"), then another available locale of the same language ("de" ->
 * "de-AT"). Empty requested entries are skipped.
 */
export function resolveLocale(
  requested: readonly string[],
  available: readonly string[],
  fallback: string,
): string {
  for (const wanted of requested) {
    if (wanted === "") continue;
    const lower = wanted.toLowerCase();
    const exact = available.find((locale) => locale.toLowerCase() === lower);
    if (exact !== undefined) return exact;
    const language = languageOf(wanted);
    const base = available.find((locale) => locale.toLowerCase() === language);
    if (base !== undefined) return base;
    const sibling = available.find((locale) => languageOf(locale) === language);
    if (sibling !== undefined) return sibling;
  }
  return fallback;
}
