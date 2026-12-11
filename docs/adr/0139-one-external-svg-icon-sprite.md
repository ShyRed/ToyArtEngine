# 0139. One external SVG icon sprite referenced by `<use href>`

- Status: Accepted
- Date: 2026-12-10

## Context

The editor toolbar was text and emoji. Game UI drew its few icons as CSS masks and data URIs. M22
needs about 100 icons shared by the editor, the dev tools and Player-facing widgets. The eager
JavaScript bundle has about 4 kB of headroom under its 80 kB cap (M24).

## Decision

- **Sources:**
  - A vendored subset of `lucide-static` (ISC), listed in `tools/ui/icons.json`.
  - Engine icons drawn on the same 24 px grid with 2 px round strokes in
    `tools/ui/engine_icons/`. Each starts with an MIT licence comment.
- **One sprite file.** `deno task ui:vendor` builds `packages/ui/assets/icons/toy-icons.svg`,
  with one `<symbol>` per icon and the licence notices at the top. It also generates the
  `IconName` union. `--check` verifies the sprite, the headers and the names in CI.
- **Referenced, not inlined.** The sprite is a hashed static asset (`new URL(…, import.meta.url)`).
  Icons render as `<svg><use href="<sprite>#toy-icon-<name>"></use></svg>` and are coloured by
  `currentColor`.
- **Entry points:** the custom element `<toy-icon name>` for Game UI and the Preact `Icon` for
  the editor produce the same markup.

## Consequences

Positive:

- No JavaScript cost per icon. The browser caches the sprite once for the editor and the Game.
- Icons follow text colour and size, so the high-contrast and colour vision rules apply to them.
- Typed names catch typos at compile time.

Negative:

- External `<use>` requires the sprite on the same origin as the page. A Game served from a CDN
  must serve the sprite from the page's origin as well (noted in `docs/ui-design.md`).
- The first icon paints after the sprite request; it is preloaded with the fonts.

## Alternatives considered

- **Inline the sprite in the JavaScript bundle.** About 25 kB raw in the eager bundle.
- **One file per icon.** About 100 requests.
- **An icon font.** Poor accessibility, blurry hinting, and the licences differ per glyph source.
