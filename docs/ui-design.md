# UI design system

How every pixel of ToyArtEngine's HTML UI gets its colour, type, icons, motion and focus: the
Design Tokens, the two theme sources, the bundled fonts, the icon sprite, the motion rules, focus
and contrast, and the checks that keep them. It covers both the Player-facing UI of a Game (Screens,
HUD, dialogue, toasts) and the engine's own tools (editor, Dev Tools, Tool Dock). Terms follow
[CONTEXT.md](../CONTEXT.md); the binding API is the
[M22 runtime API contract](architecture/m22-runtime-api.md) §3–§6 and §13–§15, and the decisions
are ADRs [0137](adr/0137-three-token-tiers-two-theme-sources.md) (tokens),
[0138](adr/0138-bundled-variable-fonts.md) (fonts) and
[0139](adr/0139-one-external-svg-icon-sprite.md) (icons). The art direction behind the numbers
is [principles.md §11](art-style/principles.md#11-ui-htmlcss).

## One vocabulary, two theme sources

All UI is HTML and CSS in the Overlay (`@toyart/ui`), never drawn into the canvas. Every colour,
size and duration it uses is a **Design Token**: a `--toy-*` CSS custom property in one of three
tiers (`TOKEN_TIERS`).

| Tier      | Names                                                                                                 | Written by                                   | Read by                                |
| --------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------- |
| Primitive | `--toy-p-*` (`--toy-p-panel`, `--toy-p-radius-m`, `--toy-p-font-body`, …)                             | a theme source                               | semantic tokens only                   |
| Semantic  | `SEMANTIC_TOKENS`: `--toy-color-*`, `--toy-space-*`, `--toy-text-*`, `--toy-font-*`, `--toy-motion-*` | `tokensCss(scope)`, as `var()` of primitives | component tokens and Game CSS          |
| Component | `COMPONENT_TOKENS`: `--toy-button-bg`, `--toy-panel-bg`, `--toy-hud-plate-bg`, …                      | `tokensCss(scope)`, as `var()` of semantic   | the engine's component CSS (and Games) |

Two **theme sources** write the primitive tier, and the same component CSS reads correctly under
either:

- **The UI Theme** (Player-facing UI). `ui.flush` writes the primitives on the Overlay root
  (`[data-toyart-overlay]`) from the evaluated Style Vector: the Style Preset's eleven `ui.colors`,
  their `-depth` and `on-*` variants, the derived `surface-raised`, `surface-sunken`, `text-muted`,
  `selection` and `axis-x|y|z`, the radii, border width, depth, soft shadow and font stacks. Only
  changed variables are written (`UI_THEME_VARIABLES` lists them). Primitives that do not come
  from the Style Preset (type scale, spacing density, motion, focus ring, readable and mono fonts,
  caption colours) are static CSS (`gamePrimitivesCss`).
- **The Studio Theme** (engine tools). `studioThemeCss()` writes `STUDIO_THEME.dark` or `.light` on
  `[data-toyart-studio="dark|light"]` (`STUDIO_SCOPE`): dense neutral greys, one amber accent
  (`#FFB020` dark, `#9A5C00` light), Inter and JetBrains Mono, sizes 11–22 px that do not follow
  the Player's Text Scale, 2 px focus ring in the accent. Its CSS loads only with the editor or the
  dev tools, never in a plain production build.

Because each scope defines the semantic tier from its own primitives, an editor panel inside the
Overlay reads the Studio palette while the Game's HUD next to it reads the UI Theme.

### Semantic tokens

The M05–M18 names keep their meaning (`--toy-color-panel`, `--toy-color-text`,
`--toy-color-on-primary`, `--toy-radius-m`, `--toy-font-body`, `--toy-text-scale`, `--toy-safe-*`,
`--toy-gutter`, `--toy-text-min`, `--toy-touch-min`, `--toy-player-1..4`, …). M22 adds:

| Token                                                | Game UI Theme value                                        | Use                            |
| ---------------------------------------------------- | ---------------------------------------------------------- | ------------------------------ |
| `--toy-color-surface-raised`                         | panel, OKLCH lightness +0.03                               | a card or row above a panel    |
| `--toy-color-surface-sunken`                         | panel, OKLCH lightness −0.05                               | a field or well inside a panel |
| `--toy-color-text-muted`                             | text mixed toward panel in OKLab, raised to 4.5:1          | secondary text                 |
| `--toy-color-accent` / `--toy-color-on-accent`       | primary / on-primary                                       | the one accent                 |
| `--toy-color-selection`                              | focus over panel (opaque), pulled until text passes        | selected rows                  |
| `--toy-color-backdrop`                               | text at 55 % alpha (70 % in high contrast)                 | the dim behind modal Screens   |
| `--toy-color-plate` / `--toy-color-on-plate`         | text at 72 % alpha / panel                                 | HUD plates over the 3D view    |
| `--toy-color-axis-x` / `-y` / `-z`                   | danger / success / secondary, moved to 3:1                 | vector components              |
| `--toy-color-caption-fg` / `-bg`                     | white / black                                              | subtitles and captions         |
| `--toy-space-1` … `--toy-space-8`                    | 4, 8, 12, 16, 20, 24, 32, 40 px × `--toy-density` (1)      | the 4 px grid                  |
| `--toy-text-xs` … `--toy-text-xxl`                   | 14, 16, 18, 22, 28, 40 px × Text Scale, ≥ `--toy-text-min` | type scale                     |
| `--toy-font-ui` / `--toy-font-mono`                  | body stack / JetBrains Mono stack                          | Studio text / numbers and code |
| `--toy-motion-fast` / `-base` / `-slow`              | 120 / 220 / 360 ms; 0 ms under reduced motion              | durations                      |
| `--toy-ease-out-back` / `--toy-ease-snappy`          | `cubic-bezier(0.34, 1.56, 0.64, 1)` / `(0.2, 0, 0, 1)`     | easings                        |
| `--toy-focus-ring-width` / `--toy-focus-ring-offset` | 3 px (4 px in high contrast) / 3 px                        | the one focus ring             |

### Writing Game CSS

- Read **semantic or component tokens**, never primitives and never a literal colour:
  `background: var(--toy-color-surface-raised); padding: var(--toy-space-3);`.
- Size text with `var(--toy-text-m)` and friends (they already follow the Text Scale and never go
  below `--toy-text-min`), or `calc(<px> * var(--toy-text-scale))` for a size of your own.
- To recolour the whole UI, set a semantic token inline on the Overlay root
  (`--toy-color-primary`); it wins over the Style Preset. To recolour one widget or subtree, set
  its **component** token there (`--toy-panel-bg`, `--toy-button-bg`): component tokens are
  resolved where they are defined, so a semantic override on a subtree does not reach them.
- Read a token's value with `getComputedStyle(root).getPropertyValue("--toy-color-primary")`; the
  writer no longer puts semantic tokens in the root's inline style.

## Fonts

Fonts ship with the engine as vendored variable WOFF2 files (weight axis only) under
`packages/ui/assets/fonts/`, each family folder with its `OFL.txt`. No runtime code imports a font
package and no font CDN is contacted.

| Role (`FontRole`) | Family                     | Subsets                                              | Used for                                   |
| ----------------- | -------------------------- | ---------------------------------------------------- | ------------------------------------------ |
| `display`, `body` | Nunito                     | latin, latin-ext, cyrillic, cyrillic-ext, vietnamese | headings, buttons, HUD numbers (800); text |
| `readable`        | Atkinson Hyperlegible Next | latin, latin-ext                                     | the readable-font accessibility setting    |
| `ui` (Studio)     | Inter                      | latin, latin-ext, cyrillic, greek                    | editor and dev tool text                   |
| `mono` (Studio)   | JetBrains Mono             | latin, latin-ext                                     | numbers and code in the tools              |

- Each subset is one `@font-face` with its `unicode-range`, so the browser fetches a non-Latin
  file only when a glyph needs it. Every face uses `font-display: swap`.
- Each stack is `"<Family>", "<Family> Fallback", system-ui, sans-serif` (`fontStack(role)`). The
  fallback face is a local Arial (Courier New for mono) with `size-adjust` and ascent, descent and
  line-gap overrides computed from the vendored files, so the swap does not move text.
- `createGame` (browser) calls `ui.fonts.load(["display", "body"])` at start, preloads the Latin
  files and waits for them through the `fonts` Work Queue for at most `FONT_LOAD_WAIT_S` (3 s)
  before the first Frame; after that the fallback shows and the swap happens later. The readable
  role loads when the readable-font setting turns on; the Studio roles load with the Studio Theme.
  A file that fails logs TAE2026 once and keeps the fallback (`ui.fonts.failed`).
- Budgets (`limits.fonts` in `tools/perf/budgets.json`, checked by `perf:check`, TAE9718): the
  preloaded files, the Player Latin files and the Studio Latin files, in WOFF2 bytes. Fonts are
  outside the 80 kB eager JavaScript cap.
- `deno task ui:vendor` copies the files from the pinned `@fontsource-variable/*` packages and
  writes `font_faces.g.ts`, `studio_font_faces.g.ts` and `font_metrics.g.ts`; `--check` (in
  `ci:static`) fails with TAE9728 when anything is stale. Never hand-edit the generated files.

The Style Presets write the Nunito stack into `ui.fontDisplay` and `ui.fontBody`. A Game that
wants another face self-hosts it, adds its `@font-face`, and sets those two fields in its Style
Preset; the readable stack stays the engine's.

## Icons

One SVG sprite, `packages/ui/assets/icons/toy-icons.svg`, holds every icon: a subset of Lucide
(ISC) plus the engine's own icons (`kit-brush`, `terrain-brush`, `generator`, `recipe`,
`style-zone`, `room`, `chunk`, `toy-figure`, `level`, …), all on a 24 px grid with 2 px round
strokes. Icons are referenced by `<use href="…/toy-icons-<hash>.svg#toy-icon-<name>">`, so they cost
no JavaScript and follow `currentColor`.

- Game UI: `<toy-icon name="check"></toy-icon>` (defined when the Overlay mounts, or with
  `defineToyIcon()`), or `toyIcon(document, name, { label })` from code. It is a 1em square and
  `aria-hidden`; with `label="…"` it becomes `role="img"` with that name.
- Editor and dev panels: `Icon({ name, label?, size? })` and `IconButton` from `@toyart/editor`.
- Names are the `IconName` union (`ICON_NAMES`); an unknown name renders nothing and logs TAE2027
  with the nearest known name.
- To add an icon, list it in `tools/ui/icons.json` (a Lucide file name, or an engine icon in
  `tools/ui/engine_icons/<name>.svg` with the `<!-- ToyArtEngine icon, MIT License -->` header) and
  run `deno task ui:vendor`; `--check` fails with TAE9729 on a stale sprite, a missing header, a name
  in two sources or an icon off the grid.

## Motion

UI motion follows [principles.md §11.2](art-style/principles.md#112-interaction-feel): chunky and
springy, never long.

- Animate **`transform` and `opacity` only**, plus the tokens registered with `@property`
  (`ANIMATED_TOKENS`: `--toy-button-bg`, `--toy-hud-fill`, `--toy-focus-ring-color`), which
  transitions interpolate. `hud_motion_scan_test.ts` fails on a `transition` or `@keyframes` in the
  ui package that names anything else.
- Durations come from `--toy-motion-fast|base|slow` (120 / 220 / 360 ms); under reduced motion they
  are 0 ms and the engine's own motion becomes an opacity change of at most 120 ms or none.
- HUD feedback: counters count up over `HUD_COUNT_UP_S` (0.4 s) and pulse (`scale(1.12)`,
  220 ms), pickups bump the icon, damage shakes hearts. Reduced motion replaces each with a 120 ms
  blink; **reduce flashing** removes the blink too.
- No `backdrop-filter` at `low` Quality: the pause blur (`PAUSE_BLUR_PX`, 6 px) applies only while
  the Overlay root's `data-toy-quality` is `medium` or above.

## Focus

- **Default control.** Every Screen focuses a control on push, and when it becomes top again:
  `ScreenDefinition.defaultFocus` (a selector), else the first `[data-toy-default-focus]` (menu
  lists mark their first item), else the selected item of the first Focus Group, else the first
  tabbable element, else the Screen root (`tabindex="-1"`, TAE9407 logged). On pop the lower Screen
  gets its last focused control back when it is still there.
- **Input device.** The Overlay root carries `data-toy-input="keyboard|gamepad|pointer|touch"`,
  the device of the last input. While it is `keyboard` or `gamepad` every focused control shows
  the ring, also one focused by script; with a pointer or touch only `:focus-visible` does. A
  Screen opened from a gamepad shows the ring on its default control at once.
- **One ring.** `outline: var(--toy-focus-ring-width) solid var(--toy-focus-ring-color)` with
  `--toy-focus-ring-offset`; 4 px in high contrast. The Studio ring is 2 px accent, 1 px offset.
- Focus never leaves the top modal Screen; everything below it is `inert`.
- Menu repeat: a held direction repeats after the Player's `menuRepeatDelayS` (0.4 s) every
  `menuRepeatIntervalS` (0.12 s), both settings ([accessibility.md](accessibility.md)).

## Contrast

`TOKEN_CONTRAST_PAIRS` lists every text and background pair the components use, with its WCAG 2.2
minimum: 4.5:1 for text (text, muted text, on-plate, text on selection; every `on-*` label in the
Studio), 3:1 for large text (game button labels are bold and ≥ 20 px), borders, focus rings and
axis colours. `token_contrast_test.ts` resolves each pair for diorama and storybook (normal and
high contrast) and for Studio dark and light, compositing translucent tokens over the panel first,
and fails naming the source, variant, pair, ratio and minimum. `contrastRatio(fg, bg)` is exported
for a Game's own checks.

A Game that changes `ui.colors` in its own Style Preset should check the same pairs in a unit
test: `themeVariables(tokens)` computes the primitives (derived ones included) without a Game, and
`contrastRatio` measures each pair. `checkStylePreset` checks the colour vision distances of the
UI colours, not their contrast.

## UI sounds

`ui.sounds.on(listener)` emits `move` (focus moved by navigation; at most one sound per 60 ms),
`confirm` (a control activated, by any device), `back`, `open` (a modal Screen pushed) and `close`
(the top modal closed). `@toyart/ui` never imports audio: the engine plays them as the Audio Feel
roles `feel.uiMove`, `feel.uiConfirm`, `feel.uiBack`, `feel.uiOpen` and `feel.uiClose` on the `ui`
Bus once audio has started. Style Preset v4 lists the roles; see [audio.md](audio.md).

## Pseudo-locale and text expansion

Design for text that is 40 % longer than English. The **Pseudo-locale** `qps`
(`PSEUDO_LOCALE`, `pseudoLocalize`) generates that from `en` at load: accented letters, `~`
padding and `⟦ ⟧` brackets that show a clipped end at a glance, with ICU placeholders kept. Open
it with `?locale=qps` in dev and automation builds, or from the Language tab of dev builds;
production builds do not offer it. Panels grow and rows wrap instead of clipping; the UI visual
cases check every default Screen at 200 % Text Scale and in `qps` (QA-23).

## Checks

| Check                                                 | What it fails on                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| `tools/ui/no_literal_colors_scan_test.ts`             | a literal colour in component CSS (only token-definition files may)             |
| `packages/ui/src/theme/token_contrast_test.ts`        | a token pair under its WCAG minimum in any source or variant                    |
| `packages/ui/src/widgets/hud/hud_motion_scan_test.ts` | UI motion on a property other than `transform`, `opacity` or a registered token |
| `deno task ui:vendor --check` (`ci:static`)           | stale fonts, metrics, sprite or icon names (TAE9728, TAE9729)                   |
| `deno task perf:check`                                | the font budget (TAE9718)                                                       |
| UI visual cases with the overflow probe (QA-23)       | clipped text or an element outside the safe viewport (TAE9731)                  |

The literal colour lint reads `packages/ui/src/`, the engine's `screens/`, `kit/`, `dev/`,
`local_coop/` and `touch/`, `packages/editor/src/`, and the `src/ui/` folders of the demo, the
examples and every template. Allow-listed token-definition files: `tokens_css.ts`,
`studio_theme.ts`, `theme_colors.ts`, `high_contrast.ts`, `local_player_colors.ts`,
`glyph_templates.ts` and the engine icon sources.
