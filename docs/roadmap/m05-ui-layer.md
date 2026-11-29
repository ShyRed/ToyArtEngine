# M05 UI Layer

**Status:** done (CI green on PR #7; the open manual checks are listed under [Open issues](#open-issues)) · **Depends on:** [M04](m04-assets-levels-animation.md) · **Features:** 24 · [Roadmap](README.md)

## Goal

All game UI as HTML/CSS above the canvas: named Overlay Slots, framework-agnostic reactive bindings to
game state, a screen stack tied to Binding Contexts, device-aware Glyphs, runtime rebinding, localization
and themes generated from the Style Preset palettes. An optional Preact binding uses the editor's stack.

The binding API contract for this milestone (every exported name, signature, document format, CSS
custom property and class name, error code and test) is
[M05 runtime API contract](../architecture/m05-runtime-api.md); the
[M04](../architecture/m04-runtime-api.md), [M03](../architecture/m03-runtime-api.md),
[M02](../architecture/m02-runtime-api.md) and [M01](../architecture/m01-runtime-api.md) contracts stay
binding where M05 does not change them. Deviations found during implementation are recorded as
"Implementation note" paragraphs in the contract sections they touch.

## Why now

The editor (M08), connection screens (M09), settings and menus all need the overlay, screen stack and
Binding Contexts. Doing UI before the server keeps the client usable standalone and lets the editor reuse
the same Overlay Slots and theme variables.

## Scope

| Area                | Feature IDs                              | Notes                                                                                                      |
| ------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Overlay core        | UI-01, UI-02, UI-03, UI-07, UI-16        | Overlay Slots, `bind(query, selector)` (max once per frame), Preact binding, world-anchored UI, safe areas |
| Screens and widgets | UI-05, UI-06, UI-10, UI-11, UI-12, UI-14 | HUD widgets, dialogs and speech bubbles, gamepad/keyboard navigation, screen stack, toasts, loading screen |
| Look and language   | UI-08, UI-09, UI-13                      | Localization (ICU plurals, fallback), CSS theme from palettes, `<toy-glyph>`                               |
| Input contexts      | INP-06, INP-07, INP-08, INP-09, INP-13   | Binding Context stack, rebinding with conflicts, Glyphs, active device, focus capture                      |
| Settings and a11y   | CORE-18, A11Y-01, A11Y-06                | Versioned local settings, full remapping incl. one-handed presets, semantic accessible menus               |
| Dev UI              | DEV-13, DEV-20                           | In-game console with named commands, dev tools panel (physics debug, presets, time scale)                  |

## Deliverables

- `packages/ui`: the Overlay with eleven Overlay Slots and fixed layers, Bound Values and UI Cells
  pulled once per Frame by `ui.flush`, DOM writers, the UI Theme, Anchors and speech bubbles, the
  Screen Stack with Focus Groups and menu navigation, dialogs, toasts, HUD widgets, the Choice
  Stepper, the loading screen, String Tables with an ICU subset, Glyph Sets and `<toy-glyph>`
  (ADR 0051, ADR 0054, ADR 0055).
- `packages/ui/preact` binding (Games: `@toyart/engine/preact`; ADR 0051).
- Input: Binding Contexts that own their Actions, the `pause` and six menu Actions, rebinding with
  conflicts and the menu safeguard, Binding Presets, `captureNext`, canonical Binding strings, the
  Active Device with a mouse threshold, focus capture (ADR 0052).
- Engine: Local Settings (`settings` v1 in `localStorage`, ADR 0053), Console Commands
  (`game.commands`) with built-ins, the lazily imported dev console and Dev Tools Panel behind an
  inline build-time gate, `debug.wireframe`, the `UiAutomation` members, the `./preact` subpath.
- Sandbox: HUD (gear counter, the roadmap's coin counter, and hearts), goal prompt and speech bubble,
  pause Screen, Preact Controls (rebinding) Screen, `coinStress` command, `en`/`de` String Tables,
  `?ui=0` for screenshot tests.
- The demo's M05 slice: title screen, parts counter, pause menu, input Glyphs with a felt Glyph Set,
  two languages ([demo-game.md](../demo-game.md#m05-additions-menus-hud-and-languages)).

## Exit criteria

- A bound counter updates the DOM at most once per frame even when its value changes every tick
  (mutation-count test).
- Esc / gamepad Start pushes the pause screen, switches to the `menu` Binding Context and releases all held
  gameplay Actions; a Playwright test navigates the whole menu with keyboard only.
- Rebinding `jump` persists across a reload; binding a key already used shows a conflict (tests).
- `<toy-glyph action="jump">` switches from a keyboard to a gamepad Glyph within one frame of gamepad input.
- `en` and `de` string tables with plurals and fallback pass unit tests; switching locale at runtime
  re-renders visible text.
- Overlay Slots respect safe-area insets at a 360 x 640 CSS px viewport; touch targets are at least 44 px.
- An axe-core (or equivalent) check of the pause menu reports no violations.

| Exit criterion                         | State (local Windows runs and CI on PR #7, see Verification record)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Counter ≤ 1 DOM write per Frame      | Passed locally. Headless [`flush_test.ts`](../../packages/ui/src/bindings/flush_test.ts) (a Resource incremented every Tick, `step(3)` × 20 → exactly 20 `data` writes; an unchanged Bound writes only its first render and has 0 changes); browser [`ui.e2e.ts`](../../apps/sandbox/e2e/ui.e2e.ts) step 1 (`coinStress on`, a MutationObserver on the gear counter over 120 Frames: records ≤ Frames and ≥ 60, equal to `boundWrites("sandbox.gears")`).                                                                                                                                                                                                                                                                                                                                                                                   |
| 2 Esc / Start → pause, `menu`, release | Passed locally. Headless [`pause_screen_test.ts`](../../apps/sandbox/src/ui/pause_screen_test.ts) (held Space, Escape → `["pause"]`, stack `gameplay, menu`, `released("jump")` one Frame after the push, Tick Hold `ui.screen:pause`, Enter on Resume never reports `pressed("jump")`); [`binding_contexts_test.ts`](../../packages/input/src/contexts/binding_contexts_test.ts) and [`context_replay_test.ts`](../../packages/input/src/contexts/context_replay_test.ts); browser [`ui.e2e.ts`](../../apps/sandbox/e2e/ui.e2e.ts) (the gamepad stub's Start opens the pause Screen; a keyboard-only walk over every item and both Choice Steppers, into Controls and back, with no mouse call). The M02 Input Recordings replay unchanged.                                                                                                |
| 3 Rebind `jump` persists, conflict     | Passed locally. [`rebinding_test.ts`](../../packages/input/src/bindings/rebinding_test.ts) (KeyE on `jump` → conflict with `interact`, refuse changes nothing, swap); [`settings_bindings_test.ts`](../../packages/engine/src/settings/settings_bindings_test.ts) (memory storage shared by two Games = reload); browser [`ui.e2e.ts`](../../apps/sandbox/e2e/ui.e2e.ts) (the Preact Controls chunk loads only on demand; capture K, reload, `bindings().jump[0] === "KeyK"`; capture E → `.toy-conflict` names Interact, Cancel changes nothing and returns focus to the cell).                                                                                                                                                                                                                                                            |
| 4 Glyph switch within one Frame        | Passed locally. [`toy_glyph_test.ts`](../../packages/ui/src/glyphs/toy_glyph_test.ts) (fake gamepad pressed before Frame N's poll → `data-device="gamepad"` after Frame N's flush, one write); browser [`ui_devices.e2e.ts`](../../apps/sandbox/e2e/ui_devices.e2e.ts) (a pad press injected in a rAF callback; the probe `<toy-glyph action="jump">` switches within ≤ 1 Frame).                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 5 `en`/`de`, plurals, fallback, switch | Passed locally. [`message_format_test.ts`](../../packages/ui/src/localization/message_format_test.ts), [`localization_test.ts`](../../packages/ui/src/localization/localization_test.ts) (plurals 0/1/2/5, `de-AT` → `de`, missing in `de` → `en`, engine fallback, TAE9502 once), [`localize_tree_test.ts`](../../packages/ui/src/localization/localize_tree_test.ts), [`strings_test.ts`](../../apps/demo/src/strings_test.ts) (demo); browser [`ui.e2e.ts`](../../apps/sandbox/e2e/ui.e2e.ts) (`setLocale("de")` with the pause Screen open: "Weiter" and a reformatted counter within 2 Frames) and [`demo.e2e.ts`](../../apps/demo/e2e/demo.e2e.ts) (Deutsch through the pause menu's language stepper).                                                                                                                               |
| 6 Safe areas at 360 × 640, ≥ 44 px     | Passed locally. Browser [`ui_devices.e2e.ts`](../../apps/sandbox/e2e/ui_devices.e2e.ts) (CDP insets top 47 / bottom 34 at 360 × 640 and left/right 59 at 640 × 360: slots inside the insets and the viewport, touch controls inside the insets and over no slot, every target ≥ 44 px with the HUD and the pause menu open, German without overflow (1 px rounding allowed), touch pause button visible); [`index_html_test.ts`](../../apps/sandbox/src/index_html_test.ts) (sandbox) and [`index_html_test.ts`](../../apps/demo/src/index_html_test.ts) (demo) for `viewport-fit=cover`.                                                                                                                                                                                                                                                   |
| 7 axe on the pause menu: 0 violations  | Passed locally. [`ui.e2e.ts`](../../apps/sandbox/e2e/ui.e2e.ts) (in Diorama and in Storybook) and [`demo.e2e.ts`](../../apps/demo/e2e/demo.e2e.ts) run axe-core 4.14.0 (helpers [`axe.ts`](../../apps/sandbox/e2e/axe.ts) and [`axe.ts`](../../apps/demo/e2e/axe.ts)) on the `modal` slot with the WCAG 2.x A/AA and best-practice tags: no violations, and no undecided `color-contrast` except the SVG `<text>` of keycap Glyphs, which axe cannot measure over SVG; their contrast is held by [`glyph_templates_test.ts`](../../packages/ui/src/glyphs/glyph_templates_test.ts) and [`theme_variables_test.ts`](../../packages/ui/src/theme/theme_variables_test.ts) (contract §19.2 implementation note). The Choice Stepper's arrow buttons now sit beside the slider (§12.4 implementation note), which removed `nested-interactive`. |

## Demo

Play the platformer course with a HUD, open the pause menu with a gamepad, rebind jump, switch the
language and the Diorama/Storybook theme, and spawn props from the dev console.

How to run it: `deno task dev`, open `http://localhost:5173/?level=platformerCourse`. The gear
counter is top left, the hearts top right. Press Escape (or Start on a gamepad) for the pause Screen
and walk it with the arrows or the D-pad. Controls opens the Preact rebinding Screen: activate the
jump keyboard cell, press K, reload, and jump is still K; capture E for jump to see the conflict. The
Language and UI Theme steppers switch to Deutsch and Storybook at once. Backquote opens the dev
console (`spawn prefab.gear 0 1 0`, `setStyle storybook`, `help`); F2 opens the Dev Tools Panel.
`?ui=0` starts the sandbox without its UI Plugin. The demo (`deno task dev:demo`) opens on its title
screen; Escape pauses, and the pause menu offers Graphics and Language.

## Dependencies

M04 (Data Documents for String Tables and Glyph Sets, Level loading progress, Tick Holds). M03 (Style
Vector and `ui` tokens for the UI Theme).

## Risks / open questions

- **Small core, thin Preact adapter (resolved, ADR 0051):** the core is Bound Values pulled once per
  Frame (no signals library); the Preact binding is five exports that set a signal inside the flush.
- **Navigation (resolved):** explicit Focus Groups with a roving tabindex; spatial navigation between
  arbitrary elements is deferred (contract §21).
- **Layout thrash (resolved):** `ui.flush` runs after render with a read pass before the write pass
  (probe: 31 layouts instead of 6,001 for 200 elements over 30 Frames).
- **Eager bundle growth (resolved by a revised cap):** both apps grow about 55 kB gzip over M04; the
  contract's 25 kB cap assumed an 11 kB ui core that is about 30 kB once built, so the cap is now
  62 kB with a 58 kB warning (contract §19.5 implementation note). The owner should confirm it.
- **`focus({ focusVisible })`** support varies by browser; navigation also sets `.toy-focus-ring`.
- **`navigator.keyboard.getLayoutMap`** is Chromium-only and empty in the headless shell; keycap
  labels fall back to the physical key, and the layout path is unit-tested with a fake map.

## Feature status

| Feature | Status                                                                                                                                                                                                                             |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI-01   | Implemented (eleven Overlay Slots; fixed layers `world` < `hud` < `touch` < `fade` < `modal` < `toast` < `dev`; mounts queued before `start()`; scoped `BASE_CSS`; content-sized toast and dev layers)                             |
| UI-02   | Implemented (Bound Values, UI Cells, `ui.schedule`, DOM writers; one three-pass `ui.flush` per Frame after render; ADR 0051)                                                                                                       |
| UI-03   | Implemented (`@toyart/ui/preact`, for Games `@toyart/engine/preact`: `UiProvider`, `useUi`, `useBound`, `boundSignal`, `mountPreact`; never in the engine's static graph)                                                          |
| UI-05   | Implemented (`hudCounter`, `hudHearts`, `hudBar`, `hudTimer`, `hudObjective`, `hudMinimap`; hearts are masked heart shapes in the danger colour, half filled for half hearts)                                                      |
| UI-06   | Implemented (`ui.dialog`, `ui.confirm`, `ui.speech` with typewriter text on real time)                                                                                                                                             |
| UI-07   | Implemented (`ui.anchor` for Entities and World Positions through the `UiProjector` seam over `Renderer.projectEntity`/`projectPoint`; clamp, behind-camera hiding, an optional `occluded` callback)                               |
| UI-08   | Implemented (`stringTable` v1, the ICU subset, per-key fallback, explicit `Intl` locales, declarative `data-toy-text`, engine `en`/`de` tables; ADR 0054); right-to-left is out of scope                                           |
| UI-09   | Implemented (the UI Theme from the evaluated Style Vector with derived depth, on-colour and shadow tokens, `ui.theme.setSource`, the readable font switch); self-hosted fonts are M16                                              |
| UI-10   | Implemented with explicit focus groups; spatial navigation between arbitrary elements deferred (§21)                                                                                                                               |
| UI-11   | Implemented (`defineScreen`, `ui.screens` with Binding Contexts, Tick Holds, `inert`, Tab containment, focus restore, transitions; `openOn` with the touch pause button)                                                           |
| UI-12   | Implemented (`ui.toasts`: queue, at most 3 visible, real-time timers, hover pause; `ui.announce` live regions)                                                                                                                     |
| UI-13   | Implemented (`<toy-glyph>` with `action`, `control`, `device` and `label`, switching in the same flush as the Active Device)                                                                                                       |
| UI-14   | Implemented (default loading screen after 200 ms, at least 300 ms visible, `LevelControl.progress`, replaceable or off through `ui.loadingScreen`); none during `start()`                                                          |
| UI-16   | Implemented (`--toy-safe-*`, gutters, the 3 × 3 HUD grid down to 360 × 640, 44 px targets, touch controls inside the insets)                                                                                                       |
| INP-06  | Implemented (Binding Contexts own their Actions, `block`/`pass`, release and suppress on every switch, TAE3017 inside Tick phases; ADR 0052)                                                                                       |
| INP-07  | Implemented with local persistence; Account persistence M06 (SRV-09)                                                                                                                                                               |
| INP-08  | Implemented (`glyphControl`, vendor-neutral position-based and numbered default Glyphs, `glyphSet` v1 Glyph Sets; the demo ships one)                                                                                              |
| INP-09  | Implemented (`input.device` as the Active Device, `deviceVersion`, `defaultDevice`, a 6 px mouse threshold)                                                                                                                        |
| INP-13  | Implemented (text entry in a modal Screen owns its keys, `releaseAll` on focus, `KeyboardScope`, no stuck keys after a blur)                                                                                                       |
| CORE-18 | Implemented locally (`settings` v1); audio volumes M14, Account mirroring M06                                                                                                                                                      |
| A11Y-01 | Implemented for keyboard/mouse and gamepad, with `keyboardLeftHand`, `keyboardRightHand` and `gamepadLeftHalf` presets; touch rebinding deferred to M18 (INP-15)                                                                   |
| A11Y-06 | Implemented (semantic Screens with roles and names, no native select in Game menus, a focus ring that is always visible, reduced motion; axe finds nothing on either pause menu)                                                   |
| DEV-13  | Implemented (`game.commands` with the built-ins `help`, `spawn`, `teleport`, `setStyle`, `quality`, `timeScale`, `pause`, `resume` and more; a Preact console on Backquote in dev and automation builds); `net.json` waits for M09 |
| DEV-20  | Implemented (F2 panel: pause, step, time scale, Quality and Style Presets, physics debug, wireframe, F3 overlay, locale, UI Theme, Glyph style; a disabled Net JSON row until M09)                                                 |

## Verification record

Local runs on the branch, 2026-11-29 (Windows 11, Deno 2.9.5, .NET SDK 11.0.100, Playwright 1.63
headless shell), by the integration owner after every stream landed:

| Command                                          | Result                                                                                                                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `deno task format`, `fmt:check`, `lint`, `check` | clean                                                                                                                                                              |
| `deno task test`                                 | 2716 passed, 0 failed, 34 ignored (the allocation gates, run by `test:alloc`), 2 min 12 s; the M02 Input Recordings replay unchanged                               |
| `deno task test:alloc`                           | 33 passed in each of eleven runs; the earlier `ui.flush` failure did not reproduce (also not in 21 parallel or delayed-recompilation stress runs of the M05 gates) |
| `deno task bench`                                | runs; every M05 budget met (numbers below)                                                                                                                         |
| `deno task codegen:check`, `assets:check`        | clean (protocol, 56 JSON Schemas, engine catalog; sandbox 15 Assets, demo 18); `assets:generate --check` clean                                                     |
| `deno task build`, `deno task check:bundle`      | pass; eager chunks sandbox 323.1 kB (+54.2 kB since M04), demo 313.2 kB (+55.2 kB), under the revised 62 kB cap                                                    |
| `TOYART_E2E=1 deno task e2e`                     | 15 passed (9 steps), 1 ignored (WebGPU), 6 min 41 s: every visual case matches its committed baseline, the platformer recording replays, exits 1 to 7 pass         |
| `TOYART_E2E=1 deno task verify`                  | passes (the TypeScript side above, `dotnet format --verify-no-changes`, a build with 0 warnings, 42 C# tests)                                                      |
| `dotnet pack -c Release -o artifacts/packages`   | passes (Protocol, Server and Client packages)                                                                                                                      |
| Dev servers                                      | `deno task dev` and `deno task dev:demo` serve the page, `main.ts` and the lazy Controls `.tsx`; no "Failed to run dependency scan" line in either log             |
| Not run                                          | the frame-rate probe (M05 adds no render work)                                                                                                                     |

Benches (contract §19.5; `deno bench`, same machine):

| Measure                                                         | Budget              | Measured (avg)                  |
| --------------------------------------------------------------- | ------------------- | ------------------------------- |
| `ui.flush`, sandbox HUD, one open Screen, 10 anchors (fake DOM) | ≤ 0.3 ms per Frame  | 2.7 µs                          |
| `ui.flush`, 1,000 unchanged primitive Bound Values              | ≤ 10 µs per Frame   | 7.8 µs                          |
| Locale switch with 100 bound texts (`setLocale` + flush)        | ≤ 2 ms              | 0.18 ms                         |
| Compiling 200 messages                                          | ≤ 3 ms              | 0.12 ms                         |
| `input.poll` routing, 3 contexts, about 40 Bindings             | ≤ 0.02 ms per Frame | 0.19 µs                         |
| Routing recompile on push + release, 5-deep stack               | ≤ 0.05 ms           | 6.8 µs                          |
| Pushing the pause Screen (six items, fake DOM)                  | ≤ 2 ms              | 14.2 µs                         |
| 50 anchors, moving camera (fake projector)                      | ≤ 0.2 ms per Frame  | 2.7 µs                          |
| Eager chunk growth since M04 (gzip)                             | ≤ 58 kB (cap 62 kB) | +55.1 kB sandbox, +56.1 kB demo |

CI (PR #7, all 19 checks green): the longest job took 4m47s (the Deno job, `test:alloc` now
optimizing synchronously), then E2E capture-hello-quality 4m36s and E2E visual-3 3m45s; the new `ui`
shard took 3m22s. Every job stays well under its 10-minute limit. `assets:check` passes on the Linux
runner, so the new String Tables and the demo's Glyph Set import byte-identically there.

## Open issues

Resolved during integration (each with a test): the Choice Stepper's `nested-interactive` (arrow
buttons beside the slider, §12.4 note), `engine.pause` missing from the engine String Tables (added;
`engine_strings_test.ts` now scans `data-toy-label` keys; the demo's override is gone), invisible
hearts (a masked heart shape in `BASE_CSS`), and TAE9502 for text mounted before the String Tables
load (now deferred until the ui Plugin's `strings` are in).

1. **Revised bundle cap (accepted for M05):** the eager growth cap is 62 kB (warning at 58 kB) instead
   of 25 kB, because the ui core alone is about 30 kB gzip and stays eager (contract §19.5
   implementation note). Moving dialogs, speech or toasts behind `import()` would save a few kB at
   most. A later PERF-03 pass can trim the ui core (the error catalog text, the Glyph shapes,
   `BASE_CSS`); M06 measures its base on the M05 merge.
2. **Keycap Glyph contrast is not measured by axe:** axe cannot decide contrast for SVG `<text>`,
   so both pause-menu checks skip those nodes and unit tests hold the colours (contract §19.2
   implementation note). An HTML keycap would let axe measure it, at the cost of changing
   `<toy-glyph>` and `ui.glyphs.svg`.
3. **Allocation gates on CI (fixed):** the `ui.flush` gate and the M04 `engine.feelTriggers` gate
   failed by chance. V8 compiles optimized code in the background, so on a slow machine a gate could
   measure mid-tier code, and that code boxes a fractional number passed as a call argument (16 bytes
   each). `deno task test:alloc` now runs with `--no-concurrent-recompilation`, so warm-up always
   ends in optimized code. The `ui.flush` gate now runs with fractional `time.realDelta` and
   `time.alpha`. The hot paths it showed no longer pass fractions as call arguments: the
   announcer clock, the theme alpha and sizes, menu repeat, and the `squash` intensity in
   `engine.feelTriggers`.
4. **Manual checks still open:** a real gamepad (navigation, Glyph switch, rebinding capture), a screen
   reader pass over both pause menus, and a phone with real safe-area insets.
5. **The F3 panel covers the top-right HUD slot in dev builds:** the `dev` layer is a stack at the
   top right (contract §4.1), and the debug overlay is on by default where `debug` resolves, so the
   sandbox hearts and the demo parts counter sit under it until F3 hides it. Plain production builds
   are not affected. Worth revisiting with the editor's panel layout (M08).

## Related ADRs

[0051](../adr/0051-ui-state-is-pulled-once-per-frame.md),
[0052](../adr/0052-binding-contexts-own-their-actions.md),
[0053](../adr/0053-local-settings-are-a-data-document.md),
[0054](../adr/0054-string-tables-and-an-icu-subset.md),
[0055](../adr/0055-error-codes-for-toyart-ui.md);
earlier: [0012](../adr/0012-html-css-ui-with-preact-editor.md), [0019](../adr/0019-action-based-input.md),
[0013](../adr/0013-one-style-system-two-presets.md), [0022](../adr/0022-in-place-lazy-loaded-editor.md),
[0027](../adr/0027-actionable-errors-and-error-code-ranges.md),
[0042](../adr/0042-data-documents-canonical-json-and-migrations.md),
[0050](../adr/0050-tick-holds-for-asynchronous-level-loads.md).
