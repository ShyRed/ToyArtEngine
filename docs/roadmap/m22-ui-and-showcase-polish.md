# M22 UI and Showcase Polish

**Status:** planned · **Depends on:** [M21](m21-visual-fidelity.md) (showcase track only), [M18](m18-performance-mobile-accessibility.md), [M24](m24-ci-measurement-and-bundle.md) · **Features:** 17 · [Roadmap](README.md)

## Goal

Everything a person sees of ToyArtEngine looks deliberate and professional:

- The engine's own tools (editor, Dev Tools, console, network panel, profiler) work as one
  workspace, with the density, icons, docking and inspector quality of an established game engine
  editor.
- The Player-facing default Screens, HUD and dialogue look crafted and are easy to use with any
  input device.
- The demo and the three Starter Templates are showcase games built on the M21 Look Targets, small
  enough to download in seconds.

## Why now

The first things a Game Developer evaluating the engine sees are a starter, the demo and the
editor. Today they see:

- A text-only toolbar.
- Three engine tool surfaces with three different styles.
- System fonts, because none are bundled.
- Starters built from boxes.

UI and theme APIs (tokens, Screens DOM, settings) should change before 1.0 freezes them. The
showcase games are also the release candidate's test content (M19).

## Scope

| Area             | Feature IDs                                            | Notes                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design system    | UI-19, UI-20, UI-21                                    | Three token tiers in `@toyart/ui`, two theme sources (Studio Theme, Style Preset `ui`); bundled WOFF2 fonts (Nunito, Atkinson Hyperlegible Next, Inter, mono); one SVG icon sprite |
| Engine tools     | EDT-27, EDT-28, EDT-29, EDT-30, EDT-31, EDT-32, EDT-33 | Studio Theme, drag docking and Workspace Layouts, viewport toolbar and status bar, Inspector v2, asset grid, labelled undo history, Dev Tools/F3/network/console as editor panels  |
| Player-facing UI | UI-22, UI-23, UI-24                                    | Default Screens v2 (live 3D title backdrop, live settings preview, focus on push/pop, `inert` below), HUD kit v2, dialogue boxes and toasts with UI sounds                         |
| Showcase         | DIST-14, DEV-26, PERF-13                               | Starters on their Look Targets, the demo with 3 polished Levels, at most 3 MB gzip to the first playable Level                                                                     |
| Checks           | QA-23                                                  | Visual baselines for Screens, HUD, dialogue and the editor shell at 100 % and 200 % text scale, plus a +40 % pseudo-locale                                                         |

## Tracks

M22 runs in three tracks. The first two do not need M21 and may start while M21 is still in
progress. The showcase track waits for M21's Look Targets, Texture Bakes, Nature Recipes v2 and Toy
Figures.

1. **Engine tools:** UI-19 to UI-21 (shared with track 2), then EDT-27 to EDT-33.
2. **Player-facing UI:** UI-22 to UI-24 on the shared tokens, fonts and icons.
3. **Showcase:** DIST-14, DEV-26 and PERF-13, after M21 is done and with tracks 1 and 2 merged.

## Deliverables

- **Design system:**
  - The token architecture in `@toyart/ui`: primitive, semantic and component tiers as CSS custom
    properties, with `@property` registrations for animated tokens.
  - A lint that rejects literal colours in component CSS.
  - A WCAG contrast test over every text and background token pair of both theme sources.
- **Fonts:**
  - WOFF2 variable fonts with Latin subsets preloaded and other scripts per locale.
  - Fallback metric overrides (`size-adjust`, `ascent-override`).
  - Licence files (SIL OFL 1.1) shipped with the packages.
  - A font budget in `budgets.json`.
- **Icons:**
  - A vendored subset of a permissively licensed icon set (Lucide, ISC licence, about 80 icons)
    plus engine icons drawn on the same 24 px grid.
  - One sprite, `<toy-icon>` for game UI, `Icon` for the editor, and a script that rebuilds the
    sprite and checks licence headers.
- **Studio Theme:** dark and light variants, the type scale and a 4 px grid, applied to the editor
  shell, every panel and the dev tools. The engine's `dev/panels` inline styles are removed.
- **Editor workspace:**
  - Drag docking with tab groups, splits and resize.
  - Workspace Layouts (`Level`, `Terrain`, `Debug` and Game-defined ones) stored per Project, with
    a reset command.
  - A viewport icon toolbar and a status bar.
- **Editor panels:**
  - Inspector v2: collapsible sections, scrub fields, mixed values, Palette Slot colour fields,
    reset per field, search.
  - Asset browser grid with cached thumbnails.
  - History panel and labelled undo.
  - Dev Tools, F3 profiler, network and console as editor panels that keep their hotkeys in Play
    Mode.
- **Default Screens v2:** title over a live 3D backdrop, pause, settings with live preview, and
  loading with progress and tips. Each Screen focuses a default control on push and pop, and the
  layers below are `inert`. Spatial navigation also gets stick repeat delay and rate.
- **Player UI widgets:**
  - HUD kit v2 and dialogue and toasts v2: speaker plates, Toy Figure portraits, typewriter with
    skip.
  - UI sounds on the `ui` Bus.
  - Motion on `transform` and `opacity` only, stilled by reduced motion, and no `backdrop-filter`
    at `low`.
- **Starters:**
  - `toyart-sidescroller` on LT-1, `toyart-topdown` on LT-3 with an LT-4 desert area,
    `toyart-openworld` on LT-2.
  - Each starter uses Toy Figures, Nature Recipes v2 and the new Screens and HUD, and keeps its
    gameplay and tests.
- **Demo:**
  - The tabletop and shelf-one Levels rebuilt at the new bar, plus one new showcase Level.
  - Toy Figure characters, and the windup toys regenerated with the Toy Figure Generator.
  - `docs/demo-game.md` updated, with the rest of its content (more shelves, boss, hub) listed as
    v1.x.
- **Decisions and docs:**
  - ADRs for the token tiers and two theme sources, bundled fonts, the icon sprite and the docking
    workspace.
  - The binding contract `docs/architecture/m22-runtime-api.md`.
  - Guides: `docs/editor.md` (workspace, layouts, panels), a new `docs/ui-design.md` (tokens,
    themes, fonts, icons, motion, focus rules, contrast), and updates to `docs/accessibility.md`
    and `docs/mobile.md`.
  - An upgrade page in `docs/upgrading/` for the Screens DOM and CSS, token, settings and Style
    Preset changes.

## Exit criteria

- **Tokens:** no literal colour in component CSS of `@toyart/ui`, `@toyart/engine` screens or
  `@toyart/editor` (lint passes). Every token pair meets WCAG 2.2 AA (4.5:1 text, 3:1 large text
  and UI parts) in both Studio Theme variants and both shipped Style Presets, high contrast
  included.
- **Fonts:**
  - Bundled fonts render on a machine without them installed (e2e checks
    `document.fonts.check`).
  - Swapping from the fallback to the web font causes no layout shift above 0.01 CLS.
  - The font budget passes `perf:check`.
- **Studio Theme:** every editor panel and engine tool uses it. A visual baseline of the editor
  shell at 1280 × 720 and 1920 × 1080 is accepted for dark and light.
- **Workspace:** a panel dragged into another dock survives a reload. Each Workspace Layout
  restores its arrangement. The reset command restores the default (e2e).
- **Inspector and history:**
  - Multi-selecting two Entities with different values shows a mixed state. Editing it writes
    both Entities in one undo step, whose label names the change.
  - Scrubbing a number field is a single undo step.
- **Focus:**
  - Every default Screen is fully operable with keyboard only, gamepad only and touch only (e2e
    per device).
  - Focus never lands outside the top Screen.
  - A Screen opened by gamepad shows a visible focus ring on its default control.
- **Layout under stress:**
  - At 200 % text scale and in the +40 % pseudo-locale, no Screen, HUD widget or dialogue clips or
    overflows (QA-23 baselines and a DOM overflow probe).
  - Safe-area insets apply on the mobile proxy with `viewport-fit=cover`.
- **Showcase budgets:**
  - Each starter and the demo stay within 3 MB gzip up to their first playable Level (PERF-13,
    `perf:check`).
  - Each holds PERF-01 at `high` and 30 fps at `low` in the mobile proxy (`probe:fps`, recorded
    here).
  - The M18 pending probe rows for the starters are filled in.
- **Templates:** `template:smoke --mode run` passes for `toyart-game` and every Starter Template,
  and `TOYART_E2E=1 deno task e2e` passes on all shards.
- **Art Review:** `deno task art:sheet` output covers the starters, the demo, the default Screens
  and the editor shell. It is attached to the pull request and approved by the project owner.

## Demo

- Generate `dotnet new toyart-sidescroller` and run it: a golden mushroom meadow with Toy Figure
  characters opens behind a crafted title Screen within seconds.
- Press F1: the editor opens in its Studio Theme.
- Drag the Inspector into the left dock, switch to the `Terrain` layout and back.
- Scrub a value and undo it by its label.
- Open the profiler as a panel.
- Repeat with a gamepad only, then at 200 % text scale.

## Dependencies

M21 (Look Targets, Texture Bakes, Nature Recipes v2, Toy Figures) for the showcase track. M18
(settings v4, accessibility knobs, Touch Layouts, budgets) and M16 (default Screens, starters,
Gameplay Kit) for everything else. M08 (editor shell, command registry, undo).

## Risks / open questions

- **Settings and Screens changes break Games.** Games that replaced or styled default Screens
  break when their DOM and CSS change. Keep class names stable where possible. Each break goes
  through the upgrade page, and `toyart-game` is the canary.
- **Font and icon licences.** Only SIL OFL and ISC/MIT sources, with licence files shipped next to
  the assets. The pre-push scan checks that no font or icon comes without its licence.
- **Text sizes at 200 % on phones.** The HUD may need a compact variant per Perspective at large
  text scales. Record any change to the M18 Touch Layouts.
- **Live 3D title backdrop cost.** It runs the Level at the current Quality behind a menu, so it
  pauses simulation but keeps rendering. On `low`, use a single rendered still instead.
- **Docking complexity.** Drag docking is a classic source of edge-case bugs. Floating windows
  are out of v1. Layouts are data (a Workspace Layout document) with a version, a migration path
  and a reset.
- **Starter rebuilds and tests.** Rebuilding starters can break their gameplay tests and Input
  Recordings. Regenerate recordings in the same change and review the expect diffs.
- **Scope pressure.** Should features (HUD kit v2, dialogue v2, asset grid, history panel) slip to
  v1.x before a Must slips.

## Related ADRs

[0013](../adr/0013-one-style-system-two-presets.md),
[0117](../adr/0117-performance-budgets-in-one-file-checked-by-ci.md),
[0121](../adr/0121-accessibility-settings-drive-engine-knobs.md); new ADRs listed under
Deliverables.
