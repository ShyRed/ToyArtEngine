# 0138. Bundled variable fonts vendored from Fontsource, split by `unicode-range`, with metric-matched fallbacks

- Status: Accepted
- Date: 2026-12-10

## Context

The Style Presets named Fredoka, Baloo 2 and Nunito, but no font file shipped, so every Player saw
`system-ui`, which differs per platform. The engine's tools used the browser default. Text metrics
changed between machines, so visual baselines depended on installed fonts. M22 must render the
same fonts everywhere, in every script a Game localizes to, without layout shift and within a
download budget.

## Decision

- **Families:** Nunito for display and body text, Atkinson Hyperlegible Next for the readable-font
  setting, Inter for the Studio Theme and JetBrains Mono for numbers and code in the tools. All
  are SIL OFL 1.1 variable fonts on the weight axis.
- **Vendoring:** `deno task ui:vendor` copies the WOFF2 files and the licence from the pinned
  `@fontsource-variable/*` npm packages into `packages/ui/assets/fonts/<family>/`. It also generates
  the `@font-face` table and the fallback metrics. `--check` runs in CI. Runtime code never imports
  the npm packages.
- **Subsets:** one `@font-face` per vendored subset with its `unicode-range`. The browser fetches a
  non-Latin subset only when a glyph needs it. The Latin files of the display and body roles are
  preloaded.
- **Fallbacks:** each family has a `"<Family> Fallback"` face on local Arial (or Courier New for
  mono). Its `size-adjust`, `ascent-override`, `descent-override` and `line-gap-override` are
  computed from the vendored file's `head`, `hhea` and `OS/2` tables, so swapping fonts does not
  move text. `font-display: swap`.
- **Loading:** fonts load at startup as a Work Queue and as part of first playable, with a 3 s
  wait limit. Studio fonts load only with the tools.
- **Budget:** the files have their own limits in `budgets.json`, outside the eager JavaScript cap
  and inside the First Playable Set (ADR 0141).

## Consequences

Positive:

- The same glyphs on every machine and in CI captures.
- No CDN, no runtime network dependency, no licence ambiguity: the licence sits next to each file.
- Non-Latin Players download only the subset they need.

Negative:

- About 100–200 kB of font files in the repository and in each Game's download.
- A Fontsource version bump re-vendors the files and their metrics.

## Alternatives considered

- **Hot-linking a font CDN.** It depends on the network, leaks Player IP addresses to a third
  party, and is forbidden by the art-style rules.
- **Bundling static per-weight files.** More files and bytes than one variable file per subset.
- **Subsetting ourselves with a font tool.** Fontsource already ships correct subsets with their
  ranges. A subsetting toolchain would be one more native dependency.
