# 0054. String Tables and an ICU subset

- Status: Accepted
- Date: 2026-11-29

## Context

UI-08 asks for localization with ICU plurals and fallback; the M05 exit criteria need `en` and `de`
tables whose plurals and fallback pass unit tests, and a locale switch at runtime that re-renders
visible text. The M05 probes found that `Intl.MessageFormat` exists neither in Deno 2.9.5 nor in
Chromium 153, while `Intl.PluralRules`, `NumberFormat`, `DateTimeFormat` and `Locale` do; that
`intl-messageformat` 12.1.5 costs 9.8 kB gzip in the eager chunk against 1.0 kB for an in-house
parser of the subset we need; and that the implicit default locale differs between Deno (`en-DE` on
the reference machine) and Playwright (the context locale), so tests that rely on it are
machine-dependent. Text comes from documents that Players and Game Developers edit, so it must
never be parsed as markup. Engine widgets (dialogs, the loading screen, the dev panels) need
strings too.

## Decision

- **String Tables are `stringTable` Data Documents** (`*.strings.json`, Asset IDs
  `data.strings-<locale>`), one locale each, with `strings` keyed by dotted keys (`hud.parts`, `menu.resume`). Validation
  compiles every message and lists every problem (TAE7201); `assets:check` and app tests compare a
  locale's arguments with the default locale's (`compareStringTables`, TAE9504). Engine tables
  (`packages/ui/strings/en.strings.json`, `de.strings.json`, keys `engine.*`) are code-imported like
  Style Presets; a Game table may override an `engine.*` key to change engine wording. Engine
  widgets and built-in Screens take String Table keys only, never literal English.
- **An in-house ICU message subset**, compiled once at load (`compileMessage`): `{arg}`,
  `{arg, number[, integer|percent]}`, `{arg, date, short|medium|long}`, `plural` with `=N`, the CLDR
  categories and `#`, `selectordinal`, `select`, nesting and `'` quoting; `offset:` and anything
  else is TAE9501 with the offset. A missing argument renders as `{name}` (TAE9505).
- **Fallback per key:** the Game tables of the resolved locale (`de-AT`), of its language (`de`), of
  the project's `defaultLocale`, then the engine tables in the same order; a key missing everywhere
  shows the key and logs TAE9502 once per key and locale. A message is formatted with the locale of
  the table that supplied it, so German plural rules apply to German text.
- **Every `Intl` call gets an explicit resolved locale** (a scan test rejects argument-less `Intl`
  constructors in `@toyart/ui`); `Intl` objects are cached per locale and options.
- **Runtime switching.** `localization.version` increments on `setLocale`, table loads and hot
  reload; every localized writer depends on it, so the next `ui.flush` re-renders visible text once.
  Elements with `data-toy-text`, `data-toy-label` or `data-toy-title` are translated declaratively;
  `data-toy-glyph-<arg>` renders an argument as a `<toy-glyph>`. Text is always inserted as text
  (`Text.data`, attributes), never as HTML. The requested locale persists in Local Settings
  (ADR 0053); language names are endonyms with `lang`.

## Consequences

Positive:

- Plurals, ordinals, selects and number and date formatting for about 1 kB gzip, identical in Deno
  and browsers, with machine-independent tests.
- String Tables get migrations, schemas, hot reload and the import check of every other Data
  Document; a missing translation degrades to the default locale, never to an empty label.
- A locale switch costs one write per visible string in one Frame.

Negative:

- The subset is ours to maintain; a Game needing a missing ICU feature (`offset:`, skeletons) must
  wait for an extension or pre-format the text itself.
- Right-to-left layout is out of scope; only `lang` on the Overlay root is set.
- Translations are keyed by hand-chosen keys, not extracted from source text.

## Alternatives considered

- **`intl-messageformat`.** 9.8 kB gzip in the eager chunk for features we do not use.
- **`Intl.MessageFormat`.** Not available in Deno 2.9.5 or Chromium 153.
- **One table holding every locale.** Larger loads, merge conflicts between translators, and no
  per-locale Asset to load on demand later.
- **Implicit default locales in `Intl`.** Different results in Deno and in browsers; tests would
  depend on the machine.
- **Translations as HTML fragments.** Document data parsed as markup is an injection risk; inline
  Glyphs come from `data-toy-glyph-<arg>` instead.
