# M22 runtime API contract

- Status: accepted for implementation; **binding for M22** (milestone [M22 UI and Showcase Polish](../roadmap/m22-ui-and-showcase-polish.md)). Where it disagrees with the M01–M21 and M24 contracts, this document wins.
- Date: 2026-12-10
- Toolchain: Deno 2.9.5, .NET SDK 11.0.100, three.js 0.187.0 (pinned; no bump), Playwright
  1.63.0. New npm packages (asset sources only, never imported by runtime code, §4.1, §5.1):
  `@fontsource-variable/nunito`, `@fontsource-variable/atkinson-hyperlegible-next`,
  `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono` (all 5.3.1, SIL OFL 1.1)
  and `lucide-static` 1.89.0 (ISC). No new NuGet package.

Several engineers implement M22 against this document **in parallel**. It fixes every new token,
type, member, option, document format, file, task, budget, visual case, error code and test
location of M22. The earlier contracts stay binding for everything this document does not change.
Terms follow [CONTEXT.md](../../CONTEXT.md) exactly; the terms M22 adds are listed in §21.5.

Approach in one paragraph: **one token vocabulary, two theme sources, and every pixel a person sees
comes from it.** `@toyart/ui` defines three tiers of CSS custom properties: primitives written by a
theme source, semantic tokens that name a role, and component tokens that name a part. The Game's
UI Theme (from the Style Preset `ui` section) and the new Studio Theme (engine tools) both write
the primitive tier, so the same component CSS reads correctly under either (ADR 0137). Fonts ship
with the engine as vendored variable WOFF2 files split by `unicode-range`, with metric-matched
fallbacks so the swap does not move text (ADR 0138). Icons are one external SVG sprite referenced
by `<use href>`, so they cost no JavaScript (ADR 0139). The editor becomes a docking workspace whose
arrangement is a versioned **Workspace Layout** document, and the engine's own dev tools become
panels that dock in it or, outside Edit Mode, in a small **Tool Dock** (ADR 0140). Player-facing
Screens, HUD and dialogue are restyled on the tokens with the M18 accessibility knobs as hard
constraints. The starters and the demo are rebuilt on the M21 Look Targets while their gameplay
Entities keep their Stable IDs and positions, and the bytes a Player downloads up to the first
playable Level are counted from a real load (ADR 0141).

How to read the signatures (same rules as M06–M24):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public members, options, tokens, document fields, tasks or manifest
  fields without updating this document.
- MUST, MUST NOT and "fails with TAEnnnn" are binding, and each one has a test (§21.1).
- Numbers marked **TUNED** are starting values; each lives in one named constant, and a tuned value
  is written back here in the same change. **VERIFIED** numbers are measured and recorded on the
  milestone page.

## Contents

0. Decisions at a glance
1. Invariants
2. File layout, exports and bundle
3. Design tokens (UI-19)
4. Bundled fonts (UI-20)
5. Icon sprite (UI-21)
6. Studio Theme (EDT-27)
7. Docking workspace and Workspace Layouts (EDT-28)
8. Viewport toolbar and status bar (EDT-29)
9. Inspector v2 (EDT-30)
10. Asset browser grid (EDT-31)
11. Labelled undo history (EDT-32)
12. Engine tools in the editor shell (EDT-33)
13. Default Screens v2, focus and settings v5 (UI-22)
14. HUD kit v2 (UI-23)
15. Dialogue and toasts v2, UI sounds (UI-24)
16. Showcase starters (DIST-14)
17. Showcase demo (DEV-26)
18. Showcase download budget (PERF-13)
19. UI visual baselines, pseudo-locale and the overflow probe (QA-23)
20. Errors
21. Tests, CI, streams, ADRs, terms and doc updates
22. Deferred

## 0. Decisions at a glance

| Question                       | Decision                                                                                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Token names                    | One prefix `--toy-`. Primitive `--toy-p-*`, semantic `--toy-color-*`/`--toy-space-*`/`--toy-text-*`/`--toy-font-*`/`--toy-radius-*`/`--toy-motion-*`, component `--toy-<part>-*` (ADR 0137)   |
| Existing `--toy-color-*` names | Kept as the semantic tier with the same meaning; Games that read or set them keep working                                                                                                     |
| Two theme sources              | UI Theme (Style Vector → primitives on the Overlay root) and Studio Theme (constants → primitives on `[data-toyart-studio]`); component CSS is shared                                         |
| Literal colour lint            | A scan test over component CSS of `@toyart/ui`, the engine's Screens, kit, dev tools and `@toyart/editor`; only token-definition files may hold literals                                      |
| Contrast test                  | `TOKEN_CONTRAST_PAIRS` × {diorama, storybook} × {normal, high contrast} × Studio {dark, light}: WCAG 2.2 AA per pair                                                                          |
| Fonts                          | Vendored from `@fontsource-variable/*` 5.3.1 by `deno task ui:vendor`; Nunito (display, body), Atkinson Hyperlegible Next (readable), Inter (Studio), JetBrains Mono (Studio mono) (ADR 0138) |
| Non-Latin scripts              | One `@font-face` per vendored subset with its `unicode-range`; the browser fetches a subset only when a glyph needs it                                                                        |
| Fallback metrics               | `"<Family> Fallback"` faces on `local("Arial")` with `size-adjust`, `ascent-override`, `descent-override`, `line-gap-override` computed from the vendored files                               |
| Icons                          | `lucide-static` subset + engine icons on a 24 px grid → one `toy-icons.svg` asset; `<toy-icon name>` (game UI), `Icon` (editor); `<use href="sprite#id">` (ADR 0139)                          |
| Studio Theme variant           | `dark` (default) or `light`, stored with the Workspace State; `system` follows `prefers-color-scheme`                                                                                         |
| Docking model                  | Three docks (left, right, bottom) around the viewport; each holds tab groups split along its long axis; no floating windows (ADR 0140)                                                        |
| Layout storage                 | Workspace State in `localStorage["toyart.<project>.editor.workspace"]`, a Data Document with a version and migrations; the M08 key is migrated once                                           |
| Built-in Workspace Layouts     | `level`, `terrain`, `debug`; Games add more through `EditorExtension.workspaceLayouts`                                                                                                        |
| Dev tools outside Edit Mode    | One panel implementation, two hosts: the editor's docks in Edit Mode, the Tool Dock in the `dev` layer otherwise; hotkeys work in both                                                        |
| Mixed values                   | Inspector shows Components every selected Entity has; a differing field shows the mixed state; an edit writes all of them in one undo step                                                    |
| Title backdrop                 | The start Level behind the title with Ticks held; a slow render-time camera orbit; at `low` one still Frame (`game.frameRate.holdStill`)                                                      |
| Settings                       | Settings v5 adds the menu repeat delay and interval; v4 documents migrate                                                                                                                     |
| UI sounds                      | Five new SFX roles `uiMove`, `uiBack`, `uiOpen`, `uiClose` (+ `uiConfirm`) played on the `ui` Bus by engine glue; `@toyart/ui` emits UI sound events, never imports audio                     |
| Portraits                      | `game.figures.portrait(entity)` renders a Toy Figure's head through the thumbnail renderer, cached in the Generation Cache                                                                    |
| Starters                       | Rebuilt on their Look Targets around the existing gameplay Entities: same Stable IDs, positions, colliders and server tests                                                                   |
| Download budget                | The **First Playable Set**: same-origin resources fetched before `firstPlayable`, measured gzip from `dist/` files; ≤ 3 MB per starter and the demo (ADR 0141)                                |
| Pseudo-locale                  | `qps`, generated from `en` at load in dev and automation builds: +40 % length, accented letters, brackets                                                                                     |
| New e2e                        | Only for what needs a browser: fonts and CLS, focus per input device, workspace reload, UI visual cases; everything else headless (ADR 0136)                                                  |

### 0.1 Checks the design rests on

- The Overlay root already holds every `--toy-*` property, written per Frame only when changed
  (`packages/ui/src/theme/theme_writer.ts`), and the editor root `[data-toyart-editor]` is a child
  of the Game container, so a property set on the editor root overrides the Game's for the editor
  subtree only. The `dev` layer is the same.
- `@fontsource-variable/<family>` 5.3.1 ships one WOFF2 per subset and axis
  (`files/<family>-<subset>-wght-normal.woff2`) and its `LICENSE`; the variable packages carry
  only WOFF2. WOFF2's `head`, `hhea` and `OS/2` tables are never transformed, so the vendor script
  reads metrics after a Brotli decompress (`node:zlib` `brotliDecompressSync`, available in Deno).
- `<use href="/assets/toy-icons-<hash>.svg#id">` renders same-origin external symbols in Chromium,
  Firefox and WebKit, inherits `currentColor` and costs no script. Vite emits a file referenced by
  `new URL("…", import.meta.url)` with a literal path as a hashed asset, as the Toy Synth worklet
  and the Basis transcoder already do.
- `CommandStack` already labels every command (`EditorCommand.label`) and groups gestures
  (`beginGesture`); M22 adds positions, not a new undo model.
- `ScreenController` already sets `inert` on lower Screens and the world, hud and touch layers, and
  `ScreenFocusKeeper` restores focus on pop; M22 makes the default control explicit and adds the
  input-device attribute that drives the focus ring.
- The thumbnail renderer (`packages/render/src/backend/thumbnail_renderer.ts`) renders a mesh or
  Prefab into a 96 px capture; a Toy Figure is a mesh built by `toyFigure@1`, so a portrait is a
  thumbnail with a head-framed `ViewOverride`.
- The demo's production `dist` totals 3.09 MB gzip with every lazy chunk (`budgets.json`); the
  First Playable Set excludes chunks a load never fetches (the editor is folded away, generators
  and audio runtime load only when used), so it is the right measure for "up to the first playable
  Level".

### 0.2 Considered and not adopted

- **Shadow DOM for the editor.** It would isolate the Studio Theme, but it breaks the Game's focus
  keeper, the axe checks and Playwright selectors written since M08. Attribute-scoped CSS stays.
- **An inline sprite in JavaScript.** About 25 kB raw in the eager bundle, against 4 kB of headroom.
- **A whole-`dist` download budget.** Counts code that a first load never fetches; the demo would
  fail on chunks it does not use.
- **Floating panels.** Out of v1 (features.md, non-goals); the layout model leaves room for them.

## 1. Invariants

1. Component CSS MUST NOT contain a literal colour (`#hex`, `rgb(`, `rgba(`, `hsl(`, `hsla(`,
   `oklch(`, `oklab(`, `color(`, `lab(`, `lch(`, or a CSS named colour other than `transparent`,
   `currentColor` and `inherit`). Only the token-definition files of §3.4 may.
2. Every text and background token pair in `TOKEN_CONTRAST_PAIRS` meets its WCAG 2.2 ratio under
   every theme source and variant (§3.5).
3. No runtime code imports a font or icon npm package; vendored files under
   `packages/ui/assets/` are the only source, each family folder holds its licence file, and the
   sprite file carries the licence notices (§4.1, §5.1).
4. UI motion animates `transform` and `opacity` only, and reduced motion replaces it with an
   opacity change of at most 120 ms or none.
5. No `backdrop-filter` applies while the Quality is `low` (`[data-toy-quality="low"]`).
6. Focus never lands outside the top Screen while a modal Screen is open; every Screen focuses a
   default control on push and when it becomes top again.
7. The editor never imports `@toyart/engine` or three (M08); engine tools reach the editor through
   the Editor Host (§12).
8. A Workspace Layout document is canonical JSON with a `formatVersion`, migrated on read, and a
   broken stored state falls back to the default layout with a logged TAE9615, never a broken
   editor.
9. Starter and demo rebuilds keep every gameplay Entity's Stable ID, position, collider and the
   Components server rules read; their C# and client tests pass unchanged except where this
   document names a change.
10. Eager JavaScript growth since M05 stays under the 80 kB `check:bundle` cap. Fonts and the icon
    sprite are not JavaScript and are counted by their own budgets (§4.6, §18).

## 2. File layout, exports and bundle

### 2.1 New and changed files

```text
packages/ui/
  assets/fonts/<family>/<family>-<subset>-wght-normal.woff2   vendored (§4.1), never hand-edited
  assets/fonts/<family>/OFL.txt                                licence copied from the package
  assets/icons/toy-icons.svg                                   generated sprite (§5.1)
  assets/icons/LICENSE-lucide.txt                              ISC licence of lucide-static
  src/theme/tokens.ts                                          token names, tiers, @property list (§3)
  src/theme/tokens_css.ts                                      semantic + component tier CSS (§3.3)
  src/theme/token_contrast.ts                                  TOKEN_CONTRAST_PAIRS, contrastOf (§3.5)
  src/theme/studio_theme.ts                                    Studio primitives, dark + light (§6)
  src/fonts/font_faces.g.ts                                    generated @font-face table + URLs (§4.2)
  src/fonts/font_metrics.g.ts                                  generated fallback metrics (§4.3)
  src/fonts/ui_fonts.ts                                        ui.fonts (§4.4)
  src/icons/icon_names.g.ts                                    generated IconName union (§5.2)
  src/icons/toy_icon_element.ts                                <toy-icon> (§5.3)
  src/icons/icon_sprite.ts                                     ICON_SPRITE_URL, iconHref (§5.3)
  src/screens/default_focus.ts                                 default control rules (§13.4)
  src/input_device_attribute.ts                                data-toy-input (§13.4)
  src/localization/pseudo_locale.ts                            qps (§19.2)
  src/widgets/hud/hud_motion.ts                                count-up, pulse (§14)
  src/widgets/dialog_box.ts                                    dialogue box v2 view (§15.1)
  src/widgets/<area>_css.ts                                    per-area CSS modules (§2.3)
tools/ui/
  vendor_ui_assets.ts                                          deno task ui:vendor [--check] (§4.1, §5.1)
  icons.json                                                   icon list: lucide names + engine icons
  engine_icons/<name>.svg                                      engine icons, 24 px grid, MIT header
  font_metrics.ts                                              WOFF2 table reader for §4.3
  no_literal_colors_scan_test.ts                               the literal colour lint (§3.4)
packages/editor/src/
  workspace/                                                   layout model, store, migration, drag (§7)
  ui/icon.tsx, ui/tooltip.tsx, ui/icon_button.tsx              Studio primitives for panels
  shell/viewport_toolbar.tsx, shell/status_bar.tsx             §8
  history/history_panel.tsx                                    §11
  inspector/…                                                  §9 (changed)
  assets_panel/asset_grid.tsx                                  §10
  tools/tool_panels.tsx                                        host tool panels as EditorPanels (§12)
packages/engine/src/
  dev/tool_dock.tsx                                            Tool Dock outside Edit Mode (§12.3)
  dev/panels/profiler_panel.tsx                                the F3 panel (§12.2)
  screens/title_backdrop.ts, screens/loading_tips.ts           §13
  audio/audio_ui_sounds.ts                                     §15.3
  figures/figure_portrait.ts                                   §15.2
  settings/settings_migrations.ts                              v4 → v5 (§13.6)
tools/perf/download_budget.ts                                  §18
apps/sandbox/e2e/ui_overflow_probe.ts                          §19.3
```

Implementation note (A): the derived primitives are computed in `theme/theme_derived.ts` (OKLab
helpers in `theme/theme_colors.ts`); the lint's CSS extraction lives in
`tools/ui/literal_colors.ts`, read by `no_literal_colors_scan_test.ts`; the font measurement of §4.6
is `tools/perf/font_budget.ts`.

Implementation note (C): the profiler panel is plain DOM in `dev/panels/profiler_panel.ts` and the
Tool Dock is `dev/tool_dock.ts` (with `tool_dock_state.ts` and `tool_dock_css.ts`), not `.tsx`:
neither needs Preact, and plain DOM unit-tests on `FakeUiDocument` (the repository has no DOM shim
that runs Preact). The four panels are defined in `dev/panels/tool_panel_definitions.tsx` over
`dev/tool_panel.ts` (one host per panel); the former F3 rows are `dev/profiler_rows.ts` (was
`debug_overlay_panel.ts`); `installDevKeys` moved from `glue/ui_wiring.ts` to `glue/dev_keys.ts`.

Implementation note (D1): the control rules moved to `widgets/controls_css.ts` (the integrator
removed the `control_css.ts` re-export once nothing imported it); the focus ring rules are their own
module `focus_ring_css.ts`, mounted by the first Screen; loading rules are `widgets/loading_css.ts`
and tip cycling is `widgets/loading_tip_cycle.ts` in ui, with the tip keys and interval in
`engine/src/screens/loading_tips.ts`.

Implementation note (D2): every area style sheet mounts through the private `widgets/area_css.ts`
(`mountAreaCss`, `<style data-toyart-css="hud|toasts|dialogue">`); the HUD sheet is
`widgets/hud/hud_css.ts`, the typewriter `widgets/typewriter.ts`, and the portrait head framing
`packages/render/src/thumbnails/portrait_view.ts`.

Implementation note (B): `packages/editor/src/ui/ui_imports.ts` is the editor's one import point of
the Studio primitives of `@toyart/ui` (re-exports plus `asIconName`); the shell adds
`shell/tab_group_view.tsx`, `shell/panel_icons.ts` and `shell/action_button.tsx`, the inspector
`inspector/component_icons.ts`, and the history `history/command_labels.ts`.

Implementation note (C, D2, integration): `packages/procgen/src/cache/cache_namespaces.ts` lists
`GENERATION_CACHE_NAMESPACES` (`bake`, `impostor`, `figure`, `job`, `portrait`, `thumbnail`) and
derives `GenerationCacheNamespace` from it. IndexedDB `toyart-generation` goes from version 2 to 3
once, and that upgrade creates both the `portrait` (§15.2) and the `thumbnail` (§10) stores.

Implementation note (review): the history's command labels live in
`packages/editor/src/commands/command_labels.ts` (with `command_labels_test.ts`), not
`history/command_labels.ts` as note (B) of §2 implied.

### 2.2 Exports

`@toyart/ui` adds: `TOKEN_TIERS`, `SEMANTIC_TOKENS`, `COMPONENT_TOKENS`, `ANIMATED_TOKENS`,
`TOKEN_CONTRAST_PAIRS`, `contrastRatio`, `STUDIO_THEME`, `studioThemeCss`, `StudioVariant`,
`FontRole`, `UiFonts`, `FONT_FAMILIES`, `IconName`, `ICON_NAMES`, `ICON_SPRITE_URL`, `iconHref`,
`defineToyIcon`, `UiSoundEvent`, `PSEUDO_LOCALE`, `pseudoLocalize`, `InputDevice`. `UiRuntime`
gains `fonts` and `sounds` (§4.4, §15.3).

`@toyart/editor` adds: `Icon`, `IconButton`, `WorkspaceLayout`, `WorkspaceState`,
`BUILT_IN_WORKSPACE_LAYOUTS`, `HistoryEntry`; `EditorExtension` gains `workspaceLayouts`;
`EditorPanel` gains `icon` and `minSize`; `EditorHost` gains `toolPanels`, `status` and
`thumbnailCache` (§7, §8, §10, §12).

`@toyart/engine` adds: `game.figures.portrait` (§15.2), `game.frameRate.holdStill` (§13.2),
`DefaultScreensOptions.mainMenu.backdrop`, `DefaultScreensOptions.loadingTips` (§13).

Implementation note (A): `@toyart/ui` also exports `STUDIO_SCOPE`, `StudioPalette`, `tokensCss`,
`toyIcon`, `fontStack`, `FONT_LOAD_WAIT_S` and `FontFaceFile`.

Implementation note (D1): `@toyart/ui` also exports `ensureScreensCss`, `SCREENS_CSS` and
`PAUSE_BLUR_PX`; `MenuListItem` gains `icon` and `ScreenDefinition` gains `defaultFocus` (§13.4).

Implementation note (D2): `@toyart/ui` also exports `dialogBox`, `DialogBox`, `DialogBoxOptions`,
`DialogBoxChoice`, `typewriter`, `TYPEWRITER_CPS`, `TypewriterOptions`, `TypewriterWidget`,
`UI_SOUND_EVENTS` and `UiSounds`; `@toyart/engine` also exports the type `GameFigures` and
`PORTRAIT_SIZE_PX`.

Implementation note (B): `IconButton` also takes the optional props `disabled`, `tooltip` (text that
overrides the label) and `class`; `WorkspaceLayout` has an optional `hidden` list (§7).

Implementation note (integration): `EditorPanel.icon` is typed `IconName` (not `string`), so a Game
extension's tab icon is checked against the sprite at compile time. `HostToolPanel.icon` stays a
`string` as in §12.1; the editor maps it with `asIconName`, and an unknown name shows the title
only. The engine's `dev/studio_seam.ts` imports `studioThemeCss`, `iconHref` and `ICON_NAMES` from
`@toyart/ui` directly.

Implementation note (review): `STUDIO_THEME`, `studioThemeCss`, `StudioVariant`, `STUDIO_SCOPE` and
`StudioPalette` are exported from the new subpath `@toyart/ui/studio` (`packages/ui/studio.ts`), not
from the main entry of `@toyart/ui`. A bundler emits the `new URL(..., import.meta.url)` WOFF2 files
of every module in its graph, even one tree-shaking drops, so the Studio Theme must not be reachable
from the main entry (§2.3). The engine's `dev/studio_seam.ts` and the editor's `ui/ui_imports.ts`
import it from `@toyart/ui/studio`, which is in the Client import map and the base template client
`deno.json`.

### 2.3 Bundle

- Base CSS stays in `packages/ui/src/overlay/base_css.ts`, which only tokens and the layout of
  slots use. Each widget area gets its own CSS module (`hud_css.ts`, `dialogue_css.ts`,
  `toasts_css.ts`, `screens_css.ts`, `controls_css.ts`) mounted once by the first widget of that
  area, so streams do not share a CSS file and a Game pays only for the areas it uses.
- The Default Screens v2 code, the title backdrop and the loading tips stay in the opt-in
  `@toyart/engine/screens` entry; the dialogue box stays in `@toyart/engine/kit`.
- The Studio Theme, Inter, JetBrains Mono, the Tool Dock and every dev panel load only with the
  editor or the dev tools (dev and automation builds); `check_production_bundle.ts` keeps failing
  when a plain production build contains them.
- `check:bundle` cap stays 80 kB; the M22 target is eager growth ≤ 78 kB (TUNED) for the sandbox
  and the demo. A growth above 78 kB is fixed by a lazy split before the cap is touched.

Implementation note (integration): the old heart rules (`HEART_MASK`) and toast tone rules left
`overlay/base_css.ts`; they live only in `widgets/hud/hud_css.ts` and `widgets/toasts_css.ts`,
mounted by the first widget of the area. `base_css_test.ts` checks the public class names across
`BASE_CSS`, `HUD_CSS` and `TOASTS_CSS`.

Implementation note (integration): the generated font tables are built by a pure function and the
Studio component CSS is one template literal, so a production build without the editor or the dev
tools drops the Studio Theme (`check_production_bundle.ts` now forbids `data-toyart-studio`). The
Player font table and the `@font-face` writer load with the first `ui.fonts.load`
(`fonts/font_faces_lazy.ts`). `perf:check` may read `packages/ui/assets/fonts` for the font budget.
Measured after wave 1 (gzip, eager growth since M05): sandbox +88.7 kB and demo +86.0 kB, against
+76.2 kB and +74.3 kB on main before M22. Both are over the 78 kB target and the 80 kB cap, so
`check:bundle` fails. M22 adds about 34 kB of minified eager JavaScript, all of it in startup paths:
`tokens_css.ts` (4.0 kB), `hud_css.ts` (3.5), `ui_fonts.ts` (1.8), `loading_css.ts` (1.3),
`hud_motion.ts` (1.3), the icon element and name list (2.4), `toasts_css.ts` (1.1),
`figure_portrait.ts` with its errors (1.4), the focus modules (2.1), `ui_sounds` (1.3), the editor
status and thumbnail sources (0.9) and `pseudo_locale.ts` (0.5). Open for wave 2: a lazy split of at
least 9 kB (sandbox) and 8 kB (demo) gzip. Candidates are the toasts behind a lazy widget entry (as
the caption widgets), `game.figures.portrait`, the icon-name check behind TAE2027, the German engine
String Table, and the area style sheets as CSS assets instead of JavaScript strings.

Implementation note (P): wave 2 made the lazy splits of the wave 1 note: the German engine String
Table, the Pseudo-locale, the icon-name check (TAE2027) and the font error catalog; the HUD sheet,
the default loading view and the engine string list (it reads the English table instead of a copy);
toasts and speech bubbles behind facades (`ui.toasts` and `ui.speech` hand waiting items over once
their code loads); the mesh and texture Asset loaders (imported on the first load); and `/*
@__PURE__ */` on frozen tables. An internal Work Queue `ui-modules`
(`UiRuntimeInternal.modulesQueue`) counts these loads, and a browser Game waits for it before Frame
1, so the first Frame still has its fonts, HUD styles and strings. Until a module loads, the German
table and `qps` show English or raw text, HUD plates and bars are hidden by a pending rule,
`renderToyIcon` returns void and clears an unknown name asynchronously, and TAE2026 is built
asynchronously. Public API moves: `@toyart/ui` exports `ENGINE_ENGLISH_STRINGS`; `ToastHandle`,
`ToastOptions`, `UiToasts` and `TOAST_ICONS` come from `widgets/toast_types.ts`; `@toyart/engine`
takes `GameFigures` and `PORTRAIT_SIZE_PX` from `figures/game_figures.ts`.

Implementation note (integration, wave 2): Measured after the wave 2 merges (gzip, eager growth
since M05): sandbox +78.0 kB (402.0 kB) and demo +75.9 kB (390.1 kB), within the 80 kB cap and at or
under the 78 kB target; `perf:check` passes (sandbox eager +0.6 %, demo +0.8 % over their
baselines). Stream G's `__toyart.ui.openScreen` first pushed them to +83.6 kB and +81.8 kB: its
import edges from the lazy automation chunk into the default Screens and the kit dialogue made the
bundler (Vite 8, Rolldown) move the menu, slider, toggle and tab controls (about 6 kB) into eager
chunks. `automation_ui.ts` now loads `ui_case_states.ts` behind the literal build-flag condition of
`editor_loader.ts` (dev or automation builds only), so plain production builds do not contain it.
The sandbox has no margin left under the target; P measured further splits (dialog Screen ~0.9 kB,
group framing ~1.0 kB, input recording ~2.8 kB, open-world runtime ~3.4 kB, glyph shapes ~1.8 kB).

Implementation note (bundle split): the Input Recording code (recorder, replayer and the recording
checks) left the eager chunks: `@toyart/input`'s `recording/recording_loader.ts` loads
`recording_code.ts` with `import()`. The input Plugin starts the load when it is created and awaits
it in its Plugin `load`, so `game.start()` (and `createTestWorld`) resolve only once
`input.startRecording()`, `input.replay()` and `input.checkReplay()` run synchronously as before; a
call before that throws TAE3007 ("still loading its recording code"). The format constants moved to
`recording/recording_format.ts` (the Local Player stream replayer needs only those), and
`toyartVite()` marks `input_recording.ts`, `recording_checks.ts` and `recording_streams.ts` free of
side effects, since `mod.ts` re-exports `parseInputRecording` and a re-export alone otherwise makes
Rolldown put them in a chunk shared with eager code. `check:bundle` guards it with an `input
recording` entry in `LAZY_ENTRY_MARKERS`. Measured (gzip, eager growth since M05): sandbox +76.5 kB
(was +78.7 kB) and demo +74.4 kB (was +76.6 kB), under the 78 kB target.

Implementation note (review): `check_production_bundle.ts` fails when a plain build emits a file
whose name starts with `inter-`, `jetbrains-mono-` or `studio_font_faces`
(`STUDIO_FONT_ASSET_PREFIXES`), or a chunk named after `tool_dock` or `profiler_panel` (added to
`DEV_PANEL_MODULES`).

Implementation note (review): a browser Game waits for the `ui-modules` Work Queue before Frame 1
for at most `UI_MODULES_WAIT_S` = 3 s (TUNED, the same value as `FONT_LOAD_WAIT_S`;
`glue/ui_modules_wait.ts`) and logs once at info when the limit is hit. A module that arrives later
re-localizes or restyles in place.

## 3. Design tokens (UI-19)

### 3.1 Tiers

```ts
// packages/ui/src/theme/tokens.ts
/** The three token tiers (ADR 0137). */
export const TOKEN_TIERS = ["primitive", "semantic", "component"] as const;
export type TokenTier = typeof TOKEN_TIERS[number];

/** Semantic tokens: a role, read by component tokens and by Game CSS. Values are `var()` of primitives. */
export const SEMANTIC_TOKENS: readonly string[];
/** Component tokens: a part of a widget, read by component CSS only. Values are `var()` of semantic tokens. */
export const COMPONENT_TOKENS: readonly string[];
/** Tokens registered with `@property` because they animate (§3.6). */
export const ANIMATED_TOKENS: readonly AnimatedToken[];
export interface AnimatedToken {
  readonly name: string;
  readonly syntax: "<color>" | "<number>" | "<length>" | "<percentage>";
  readonly inherits: boolean;
  readonly initialValue: string;
}
```

- **Primitive** (`--toy-p-*`): raw values written by a theme source. Game UI Theme primitives are
  the eleven `ui.colors` keys (`--toy-p-panel`, `--toy-p-border`, `--toy-p-primary`, …), their
  derived depth and on-colours (`--toy-p-panel-depth`, `--toy-p-on-danger`, …), `--toy-p-radius-s|m|l`,
  `--toy-p-border-width`, `--toy-p-depth`, the font stacks and the shadow. Studio primitives are
  §6.1. Component CSS MUST NOT read a primitive directly.
- **Semantic** (`SEMANTIC_TOKENS`): every M05–M18 name keeps its name and meaning
  (`--toy-color-panel`, `--toy-color-text`, `--toy-color-on-primary`, `--toy-radius-m`,
  `--toy-font-body`, `--toy-text-scale`, `--toy-safe-*`, `--toy-gutter`, `--toy-text-min`,
  `--toy-touch-min`, `--toy-player-1..4`, …), plus these new ones:

  | Token                                                 | Game UI Theme value                                                | Meaning                           |
  | ----------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------- |
  | `--toy-color-surface-raised`                          | panel, OKLCH L +0.03 (derived primitive)                           | a card or row above a panel       |
  | `--toy-color-surface-sunken`                          | panel, OKLCH L −0.05                                               | a field or well inside a panel    |
  | `--toy-color-text-muted`                              | text mixed 35 % toward panel in OKLab, raised to 4.5:1             | secondary text                    |
  | `--toy-color-accent` / `--toy-color-on-accent`        | primary / on-primary                                               | the one accent (Studio: §6.1)     |
  | `--toy-color-selection`                               | focus at 30 % alpha over panel (derived, opaque)                   | selected rows                     |
  | `--toy-color-backdrop`                                | text at 55 % alpha                                                 | the dim behind modal Screens      |
  | `--toy-color-plate` / `--toy-color-on-plate`          | text at 72 % alpha / panel                                         | HUD plates over the 3D view (§14) |
  | `--toy-color-axis-x` / `-y` / `-z`                    | danger / success / secondary                                       | vector components (Studio: §6.1)  |
  | `--toy-space-1` … `--toy-space-8`                     | 4, 8, 12, 16, 20, 24, 32, 40 px × `--toy-density` (1)              | the 4 px grid                     |
  | `--toy-text-xs` / `-s` / `-m` / `-l` / `-xl` / `-xxl` | 14, 16, 18, 22, 28, 40 px, each × `--toy-text-scale`, ≥ min        | type scale                        |
  | `--toy-font-ui` / `--toy-font-mono`                   | body stack / JetBrains Mono stack                                  | Studio text / numbers and code    |
  | `--toy-motion-fast` / `-base` / `-slow`               | 120 / 220 / 360 ms; 0 ms under reduced motion                      | durations (principles §11.2)      |
  | `--toy-ease-out-back` / `--toy-ease-snappy`           | `cubic-bezier(0.34, 1.56, 0.64, 1)` / `cubic-bezier(0.2, 0, 0, 1)` | easings                           |
  | `--toy-focus-ring-width` / `--toy-focus-ring-offset`  | 3 px (4 px in high contrast) / 3 px                                | the one focus ring                |

- **Component** (`COMPONENT_TOKENS`): `--toy-button-bg`, `--toy-button-fg`, `--toy-button-border`,
  `--toy-button-depth`, `--toy-panel-bg`, `--toy-panel-fg`, `--toy-panel-border`, `--toy-field-bg`,
  `--toy-field-fg`, `--toy-field-border`, `--toy-tab-fg`, `--toy-tab-active-fg`,
  `--toy-tab-active-bar`, `--toy-hud-plate-bg`, `--toy-hud-plate-fg`, `--toy-hud-fill`,
  `--toy-dialog-plate-bg`, `--toy-dialog-plate-fg`, `--toy-toast-bg`, `--toy-toast-fg`,
  `--toy-tooltip-bg`, `--toy-tooltip-fg`, `--toy-focus-ring-color`, `--toy-scrollbar-thumb`. A
  widget area MAY add component tokens; each new one is added to `COMPONENT_TOKENS` and is
  defined in `tokens_css.ts`.

### 3.2 Game UI Theme writes primitives

- `theme_writer.ts` writes `--toy-p-*` instead of the semantic names. `tokens_css.ts` defines every
  semantic token as `var(--toy-p-…)` on `[data-toyart-overlay]`, so `getComputedStyle` of
  `--toy-color-primary` still returns the preset colour and a Game that sets
  `--toy-color-primary` on the Overlay root still overrides it (test in `tokens_test.ts`).
- The derived primitives of §3.1 are computed in OKLCH in `theme_colors.ts` with the existing
  gamut mapping; `--toy-color-text-muted` is raised in L until it reaches 4.5:1 on panel.
- High contrast (M18) keeps its attribute and rules; it MAY override semantic tokens under
  `[data-toy-high-contrast="true"]` in `tokens_css.ts`.
- The writer's "only changed variables, ≤ 1 write per variable per Frame" and "0 B per Frame after
  warm-up" guarantees stay (existing tests keep passing with the new names).

Implementation note (A): the writer no longer emits `--toy-glyph-bg` / `--toy-glyph-accent`; they
are semantic tokens over primitives. The keys of `UI_THEME_VARIABLES` / `themeVariables` are renamed
to `--toy-p-*`. Game axis colours are moved in lightness until they reach 3:1, and `selection` and
`text-muted` are pulled until their pairs pass.

### 3.3 `tokens_css.ts`

```ts
/** Semantic + component tier definitions for one scope selector, plus @property rules (once per document). */
export function tokensCss(scope: string): string;
```

`BASE_CSS` includes `tokensCss("[data-toyart-overlay]")`; the Studio CSS includes
`tokensCss("[data-toyart-studio]")` after the Studio primitives (§6.2).

Implementation note (A): extra semantic tokens `--toy-color-caption-fg` / `-bg`, `--toy-color-fade`,
`--toy-density` and the `--toy-glyph-*` tokens. The Game's static primitives come from
`gamePrimitivesCss(scope)`. Text sizes `xs`..`xxl` are clamped to at least `--toy-text-min`; Studio
`xxl` is 22 px. `--toy-hud-fill` is registered as `<number>` with initial value 1. `@property` rules
are emitted by every `tokensCss` call (the duplicates are identical), and the Studio Theme overrides
`--toy-p-backdrop`.

### 3.4 Literal colour lint

`tools/ui/no_literal_colors_scan_test.ts` (runs in `deno task test`) reads every `.ts` and `.tsx`
file, tests and benches excluded, under:

- `packages/ui/src/`
- `packages/engine/src/screens/`, `src/kit/`, `src/dev/`, `src/local_coop/`, `src/touch/`
- `packages/editor/src/`
- the `src/ui/` folders of `apps/demo`, `apps/examples`, and every template's `client/src/ui/`

It extracts CSS text (template literals assigned to a `*_CSS` constant or returned from a
`*Css` function, `style="…"` and JSX `style={{…}}` values, and `.style.<prop> =` assignments) and
fails with the file, line and literal on every literal colour of invariant 1. Allow-listed
token-definition files: `theme/tokens_css.ts`, `theme/studio_theme.ts`, `theme/theme_colors.ts`,
`theme/high_contrast.ts`, `local/local_player_colors.ts`, `glyphs/glyph_templates.ts` (SVG glyph
art) and `tools/ui/engine_icons/`. Inline `style` with a colour is also a lint failure in the dev
panels (§12.4 removes them).

Implementation note (A): the scanner treats every literal in a file whose name contains `css` as
CSS, on top of the extraction rules above.

Implementation note (integration): `NOT_YET_CLEAN` is empty after wave 1: the editor
(`editor_css.ts`, `editor_panels_css.ts`) and the engine dev tools are token-only, and the Screens,
kit, widget, local co-op, touch, demo, examples and template folders were already clean. D1's
`screens_css.ts`, `loading_css.ts`, `controls_css.ts` and `focus_ring_css.ts` are covered through
`packages/ui/src/`.

Implementation note (B, D2): literal colours remain outside CSS, where the extraction rules do not
look: the gizmo SVG `fill`/`stroke` attributes, `AXIS_COLORS` and `EDITOR_ACCENT` in `snapping.ts`
(debug draw), the World Map canvas, the brush and Level-settings debug colours, and
`BUILD_GHOST_COLORS` (a 3D mesh colour in the kit's building plugin).

### 3.5 Contrast test

```ts
// packages/ui/src/theme/token_contrast.ts
export interface TokenContrastPair {
  readonly fg: string; // semantic token
  readonly bg: string; // semantic token
  /** 4.5 for text, 3 for large text (≥ 24 px, or ≥ 18.66 px bold) and UI parts. */
  readonly min: 4.5 | 3;
  readonly sources?: readonly ("game" | "studio")[]; // default both
}
export const TOKEN_CONTRAST_PAIRS: readonly TokenContrastPair[];
/** WCAG 2.2 contrast of two opaque sRGB colours. */
export function contrastRatio(fg: string, bg: string): number;
```

Pairs (at least): text/panel, text/surface-raised, text/surface-sunken, text-muted/panel,
text-muted/surface-raised, on-accent/accent, on-primary/primary, on-secondary/secondary,
on-danger/danger, on-success/success, on-warning/warning (all 4.5 for Studio, 3 for game button
labels, which are large text, M05 §6), border/panel 3, focus/panel 3, focus/surface-sunken 3,
on-plate/plate 4.5, text/selection 4.5, axis-x|y|z/surface-sunken 3.
`theme/token_contrast_test.ts` resolves every pair for diorama and storybook (normal and high
contrast, every colour vision mode that changes UI colours) and for Studio dark and light, and
fails naming source, variant, pair, ratio and minimum.

Implementation note (A): translucent tokens are composited over the panel before they are measured.
Colour vision modes do not change UI colours, so they are not iterated separately.

### 3.6 Animated tokens

`ANIMATED_TOKENS` at least: `--toy-button-bg` (`<color>`), `--toy-hud-fill` (`<number>`, 0..1),
`--toy-focus-ring-color` (`<color>`). `tokensCss` emits one `@property` rule per entry; component
CSS transitions those tokens instead of `background-color`.

Implementation note (integration): the M16 button press transitioned `box-shadow`; it now
transitions `transform` and `--toy-button-bg` (registered), and the pending exception in
`hud_motion_scan_test.ts` (which checks that UI motion animates only `transform`, `opacity` and
`ANIMATED_TOKENS`) is gone.

## 4. Bundled fonts (UI-20)

### 4.1 Vendoring

`deno task ui:vendor` (`tools/ui/vendor_ui_assets.ts`) reads the pinned packages from Deno's npm
cache (root `deno.json` imports `"@fontsource-variable/nunito": "npm:@fontsource-variable/nunito@5.3.1"`
etc.; nothing imports them at runtime) and writes:

| Family (CSS name)            | Package folder               | Subsets vendored                                                     | Roles         |
| ---------------------------- | ---------------------------- | -------------------------------------------------------------------- | ------------- |
| `Nunito`                     | `nunito`                     | latin, latin-ext, cyrillic, cyrillic-ext, vietnamese (those shipped) | display, body |
| `Atkinson Hyperlegible Next` | `atkinson-hyperlegible-next` | latin, latin-ext (those shipped)                                     | readable      |
| `Inter`                      | `inter`                      | latin, latin-ext, cyrillic, greek (those shipped)                    | ui (Studio)   |
| `JetBrains Mono`             | `jetbrains-mono`             | latin, latin-ext                                                     | mono (Studio) |

- Weight axis only (`wght`, normal style). Files keep their package names; each family folder
  gets `OFL.txt` copied from the package's `LICENSE`.
- It writes `font_faces.g.ts` (§4.2) and `font_metrics.g.ts` (§4.3), then formats them.
- `--check` regenerates in memory and fails (TAE9728) when any vendored file, licence or generated
  file differs; `deno task ui:vendor --check` runs in `ci:static`, and `codegen:check` does not
  change.

### 4.2 Faces

```ts
// packages/ui/src/fonts/font_faces.g.ts (generated)
export type FontRole = "display" | "body" | "readable" | "ui" | "mono";
export interface FontFaceFile {
  readonly family: string;
  readonly subset: string;
  /** `new URL("../../assets/fonts/…", import.meta.url).href`, a literal path per file. */
  readonly url: string;
  readonly unicodeRange: string;
  readonly weight: string; // "200 1000" etc., from the package's CSS
  /** True for the Latin subset: preloaded. */
  readonly preload: boolean;
}
export const PLAYER_FONT_FILES: readonly FontFaceFile[]; // Nunito, Atkinson Hyperlegible Next
export const STUDIO_FONT_FILES: readonly FontFaceFile[]; // Inter, JetBrains Mono (separate module)
```

`STUDIO_FONT_FILES` lives in `studio_font_faces.g.ts`, imported only by the Studio Theme, so the
Player bundle never references Studio fonts. Every face uses `font-display: swap`.

Font stacks (written as primitives by both theme sources; the Style Presets change their `ui`
values to these):

```text
--toy-font-display / --toy-font-body: "Nunito", "Nunito Fallback", system-ui, sans-serif
--toy-font-readable: "Atkinson Hyperlegible Next", "Atkinson Hyperlegible Next Fallback", system-ui, sans-serif
--toy-font-ui:   "Inter", "Inter Fallback", system-ui, sans-serif        (Studio)
--toy-font-mono: "JetBrains Mono", "JetBrains Mono Fallback", ui-monospace, monospace
```

Display text uses weight 800 (TUNED), body 400/700, Studio 400/600.

Implementation note (A): display text (headings, HUD text, buttons) uses weight 800 in the base CSS
(`DISPLAY_FONT_WEIGHT`).

### 4.3 Fallback metrics

For each family, `font_metrics.g.ts` holds `{ sizeAdjust, ascentOverride, descentOverride,
lineGapOverride }` as percentages, computed by `tools/ui/font_metrics.ts` from the Latin file's
`head.unitsPerEm`, `hhea` ascender/descender/lineGap and `OS/2.xAvgCharWidth` against Arial's
metrics (unitsPerEm 2048, xAvgCharWidth 904; JetBrains Mono against Courier New: 1229), the
method of the common capsize-style fallback calculation. The fallback face is
`@font-face { font-family: "<Family> Fallback"; src: local("Arial"), local("Helvetica"), local("Liberation Sans"), local("Arimo"); … }`
(`local("Courier New"), local("Liberation Mono"), local("Cousine")` for mono).

### 4.4 Loading

```ts
// packages/ui/src/fonts/ui_fonts.ts; UiRuntime.fonts
export interface UiFonts {
  /** Inserts the @font-face rules for `roles` (once) and starts loading their preload files. */
  load(roles: readonly FontRole[]): Promise<void>;
  /** `document.fonts.check` for a role's family at 16 px with a Latin sample. */
  check(role: FontRole): boolean;
  /** Files of loaded roles whose load failed (the fallback stays in use). */
  readonly failed: readonly string[];
}
```

- `createGame` (browser) calls `ui.fonts.load(["display", "body"])` at startup, adds
  `<link rel="preload" as="font" type="font/woff2" crossorigin>` for the preload files, and
  registers the Work Queue `fonts` (M24 §3) until they settle. The readable role loads when the
  readable-font setting is on; Studio roles load with the Studio Theme.
- The loading Screen waits for `fonts` with the Level (it is part of first playable), at most
  `FONT_LOAD_WAIT_S` = 3 s (TUNED); after that the fallback shows and the swap happens later.
- A failed file logs TAE2026 once and keeps the fallback.
- Headless (no `document.fonts`): `load` resolves at once, `check` returns false.

Implementation note (A): `UiRuntimeInternal.fontsQueue` is the `fonts` Work Queue; it stays
registered for the Game's lifetime instead of being unregistered once it settles. `ui.fonts.load`
adds preload links for every role it loads. Only startup waits for the fonts
(`engine/src/glue/font_wiring.ts`, at most `FONT_LOAD_WAIT_S` before the first Frame); the loading
Screen does not wait for `fonts` yet (open for wave 2).

Implementation note (P): the loading Screen now waits for the `fonts` Work Queue after a Level load,
at most `FONT_LOAD_WAIT_S` (`engine/src/glue/loading_source.ts`); fonts loading on their own (a
readable-font switch, the Studio Theme) never show it.

Implementation note (review): the editor shell and the Tool Dock call `ui.fonts.load(["ui",
"mono"])` when they mount (the editor through the optional `EditorUi.fonts`), so `check`, `failed`,
TAE2026 and the `fonts` Work Queue cover the Studio roles. `studioThemeCss()` still carries the
Studio `@font-face` rules; the same files are referenced twice, which is harmless. The fonts part's
`dispose` (Game stop) removes the `<style>`/`<link>` elements it inserted into `document.head`, and
a load that settles after dispose inserts nothing.

Implementation note (review): Studio roles (`ui`, `mono`) load the file table that
`studioThemeCss()` registers (internal `registerStudioFontFiles`); `ui_fonts.ts` never imports
`studio_font_faces.g.ts`. Until the Studio Theme CSS is built, a Studio role keeps its fallback
face.

### 4.5 Layout shift

`fonts.e2e.ts` (new, in the `capture-hello-quality` smoke shard) opens the sandbox title with the
network cache disabled, records `layout-shift` entries from navigation to `fonts.ready` plus one
Frame, and asserts the cumulative score ≤ 0.01 and `document.fonts.check` true for every Player
role, and for the Studio roles after F1.

### 4.6 Font budget

`budgets.json` gains `limits.fonts`:

```json
"fonts": { "preloadBytes": 81920, "playerLatinBytes": 163840, "studioLatinBytes": 204800 }
```

(TUNED; set to the vendored sizes + 10 % in the same change.) `perf:check` sums the vendored
files from `packages/ui/assets/fonts/` (WOFF2 is already compressed: bytes, not gzip) and fails with
TAE9718 above a limit. Fonts are outside the 80 kB eager JS cap and inside the First Playable Set
(§18).

Implementation note (A): the measurement is `tools/perf/font_budget.ts`, used by `perf_check.ts` and
`font_budget_test.ts`.

## 5. Icon sprite (UI-21)

### 5.1 Build

- `tools/ui/icons.json`: `{ "lucide": ["play", "pause", "settings", …], "engine": ["kit-brush", …] }`,
  about 80 Lucide names plus the engine icons (at least `kit-brush`, `grass-brush`,
  `terrain-brush`, `generator`, `recipe`, `style-zone`, `room`, `chunk`, `toy-figure`,
  `impostor`, `music-zone`, `checkpoint`, `spawner`, `prefab`, `level`).
- Engine icons are `tools/ui/engine_icons/<name>.svg`: 24 × 24 viewBox, 2 px round strokes,
  `stroke="currentColor"`, `fill="none"`, and a first-line comment
  `<!-- ToyArtEngine icon, MIT License -->`.
- `deno task ui:vendor` also builds `packages/ui/assets/icons/toy-icons.svg`: one
  `<symbol id="toy-icon-<name>" viewBox="0 0 24 24">` per icon, with the Lucide ISC notice and the
  engine MIT notice as XML comments at the top, copies `LICENSE-lucide.txt`, and generates
  `icon_names.g.ts`. `--check` also fails (TAE9729) on an engine icon without its header, a name
  in two sources, or an icon outside the 24 px grid.

Implementation note (H): `tools/ui/icons.json` maps engine icon names to Lucide file names (an
object such as `"alert-triangle": "triangle-exclamation-point"`), not the plain name list above;
`docs/ui-design.md` only says to list a new icon there. The sprite has no gear, flower or log-out
icon: the demo's parts counter uses `settings`, the topdown flower counter `sparkles`.

### 5.2 Names

```ts
// packages/ui/src/icons/icon_names.g.ts (generated)
export const ICON_NAMES: readonly IconName[];
export type IconName = "play" | "pause" | /* … */ "kit-brush";
```

### 5.3 Use

```ts
// packages/ui/src/icons/icon_sprite.ts
/** Hashed URL of toy-icons.svg (`new URL(…, import.meta.url).href`). */
export const ICON_SPRITE_URL: string;
/** `${ICON_SPRITE_URL}#toy-icon-${name}`. */
export function iconHref(name: IconName): string;

// packages/ui/src/icons/toy_icon_element.ts
/** Defines <toy-icon> once per window (called by the Overlay mount). */
export function defineToyIcon(win?: Window): void;
```

- `<toy-icon name="play"></toy-icon>` renders an inline `<svg aria-hidden="true" focusable="false">
  <use href="…#toy-icon-play"></use></svg>`, 1em square, `currentColor`. With `label="…"` it
  becomes `role="img"` with that `aria-label`. An unknown name renders nothing and logs TAE2027
  once per name (dev and automation builds).
- The editor's `Icon({ name, label?, size? })` renders the same markup in Preact.
- The DOM writer's `toyIcon(name)` helper (ui widgets) creates the element.

Implementation note (A): TAE2027 is logged in every build, once per name per window; the `toyIcon`
helper logs on every call.

## 6. Studio Theme (EDT-27)

### 6.1 Primitives

```ts
// packages/ui/src/theme/studio_theme.ts
export type StudioVariant = "dark" | "light";
export interface StudioPalette {
  readonly [primitive: `--toy-p-${string}`]: string;
}
export const STUDIO_THEME: Readonly<Record<StudioVariant, StudioPalette>>;
/** Studio primitives for `[data-toyart-studio="<variant>"]`, the tokens, the Studio fonts and the shared Studio component CSS. */
export function studioThemeCss(): string;
```

- Dense neutral greys (OKLCH chroma ≤ 0.01) for panel, raised, sunken and border; one accent
  (dark: amber `#FFB020`; light: a darker amber that meets 3:1 on the light panel, TUNED); focus
  ring in the accent; danger, warning, success; axis colours.
- Type: `--toy-font-ui` Inter; sizes 11 (labels in dense rows only, never body), 12 (default),
  13, 15, 18 px (TUNED); Studio text does not follow the Player's text scale.
- Spacing: the 4 px grid (`--toy-density` 1); rows 24 px, toolbar buttons 28 px, tab strip 28 px.
- One focus ring: 2 px accent, 1 px offset, on `:focus-visible` and on every element focused while
  `data-toy-input` is `keyboard` or `gamepad`.
- Buttons are icon buttons with a tooltip that shows the label and the shortcut (§8.3).

### 6.2 Application

- `[data-toyart-studio="dark"|"light"]` is set on the editor root, on the Tool Dock and on the
  F3 panel root; their CSS is `studioThemeCss()` plus the area's own component CSS, every selector
  scoped under `[data-toyart-studio]`.
- The editor's `--editor-*` custom properties are removed; `editor_css.ts` reads only semantic and
  component tokens.
- The variant comes from `WorkspaceState.theme` (§7.2): `"dark" | "light" | "system"`;
  `system` follows `prefers-color-scheme`. The command `editorToggleTheme` switches dark and light.

Implementation note (C): the Tool Dock and the F3 panel take `data-toyart-studio` from the `theme`
of `toyart.<project>.editor.workspace` (dark when absent).

## 7. Docking workspace and Workspace Layouts (EDT-28)

### 7.1 Document

```ts
// packages/editor/src/workspace/workspace_layout.ts
export type DockSide = "left" | "right" | "bottom";

export interface WorkspaceLayout {
  /** camelCase, unique; built-ins are `level`, `terrain`, `debug`. */
  readonly name: string;
  /** String shown in the layout switcher. */
  readonly title: string;
  readonly docks: Readonly<Record<DockSide, DockArea>>;
}
export interface DockArea {
  /** px across the dock (width for left/right, height for bottom). */
  readonly size: number;
  readonly collapsed: boolean;
  /** Tab groups split along the dock's long axis, in order. */
  readonly groups: readonly TabGroup[];
}
export interface TabGroup {
  /** Stable within the layout ("g1", …). */
  readonly id: string;
  readonly panels: readonly string[];
  readonly active: string | null;
  /** Share of the dock's long axis (the groups of a dock sum to 1). */
  readonly share: number;
}

// packages/editor/src/workspace/workspace_state.ts
export interface WorkspaceState {
  readonly type: "workspaceState";
  readonly formatVersion: 1;
  readonly active: string;
  /** The Player's arrangement per layout name (absent: the layout's definition). */
  readonly layouts: Readonly<Record<string, WorkspaceLayout>>;
  readonly theme: "dark" | "light" | "system";
  /** Collapsed inspector sections, by Component name (§9). */
  readonly collapsedSections: readonly string[];
  /** Asset browser view (§10). */
  readonly assets: { readonly view: "grid" | "list"; readonly tile: number };
}
export const BUILT_IN_WORKSPACE_LAYOUTS: readonly WorkspaceLayout[];
```

- Stored canonical (`formatDocument`) in `localStorage["toyart.<project>.editor.workspace"]`
  (headless: memory). Migrations live in `workspace_migrations.ts` with fixtures under
  `workspace/testdata/`; the first read migrates the M08 `toyart.editor.layout` value (dock sizes,
  collapsed flags, hidden panels) into the `level` layout and deletes the old key.
- A stored state that fails validation logs TAE9615 and is replaced by the defaults; a newer
  `formatVersion` is left untouched and the session uses memory storage (the settings rule).
- A panel no group names is placed by its `EditorPanel.dock` into that dock's last group (a new
  group when the dock has none). A group whose panels are all unknown is dropped on read.
- Built-ins: `level` (left: Hierarchy | Levels | Layers; right: Inspector | Style | Physics, History;
  bottom: Assets | Problems | Console), `terrain` (left: Hierarchy; right: Terrain brush |
  Generation, Inspector; bottom: Assets, World Map), `debug` (right: Dev Tools | Network,
  Profiler; bottom: Console | Problems). Names of panels that a session does not have are skipped.
- `EditorExtension.workspaceLayouts?: readonly WorkspaceLayout[]` adds Game-defined layouts
  (TAE9616 on a name clash or an invalid layout, naming the extension).

Implementation note (H): without a Project name the editor stores its Workspace State under
`toyart.default.editor.workspace` (`workspace_store.ts`), while the Tool Dock uses `game` for its
own key and for the theme it reads (`toyart.game.tooldock`, `toyart.game.editor.workspace`;
`tool_dock_state.ts`, `browser_game_handle.ts`). In that case the Tool Dock does not follow the
editor's theme. The upgrade page documents both fallbacks as the code has them (open).

### 7.2 Behaviour

- **Drag:** a tab drags with the pointer (4 px threshold). Drop targets: a tab strip (join the group
  at the pointer's index), the outer 30 % of a group along the dock's long axis (split: a new group
  before or after, taking half the share), an empty or collapsed dock (a new group; the dock
  expands). Esc cancels. The drop preview is an outline in `--toy-color-accent`.
- **Keyboard:** each tab has a context menu (Shift+F10 or the tab's ⋯ button) with "Move to left
  dock / right dock / bottom dock" and "Close panel"; the result is the same as a drop.
- **Resize:** dock edges and the splitters between groups resize with the pointer and with arrow
  keys when focused (8 px per press, 32 px with Shift); dock size clamps 120–900 px, a group share
  to ≥ 80 px.
- **Persist:** every change writes the active layout into `WorkspaceState.layouts` (at most once
  per 250 ms, and on `pagehide`). A reload restores the arrangement and the active tabs.
- **Switch:** the toolbar's layout switcher and the palette commands `editorWorkspace.<name>`
  activate a layout; switching keeps each layout's own arrangement.
- **Reset:** the command `editorWorkspaceReset` ("Reset Workspace Layout") replaces the active
  layout's stored arrangement with its definition.
- **Hotkeys:** Ctrl+1/2/3 switch to `level`/`terrain`/`debug` (TUNED, through Editor Actions).

Implementation note (B): `WorkspaceLayout` has an optional `hidden` list of panels deliberately left
off a layout (the collapsed left dock of `debug`), so `resolveLayout` does not add them back. The
built-in `terrain` layout names a `generation` panel that does not exist yet, so `resolveLayout`
drops it. The Ctrl+1/2/3 Actions (`editorWorkspaceLevel`, `editorWorkspaceTerrain`,
`editorWorkspaceDebug`) use the editor's default action bindings and are not declared in the editor
Binding Context of `@toyart/input`.

Implementation note (P): the three Workspace Actions `editorWorkspaceLevel`,
`editorWorkspaceTerrain` and `editorWorkspaceDebug` (Ctrl+1/2/3) are now declared in the editor
Binding Context of `@toyart/input` (they were its only undeclared editor Actions), with
`engine.action.*` names in `packages/ui/strings/en` and `de`; this supersedes the last sentence of
note (B).

Implementation note (review): the built-in `terrain` and `debug` layouts (built by `focusedLayout`)
set `hidden` to every built-in panel (`BUILT_IN_PANEL_NAMES`) their groups do not name, so they
resolve to the documented groups only. Game extension panels are not hidden and still join their
home dock. Hidden panels come back through their 'Show <panel>' palette command or a tool hotkey.

Implementation note (review): `resolveLayout` clamps each dock's size to 120-900 px on every
resolve, so a stored out-of-range size is clamped rather than reported as TAE9615.
`readWorkspaceState` likewise clamps `assets.tile` to 64-160 px.

Implementation note (review): `EditorPanel.minSize`: while the panel is the active tab of a group in
a dock, the resolved dock size is at least its `minSize` (capped at 900 px). A resize below it is
stored as dragged, but the dock still shows at `minSize`. Group shares along the dock are
unaffected, since `minSize` is 'across its dock'. `PanelSlot` gains the optional `minSize`, and
`clampDockSize(size, minPx?)` gains the optional lower bound.

## 8. Viewport toolbar and status bar (EDT-29)

### 8.1 Viewport toolbar

An icon toolbar floating at the viewport's top-left (`role="toolbar"`, arrow-key roving focus):
tools (select, move, rotate, scale, and extension tools with their icon), space (local/world),
snap (toggle plus step menu), camera view (perspective, top, front, side, focus selection),
Quality preview (`low` … `ultra`, the editor's preview only), Style preview (each registered Style
Preset). The top toolbar keeps file-level actions (Level ▾, Save, Play, Play from here, undo/redo,
layout switcher, command palette) as icon buttons.

Implementation note (integration): the toolbar's Quality menu lists the Qualities in a local,
exhaustive record. The editor imports `@toyart/render` for types only: a value import of
`QUALITY_LEVELS` pulled the backend and three.js into the editor's import graph (M08 E7).

Implementation note (B): extension tools have no icon field, so the toolbar maps tool names to icons
through a `TOOL_ICONS` table (fallback `brush`). The snap control is a multiplier menu
(`SNAP_SCALES` applied to the M08 steps), not per-axis step inputs. The Style preview lists only the
shipped presets (`SHIPPED_PRESET_IDS`).

### 8.2 Status bar

A 24 px bar under the docks: selection count, snap state, Quality, fps (1 s average), connection
(offline / connecting / online with RTT), unsaved changes (the dirty marker and `sinceSave`),
background jobs (the sum of pending Work Queues, with a tooltip listing them).

```ts
// packages/editor/src/host.ts
export interface EditorHost {
  // … M08–M21 members
  /** Read each animation frame by the status bar (engine: profiler, quality, room, work registry). */
  readonly status: EditorStatusSource;
}
export interface EditorStatusSource {
  fps(): number;
  quality(): string;
  connection(): { readonly state: "offline" | "connecting" | "online"; readonly rttMs?: number };
  jobs(): readonly { readonly name: string; readonly pending: number }[];
}
```

Implementation note (C): `EditorStatusSource.jobs()` returns only Work Queues with `pending > 0`;
`connection()` is `online` only for Room status `connected`, with `rttMs` only when it is finite;
fps is the mean over 1 s.

### 8.3 Tooltips

`IconButton({ icon, label, action?, onClick, pressed? })`: a `<button aria-label=label>` with a
tooltip (`role="tooltip"`, `aria-describedby`) after 500 ms hover or at once on keyboard focus,
showing the label and the action's current binding ("Move (W)"). Every icon-only control in the
editor and the dev tools uses it.

Implementation note (B): see §2.3 for the extra `IconButton` props.

## 9. Inspector v2 (EDT-30)

- **Sections:** one collapsible section per Component (a `<details>`-like button header with the
  Component's icon, name, a reset-Component menu and the remove action). Collapsed state is per
  Component name in `WorkspaceState.collapsedSections`. Icons: `COMPONENT_ICONS` in
  `inspector/component_icons.ts` (unknown: `box`).
- **Search:** a search box at the top filters fields by label and path (case-insensitive);
  sections without a match hide; Esc clears.
- **Scrub:** dragging a number field's label horizontally scrubs the value (step: the schema's
  `step`, else 1 for integers and 0.01 for numbers; Shift ×10, Alt ×0.1; clamped to min/max). One
  scrub is one gesture (`beginGesture`), so one undo step.
- **Vectors:** vec2/vec3/quat inputs carry a per-axis colour bar (`--toy-color-axis-x|y|z`) and
  each axis scrubs.
- **Mixed values:** with several Entities selected, the inspector shows the Components all of them
  have. A field whose values differ shows the mixed state (an em dash placeholder,
  `data-mixed="true"`, `aria-label` "<field>: mixed"). Setting it writes the value to every
  selected Entity in one `compositeCommand` labelled
  `Set <Component>.<path> on <n> Entities` (one Entity: `Set <Component>.<path>`).
- **Colours:** a colour field with Palette Slots opens a popover with the slots of the active
  Style Preset (swatch + slot id, keyboard navigable) and a hex input; `hex` fields show only the
  hex input. The swatch shows the resolved colour of a slot reference.
- **Reset:** a field whose value differs from its schema default shows a reset button
  (`rotate-ccw`); it writes the default with the label `Reset <Component>.<path>`.

Implementation note (B): 'Reset Component' is one icon button per section, not a menu. The colour
popover reuses the field's text input as its hex input.

Implementation note (review): on a multi-Entity selection, Add Component adds only to the Entities
that lack the Component (`addComponentCommand` in `inspector/mixed_values.ts`). A single add is
labelled 'Add <Component>' (it was 'Set <Component>'), several are labelled 'Add <Component> to <n>
Entities'. A quat axis edit and list '+' compute each Entity's value from its own data. List '×' is
disabled while the selected Entities' lists differ, and the list legend shows '(mixed)'.

## 10. Asset browser grid (EDT-31)

- A grid of tiles (thumbnail, name, type icon) with a list toggle; tile size 64–160 px (slider,
  stored in `WorkspaceState.assets`). Filters by type (chips) and by tag (from the Asset
  Manifest's aliases and folder), plus the existing search.
- Drag a tile into the viewport: the M08 drop flow.
- Thumbnails for meshes, Prefabs, Recipes, Toy Figures and textures. `ThumbnailTarget` gains
  `{ readonly recipe: string; readonly seed: number }` and
  `{ readonly toyFigure: { archetype: "humanoid" | "critter"; seed: number } }` (render package).
- Cache: the session map stays; behind it
  `EditorHost.thumbnailCache?: { get(key: string): Promise<Blob | undefined>; put(key: string, png: Blob): Promise<void> }`,
  which the engine backs with the Generation Cache (`toyart-generation`, kind `thumbnail`, key
  `<asset content hash or recipe@version:seed>:<THUMBNAIL_VERSION>`). A thumbnail rendered once
  is not rendered again after a reload (test: a counting fake renderer).
- Only tiles on screen render (the M11 observer rule).

Implementation note (B): the editor does not import render, so `ContentRendererLike.thumbnail` and
`EditorHostLike` take an editor-local mirror of the M22 target (`ContentThumbnailTarget`) and the
optional `thumbnailCache`. A Recipe Asset's tile renders `{ recipe: <library name>, seed: 0 }` keyed
by its content hash; `recipeThumbnailKey` exists for shipped Recipes. Toy Figures have no Asset
type, so the grid shows none. Recipe thumbnails are generated on an 8 m square, capped at 256
instances (TUNED); without the procgen Plugin a Recipe or Toy Figure thumbnail fails with
`renderErrors.captureFailed`. `paletteFrameOf` in `backend_parts.ts` is exported.

Implementation note (C): the engine's `thumbnailCache` is the Generation Cache namespace `thumbnail`
(§2.1 note).

Implementation note (H): no texture thumbnails are rendered either; the grid renders mesh, Prefab
and Recipe thumbnails (`assets_panel/thumbnail_cache.ts`), and the docs describe that.

Implementation note (review): the persistent thumbnail key is `<hash>[+<16-hex digest of sorted
transitive dependency hashes>][+<generator>@<version>]:<THUMBNAIL_VERSION>`. Prefabs fold in their
manifest dependencies and Recipe Assets their Generator (the pinned `generatorVersion`, else the
registered version). `assetThumbnailKey` gains an optional second argument, with the new exports
`thumbnailDependencies` and `recipeGeneratorTag` in `thumbnail_cache.ts`.

## 11. Labelled undo history (EDT-32)

```ts
// packages/editor/src/commands/command.ts (additions)
export interface HistoryEntry {
  readonly label: string;
  /** 1-based position after this entry ran. */
  readonly position: number;
}
export interface CommandStack {
  // … M08 members
  /** Every entry, oldest first; entries after `position` are the redo branch. */
  readonly entries: ReadonlySignal<readonly HistoryEntry[]>;
  /** Number of applied entries (0: nothing applied). */
  readonly position: ReadonlySignal<number>;
  readonly undoLabel: ReadonlySignal<string | null>;
  readonly redoLabel: ReadonlySignal<string | null>;
  /** Undoes or redoes until `position` (clamped); one call is one history move. */
  jumpTo(position: number): void;
}
```

- Every built-in command factory produces a human label: "Move 3 Entities", "Rotate Entity",
  "Rename Entity to <name>", "Spawn 2 Entities", "Delete Entity", "Set transform.position",
  "Paint Grass", "Place Kit Piece", … (`command_labels.ts` holds the formatters;
  `command_labels_test.ts` runs every factory and fails on an empty label or one containing an
  identifier pattern such as `setField`).
- The toolbar's undo/redo buttons show the labels in their tooltips ("Undo Move 3 Entities
  (Ctrl+Z)"); the Edit entries in the palette too.
- **History panel** (`history`, icon `history`): the list of entries plus a first row "Opened
  <Level>"; the current position is marked; clicking or Enter on a row calls `jumpTo`; redo-branch
  rows are dimmed.

Implementation note (B): the History panel's first row, 'Opened <Level>', uses
`session.base.value.id`.

Implementation note (review): the palette's Undo/Redo entries are titled 'Undo <label>' / 'Redo
<label>' through `withHistoryTitles` (`palette/builtin_commands.ts`). New `commandLabels`
formatters: `revertPrefab` ('Revert <prefab> Overrides'), `createPrefab` ('Create Prefab <name>'),
`groupSelection` ('Group <n> Entities'), `mergeLevel` ('Merge Level <id>'), `resizeCollider`
('Resize Collider'), `changeStyle`, `levelRecipeOverride` ('Set Level Recipe <key>') and
`recipeOverride` ('Set Recipe Override <key>'). No Stable ID appears in a label.
`command_labels_test.ts` enumerates every formatter.

## 12. Engine tools in the editor shell (EDT-33)

### 12.1 Seam

```ts
// packages/editor/src/host.ts
export interface EditorHost {
  // …
  /** Engine tool panels (dev and automation builds); empty in production editors. */
  readonly toolPanels: readonly HostToolPanel[];
}
export interface HostToolPanel {
  readonly name: "devTools" | "profiler" | "network" | "console";
  readonly title: string;
  readonly icon: string; // IconName
  /** Binding string shown in tooltips ("F2"). */
  readonly hotkey: string;
  /** Mounts the panel into `element` (Studio-themed DOM); returns its disposer. */
  mount(element: HTMLElement): { dispose(): void };
}
```

The editor wraps each as an `EditorPanel` (`tools/tool_panels.tsx`) and adds palette commands
"Open Dev Tools", "Open Profiler", "Open Network", "Open Console".

Implementation note (B): in Edit Mode the tool hotkeys are bound before the editor Actions, so when
tool panels exist F2 opens the dev tools instead of `editorRename`.

Implementation note (C): `createBrowserEditor` takes an optional fourth parameter `tools: {
toolPanels() }` before `flags`; `EditorHostSource` has an optional `toolPanels`.

### 12.2 Panels

- `devTools`: the M05/M18 Dev Tools content without its Network section.
- `network`: the M09 Network section as its own panel.
- `profiler`: the F3 overlay content (fps, Frame phases, the M24 Render Pass Report, memory, Work
  Queues) as a panel; the compact top-right overlay of M01 goes away.
- `console`: the M05 console with its history and completion.
- F4 (physics debug view) stays a toggle, not a panel.

Implementation note (C): `game.debug.overlay` now means 'the profiler tab is open in the Tool Dock'
and starts false even with `debug` on (opening it by default would cover the right side of every dev
and e2e page); a stored Tool Dock with the profiler tab reopens it. Production builds have no
profiler panel, so there the setter is only remembered and F3 shows nothing (before M22 the lazy
overlay rows also loaded in production debug builds). The `hello_scenario` e2e helper presses F3
before it reads `[data-toyart-overlay-backend]`.

Implementation note (CI): the console's input takes focus when it mounts only in the Tool Dock. In
the editor's docks a Workspace Layout switch (Ctrl+3 to `debug`) also mounts it, and a focused text
field would swallow the next Ctrl+1; there the editor's own focus request moves focus into a panel
opened by its hotkey or the palette.

### 12.3 Hosts and hotkeys

- **Edit Mode:** F2, F3, Backquote and Shift+F2 (network) open the panel in the editor's docks
  (its layout group, else the `debug` layout's group) and focus it; pressing again while it is the
  active tab hides it.
- **Outside Edit Mode** (editor never opened, closed, or a Test Run): the same keys toggle the
  panel in the **Tool Dock**, a Studio-themed dock on the right of the `dev` Overlay layer with a
  tab strip and a resize edge, `pointer-events: auto` only on itself. Its open panels and width
  persist in `localStorage["toyart.<project>.tooldock"]`.
- A panel is mounted in at most one host; switching modes moves it.
- Production builds without dev tools ship neither (check:bundle).

Implementation note (C): the `rooms_network_panel.ts` e2e helper opens the Network panel with
Shift+F2. A key shows its panel, or closes it if it is already the shown tab; `game.debug.overlay`
stays true while the profiler tab is open, even when another tab is shown. TUNED:
`TOOL_DOCK_DEFAULT_WIDTH` 360, min 240, max 900 px (CSS also caps the dock at 90vw); the resize step
is 8 px, 32 with Shift. While the dock shows, its own CSS stretches the dev layer with `:has()`.
`glue/dev_keys.ts` routes the hotkeys only outside Edit Mode and leaves the event alone in Edit
Mode, so nothing toggles twice.

Implementation note (review): tool panel hotkeys (`HostToolPanel.hotkey`) are `@toyart/input`
shortcut bindings: `F2`, `F3`, `Shift+F2` and `Backquote`. UIs show them through `shortcutLabel`, so
the console reads "`".

### 12.4 Themed

Every dev panel uses the Studio Theme and the shared Studio component CSS; the inline `style=`
attributes of `console_panel.tsx`, `dev_tools_panel.tsx` and `network_panel.tsx` and the
`PANEL_CSS` colours of `debug_overlay_panel.ts` are removed (the literal colour lint covers
`packages/engine/src/dev/`).

Implementation note (C): beyond the listed `tae-` set the panels use `tae-button`, `tae-icon` and
the local `tae-tooltip-anchor`; their layout is in `dev/panels/dev_panels_css.ts` and
`dev/tool_dock_css.ts`, token-only and scoped under `[data-toyart-studio]`. New String Table keys
(en, de): `engine.console.title`, `engine.dev.closePanel`, `engine.dev.profiler`,
`engine.dev.resizeDock`, `engine.dev.time`, `engine.dev.toolDock`; `engine.dev.overlay` reads
'Profiler (F3)'.

## 13. Default Screens v2, focus and settings v5 (UI-22)

### 13.1 Look

All default Screens use the semantic and component tokens, the bundled fonts and icons, the 4 px
grid scaled by text scale, and the motion of principles §11.2. Class names of M16 stay
(`toy-panel`, `toy-heading`, `toy-button`, `toy-list`, `toy-tab-strip`, …); new structure adds
classes and never renames. Upgrading notes list the DOM changes.

### 13.2 Title over a live backdrop

```ts
// @toyart/engine/screens
export interface DefaultScreensOptions {
  // … M16
  readonly mainMenu?: boolean | {
    readonly titleKey?: string;
    readonly onPlay?: () => void;
    /** "live": the start Level renders behind the title with Ticks held and an orbiting camera;
     *  "still": one rendered Frame; "none": a plain backdrop. Default "live"; "still" at `low`. */
    readonly backdrop?: "live" | "still" | "none";
  };
  /** String Table keys shown one at a time on the loading Screen (default: engine.tip.1..5). */
  readonly loadingTips?: readonly string[];
}

// game.frameRate (M18) addition
export interface FrameRateControl {
  /** Renders only on requestFrame() until the returned release runs (reason "still"). */
  holdStill(): () => void;
}
```

- The title is pushed after the start Level's first playable Frame; Ticks stay held while it is
  open (it is a menu Screen). The backdrop camera orbits the start Level's camera target at
  `TITLE_ORBIT_DEG_PER_S` = 4 (TUNED) on render time, and the menu sits in the left 40 % with a
  soft gradient plate, so the world stays visible.
- `still`: the engine renders one settled Frame then calls `holdStill()` until the title closes;
  `FrameRateState.reason` gains `"still"`.

Implementation note (D1): the live orbit runs on each Frame's real time, not render time, because
render time stands still while the title holds Ticks; with `?frozen=` the angle follows the frozen
render time. The orbit pivot is where the current game camera's view ray meets y = 0 (clamped to
2–60 m), not the start Level's camera target (there is no public camera-target seam), and the orbit
starts once the first Frame is drawn. The still backdrop holds after `TITLE_STILL_SETTLE_FRAMES` = 2
flushes from the title's mount, not after a first-playable hook; a live backdrop the Game asks for
explicitly still becomes still at `low` Quality. `holdStill()` adds the hold reason `still`.

Implementation note (E1, E2): the starters install the default Screens from `connectOnline` (the
sidescroller and open-world through `src/ui/screens.ts`, the base and topdown templates through
`src/ui/game_screens.ts`, each in the template's own `src/`, since `main.ts` is shared). Play is a
no-op that only closes the title, because the starters already join their Room on their own
(`multiplayer.mode: "auto"`). A headless Game gets no title (`mainMenu: false`), so tests do not
hold Ticks; `installGameScreens` returns null without a document. Each starter's own pause Screen is
replaced by the engine's default v2 pause: in the base template Player 1 can no longer remove Player
2 from the pause menu (Player 2 leaves through Leave in a pause menu they open). Loading tips: the
sidescroller and open-world starters set their own.

Implementation note (integration, wave 2): every template skips the title on a page opened with
`?level=` (the links of the editor, the tools and `template:smoke`), so those play at once; E1's
starters were aligned to E2's rule (`showsTitle(search)`).

Implementation note (F): the demo keeps its own title Screen `demo.title` with a demo-side live
backdrop (`src/ui/title_backdrop.ts`, orbiting at 4°/s through `renderer.currentView` /
`setViewOverride`, a still Frame at `low`), because `startTitleBackdrop` and `ensureScreensCss` are
internal to `@toyart/engine/screens`; its `toy-title` CSS lives in `apps/demo/index.html`. Exporting
them is open.

Implementation note (review): while a `holdStill()` hold is taken, the browser loop also works a
Frame for gamepad activity. Each animation frame it polls `navigator.getGamepads()`
(`frame_rate/gamepad_activity.ts`, allocation-free): a button pressed, an axis more than 0.2 from
where it rested when the pad appeared, or a change (connect, disconnect, release) counts as
activity. While the ui is busy (a toast shows or waits) the held-still loop works at most
`BACKGROUND_FPS` (30), so toasts and Server Notices expire. `FrameRateControl` itself is unchanged;
`FrameRateHost` gains an optional `uiBusy()` and the controller an internal `heldStill` getter.

Implementation note (review): `resolveTitleBackdrop(requested, quality, canRender, reduceMotion =
false)`: `live` becomes `still` at `low` Quality and under Reduce motion (`ui.reduceMotion`). A live
backdrop holds its orbit angle while Reduce motion is turned on after the title opened
(`TitleBackdropHost.reduceMotion?()`). The demo's own `apps/demo/src/ui/title_backdrop.ts` does not
follow this yet (open issue).

Implementation note (review): the title plate is at least 40 % of the view and widens to 20 rem ×
Text Scale (no `max-width` cap). Its soft gradient stays opaque to the end of the content box (100 %
− `--toy-space-6`) and fades only in the right padding, so title text keeps its panel contrast
pairs.

Implementation note (verification): a still backdrop holds the frame rate only while `game.room`
is offline. A held-still loop works no Frames and so no Ticks, while the default title holds Ticks
only offline, so a connected Game (a starter with `multiplayer.join: "quick"` at `low`) kept
receiving Snapshots nothing drained: the replication backlog dropped the remote state and resumed
the connection every few seconds, showing the reconnect Screen over the title. While the Room is
not offline (`connecting`, `connected`, `reconnecting`) the `still` backdrop is a non-moving view
of the game camera (no View Override) at the normal frame rate; the mode and its
`toy-title--still` class stay. It follows `game.room.onChange` while the title shows: going online
releases the hold at once, falling back offline takes it again after `TITLE_STILL_SETTLE_FRAMES`
flushes (`TitleBackdropHost.room?`; the demo's backdrop has the same rule through
`TitleBackdropSource.room`). As a guard for any other `holdStill()` caller, `FrameRateHost` gains
an optional `online()` (the browser Game wires `game.room.status !== "offline"`): while it is true
a held-still loop still works at most `BACKGROUND_FPS` (30), so Ticks keep draining Snapshots.

### 13.3 Pause, settings, loading

- **Pause:** the world dims through `--toy-color-backdrop`; at `medium` and above a 6 px
  `backdrop-filter: blur()` (TUNED) is added, never at `low` (`[data-toy-quality]` on the Overlay
  root, written by the engine).
- **Settings:** a side panel layout (`toy-settings--side`) leaves the right 45 % of the view
  undimmed so graphics changes show live; a **preview card** under the tabs shows a sample HUD
  counter, a dialogue line and a button in the current text scale, readable font, high contrast
  and colour vision mode, updating as the controls change. Controls still write immediately (M16);
  the tab strip and panel keep their focus groups. On phones (< 600 CSS px wide) the panel is full
  width and the preview card collapses into a toggle.
- **Loading:** progress bar, the Level's display name (`LoadingProgress.levelNameKey?: string`,
  from the Level's `settings.nameKey` when present), the phase (M21) and a tip that changes every
  `LOADING_TIP_S` = 6 s (TUNED); tips stay off with reduced motion changing only between loads.

Implementation note (D1): `LoadingProgress.levelNameKey` is shown by the ui view, but the engine
never fills it: Level settings have no display-name key yet, and one needs a Level format bump. Tips
and menu repeat reach ui through the internal seams `UiRuntimeInternal.setLoadingTips(tips,
intervalS)` and `setMenuRepeat(delayS, intervalS)`. The key `engine.loading.tip` lives in
`packages/ui/strings` (the ui loading view reads it). With reduced motion a tip changes only between
loads.

Implementation note (P): the engine fills `LoadingProgress.levelNameKey` with `level.<tail>`, where
`<tail>` is the loading Level's Asset ID without its `level.` prefix (`levelNameKeyOf` in
`engine/src/glue/loading_source.ts`), and only when the active String Tables have that key; there is
no `settings.nameKey` and no Level format change. This supersedes the note (D1) above. Every starter
and demo Level has its key in `en` (and `de` in the demo, the only one with a German table):
`level.meadow-1..3`, `level.meadow`, `level.garden`, `level.playroom`, `level.yard`,
`level.openworld`, `level.tabletop`, `level.shelf-one`, `level.windowsill`. The sidescroller's
`levelTitleKey` returns the same key (its old `levels.meadowN` keys are gone).

### 13.4 Focus

```ts
// packages/ui
export interface ScreenDefinition {
  // … M05/M16
  /** CSS selector of the control focused on push and when the Screen becomes top again; default: the first `[data-toy-default-focus]`, else the first focusable. */
  readonly defaultFocus?: string;
}
export type InputDevice = "keyboard" | "gamepad" | "pointer" | "touch";
```

- On push: focus `defaultFocus`. On pop to a Screen: focus its last focused control if it is still
  connected and focusable, else its default. A Screen without a focusable control focuses its root
  (`tabindex="-1"`).
- The Overlay root carries `data-toy-input="<InputDevice>"`, the device of the last input event
  (`input_device_attribute.ts`); the focus ring shows on every focused control while it is
  `keyboard` or `gamepad`, and on `:focus-visible` otherwise. A Screen opened by gamepad shows the
  ring on its default control at once.
- Focus never leaves the top Screen (M16 keeper; covered by tests per device, §21.1).
- Touch: every control is a ≥ `--toy-touch-min` target; tapping a control activates it; the
  settings value controls are operable by tap (stepper buttons, slider drag).

Implementation note (D1): TAE9407 is still logged for a Screen without a focusable control (an
existing test requires it). The stepper arrows stay text glyphs (they meet the touch minimum). Leave
and Leave Room use the `door-open` icon (the sprite has no log-out icon). The Overlay root carries
`data-toy-quality` (written by the engine) for the pause blur.

Implementation note (review): `FOCUS_RING_CSS` reads `--toy-focus-ring-width`,
`--toy-focus-ring-color` and `--toy-focus-ring-offset` (no hard-coded colour or 3 px offset), the
same as `BASE_CSS`.

### 13.5 Menu repeat

`MenuRepeat` reads the delay and interval from settings (§13.6) instead of the constants
`NAV_REPEAT_DELAY_S` / `NAV_REPEAT_INTERVAL_S`, which become the defaults.

### 13.6 Settings v5

```ts
// settings document v5, accessibility section additions
readonly menuRepeatDelayS: number;    // 0.25..1.0, default 0.4
readonly menuRepeatIntervalS: number; // 0.06..0.3, default 0.12
```

`settingsV4ToV5` adds both with defaults (`SETTINGS_MIGRATIONS`), fixture
`testdata/settings.v5.settings.json`, test `settings_v5_migration_test.ts`. The Accessibility tab
gains both as sliders.

## 14. HUD kit v2 (UI-23)

- Every HUD widget (`hud_bar`, `hud_counter`, `hud_hearts`, `hud_minimap`, `hud_objective`,
  `hud_timer`) gains `icon?: IconName` in its options and sits on a plate
  (`.toy-hud__plate`, `--toy-hud-plate-bg/fg`) so text over the 3D view meets 4.5:1.
- **Count-up:** a counter animates its shown value to the new value over
  `HUD_COUNT_UP_S` = 0.4 s (TUNED, eased), written in the write pass; reduced motion shows the new
  value at once.
- **Pulse:** a changed value pulses (`transform: scale(1.12)` and back, 220 ms); pickups bump the
  icon (translateY −4 px); damage shakes hearts (translateX ±3 px, 3 cycles). Reduced motion
  replaces each with an opacity blink of 120 ms; "reduce flashing" (M18) removes the blink.
- Bars animate `--toy-hud-fill` through `transform: scaleX(var(--toy-hud-fill))` only.
- `hud_motion_scan_test.ts` fails when a `@keyframes` block or `transition` property in the ui
  package's CSS names a property other than `transform`, `opacity`, a registered animated token,
  `visibility` or `box-shadow` on focus.
- At text scale > 1.5 on a coarse pointer, HUD widgets switch to their compact variant
  (`data-toy-compact="true"`: icon + value, no label); recorded in `docs/mobile.md`.

Implementation note (integration): the compact value of a counter with an icon
(`.toy-hud__compact-value`) stays empty outside the compact variant, so the counter's text is what
the Player sees. Before this fix the demo's counter read "0 parts of 110/11".

Implementation note (D2): `HudWidgetOptions.icon` accepts `IconName | UiNode`. `hudBar` returns a
`.toy-bar-row` plate wrapper only when it has an icon; bars have no one-shot motion, keep
`--toy-bar-value` and also write `--toy-hud-fill` on `.toy-bar__fill`. Hearts keep the self-drawn
`HEART_MASK` (in `hud_css.ts`) instead of `<toy-icon>`: a half heart needs a filled shape, and the
sprite's heart is a stroke. On Frames without real time (headless `game.step`) count-up and the
typewriter show their final value at once. 'Reduce flashing' reaches ui through the new seam
`UiRuntimeInternal.setReduceFlashing`, which writes `data-toy-reduce-flashing` on the Overlay root.

Implementation note (review): the selected Game `.toy-tab` (filled with `--toy-color-primary`) draws
`--toy-color-on-primary`, not `--toy-tab-active-fg` (§3.1). `--toy-tab-active-fg` is the Studio tab
label token (an unfilled tab on the panel); its pair on the primary fill would be unchecked.

Implementation note (review): a one-shot HUD motion of the same kind is not restarted within
`HUD_PULSE_MS` of real time, so a value changing every Frame pulses once per window; a different
kind still plays. New internal seam `UiRuntimeInternal.realTimeS()`: the seconds of real time the
flushes have seen.

Implementation note (review): `hudBar` writes `aria-valuenow`, `--toy-bar-value` and
`--toy-hud-fill` from one integer-percent Bound, and `hudHearts` formats its label only when halves,
max or the locale change (PERF-05). `packages/ui/src/widgets/hud/hud_alloc_test.ts` is part of `deno
task test:alloc`.

Implementation note (visual review): the `ui-hud-mobile` capture showed the bottom-left HUD meter
under the movement stick. The M05 reserve of a fixed 168 px above the bottom edge is too small for
the M18 Touch Layouts (a 6 rem stick at 75 % of an 844 px phone reaches about 270 px up). The touch
view now measures the top of the highest shown stick or button in the bottom half whenever the touch
layer resizes, a control shows or hides, or customisation ends, and writes the distance from the
layer's bottom edge plus 8 px as `--toy-touch-reserve-bottom` on the Overlay root; the slots end
above it, and the fixed 168 px stays the fallback before a measurement and in headless runs.

## 15. Dialogue and toasts v2, UI sounds (UI-24)

### 15.1 Dialogue box

- `DIALOGUE_SCREEN` (`engine.kit.dialogue`) keeps its name and the props of M16 and adds
  `portrait?: string` (an image URL) and `speakerColor?: string` (a semantic token name).
- Layout: a bottom panel with a speaker plate (name over `--toy-dialog-plate-bg`), the portrait in
  a rounded frame on the left, the line, and the choices as a list after the line finishes.
- **Typewriter:** the line reveals at `TYPEWRITER_CPS` = 45 characters per second (TUNED) in the
  write pass; `menuConfirm` or a tap while typing shows the whole line; the next confirm advances.
  Reduced motion shows the line at once. The full line is in an `aria-live="polite"` region from
  the start; the revealed text is `aria-hidden`.
- **Portraits:** the dialogue runtime asks `game.figures.portrait(source)` for the Entity that
  started the dialogue when it has a `toyFigure` Component; nodes whose `speakerKey` differs from
  the session's first speaker show no portrait. While the portrait renders, the frame shows the
  speaker's initial.

Implementation note (integration): the typewriter's Bound label and the "+n" chip text of queued
toasts sit behind a named constant and helper, because the I15 literal-text scan reads them as
Player-facing literals.

Implementation note (D2): a portrait that finishes while a node is on screen appears from the next
node on; the open Screen is not updated live. A speaker's portrait shows on the nodes whose
`speakerKey` equals the first node that names a speaker. `speakerColor` takes a semantic token name,
bare (`accent` → `var(--toy-color-accent)`) or a full `--toy-…` name, and writes the local variable
`--toy-dialog-speaker` (not a `COMPONENT_TOKENS` entry), which falls back to `--toy-color-border`.

Implementation note (F): the demo's play hint is a HUD element laid out like the dialogue box
(portrait, speaker plate "Windup", line), not the kit dialogue Screen: `dialogBox` is not exported
from `@toyart/engine`, and the dialogue Screen is modal and holds Ticks.

Implementation note (E2): the topdown gardener's `toyFigure` is on a child Entity `gardener-figure`
(his transform is the old capsule centre and must stay), so dialogue portraits find no `toyFigure`
on him and show his initial.

Implementation note (visual review): the initial is the speaker name's first letter or digit, so a
name that opens with a quote or the Pseudo-locale's `⟦` still shows a letter.

### 15.2 Portraits

```ts
// game.figures (M21) addition
export interface GameFigures {
  /** A head-and-shoulders PNG object URL of the Entity's Toy Figure, 256 px (TUNED), rendered once
   *  per figure spec hash and cached in the Generation Cache (kind `portrait`). */
  portrait(entity: Entity): Promise<string>;
}
```

It renders through the thumbnail renderer with a `ViewOverride` framed on the head bone; it fails
with TAE9053 when the Entity has no `toyFigure`, and headless it resolves to an empty string.

Implementation note (D2): the browser renderer has no portrait capture yet. `game.figures.portrait`
uses `renderer.portrait(entity, size)` when the renderer has one; without it browser portraits
resolve to "" and the dialogue box shows the speaker's initial (open for wave 2). The portrait cache
key is the `toyFigure` Component's spec (or archetype + seed) plus the size, not the generated spec
hash, so the heavy generator code stays out of the eager bundle.

Implementation note (P): `renderer.portrait(entity, size = 256)` (an optional `Renderer` member)
exists now: it renders the Entity's generated Toy Figure mesh in rest pose through the thumbnail
renderer, framed on the head from the figure's face quad, without the Face Decal (the decal is
skinned to the head bone; adding it needs `FigureModels.attach` on a standalone instance). It fails
with TAE2005 while the figure is not generated; `game.figures` waits for figures still generating
and does not cache a failed or empty result. Headless still resolves to "". This supersedes the
first sentence of note (D2) above.

Implementation note (review): stopping a Game revokes the portrait object URLs from
`game.figures.portrait` (`GameFiguresInternal.dispose`, also when the lazy load is still in flight).
After stop, `portrait()` resolves to "".

### 15.3 Toasts and UI sounds

- Toasts: an icon per kind through `<toy-icon>` (`check-circle`, `alert-triangle`, `x-circle`,
  `info` for the new kind `info`), at most `MAX_VISIBLE_TOASTS` = 3 visible and a "+n" chip for
  queued ones, enter from the slot edge (transform + opacity), progress line for the remaining
  time.
- UI sound events:

```ts
// @toyart/ui
export type UiSoundEvent = "move" | "confirm" | "back" | "open" | "close";
export interface UiRuntime {
  // …
  /** Emits when focus moves by navigation, a control activates, back is pressed, a Screen is pushed or popped. */
  readonly sounds: { on(listener: (event: UiSoundEvent) => void): () => void };
}
```

- `packages/engine/src/audio/audio_ui_sounds.ts` plays `feel.uiMove`, `feel.uiConfirm`,
  `feel.uiBack`, `feel.uiOpen`, `feel.uiClose` on the `ui` Bus (no-op until audio started).
  `SFX_ROLES` gains `uiMove`, `uiBack`, `uiOpen`, `uiClose`; defaults in `default_feel.ts`:
  `uiMove` → `sfx.uiTick`, `uiConfirm` → `sfx.uiClick`, `uiBack` → `sfx.plasticClick`,
  `uiOpen` → `sfx.pop`, `uiClose` → `sfx.whoosh` (TUNED). If the Style Preset schema requires
  every role, the preset format goes to the next version with a migration adding the four roles
  and a fixture; both shipped presets list them.
- Rate limit: at most one `move` sound per 60 ms.

Implementation note (D2): the UI sound emit points are one-line calls in `screen_controller.ts`
(open for modal pushes, close when the top modal closes with `restoreFocus`), `screen_navigator.ts`
(move when focus changed, confirm on a stepper step, back) and `screen_stack.ts` (passes the sound
dependency); `confirm` for buttons comes from an Overlay click listener (`listenForUiConfirm`), so
pointer, keyboard and gamepad all emit it. The four new roles bump the Style Preset document to
`formatVersion` 4 with a v3 → v4 migration and a fixture.

Implementation note (review): a Choice Stepper registers a value-control step
(`registerValueControl`). `menuLeft`/`menuRight` on a value control is one `move` per Frame;
`menuConfirm` on a Choice Stepper is exactly one `confirm`.

## 16. Showcase starters (DIST-14)

### 16.1 Rules

- Rebuild around the gameplay: every Entity a test, rule, recording or `GameContent.cs` reads keeps
  its Stable ID, transform, collider and gameplay Components. Visual Entities (box meshes, box
  ground) are replaced by Recipes, Nature Recipes v2, Grass Fields, Kit Pieces, Texture Bakes and
  Toy Figures. Collider-only Entities MAY lose their mesh and gain a separate visual Entity.
- Each Level stays ≤ 150 kB gzip with its Recipes (the M21 Look Target size rule, checked by each
  template's client test `look_size_test.ts`).
- The Player Character is a Toy Figure humanoid (`toyFigure` on the player Prefab, the same
  Character Controller); enemies and NPCs are Toy Figure critters or humanoids.
- Each starter uses the Default Screens v2 (title with a live backdrop), HUD kit v2 widgets with
  icons, and its String Tables gain the new keys.
- Tests, recordings and C# tests keep passing; changed expectations are reviewed and listed in
  the stream's report.

Implementation note (E1, E2): no starter has a player Prefab; the Player is an inline Entity in each
Level, so `toyFigure` (with `lean`, `squash`, `readability` and `styleAnchor`) went on that Entity,
its mesh removed, the Character Controller and gameplay Components unchanged. The sidescroller
ledges are inline collider-only Entities (same Stable ID, transform and box collider; `$prefab` and
mesh dropped), because a Prefab instance that removes `mesh` with `null` fails the assets
cross-check (TAE7108, an engine bug that is open); each has a `ledge-N-mushroom` visual. The
sidescroller's ground faces are Kit Grids in front of the play plane (z 1.5–2.5), so they add fixed
colliders off the play line. `look_size_test.ts` counts the Level JSON plus the Project Recipes it
names, transitively; the topdown test also reads shipped Recipes through
`@toyart/procgen/generators` (`SHIPPED_RECIPES`), outside the template AGENTS.md's public-API list.
The base template's `online_test.ts` calls `linkOnline` instead of `connectOnline` (which now needs
a full Game to install Screens), and its pause Screen Leave test was removed with the pause Screen.

### 16.2 Per starter

| Starter               | Look Target                    | Levels                                                                | Style                                                                                      |
| --------------------- | ------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `toyart-sidescroller` | LT-1 Mushroom Meadow           | `meadow-1..3` (names and IDs unchanged)                               | `storybook`, Mood `golden-backlight`; mushroom ledges on the block colliders, grass, props |
| `toyart-topdown`      | LT-3 Toy Village + LT-4 desert | `garden` (village around the maze) with a desert area behind the gate | `diorama`, `warm-afternoon`; a `diorama` Style Zone with the desert grade over the area    |
| `toyart-openworld`    | LT-2 Forest Glade              | `meadow` (the critical terrain stays)                                 | `diorama`, `misty-morning`, follow camera; Nature Recipes v2 dressing, grass, shafts       |

- The topdown Nav Map test data (`garden_walkable.json`) changes only when blocking geometry
  changes; then it is regenerated and `GardenWalkableTests` reviewed.
- Display names: the String Tables name the Levels "Mushroom Meadow 1–3", "Toy Village",
  "Misty Glade" (TUNED).
- The base template `toyart-game` gets the Screens v2 and fonts but no content rebuild.

Implementation note (E1): the open-world `placements` keep their counts, proxies, spacing and
spawns, but their visual `recipe` names change from `tree.round-oak` / `rock.boulder` to
`tree.layered-oak` / `rock.stack`, which changes the Critical Data payload (not positions); cached
Game Worlds regenerate, and no Golden Hash covers a Game Recipe. The cosmetic step is renamed
`understory`.

Implementation note (E2): a Style Zone names a registered layer or a whole preset, so the desert
zone `desert-zone` names the Game-registered Style Layer `garden.desert` (grade temperature 0.19,
the LT-4 value; `src/desert.ts`); the Level stays `diorama` with `warm-afternoon`. The maze Recipe
and seed are unchanged, so `garden_walkable.json` is too.

Implementation note (E1, E2): only `en` String Tables exist in the starters, so no `de` keys were
added.

Implementation note (review): a giant mushroom's `capRadius` is the ledge width / 2 + 0.1 m (the cap
spans the collider and overhangs it by at most 0.15 m per side), with `height` set so the cap top
(`height - 0.05 * capHeight`) meets the collider top.

Implementation note (review): `DEFAULT_REMOTE_STRIP` (M09 §10.3) is now `["playerInput",
"characterIntent", "characterController", "atSpawnPoint", "styleAnchor"]`. Default Remote Copies
drop the Style Anchor, so Style Zones follow only the own Player Character (no TAE4008 'several' in
multiplayer); `grassBender` stays, so remote Players still bend grass. This supersedes the list in
`docs/architecture/m09-runtime-api.md` §10.3.

## 17. Showcase demo (DEV-26)

- **Tabletop** and **Shelf One** rebuilt at the playroom scale following the Look Target rules
  (Moods, bakes, decor Recipes, contact shadows), with every gear, portal, lane, train and mouse
  path keeping its Stable ID and position (`demo_route` e2e and `demo_levels_test.ts` unchanged).
- **New Level `windowsill`** (`level.windowsill`): a sunlit windowsill garden reached from Shelf
  One's exit portal: potted Nature Recipes v2 plants, a Grass Field tray, a short route of three
  gears and a final wind-up key pickup that shows "Thanks for playing". `demo_levels_test.ts`
  gains its route check headless.
- **Toy Figures:** the player and the wind-up mice become Toy Figures (`toyFigure` with fixed
  specs, the player a humanoid, the mice critters) with a wind-up key child Entity (a small
  Recipe or Kit mesh on the back); `tools/assets/toys/` drops the GLB characters the demo no longer
  uses, and `assets:generate --check` stays green.
- Screens v2, HUD kit v2 (the parts counter with an icon), dialogue v2 for the play hint.
- `docs/demo-game.md` gains an M22 section; more shelves, the boss and the hub move to a "v1.x"
  list.

Implementation note (F): the figures use the built-in graph `anim.toy-figure` (a custom animgraph
naming `mesh.toy-figure` fails the importer cross-check, TAE7001); bonks fire `hurt`, the last gear
and the key fire `victory`, and footstep puffs are distance-based (the demo Component `footsteps`,
0.7 m stride) since figure clips have no footstep events. The GLB characters
(`mesh.char-windup-player`/`-mouse`, their animgraphs and the `tools/assets/toys` specs) are not
dropped: `tools/catalog_test.ts` and `tools/assets/mesh_rules_test.ts` use them; they stay imported
but unplaced. No Texture Bakes are used; the Levels use Moods, contact shadows and 15 demo Recipes
(the train is an extra decorative Recipe on the unchanged rails). `demo_levels_test.ts` changed: 14
gears (`DEMO_GEAR_COUNT`), three Levels, Shelf One's goal portal targets `level.windowsill`, and the
windowsill route test; the existing route assertions stay, and the integrator updated `demo.e2e.ts`
to "4 parts of 14". The parts the `toyFigure` hook adds (`model`, `animator`, `toyFigureFace`) are
saved as instance overrides (`demo_levels_save_test` strips them); making them implicit is open.

## 18. Showcase download budget (PERF-13)

```ts
// tools/perf/download_budget.ts
export interface FirstPlayableResource {
  readonly path: string;
  readonly gzipBytes: number;
}
export interface DownloadReport {
  readonly format: "toyart-download-report";
  readonly version: 1;
  readonly app: string;
  readonly resources: readonly FirstPlayableResource[];
  readonly totalGzipBytes: number;
}
/** Gzip size (level 9) of each same-origin path from `dist`; WOFF2, PNG, KTX2 and other compressed formats count their file bytes. */
export function measureFirstPlayableSet(
  dist: string,
  paths: readonly string[],
  app: string,
): Promise<DownloadReport>;
/** Fails with TAE9730 when the total is above `limits.download.firstPlayableGzipBytes`. */
export function checkDownloadBudget(report: DownloadReport, budgets: PerfBudgets): void;
```

- The **First Playable Set** is every same-origin resource of a production build whose
  `PerformanceResourceTiming.startTime` is before the `firstPlayable` mark (M21 load report), plus
  the document. `__toyart.loadReport()` gains `resources: string[]` (paths).
- `budgets.json` gains `limits.download.firstPlayableGzipBytes` = 3 145 728 (3 MB).
- Checked by: the `demo` smoke e2e shard (writes `download-report.json` into its artifact) and
  `template:smoke --mode run` for each template (the browser step reads the load report and runs
  the check). `perf:check --download <report.json>` checks a saved report.
- Measured values are recorded on the milestone page (VERIFIED).

Implementation note (G): `__toyart.loadReport()` is a new top-level member returning `{
firstPlayableMs, resources }` (first playable = the first worked Frame), separate from
`__toyart.generation.loadReport()`; automation builds raise the resource timing buffer to 5000 in
eager code. `DownloadReport` has an extra optional `missing` (paths with no dist file, counted as
0). `perf:check --download <report>` re-checks a saved report. The template check is a separate
`download` step of `template:smoke --mode run` after `browser`: an automation build in
`<temp>/download-dist` served by `vite preview` without the Game server, with a 120 s budget (the
job's 10-minute timeout is pinned); CI uploads `download-report-<template>`. Measured values are not
recorded yet: the demo shard and the template step have not run.

Implementation note (review): the demo smoke e2e measures two cold loads
(`apps/demo/e2e/download_loads.ts`). One is at `quality=low` (the route page), written to
`download-report-low.json`. The other is at `quality=high` in a fresh browser context (full asset
variants, the desktop download), written to `download-report.json`, which `perf:check --download`
reads. Both must stay within `limits.download.firstPlayableGzipBytes`. Record both totals on the
milestone page once the demo shard has run.

Implementation note (review): `checkDownloadBudget` first throws TAE9732 'First Playable Set not
measurable' (factory `toolchainErrors.downloadMeasurementIncomplete`, params app and paths) when a
missing path of the report is a static asset (`isStaticAssetPath`, exported from
`tools/perf/download_budget.ts`): the document, `.html`, scripts, styles, fonts, svg, wasm, models,
images and textures, audio, or JSON under `content/`. Only paths without a static-asset extension
(API calls) may be missing and count nothing. `DownloadReport` has an optional `missing: string[]`
field.

Implementation note (review): measured First Playable Set values (§18) and the probe:fps results
(§21.1) are still pending; the milestone page records them as pending rows under 'Measured results'
until the demo shard, the template download step and a real-GPU probe run produce them.

## 19. UI visual baselines, pseudo-locale and the overflow probe (QA-23)

### 19.1 Visual cases

Visual manifest v2 cases gain an optional `ui` object; with it the case query sets `ui=1`:

```ts
interface VisualCaseUi {
  readonly screen: "title" | "pause" | "settings" | "loading" | "hud" | "dialogue" | "editor";
  readonly textScale?: 1 | 2;
  readonly locale?: "en" | "qps";
  readonly studio?: "dark" | "light";
  readonly viewport?: { readonly width: number; readonly height: number };
}
```

Cases (full tier; one Quality, `medium`, on `referenceDiorama`): `ui-<screen>-100`,
`ui-<screen>-200`, `ui-<screen>-qps` for title, pause, settings, loading, hud, dialogue (18), and
`ui-editor-{dark,light}-{1280,1920}` (4). The sandbox opens each state through automation
(`__toyart.ui.openScreen`, a frozen loading progress at 0.6, a scripted dialogue line fully
revealed, HUD values fixed).

Implementation note (G): `__toyart.ui` became a callable with an `openScreen(screen)` member; it
also opens `loading` (frozen at 0.6), `hud` (a HUD kit sample) and `dialogue` (the line revealed),
with sample strings from an in-code engine String Table (`data.strings-engine-ui-cases-en`). The
editor states are opened by the runner through `__toyart.editor` and the `editorToggleTheme`
command. `VisualCaseUi` has an extra `mobile` flag: `ui-hud-mobile` (the 23rd case) uses a 390×844
touch context with safe-area insets 47/34 (CDP `Emulation.setSafeAreaInsetsOverride`, falling back
to the CSS variables). UI cases capture page screenshots (DOM included) in their own browser context
at 1280×720 (1920×1080 for the 1920 editor cases) with frozen render time forced, and reject the
fields `frozen`, `viewport`, `series` and `style`; a missing baseline is reported as new. Their
`shard_weights.json` entries are estimates (30 s per Screen case, 40 s per editor case).

Implementation note (CI): the estimates were far too low; every visual weight is now measured
from full CI runs (UI cases took 90 to 430 s under SwiftShader). A UI case therefore settles on 15
requested quiet Frames (`__toyart.settle`, which asks the loop for each Frame), holds the loop still
through `__toyart.ui.holdStill(true)` and takes one screenshot, not two: with nothing rendering, a
second screenshot only repeated the first, and the baseline comparison already checks that the
state repeats across runs. The editor's live status cells (`fps`, `connection`) are masked in the
capture, and the overflow probe skips boxes of at most 1×1 px (visually hidden live regions). The
59 visual cases then measured 4 833 s in all, so 12 shards average about 400 s and M24 §7.2's
6.5 minutes per shard cannot hold: the M21 case `look-glade-ultra` alone takes about 8 minutes. The
shard balance test now allows 8.5 minutes of cases per shard, which keeps each job under the
10-minute CI job limit with its 1 to 1.5 minutes of setup; the shard count stays 12.

### 19.2 Pseudo-locale

```ts
export const PSEUDO_LOCALE = "qps";
/** Accents letters, pads to +40 % length with "~" groups, wraps in ⟦ ⟧, keeps {placeholders} and glyph tokens. */
export function pseudoLocalize(text: string): string;
```

Available in dev and automation builds (`?locale=qps`, `__toyart.setLocale("qps")`), generated
from `en` at load; production builds do not list it.

Implementation note (D1): `?locale=` works in every build; `qps` is accepted only where dev tools
are allowed and also appears in the Language tab of dev builds. A locale set from the URL may be
saved like a Player's choice.

Implementation note (review): `pseudoLocalize` accents and counts the case bodies of
`plural`/`selectordinal`/`select` arguments (the longest case counts toward the +40 % padding). It
keeps argument names, types, case keywords, `#`, simple placeholders and quoted literals verbatim,
and recurses into nested choices.

### 19.3 Overflow probe

`apps/sandbox/e2e/ui_overflow_probe.ts` runs in every `ui-*` case before capture and fails the case
(TAE9731) naming the element when inside the Overlay any visible element (a) has
`scrollWidth > clientWidth + 1` or `scrollHeight > clientHeight + 1` while its overflow is
`hidden` or `clip` (text is clipped), or (b) has a bounding box outside the viewport minus the
safe-area insets. Scrollable regions (`overflow: auto|scroll`) are allowed. The mobile proxy
case `ui-hud-mobile` checks that the HUD pads by the safe-area insets with `viewport-fit=cover`
(injected `env()` values through the emulated device).

Implementation note (G): the overflow probe exempts text cut with `text-overflow: ellipsis`, the
world layer and descendants of scrollers; check (b) applies only to content elements (own text or
controls).

## 20. Errors

| Code    | Where               | Message (summary)                                                                         |
| ------- | ------------------- | ----------------------------------------------------------------------------------------- |
| TAE2026 | `@toyart/ui` fonts  | A font file failed to load; the fallback stays (file, role)                               |
| TAE2027 | `@toyart/ui` icons  | Unknown icon name (name, nearest match)                                                   |
| TAE9053 | engine figures      | Portrait requested for an Entity without a `toyFigure` Component                          |
| TAE9615 | editor workspace    | Stored Workspace State is invalid; defaults restored (path, problem)                      |
| TAE9616 | editor workspace    | An Editor Extension's Workspace Layout is invalid or its name clashes                     |
| TAE9728 | `ui:vendor --check` | Vendored fonts, licences or generated font files are out of date                          |
| TAE9729 | `ui:vendor --check` | Icon sprite out of date, an engine icon lacks its licence header, or a name clash         |
| TAE9730 | download budget     | First Playable Set over budget (app, total, limit, the five largest resources)            |
| TAE9731 | UI overflow probe   | A UI element clips or leaves the safe viewport (case, selector, sizes)                    |
| TAE9732 | download budget     | A static asset of the First Playable Set has no file in the measured `dist/` (app, paths) |

Each gets an entry in `docs/errors.md` and the errors catalog test.

## 21. Tests, CI, streams, ADRs, terms and doc updates

### 21.1 Exit criteria → tests

| Exit criterion (milestone page)                                   | Test                                                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| No literal colour in component CSS                                | `tools/ui/no_literal_colors_scan_test.ts`                                                                           |
| Every token pair meets WCAG AA in both sources and variants       | `packages/ui/src/theme/token_contrast_test.ts`                                                                      |
| Fonts render without being installed; CLS ≤ 0.01                  | `apps/sandbox/e2e/fonts.e2e.ts` (smoke tier)                                                                        |
| Font budget passes                                                | `perf:check` (`limits.fonts`), `tools/perf/font_budget_test.ts`                                                     |
| Every editor panel and engine tool uses the Studio Theme          | literal colour lint over `editor/` and `engine/src/dev/`; `studio_theme_test.ts` (roots carry `data-toyart-studio`) |
| Editor shell baselines dark and light at 1280 and 1920            | visual cases `ui-editor-*` (§19.1)                                                                                  |
| Dragged panel survives reload; layouts restore; reset restores    | `workspace_*_test.ts` (model, store, migration, drag reducer) + `editor.e2e.ts` workspace step                      |
| Mixed state; one undo step with a naming label; scrub = one step  | `inspector_mixed_test.ts`, `scrub_gesture_test.ts`, `command_labels_test.ts`                                        |
| Screens operable by keyboard only, gamepad only, touch only       | `screens_focus.e2e.ts` (one test per device, `ui` shard)                                                            |
| Focus never outside the top Screen; gamepad shows the ring        | `default_focus_test.ts`, `input_device_attribute_test.ts`, `screens_focus.e2e.ts`                                   |
| No clipping at 200 % and in qps                                   | `ui-*` visual cases with the overflow probe                                                                         |
| Safe-area insets on the mobile proxy                              | `ui-hud-mobile` case                                                                                                |
| Starters and demo ≤ 3 MB gzip to first playable                   | `download_budget_test.ts`; demo smoke shard; `template:smoke --mode run`                                            |
| PERF-01 at `high`, 30 fps at `low` mobile proxy                   | `probe:fps` runs recorded on the milestone page (VERIFIED, manual)                                                  |
| `template:smoke --mode run` for every template; e2e on all shards | CI `template` matrix; a dispatched full CI run                                                                      |
| Art sheet covers starters, demo, Screens, editor shell            | `deno task art:sheet` with `--url` per starter; attached to the PR                                                  |

Other tests per area: `tokens_test.ts` (semantic resolves, Game override), `ui_fonts_test.ts`
(roles, preload links, Work Queue, failure path), `font_metrics_test.ts` (known values for the
vendored Latin files), `vendor_ui_assets_test.ts` (`--check` on a fixture), `toy_icon_test.ts`,
`hud_motion_scan_test.ts`, `typewriter_test.ts`, `audio_ui_sounds_test.ts`, `pseudo_locale_test.ts`,
`history_jump_test.ts`, `asset_grid_cache_test.ts`, `tool_dock_test.ts`, `title_backdrop_test.ts`,
`hold_still_test.ts`, `figure_portrait_test.ts`, the starters' `look_size_test.ts`.

Implementation note (G): `fonts.e2e.ts` opens the hello Level with `ui=1` (its HUD text), not the
title Screen. `fonts.e2e.ts`, `screens_focus.e2e.ts` and `editor.e2e.ts` launch through
`launchDomBrowser` (SwiftShader in CI; the `TOYART_E2E_CHANNEL` browser, headed, when set). The art
sheet gains dialogue and HUD rows.

### 21.2 CI changes

- `ci:static` gains `deno task ui:vendor --check`.
- `fonts.e2e.ts` joins the `capture-hello-quality` smoke shard; `screens_focus.e2e.ts` joins the
  `ui` shard (full tier); the UI visual cases join the visual shards (full tier), rebalanced by
  `shard_weights.json`; no new shard unless one passes 8 minutes.
- The `template` matrix's run step checks the download budget.

Implementation note (G): both new e2e files are also in `REST_SKIPS`; the Shard Path Table sends
Budget File and download-check changes to the demo shard; no new shard.

### 21.3 Streams

| Stream | Scope (disjoint files)                                                                                                                                                                            | Wave |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Seed   | deno.json pins, `tools/ui/` vendoring with fonts, metrics and the sprite, generated files, error codes, CONTEXT terms, ADR texts                                                                  | 0    |
| A      | Tokens, contrast, lint, Studio Theme, `ui.fonts`, `<toy-icon>`, base CSS, theme writer, font budget (`packages/ui/src/theme`, `fonts`, `icons`, `overlay`, `tools/perf` fonts)                    | 1    |
| B      | Editor: workspace, toolbar, status bar, inspector v2, asset grid, history, tool panel wrapper, editor CSS (`packages/editor/**`, render `ThumbnailTarget`)                                        | 1    |
| C      | Engine tools: dev panels themed, profiler panel, Tool Dock, hotkeys, `EditorHost` engine side (`packages/engine/src/dev/**`, `src/editor/**`, `src/profiling` UI)                                 | 1    |
| D1     | Screens v2, focus, input device, settings v5, `holdStill`, loading tips, pseudo-locale (`engine/src/screens/**`, `ui/src/screens/**`, `ui/src/localization`, `engine/src/settings`, `frame_rate`) | 1    |
| D2     | HUD kit v2, dialogue v2, toasts v2, UI sounds, portraits (`ui/src/widgets/**` except loading, `engine/src/kit/dialogue/**`, `engine/src/audio/audio_ui_sounds.ts`, `figures`, style SFX roles)    | 1    |
| E1     | `toyart-sidescroller` and `toyart-openworld` overlays                                                                                                                                             | 2    |
| E2     | `toyart-topdown` overlay and the base template's Screens v2 adoption                                                                                                                              | 2    |
| F      | Demo: Levels, `windowsill`, Toy Figures, UI, `tools/assets/toys`, `docs/demo-game.md`                                                                                                             | 2    |
| G      | QA-23 cases and probe, pseudo-locale automation, download budget, `fonts.e2e.ts`, `screens_focus.e2e.ts`, workspace e2e, art sheet subjects, CI                                                   | 2    |
| H      | Docs: `docs/ui-design.md`, `docs/editor.md`, accessibility, mobile, upgrading page, READMEs, features status                                                                                      | 2    |

Overlaps resolved at integration: A owns `base_css.ts`; D1 and D2 add their own CSS modules (§2.3).
B owns `packages/editor/src/host.ts` (types); C implements them in `engine/src/editor/`. D1 owns
`ui/src/widgets/loading_screen.ts`; D2 owns the rest of `widgets/`.

### 21.4 ADRs

- 0137 Three token tiers in one vocabulary; the UI Theme and the Studio Theme are two sources.
- 0138 Bundled variable fonts vendored from Fontsource, split by `unicode-range`, with
  metric-matched fallbacks.
- 0139 One external SVG icon sprite referenced by `<use href>`.
- 0140 The editor is a docking workspace of versioned Workspace Layouts; engine tools dock in it
  or in the Tool Dock.
- 0141 The showcase download budget counts the First Playable Set from a real load.

### 21.5 Terms (`CONTEXT.md`)

- **Design Token**: a `--toy-*` CSS custom property in one of three tiers (primitive, semantic,
  component).
- **Studio Theme**: the dark or light theme of the engine's own tools (editor, Dev Tools, Tool
  Dock, profiler, console).
- **Workspace Layout**: a named arrangement of editor panels in docks and tab groups; the
  **Workspace State** stores, per Project, the arrangement the Game Developer made of each.
- **Tool Dock**: the dock in the `dev` layer that hosts engine tool panels outside Edit Mode.
- **First Playable Set**: the resources a production build fetches before its first playable Frame.
- **Pseudo-locale**: the generated `qps` locale used to test text expansion.

### 21.6 Doc updates

`docs/ui-design.md` (new: tokens, themes, fonts, icons, motion, focus, contrast), `docs/editor.md`
(workspace, layouts, panels, history, Tool Dock), `docs/accessibility.md` (menu repeat, focus ring,
UI sounds), `docs/mobile.md` (HUD compact variant, safe areas), `docs/upgrading/` (Screens DOM and
CSS, token tier, settings v5, Style Preset font and role changes, editor layout key),
`docs/art-style/principles.md` §11 (token tables and fonts), `packages/ui/README.md`,
`packages/editor/README.md`, `packages/engine/README.md`, `docs/features.md` status,
`docs/demo-game.md`, the milestone page, `AGENTS.md`, `README.md`.

## 22. Deferred

- Floating and detached panels (v1.x).
- A visual token editor in the Style panel.
- Right-to-left layout and CJK font subsets (loaded per locale when a Game ships those locales).
- More demo shelves, the boss and the hub (v1.x, `docs/demo-game.md`).
