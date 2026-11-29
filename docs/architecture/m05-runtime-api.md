# M05 runtime API contract

- Status: accepted for implementation; **binding for M05** (milestone [M05 UI Layer](../roadmap/m05-ui-layer.md)). Where it disagrees with the M01, M02, M03 or M04 contract, this document wins.
- Date: 2026-11-29
- Toolchain: Deno 2.9.5 (TypeScript 6.0.3), Vite 8.3.8, Playwright 1.63.0 (Chromium 153), three.js 0.187.0, .NET SDK 11.0.100. Already pinned and now used: `preact` 11.2.0, `@preact/signals` 2.11.4 (its `@preact/signals-core` 1.14.5 stays a transitive dependency, never imported directly). New pinned npm package: `axe-core` 4.14.0 (MPL-2.0; Playwright tests only, never in a bundle). Not added: `intl-messageformat`, `@axe-core/playwright`, any DOM shim (`happy-dom`, `linkedom`), any `@fontsource/*` package (§21).

Several engineers implement M05 against this document **in parallel**. It fixes every new exported
name, signature, document format, CSS custom property and class name that is API, semantic rule,
error code and test location in M05. The M01–M04 contracts ([m01](m01-runtime-api.md),
[m02](m02-runtime-api.md), [m03](m03-runtime-api.md), [m04](m04-runtime-api.md)) stay binding for
everything this document does not change; where they disagree, this document wins for M05, and §20
lists the doc fixes that ship in the same change.
Terms follow [CONTEXT.md](../../CONTEXT.md) exactly; the terms M05 adds are listed in §20.4.

Approach in one paragraph: **UI is a pure function of state, pulled once per Frame.** The World,
its Resources and a few UI-owned cells are the only state. A **Bound Value** (`ui.bind(selector)` or
`ui.bind(query, selector)`) is a selector plus its last result; the System `ui.flush` (postRender,
once per Frame, after `render.draw`) evaluates every live selector, compares with the previous
result (`Object.is` or a given equality) and only then runs the write callbacks, in two passes:
every DOM read first, every DOM write second. Nothing in the core schedules its own
`requestAnimationFrame`, no signals library sits in the core, and a selector that does not change
costs one function call per Frame (VERIFIED 1.1 µs for 100 bindings). Every higher feature is built
from that one primitive: DOM writers, `<toy-glyph>`, localized text, the UI Theme (CSS custom
properties pulled from the evaluated Style Vector), world-anchored elements, toasts, the loading
screen and HUD widgets. The **Screen Stack** couples screens to the **Binding Context** stack in
`@toyart/input`: pushing a menu Screen pushes the `menu` Binding Context, which releases every held
gameplay Action and suppresses controls still held until they go up, so nothing leaks across the
switch and Input Recordings stay exact (recordings store Action results, never contexts). The
optional Preact binding is a five-export adapter that turns a Bound Value into a signal set inside
the same flush; Games import it as **`@toyart/engine/preact`**. Persistent Player choices (Bindings,
locale, theme, accessibility, quality) are one `settings` Data Document in `localStorage`, migrated
like every M04 document. Everything DOM-touching takes injected targets, so the whole core runs
headless under `deno test` with hand-written fakes; Playwright covers the real browser.

How to read the signatures (same rules as M01–M04):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public exports without updating this document.
- "Inside a phase" / "outside a phase" mean what M01 §3 says. "Frame `F`" is `ctx.time.frame`.
- MUST, MUST NOT and "throws/logs TAEnnnn" are binding, and each one has a test (§18).
- Numbers marked **VERIFIED** were measured by the M05 research probes (scratch `m05/probes/p1..p9`,
  outside the repo) on the reference machine (Windows 11, Deno 2.9.5, Vite 8.3.8, Playwright 1.63
  with Chromium 153 headless shell). §0.1 summarizes them. Anything not marked VERIFIED is a design
  rule that its stream proves with the test named next to it.
- Numbers marked **TUNED** are chosen here where `docs/art-style/` gives no value; they live in one
  named constant and may change without a contract change.
- JSON examples are complete and valid against the generated schemas unless they say "excerpt".
  Committed files use the canonical layout (`formatDocument`, M04 §3.3).

## Contents

0. Decisions at a glance (0.1 probe results, 0.2 considered and not adopted)
1. Invariants
2. Packages and file layout
3. The reactive core: Bound Values, UI cells, the Frame flush, the read/write schedule (UI-02)
4. The Overlay: layers, Overlay Slots, safe areas, base CSS (UI-01, UI-16)
5. DOM writers and localized text bindings (UI-02, UI-08)
6. The UI Theme: CSS custom properties from the Style Vector (UI-09)
7. World-anchored UI and speech bubbles (UI-07, UI-06)
8. Input: Binding Contexts, rebinding, presets, capture, Active Device, focus capture (INP-06, 07, 09, 13, A11Y-01)
9. Glyphs: Glyph Sets and `<toy-glyph>` (INP-08, UI-13)
10. Localization: String Tables, the message subset, fallback, formatting (UI-08)
11. Screens, focus groups, menu navigation and accessible menus (UI-10, UI-11, A11Y-06)
12. Dialogs, toasts, HUD widgets, the Choice Stepper and the loading screen (UI-05, UI-06, UI-12, UI-14)
13. Local settings (CORE-18)
14. The Preact binding (UI-03)
15. Dev console and dev tools panel (DEV-13, DEV-20)
16. Engine wiring, options, schedule, automation, exports; sandbox and demo content
17. Errors
18. Usage examples (opening with the Game Developer path)
19. Tests: feature and exit-criterion tables, perf, bundle, allocation, Playwright and CI
20. Implementation streams; doc, ADR and config changes; risks
21. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic                             | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reactive core (UI-02)             | **Pull, not push.** `ui.bind(selector, options?)` and `ui.bind(query, selector, options?)` return a **Bound Value** `Bound<T>` (`value`, `watch(apply)`, `dispose()`). The System **`ui.flush`** (phase postRender, after `input.haptics`, label `ui`; the browser-only `engine.overlay` declares `before: ["ui.flush"]`, so headless schedules resolve) evaluates every live selector once per Frame in registration order, compares with `equals` (default `Object.is`; `shallowEqual` exported) and calls watchers only on change. Selectors read the World directly; nothing has to call `set()`. No signals library, no `requestAnimationFrame`, no microtasks in the core. Headless `step(n)` runs frame phases once, so "at most once per Frame" holds in tests too; UI timers (toasts, typewriter, transitions, loading delays, navigation repeat) run on `time.realDelta`, which is 0 in `step`, so tests drive them with `game.advance(seconds)` (§3.4). ADR 0051.                                                                                                                                                                                                                                                                                                                    |
| UI cells                          | `ui.cell(initial, { label })` returns a `UiCell<T>` (`value`, `set`, `update`, `version`): a plain box for UI-owned state (a selected tab, a draft text) that selectors read. Setting a cell writes no DOM; the next flush picks it up. Game state that must be saved or hashed lives in Components and Resources, never in cells.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| No layout thrash                  | The flush runs three passes per Frame: (1) evaluate selectors (no DOM access), (2) **read** callbacks (`ui.schedule.read`, anchor measurements), (3) **write** callbacks (watchers, `ui.schedule.write`). Engine writers write `Text.data`, attributes, classes and `transform` only. VERIFIED: 200 bound elements cost 31 layouts / 18.9 ms over 30 Frames read-then-write vs 6,001 layouts / 299.8 ms interleaved.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| DOM writers                       | `ui.text`, `ui.message`, `ui.attribute`, `ui.toggleClass`, `ui.styleVariable`, `ui.hidden` bind a selector to one DOM target and write only on change (one write per change per Frame). Number text is formatted with the current locale. They are the only DOM writes M05's own widgets use.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Overlay (UI-01)                   | `@toyart/ui` takes over the M01 Overlay root `div[data-toyart-overlay]`. Fixed child layers in z-order: `world` (anchors) < `hud` (a 3 × 3 grid of the nine edge/center Overlay Slots) < `touch` (M01 touch controls) < `fade` (Level fade) < `modal` slot (Screens, dialogs, loading screen) < `toast` slot < `dev` (F3 panel, dev console, dev tools panel). Slot names are exactly UI-01's: `top-left`, `top`, `top-right`, `left`, `center`, `right`, `bottom-left`, `bottom`, `bottom-right`, `modal`, `toast`. `ui.mount(slot, node)` and `ui.screens.push` work before `start()` (queued and attached when the Overlay exists); a headless Game given `ui: { document }` builds the full Overlay on a fake root at once (`attached` true), without one mounts are no-ops. The `toast` and `dev` layers are sized to their content (corner stacks), never full-viewport, so they cover nothing below them. The root carries `lang`, `data-toy-device` (Active Device, else `input.defaultDevice`), `data-toy-touch-controls` and `data-toy-reduce-motion` (`settings.accessibility.reduceMotion` folded with the media query, written at attach before anything else); every reduced-motion CSS rule keys off that attribute.                                                             |
| Safe areas (UI-16)                | The Overlay root defines `--toy-safe-top/right/bottom/left: env(safe-area-inset-*, 0px)` and pads the `hud`, `modal` and `toast` layers by `max(var(--toy-gutter), var(--toy-safe-*))`; the M01 touch controls are positioned inside the same insets, and the HUD keeps their area free while they are shown. Buttons get `min-width/min-height: max(44px, var(--toy-touch-min))` (token 48 px, test floor 44 px). Both apps' `index.html` carry `viewport-fit=cover`. VERIFIED with CDP `Emulation.setSafeAreaInsetsOverride` at 360 × 640.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| UI Theme (UI-09)                  | The **UI Theme** is the set of `--toy-*` CSS custom properties on each Game's Overlay root, written by `ui.flush` from the **evaluated Style Vector** (`ui.colors.*`, `ui.radius.*`, `ui.borderWidth`, `ui.depth`) interpolated by `time.alpha`, plus fonts from `style.preset.ui`, plus derived tokens (`--toy-color-<key>-depth` in OKLCH with gamut mapping, `--toy-color-on-danger`/`-on-success`/`-on-warning` picked for contrast, `--toy-shadow-soft`). Only changed variables are written. `ui.theme.setSource(preset)` pins the UI Theme to one Style Preset independent of the world (§6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| World-anchored UI (UI-07)         | `ui.anchor(element, { entity \| position, offset, clamp, hideBehindCamera, occluded })` positions an element at the projection of the Entity's **rendered** (alpha-interpolated, Floating-Origin-relative) transform, or of a World Position (a hit point for a damage number), through a `UiProjector` seam that engine glue implements with the new `Renderer.projectEntity` / `projectPoint`. `transform: translate3d()` writes only when the rounded (0.25 px) position changes. Occlusion is an optional callback. ui never imports render.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Binding Contexts (INP-06)         | In `@toyart/input`. A **Binding Context** owns a set of Actions and Axes; every Action/Axis belongs to exactly one context (TAE3011 otherwise). Built-in contexts: `gameplay` (bottom; owns everything not claimed elsewhere), `menu` (owns the six engine menu Actions, `below: "block"`), `blocked` (owns nothing, blocks everything: dev console, Binding capture). `input.contexts.push(name)` returns a release function (like `time.hold`), releases stack in any order. Push, release and every Binding change **throw TAE3017 inside `preTick`/`tick`/`postTick`**, so the routing every Tick sees is fixed for the whole Tick. Topmost active context that binds a control consumes it, recorded per (Action, control) so a claimed control never reaches a lower Action through another of its Bindings; `below: "block"` hides all lower contexts, `below: "pass"` passes controls it does not bind (pattern: a `prompt` context, §18.10). A switch **releases** every Action that loses its context (one `released` edge, through the explicit slot mechanics `ActionSlot.live`, `ButtonSlot.suppressed` and cursor sync of both views, §8.3) and **suppresses** every control still physically down until it goes up, so Space that confirmed "Resume" never jumps. ADR 0052.      |
| New default Actions               | `pause` (gameplay: `Escape`, `Gamepad.Start`) and the menu Actions `menuUp`, `menuDown`, `menuLeft`, `menuRight`, `menuConfirm`, `menuBack` (context `menu`). Directional button Bindings are added: `Gamepad.DPadUp/Down/Left/Right`, `Gamepad.LeftStickUp/Down/Left/Right` (0.5 press, 0.35 release, TUNED). M02 Input Recordings replay unchanged (an Action a recording lacks stays released).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Rebinding (INP-07, A11Y-01)       | `input.bindings`: `of`, `defaults`, `contextOf`, `set`, `rebind(target, binding, { part, onConflict })`, `conflicts`, `reset`, `applyPreset`, `overrides`, `load`, `glyphControl`, `version`, `onChange`. Conflicts are **data** (`BindingConflict[]`), never exceptions: same control on another Action or Axis of the same context, or an engine-reserved control (F1–F4, Backquote while dev tools are on). `onConflict: "refuse"` (default) changes nothing and returns the conflicts; `"swap"` (same dimension only) and `"unbind"` resolve them. **Menu safeguard:** no change (`rebind`, `set`, `reset`, `applyPreset`, `load`) may leave `menuConfirm`, `menuBack`, `menuUp` or `menuDown` without a Binding on a device kind that had one (`reservedBy: "menu"`), so no Player locks themselves out of menus on any device. Presets `default`, `keyboardLeftHand`, `keyboardRightHand`, `gamepadLeftHalf`. `input.captureNext()` resolves the next pressed control (any key in the widened `KeyCode`, gamepad button, mouse button on the capturing element), pushing `blocked` while it waits; Escape, gamepad Start, window blur and a click elsewhere cancel.                                                                                                                       |
| Binding strings                   | Every Binding has one canonical string (`formatBinding`/`parseBindingString`): plain ids stay as they are; composites are `"2d:KeyI/KeyK/KeyJ/KeyL"` and `"1d:Minus/Equal"`. Settings and the Automation API store strings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Active Device (INP-09)            | `input.device` (Frame-current, M01) is the **Active Device**; new `input.deviceVersion` (increments on every change) and `input.defaultDevice` (`"touch"` while the M01 touch controls are shown, else `"keyboardMouse"`; used while `device` is `"none"`). M05 adds a mouse-movement threshold (6 px accumulated per Frame, TUNED) before mouse motion flips a gamepad Player back to keyboard Glyphs. Tick code keeps reading `input.tickDevice`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Focus capture (INP-13)            | **Inside this Game's modal Screen** only text entry (`textarea`, `select`, contenteditable, `input` of a text-entry type) owns its keys; range, checkbox, radio, color and button inputs there stay navigable by menu Actions. Everywhere else (dev layer, host page, editor) every form control keeps owning its keys as in M01 (`ownsKeyboardEvent`, §8.7). A text-entry element gaining focus calls `releaseAll()` (every Action released, every control suppressed until up); window blur and a hidden page set keyboard and mouse buttons up as in M01 and suppress only gamepad and touch controls, so no key sticks after Alt+Tab.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Glyphs (INP-08, UI-13)            | Lookup is two-step: input answers **which control** (`input.bindings.glyphControl(target, device)`), ui answers **how it looks** (Glyph Sets). Engine default Glyphs are generated in code by position and are vendor-neutral: keycaps with labels, a four-dot face-button diamond with the pressed position filled, bumpers, triggers, sticks, D-pad, two center pills, mouse, touch. A Player setting switches face buttons to the neutral **numbered** style (1–4 by position). No letter, shape or colour scheme of any vendor exists in code or data. **Glyph Sets** are replaceable `glyphSet` Data Documents (`*.glyphs.json`, `data.glyphs-*`) holding structured descriptions (`key`, `face`, `shape` with path data), rendered with `createElementNS`, never `innerHTML`. `<toy-glyph action="jump">` re-renders in the same `ui.flush` as the Frame in which `input.device` changes (VERIFIED: pad press polled and Glyph written in the same Frame). Its `label="full\|control\|none"` attribute picks the accessible name ("Jump: Space", "Space", or decorative `aria-hidden`), so a Glyph next to a visible Action name does not announce twice. On the touch device a target without a Touch Binding renders hidden (no "?"), and Games show a `.toy-hint--touch` line instead. |
| Localization (UI-08)              | **String Tables** are `stringTable` Data Documents (`*.strings.json`, `data.strings-<locale>`), one locale each. Messages use an in-house **ICU subset** (`{arg}`, `{arg, number[, integer\|percent]}`, `{arg, date, short\|medium\|long}`, `plural` with `=N`/categories/`#`, `selectordinal`, `select`, nesting, `'` quoting) compiled once at load (VERIFIED 1.0 kB gzip vs 9.8 kB for `intl-messageformat`). Fallback per key: `de-AT` → `de` → the project's `defaultLocale` → engine strings. Every `Intl` call gets an explicit resolved locale (VERIFIED: the implicit default differs between Deno and Chromium). `localization.version` bumps on `setLocale` and on hot reload; every localized writer depends on it, so the next flush re-renders visible text once. Elements with `data-toy-text` / `data-toy-label` are translated declaratively. ADR 0054.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Screens (UI-11)                   | `defineScreen({ name, doc, context, holdTicks, modal, dismissible, slot, mount })`; `ui.screens.push/pop/replace/clear/openOn`. A modal Screen renders `role="dialog" aria-modal="true"` over a full-layer `.toy-backdrop` in the `modal` slot, makes every lower layer and Screen `inert`, contains Tab, exits pointer lock when this Game holds it, pushes its Binding Context (default `menu`), optionally holds Ticks (`time.hold("ui.screen:<name>")`), restores focus on pop and plays CSS enter/leave transitions (reduced motion → 120 ms fades). `push` before `start()` takes the context and hold at once and attaches the root when the Overlay exists. Screen changes throw TAE9408 inside Tick phases. **No `<dialog>.showModal()`**: the top layer would cover the `dev` layer. `ui.screens.openOn("pause", pauseScreen)` wires the exit criterion in one line (plus a DOM pause button for touch Players); the engine ships no pause screen (UI-04 is M16).                                                                                                                                                                                                                                                                                                                     |
| Navigation (UI-10, A11Y-06)       | **Explicit focus groups** with a roving tabindex (`host.focusGroup(container, { orientation, columns, wrap })`), moved by the menu Actions, so keyboard arrows, D-pad and left stick share one path; with several groups, navigation crosses groups at their edges and wraps at Screen level; hold-to-repeat 400 ms then every 120 ms (TUNED). `menuConfirm` clicks the focused element (`ui.lastActivation` tells handlers that a gamepad click carries no user activation); `menuBack` calls the Screen's `onBack` or pops (unless `dismissible: false`). Keyboard and gamepad focus moves use `focus({ focusVisible: true })` (VERIFIED) and add the `.toy-focus-ring` class (fallback for browsers without `focusVisible`). Game menus use the **Choice Stepper** (`choiceStepper`: a `role="slider"` item with `aria-valuetext`, menuLeft/menuRight change it) instead of a native `<select>`, so the keyboard-only walk and gamepad navigation never get stuck in a native popup. No spatial navigation in M05. Base CSS keeps a 3 px focus outline always visible for keyboard and gamepad.                                                                                                                                                                                              |
| Dialogs, toasts, widgets, loading | `ui.dialog`/`ui.confirm` (Promise of the chosen id; the first non-danger action is focused and is the default cancel), `ui.speech` (anchored typewriter bubble), `ui.toasts.show` (queue, ≤ 3 visible, timers on real time, length-scaled duration, paused while hovered), `ui.announce` (two persistent live regions per Overlay that speech, toasts, loading and opt-in HUD announcements share), HUD widget factories `hudCounter`, `hudHearts`, `hudBar`, `hudTimer`, `hudObjective`, `hudMinimap`, the menu widget `choiceStepper`, and a default **loading screen** for Level loads after `start()` (the new `LevelControl.progress` through an engine seam), shown after 200 ms above every Screen, with input blocked, and then kept for at least 300 ms (both TUNED, no flicker on fast loads), replaceable through `createGame({ ui: { loadingScreen } })`. The start-up preload runs before the first Frame, so it shows no M05 loading screen (a Game may put a static splash in its `index.html`). Engine widgets and built-in Screens take String Table keys only (I15).                                                                                                                                                                                                          |
| Settings (CORE-18)                | Engine Resource **`settings`** / `game.settings`: one `settings` Data Document (v1) stored canonical under `localStorage["toyart.<project>.settings"]`, loaded synchronously in `createGame` (before the first Frame), migrated and validated like M04 documents; a section that fails validation is kept under `….broken`, logged (TAE9014) and replaced by its defaults while valid sections survive; a newer stored version is left untouched (memory-only session). Holds locale and Quality Preset (both absent = follow the browser / the Game), UI Theme pin, Binding overrides, Binding Preset, gamepad Glyph style, haptics intensity, reduce motion, readable font, camera shake, and a string record for the Game. Precedence for quality: URL > stored Player choice > `createGame` option > engine default. Binding and locale changes made through `input.bindings`/`localization` persist automatically; storage writes happen at most once per Frame. Headless and split-view panes use memory storage. Account mirroring is M06. ADR 0053.                                                                                                                                                                                                                                     |
| Preact (UI-03)                    | Implementation in `packages/ui/preact/mod.ts`, exported as **`@toyart/ui/preact`** (engine packages, the editor) and re-exported unchanged as **`@toyart/engine/preact`** (the only path Game code uses; `demo_imports_test.ts` allows it). Five exports: `UiProvider`, `useUi`, `useBound`, `boundSignal`, `mountPreact` (target: an Overlay Slot or an element, e.g. a Screen's `host.element`), plus a JSX type for `<toy-glyph>`. A Bound Value's watcher sets a signal inside the flush, so Preact re-renders at most once per Frame. Never imported statically by `@toyart/engine`'s `mod.ts` (layering test).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Dev console (DEV-13)              | Engine **`game.commands`** (a headless-capable registry: `register`, `run(line)`, `list`) plus a lazily imported Preact console in the `dev` layer, toggled with Backquote in dev and automation builds. The dynamic import and the built-in registration sit behind the **inline literal gate** quoted in §15.2 (`import.meta.env?.DEV` not false, or `VITE_TOYART_AUTOMATION` is `"true"`), which Vite folds to false in a plain production build, so neither the console nor the built-in commands ship there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Dev tools panel (DEV-20)          | Lazily imported Preact panel (F2, dev and automation builds): pause/step/time scale, Quality Preset, Style Preset (cut or transition), physics debug, wireframe (new `game.debug.wireframe`), F3 overlay, locale, UI Theme, gamepad Glyph style, and a disabled "Net JSON (needs networking, M09)" row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Layering                          | `ui → core, input, style, assets` (all core-only leaves; no cycle). ui reaches render through the `UiProjector` seam and loading progress through the `setLoadingSource` seam (§20.2), both fed by engine glue; ui never imports render or world. `engine → ui`. Preact only under `packages/ui/preact/` and `packages/engine/src/dev/panels/` (dynamic import), never in a static graph of `mod.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Errors                            | `@toyart/ui` gets **TAE9400–TAE9599** (94xx core, Overlay, Screens, anchors; 95xx localization, Glyphs, theme), carved out of the engine digit like procgen's 79xx (ADR 0055). Input TAE3010–TAE3018, engine TAE9013–TAE9020 (settings, console). §17.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Bundle                            | M05 re-bases `check:bundle` on the measured M04 eager sizes (`M04_EAGER_GZIP_BYTES`) with an M05 growth budget of 18 kB (warning) and a cap of 25 kB (failure). Preact, the dev console, the dev tools panel and `axe-core` never reach an eager chunk, and a plain production build emits no dev panel chunk and no built-in Console Commands at all (new marker checks plus a unit test on a real build).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| CI                                | One new e2e shard **`ui`** (`apps/sandbox/e2e/ui.e2e.ts`, ≈ 90 s of tests + build); `rest` skips `ui`; `demo.e2e.ts` gains three cheap steps (title → play, pause with Escape, German on the pause menu); `capture.e2e.ts` adds `ui=0`. Every job stays under 10 minutes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Not adopted                       | §0.2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### 0.1 Probe results the design rests on

| Finding (VERIFIED)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Consequence in this contract                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Counter changed every Tick, 120 Frames at 3 Ticks/Frame: immediate writes 360 mutations (3/Frame); a microtask flush 120 but runs once per task (input events and messages add flushes); a rAF flush requested on change 120 but **one Frame late** (it runs before the engine's next callback); an engine Frame flush after render 120 with **0 lag**. A binding whose value never changed wrote 0 times.                                                                                                                                                | `ui.flush` is a postRender System (§3.4); no rAF or microtask scheduling anywhere in `@toyart/ui`.                                                                                                                                                                                                                                                            |
| 100 selectors + `Object.is` cost 1.1 µs/Frame, 1,000 cost 5.7 µs/Frame (Deno V8).                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Pull every Frame; no dirty tracking or dependency graph (§3).                                                                                                                                                                                                                                                                                                 |
| Interleaved DOM read/write: 1,501 layouts (50 elements) and 6,001 layouts / 299.8 ms (200 elements) in 30 Frames; read pass then write pass: 31 layouts.                                                                                                                                                                                                                                                                                                                                                                                                  | Three-pass flush; `ui.schedule.read/write` for custom widgets (§3.5).                                                                                                                                                                                                                                                                                         |
| `preact` + `@preact/signals` + `jsx-runtime`: 8.1 kB gzip. Workspace `.tsx` is transpiled by Deno with the root `jsxImportSource`; app-local `.tsx` needs `oxc: { jsx: { importSource: "preact" } }` in `vite.config.ts`. A second Preact copy crashes (`reading '__H'`); a forced-resolution plugin broke the dev server.                                                                                                                                                                                                                                | Preact only behind dynamic imports; sandbox `vite.config.ts` gets the oxc option for build and dev transform plus the same JSX import source for the dependency optimizer (§14); an e2e assertion that the Preact rebinding screen updates and a `check:bundle` rule that the signals marker appears in exactly one chunk guard the single copy (§14, §19.5). |
| With the oxc option alone, Vite's dependency scan fails on `react/jsx-runtime` for an app-local `.tsx` and skips pre-bundling for the whole dev server (build and dev rendering still work).                                                                                                                                                                                                                                                                                                                                                              | The optimizer gets the JSX import source too; a dev-server smoke test fails on the "Failed to run dependency scan" log line (§16.6, §19.3).                                                                                                                                                                                                                   |
| Dead-code elimination of dev UI (Vite 8.3.8 production build): a dynamic `import()` guarded by `devToolsAllowed()` (a function over `import.meta.env` in another module) or by a const imported from another module is **kept**; the inline guard `import.meta.env?.DEV !== false \|\| import.meta.env?.VITE_TOYART_AUTOMATION === "true"`, or a const built from it in the same module, is folded: no panel chunk without automation, the chunk with `VITE_TOYART_AUTOMATION=true`. The same expression is `true` in Deno (`import.meta.env` undefined). | Every dev-only import site and the built-in command registration use that inline expression (§15.2); `check:bundle` gains a unit test on a real production build (§19.5).                                                                                                                                                                                     |
| `Intl.MessageFormat` is absent in Deno 2.9.5 and Chromium 153; `Intl.PluralRules`, `NumberFormat`, `DateTimeFormat`, `Locale` exist. Implicit default locale is `en-DE` in Deno and the context locale in Playwright; `de-AT` groups with U+00A0. A 179-line ICU subset parser is 1,026 B gzip; `intl-messageformat` 12.1.5 is 9,797 B.                                                                                                                                                                                                                   | In-house subset (§10.2); every `Intl` object is built with an explicit resolved locale; tests compare with `Intl` output, never literals.                                                                                                                                                                                                                     |
| `axe-core` 4.14.0 loads in Deno as `import src from "npm:axe-core@4.14.0/axe.min.js" with { type: "text" }`; `addScriptTag` + `axe.run` takes 25 ms first, 7–8 ms after; a well-formed menu has 0 violations; HUD text over the canvas makes `color-contrast` "incomplete".                                                                                                                                                                                                                                                                               | One helper `apps/sandbox/e2e/axe.ts`; the pause-menu check runs on the `modal` slot (§19.4).                                                                                                                                                                                                                                                                  |
| With full-viewport `toast` and `dev` layers above the `modal` slot, axe reports every menu text's `color-contrast` as "incomplete" (bgOverlap), never as a violation: a failing palette passed. With those layers out of the way the same page reports the violation.                                                                                                                                                                                                                                                                                     | `toast` and `dev` layers are content-sized (§4.1); exit 7 also asserts no `color-contrast` entry in `incomplete` (§19.2).                                                                                                                                                                                                                                     |
| `navigator.keyboard.getLayoutMap()` resolves to an empty map in the Playwright headless shell (en-US and de-DE); real Chromium returns produced characters, lowercase for letters.                                                                                                                                                                                                                                                                                                                                                                        | Layout labels are uppercased with the resolved locale; the layout-map path is unit-tested with a fake map (§9.3).                                                                                                                                                                                                                                             |
| No platform spatial navigation (`window.navigate`, `focusgroup` absent). `inert` works (focus and clicks refused). A `<dialog>` inside a `pointer-events: none` slot stays unclickable in the top layer; pointer lock survives `showModal()`; Tab in a modal is not a strict trap; `focus({ focusVisible: true })` shows the ring after a mouse click; Escape order is window keydown → dialog `cancel`.                                                                                                                                                  | Explicit focus groups, `inert` instead of `showModal()`, `pointer-events: auto` on Screen roots and the backdrop, `exitPointerLock()` on push, Tab containment done by ui, input owns Escape (§11).                                                                                                                                                           |
| `navigator.getGamepads` stubbed with `addInitScript` drives the engine's poller; a pad press between Frames 14 and 15 was polled and its Glyph written in Frame 15.                                                                                                                                                                                                                                                                                                                                                                                       | Gamepad stub `apps/sandbox/e2e/gamepad_stub.ts`; the Glyph exit test asserts ≤ 1 Frame (§19.2).                                                                                                                                                                                                                                                               |
| CDP `Emulation.setSafeAreaInsetsOverride { top: 47, bottom: 34 }` makes `env(safe-area-inset-*)` report those values at 360 × 640 (also without `viewport-fit=cover`). `getBoundingClientRect` measures 44 × 44 for `min-*: 44px`.                                                                                                                                                                                                                                                                                                                        | Safe-area e2e plus a separate `index.html` meta test (§19.2).                                                                                                                                                                                                                                                                                                 |
| `localStorage` works on `http://localhost:<port>` and survives `page.reload()` in the same context; a new context is empty; it throws on `about:blank`; Deno has its own persistent `localStorage`.                                                                                                                                                                                                                                                                                                                                                       | `SettingsStorage` interface with a memory fake for Deno; e2e uses one context per test (§13).                                                                                                                                                                                                                                                                 |
| Generated vendor-neutral Glyph SVGs: 27 Glyphs, 365–540 B each, generator 1.7 kB gzip; `template.content.cloneNode` is 2× faster than `innerHTML`.                                                                                                                                                                                                                                                                                                                                                                                                        | Default Glyphs are code (§9.3); parsed templates are cached per Glyph key.                                                                                                                                                                                                                                                                                    |

### 0.2 Considered and not adopted

| Alternative                                                                                               | Why it is out                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A signals store (`@preact/signals-core`) as the core                                                      | Push graphs need every write site to call `set()`; game state lives in Components written by Tick Systems that know nothing of UI. Pull over the World is cheaper (§0.1), allocation-free and keeps Preact optional. The Preact adapter turns Bound Values into signals at the edge (§14). |
| Flushing in `requestAnimationFrame` or a microtask                                                        | One Frame late, or extra flushes per input event (§0.1).                                                                                                                                                                                                                                   |
| Dirty flags on Components / change detection in core                                                      | Component writes are plain field writes (M01); adding tracking touches every System and the hash path for a 1 µs saving.                                                                                                                                                                   |
| `<dialog>.showModal()` for modal Screens                                                                  | The top layer covers the `dev` layer (console unusable over the pause menu), keeps pointer lock, inherits `pointer-events: none` pitfalls and fires its own `cancel` on Escape (§0.1). `inert` + `aria-modal` give the same accessibility.                                                 |
| Spatial navigation between arbitrary elements                                                             | No platform support; fragile geometry. Explicit focus groups (roadmap risk note).                                                                                                                                                                                                          |
| `intl-messageformat`                                                                                      | 9.8 kB gzip in the eager chunk for features we do not use.                                                                                                                                                                                                                                 |
| A DOM shim for `deno test`                                                                                | A new dependency whose behaviour differs from browsers exactly where it matters (layout, focus). Fakes for logic, Playwright for the real DOM.                                                                                                                                             |
| Vendor letter, shape or colour face-button sets; reading `Gamepad.id` to pick a set                       | Trade dress and vendor names (public-repository rule). Position-based and numbered Glyphs, plus replaceable Glyph Sets for a Game's own art.                                                                                                                                               |
| SVG markup strings in Glyph Set documents                                                                 | `innerHTML` of document data is an injection risk. Structured path data only.                                                                                                                                                                                                              |
| `ui → render` import for projection                                                                       | Pulls three.js into the ui graph and breaks the render-free headless story; the `UiProjector` seam (§7.1).                                                                                                                                                                                 |
| Settings as ad-hoc JSON without a format                                                                  | No migrations, no validation, no schema. Settings are a Data Document (ADR 0042).                                                                                                                                                                                                          |
| Games importing `@toyart/ui/preact` directly                                                              | Breaks the demo rule "`@toyart/engine` and its public subpaths". `@toyart/engine/preact` re-exports the same module.                                                                                                                                                                       |
| An engine-shipped pause, settings or title screen                                                         | UI-04/UI-15 are M16. M05 ships primitives; sandbox and demo own their screens.                                                                                                                                                                                                             |
| `pause` as a demo-only Action                                                                             | Both apps need it for the exit criterion, and `openOn` should work in every Game; it becomes an engine default (Escape, Start).                                                                                                                                                            |
| Holding Ticks automatically for every menu                                                                | Multiplayer (M09) cannot hold. `holdTicks` is a per-Screen choice, default false.                                                                                                                                                                                                          |
| Bundling Fredoka / Nunito in M05                                                                          | Needs a font-asset decision (license files, subsetting, preload, PERF-03 first-frame budget). Tokens keep `system-ui` fallbacks; §21.                                                                                                                                                      |
| One `ui` digit in ADR 0027 by renumbering                                                                 | Codes are never renumbered; a sub-range of digit 9 (ADR 0055) follows the ADR 0038 precedent.                                                                                                                                                                                              |
| `<dialog>.showModal()` with a popover re-raise for toasts                                                 | Besides the `dev` layer problem above, the re-raise is unverified and toasts under a modal leave the accessibility tree. `inert` + `aria-modal` on the lower layers is verified to block focus and clicks.                                                                                 |
| Per-context Binding lists (`contexts.<name>.bindings`)                                                    | Doubles the M01 data model, puts `pause` in two contexts and makes settings overrides per context. Contexts group Actions; Bindings stay on the Action.                                                                                                                                    |
| A widget kit as the primary API (`el`/`derive`/`store`, reactive props)                                   | A mini reactive framework competing with the Preact binding (the roadmap's "second API" risk) and a large public surface. Primitives + writers + optional HUD factories.                                                                                                                   |
| An in-house detached DOM for headless `start()`                                                           | Production code that is a DOM shim in effect. Injected structural types (§4.2) and a test-only fake document (§20.2).                                                                                                                                                                      |
| Sandbox hearts as new simulation state (a fall costs a heart)                                             | Relies on unverified claims about hashing and may force recording regeneration. Hearts derive from the existing splash count (§16.6).                                                                                                                                                      |
| Pausing on focus loss or a hidden page by default; `UiOptions.pauseScreen` as a string                    | Spurious pauses in split view and automated runs; a string name is weaker typing than `ui.screens.openOn(action, definition)` with opt-in `OpenOnOptions`.                                                                                                                                 |
| New `Touch.Menu`, `Mouse.Back`, `Mouse.Forward` Bindings and a third touch button                         | Scope creep into INP-10 (M18) that changes the M01 touch controls. Touch Players open the pause Screen through a DOM button that `openOn` mounts (§11.2), which needs no Binding.                                                                                                          |
| Native `<select>` in Game menus                                                                           | Owns the arrow keys and opens a native popup gamepads cannot drive. The Choice Stepper (§12.4). Dev-only panels may keep selects (mouse-driven, no context).                                                                                                                               |
| Eager-bundle caps of 36 kB or 40 kB                                                                       | The 25 kB cap with a documented lazy-load fallback (dialogs, speech, capture, presets) keeps PERF-03 pressure (§19.5).                                                                                                                                                                     |
| A periodic physics-raycast occlusion test for anchors                                                     | UI-07 occlusion is optional; the `AnchorOptions.occluded` callback suffices for M05 (§7.2).                                                                                                                                                                                                |
| Starting the Frame loop before the first Level loads (a loading screen and title Screen during `start()`) | Changes M01 §8.3 (prewarm, first-Frame and rollback order) for a cosmetic gain; Screens pushed before `start()` appear when it resolves, and a static `index.html` splash covers the wait (§11.2, §12.5).                                                                                  |
| `devToolsAllowed()` as the dev-panel import guard                                                         | Not folded by the bundler, so the dev chunk and its markers ship in production (§0.1). The inline literal gate is used instead.                                                                                                                                                            |

---

## 1. Invariants

M01's invariants 1–9, M02's P1–P10, M03's U1–U12 and M04's D1–D16 still hold. M05 adds these,
each enforced by the test in brackets (§19).

- **I1. At most one DOM write per target per Frame.** Every engine DOM writer writes its target at
  most once per `ui.flush`, and only when its value (or a dependency such as `localization.version`)
  changed; a Bound Value whose selector result is equal writes nothing.
  [`ui/src/bindings/flush_test.ts`; `ui/src/dom/writers_test.ts`; `ui.e2e.ts` mutation step]
- **I2. One flush per Frame, after render.** `ui.flush` is the only place Bound Values are evaluated
  and watchers run (one exception: `bind()` evaluates once to initialize `value`, without calling
  watchers). No module in `@toyart/ui` calls `requestAnimationFrame`, `queueMicrotask` or
  `setTimeout` (scan test). [`ui/src/bindings/flush_test.ts`; `engine/src/layering_scan_test.ts`]
- **I3. Reads before writes.** Inside a flush every read callback runs before the first write
  callback; engine widgets never read layout in a write callback. [`ui/src/bindings/schedule_test.ts`]
- **I4. UI never changes simulation state through Components.** Selectors are pure reads; UI code
  changes the Game only through public APIs (`input`, `time`, `style`, `level`, `commands`,
  `settings`). A Game with the ui Plugin and live bindings produces the same State Hash per Tick as
  without. [`engine/src/ui_state_hash_test.ts`]
- **I5. Binding Context switches leak no input.** After `push`/release of a context: every Action
  that lost its context reports one `released` edge and is not `held`; a control that was down
  during the switch drives no Action until it goes up and down again; Tick views never see an edge
  that happened while Ticks were held. Context pushes, releases, `releaseAll` and Binding changes
  throw TAE3017 inside Tick phases, so routing is fixed for a whole Tick. Input Recordings replay
  identically with and without context switches during recording.
  [`input/src/contexts/binding_contexts_test.ts`; `input/src/contexts/context_replay_test.ts`;
  `apps/sandbox/src/ui/pause_screen_test.ts`]
- **I6. One owner per Action.** Every Action and Axis belongs to exactly one Binding Context;
  rebinding, Glyph lookup and conflicts use that context. [`input/src/contexts/context_definitions_test.ts`]
- **I7. Conflicts are reported, never silently resolved.** `rebind` with the default
  `onConflict: "refuse"` changes nothing when a conflict exists and returns every conflict.
  [`input/src/bindings/rebinding_test.ts`]
- **I8. Per-Game state only.** No module-level mutable state in `@toyart/ui` except two listed
  page-global exceptions: the `customElements` registration of `toy-glyph`, and the
  `WeakMap<Element, UiRuntime>` from Overlay roots to their runtimes that the element uses to find
  its Game through the closest `[data-toyart-overlay]` (entries die with their roots). Three Games on one page (split view) keep separate slots, Screens,
  locales, themes and Glyph devices. [`ui/src/glyphs/toy_glyph_test.ts` (two runtimes);
  `split_view.e2e.ts` unchanged]
- **I9. Every `Intl` call is explicit.** No `Intl.*` constructor in `@toyart/ui` runs without a
  resolved locale argument (scan test); unit tests are machine-independent.
  [`ui/src/localization/intl_scan_test.ts`]
- **I10. Untrusted documents never become markup.** String Tables are inserted as text
  (`Text.data`, `textContent`, attributes), never as HTML; Glyph Sets render through
  `createElementNS` with validated path data. No `innerHTML` in `@toyart/ui` outside the cached
  engine Glyph templates generated from code (scan test). [`ui/src/glyphs/glyph_set_format_test.ts`;
  `engine/src/layering_scan_test.ts`]
- **I11. Settings never brick a Game.** Any stored settings text (empty, corrupt, newer version,
  unknown Action names, a stale Binding of the wrong dimension, an unknown Style Preset in `theme`,
  an unknown `input.preset`, one out-of-range field, unavailable or throwing storage) yields a
  running Game with defaults for the affected fields only plus one warning per problem; a newer
  stored version is never overwritten. [`engine/src/settings/settings_store_test.ts`,
  `apply_settings_test.ts`]
- **I12. Accessible menus.** Every Screen root has `role="dialog"` (modal) or a landmark role, an
  accessible name, and only native interactive elements (`button`, `input`, `select`, `a`) and the
  Choice Stepper slider (§12.4) receive focus; Game menus built in the repo contain no native `select`;
  every focusable target in the `hud`, `modal` and `toast` layers is at least 44 × 44 CSS px.
  [`ui/src/screens/screen_stack_test.ts`; `ui.e2e.ts` axe and touch-target steps]
- **I13. Production builds carry no dev UI.** No dev console, dev tools panel, Preact (unless a
  Game imports it), axe-core or built-in console commands in a plain production build: not in an
  eager chunk and not as an emitted lazy chunk. Every dev-only import site and the built-in
  registration use the inline literal gate of §15.2, never `devToolsAllowed()`.
  [`apps/sandbox/check_production_bundle.ts` additions on the real production build, §19.5;
  `layering_scan_test.ts` gate rule]
- **I14. Hot paths allocate nothing.** `ui.flush` with primitive selectors and unchanged values,
  control routing (`input.poll`, `input.latch`, `setButton`) with any context stack, `glyphControl`,
  and the anchor update allocate nothing in steady state. `input.contexts.push` returns a fresh
  release function by design and is exempt (it runs on menu changes, not per Frame).
  [`deno task test:alloc` gates, §19.6]
- **I15. Visible engine text is localized.** Engine widgets, built-in Screens (`uiDialog`, the
  loading screen) and the dev panels take String Table keys (`engine.*`) only, never literal English;
  a Game may still pass its own literal `text`/`label`/`title` options. A missing key shows the key
  (TAE9502). [`ui/src/localization/engine_strings_test.ts` (every `engine.*` key used in code exists
  in `en` and `de`); `engine/src/ui_strings_scan_test.ts` (no string literal assigned to
  `textContent`, `label:`, `text:`, `title:` or an `aria-label`/`title` attribute under
  `packages/ui/src/widgets/` and `packages/engine/src/dev/`, tests excluded; Console Command `doc`
  strings are API documentation and exempt)]

---
## 2. Packages and file layout

```text
core  <-  style, input, assets, procgen, physics   (core-only leaves, unchanged)
ui      -> core, input, style, assets              (NEW edges; render reached through UiProjector,
                                                     loading progress through setLoadingSource)
engine  -> core, style, input, assets, animation, physics, render, procgen, world, ui
           (preact and engine/src/dev/panels/** only through dynamic import())
editor  -> ui (M08; may import @toyart/ui/preact statically)
apps/sandbox, apps/demo -> @toyart/engine, @toyart/engine/vite, @toyart/engine/preact
```

`ALLOWED_PACKAGE_IMPORTS` gains `ui: ["core", "input", "style", "assets"]` (npm: `preact`,
`@preact/signals` only from files under `packages/ui/preact/`). New scan rules
(`layering_scan_test.ts`): no file outside `packages/ui/preact/`, `packages/engine/preact.ts`,
`packages/engine/src/dev/panels/`, `packages/editor/` and `apps/` imports `preact`,
`preact/*` or `@preact/signals`; `packages/engine/mod.ts`'s static graph contains no Preact
(`layering_test.ts`, `deno info`); no file under `packages/ui/src/` contains
`requestAnimationFrame`, `queueMicrotask`, `setTimeout`, `setInterval`, `innerHTML` (the Glyph
template cache file `glyphs/glyph_templates.ts` is the one listed exception for `innerHTML`) or an
`Intl.` constructor call without an argument; `axe-core` is imported only under `apps/*/e2e/`;
every `import(` of a path under `packages/engine/src/dev/panels/` and every call of
`registerBuiltinCommands` sits in a statement whose condition contains the literal gate text
`import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true"` (or a const
of that text declared in the same file), and `devToolsAllowed(` never appears in such a condition.
`apps/demo/src/demo_imports_test.ts` adds `"@toyart/engine/preact"` to `ALLOWED` and scans `.tsx`
files too.

### `packages/ui/` (stub becomes real)

```text
packages/ui/
  deno.json                      exports { ".": "./mod.ts", "./preact": "./preact/mod.ts" }
  mod.ts                         public re-exports, uiInfo, uiErrors
  README.md                      rewritten (slots, bindings, screens, theme, strings, glyphs)
  strings/en.strings.json        engine String Table (engine.* keys), code-imported
  strings/de.strings.json
  preact/mod.ts                  §14 (UiProvider, useUi, useBound, boundSignal, mountPreact)
  preact/preact_adapter_test.ts
  src/ui_plugin.ts               createUiPlugin, Resource "ui", Systems ui.navigation, ui.flush
  src/ui_runtime.ts              UiRuntime (composition of the parts below)
  src/ui_errors.ts               TAE94xx/95xx catalog
  src/bindings/bound.ts          Bound, Selector, QuerySelector, BindOptions, Equality, shallowEqual
  src/bindings/cell.ts           UiCell
  src/bindings/flush.ts          the three-pass flush (evaluate, read, write)
  src/bindings/schedule.ts       UiSchedule (read/write callbacks)
  src/overlay/overlay.ts         layers, slots, mount queue, attach/detach
  src/overlay/slot_names.ts      OVERLAY_SLOTS, OverlaySlotName, OverlayLayerName
  src/overlay/base_css.ts        BASE_CSS (one <style data-toyart-ui> per Overlay root)
  src/overlay/announcer.ts       ui.announce: the two persistent live regions (§12.2)
  src/dom/ui_dom.ts              UiDocument, UiElement, UiNode, UiText structural types
  src/dom/writers.ts             text, attribute, toggleClass, styleVariable, hidden
  src/theme/theme_variables.ts   UI_THEME_VARIABLES, themeVariables(tokens) (pure)
  src/theme/theme_writer.ts      per-Frame writer from the Style Vector
  src/anchors/anchors.ts         anchor(), UiProjector, OverlayPoint
  src/screens/define_screen.ts   defineScreen, ScreenDefinition, ScreenHost, ScreenView
  src/screens/screen_stack.ts    ScreenStack (push/pop/replace/clear/openOn), inert, holds, contexts
  src/screens/screen_focus.ts    Tab containment, focus recovery, focus restore (§11.5)
  src/screens/pause_button.ts    the touch pause button openOn mounts (§11.2)
  src/screens/focus_group.ts     FocusGroup (roving tabindex)
  src/screens/navigation.ts      ui.navigation System body (menu Actions, repeat, confirm, back)
  src/widgets/dialog.ts          ui.dialog, ui.confirm (built-in Screen "uiDialog")
  src/widgets/speech.ts          ui.speech (anchored typewriter bubble)
  src/widgets/toasts.ts          UiToasts
  src/widgets/loading_screen.ts  default loading screen, LoadingScreenFactory
  src/widgets/hud/*.ts           hudCounter, hudHearts, hudBar, hudTimer, hudObjective, hudMinimap
  src/widgets/choice_stepper.ts  choiceStepper (menu-friendly replacement of a native select)
  src/localization/message_format.ts   compileMessage (ICU subset), CompiledMessage
  src/localization/string_table_format.ts  stringTableFormat
  src/localization/localization.ts     Localization (Resource-free part of UiRuntime)
  src/localization/resolve_locale.ts   resolveLocale
  src/localization/localize_tree.ts    data-toy-text / data-toy-label translation
  src/glyphs/glyph_set_format.ts glyphSetFormat, GlyphDescription
  src/glyphs/default_glyphs.ts   defaultGlyph(control, style) (vendor-neutral generator)
  src/glyphs/glyph_templates.ts  parsed <template> cache per Glyph key (the innerHTML exception)
  src/glyphs/ui_glyphs.ts        UiGlyphs (active set, gamepad style, version)
  src/glyphs/bind_glyph.ts       bindGlyph(ui, element, attributes): the element's view logic (§9.4)
  src/glyphs/keyboard_labels.ts  layout-map labels, uppercasing, refresh (§9.3)
  src/glyphs/toy_glyph_element.ts  defineToyGlyphElement, <toy-glyph> (class created lazily)
  src/testing/fake_dom.ts        FakeUiDocument with per-node write counters (tests only)
  src/testing/ui_test_kit.ts     createTestUi(options), advanceFrames(game, frames, seconds) (tests only)
```

`packages/ui/src/` files stay under ~300 lines (DEV-06); `screen_stack.ts` splits `inert` handling
into `screen_inert.ts` if needed.

### `packages/input/` (additions)

`input/src/input_state.ts` (680 lines) is split by stream 0 **without behaviour change** before
stream B starts (the existing tests pass unchanged): `input_state.ts` keeps the types (`Input`,
`GameInput`, `getGameInput`), `input_runtime.ts` holds the `InputRuntime` class (reads, injection,
recording, Systems), `input_runtime_devices.ts` the adapter-facing methods as functions over the
runtime's slots.

```text
src/input_state.ts              types only after the split (Input gains contexts, bindings, releaseAll,
                                captureNext, deviceVersion, defaultDevice)
src/input_runtime.ts            InputRuntime (split from input_state.ts); routing recompile, TAE3017 guard
src/input_runtime_devices.ts    adapter-facing functions (split); suppression, liveness in device paths
src/bindings.ts                 KeyCode and Binding widened (§8.6); formatBinding, parseBindingString, bindingDevice
src/default_bindings.ts         pause, menu Actions, contexts, presets in defaults
src/input_names.ts              InputActions adds pause and the six menu Actions
src/contexts/binding_contexts.ts        BindingContexts (stack, push → release, version)
src/contexts/context_definitions.ts     BindingContextDefinition, resolution, TAE3010/3011
src/contexts/control_routing.ts         which context consumes a control; suppression
src/bindings/bindings_control.ts        BindingsControl (of/set/rebind/reset/overrides/load/glyphControl)
src/bindings/conflicts.ts               BindingConflict detection, reserved controls
src/bindings/binding_presets.ts         BINDING_PRESETS
src/bindings/capture.ts                 captureNext (raw keyboard/gamepad/mouse capture)
src/input_slots.ts                      ActionSlot.live, ButtonSlot.suppressed; updateActionView honours both (§8.3)
src/resolve_input_options.ts            merges the new `contexts` and `presets` options over the defaults
src/devices/keyboard.ts                 capture mode; ownsKeyboardEvent scope (§8.7); focusin → releaseAll (INP-13); blur keeps M01 key release
src/devices/touch_controls.ts           stick and buttons positioned inside the safe-area insets (§4.4)
src/devices/mouse.ts                    6 px device-switch threshold; pointer lock requested only while gameplay is active
src/devices/gamepad.ts                  DPad*/LeftStick* button ids, hysteresis
```

### `packages/engine/` (additions)

```text
preact.ts                       export * from "@toyart/ui/preact" (public subpath "./preact")
src/settings/settings_format.ts settingsFormat (v1), SettingsDocument
src/settings/settings_store.ts  SettingsStore, SettingsStorage, localSettingsStorage, memorySettingsStorage
src/settings/apply_settings.ts  glue: settings → localization, theme, quality, bindings, haptics, style layers
src/dev/console/console_commands.ts   ConsoleCommands registry, parser, TAE9016–9019
src/dev/console/builtin_commands.ts   registerBuiltinCommands (no top-level side effects; called only behind the literal gate, §15.2)
src/dev/panels/mount_dev_panels.tsx   lazy entry: console + dev tools panel (Preact)
src/dev/panels/console_panel.tsx
src/dev/panels/dev_tools_panel.tsx
src/glue/ui_projector.ts        UiProjector over Renderer.projectEntity
src/glue/ui_wiring.ts           attaches the Overlay, loading progress, pointer-lock and dev keys
src/automation_ui.ts            UiAutomation members (§16.4)
```

### `packages/render/`, `packages/world/` (small additions)

`render/src/renderer.ts` + facade + backend: `projectEntity`, `projectPoint`, `wireframe`,
`setWireframe` (§7.1, §15.2). `world/src/level/level_control.ts`: `LevelControl.progress` (§12.5);
`LevelControl.phase` and its M04 values are unchanged.

### Apps

```text
apps/sandbox/src/ui/sandbox_hud.ts          gear counter (the roadmap's coin counter) + hearts
apps/sandbox/src/ui/pause_screen.ts         pause Screen (Resume, Controls, Language, Theme, Restart)
apps/sandbox/src/ui/rebinding_screen.tsx    Controls Screen (Preact via @toyart/engine/preact, lazy)
apps/sandbox/src/ui/sandbox_strings.ts      Asset IDs of the sandbox String Tables
apps/sandbox/src/ui/sandbox_commands.ts     coinStress console command
apps/sandbox/content/strings/{en,de}.strings.json
apps/sandbox/e2e/ui.e2e.ts, axe.ts, gamepad_stub.ts, dev_server.e2e.ts
apps/sandbox/e2e/capture.e2e.ts             adds ui=0 to its URL (§16.6)
apps/demo/src/ui/title_screen.ts, pause_menu.ts, parts_counter.ts, interact_prompt.ts
apps/demo/content/strings/{en,de}.strings.json
```
---

## 3. The reactive core (`@toyart/ui`, UI-02)

### 3.1 Bound Values

```ts
import type { Query, QuerySpec, World } from "@toyart/core";

/** Reads state and returns the value to show. Pure: no writes, no DOM access. Runs once per Frame. */
export type Selector<T> = (world: World) => T;
/** Like Selector, with the live Query of `spec` (iterate it; do not keep it). */
export type QuerySelector<T> = (entities: Query, world: World) => T;
/** Equality used to decide "changed". Default Object.is. */
export type Equality<T> = (previous: T, next: T) => boolean;

/** Options of ui.bind. */
export interface BindOptions<T> {
  /** Default Object.is. Use shallowEqual for arrays and plain objects a selector rebuilds. */
  readonly equals?: Equality<T>;
  /** Name in logs, TAE9401 and automation write counts (default "bound#<n>"). */
  readonly label?: string;
}

/**
 * A Bound Value: a selector and its last result, re-evaluated by ui.flush once per Frame.
 * `value` is evaluated once at bind() time (watchers do not run then).
 */
export interface Bound<T> {
  /** The result of the latest evaluation. */
  readonly value: T;
  readonly label: string;
  /** Number of flushes in which the value changed (tests and automation). */
  readonly changes: number;
  /** Number of watcher calls made for this Bound (equals `changes` × watcher count). */
  readonly writes: number;
  /**
   * Calls `apply` in the write pass of every flush in which the value changed. With
   * `{ immediate: true }` also once in the next flush's write pass, even without a change
   * (initial render). Returns an unsubscribe function.
   */
  watch(
    apply: (value: T, previous: T) => void,
    options?: { readonly immediate?: boolean },
  ): () => void;
  /** Stops evaluation and drops every watcher. Idempotent. */
  dispose(): void;
  readonly disposed: boolean;
}

/** Element-wise Object.is for arrays, own-key Object.is for plain objects; Object.is otherwise. */
export function shallowEqual<T>(previous: T, next: T): boolean;
```

```ts
export interface UiRuntime {
  /** A Bound Value over the World. */
  bind<T>(selector: Selector<T>, options?: BindOptions<T>): Bound<T>;
  /** A Bound Value over a Query (cached by spec; `world.query(spec)`). */
  bind<T>(query: QuerySpec, selector: QuerySelector<T>, options?: BindOptions<T>): Bound<T>;
  /** A UI cell (UI-owned state read by selectors). */
  cell<T>(initial: T, options?: { readonly label?: string }): UiCell<T>;
  /** Read/write callbacks for the current or next flush (§3.5). */
  readonly schedule: UiSchedule;
  /** Flushes run so far (one per Frame). */
  readonly flushes: number;
  // ...overlay (§4), writers (§5), theme (§6), anchors (§7), glyphs (§9), localization (§10),
  //    screens (§11), dialogs, toasts, speech, loading (§12)
}

/** Resource "ui" (registered by createUiPlugin). */
export function getUi(world: World): UiRuntime;
```

Rules:

- `bind` may be called inside or outside a phase. Inside `ui.flush` (from a watcher), a new Bound
  is evaluated for the first time in the **next** flush; `dispose` inside a flush takes effect
  immediately (a disposed Bound's pending watchers do not run).
- The query form caches `world.query(spec)` once (Systems declare queries; ui is the documented
  exception, like M01 setup code) and passes the live Query.
- A selector that throws logs **TAE9401** (warn, once per Bound, `details.label`), keeps the
  previous value and continues the flush. UI errors never stop the simulation.
- Selectors MUST NOT write Components, Resources or cells, spawn or despawn (I4). Dev builds check
  `world.isDeferring` structural changes made during the evaluate pass and log TAE9401 with
  "selector changed the World".
- Allocation (I14): a primitive selector (`number`, `string` constant, `boolean`) and an unchanged
  value allocate nothing; selectors that build arrays or objects allocate by design and should pass
  `equals: shallowEqual`.

Implementation note (stream 0): core's `Query` is generic, so `QuerySelector<T>` is
`(entities: Query<ComponentName>, world: World) => T`.

Implementation note (stream A): core queues structural changes inside a phase and exposes no
pending-change count, so the "selector changed the World" check (TAE9401) sees changes made by
selectors evaluated outside a phase (`world.size` moved): a pass that changed the size turns on a
per-Bound check that names the culprit in the next flush. Inside `postRender` the queued changes
are not observable from ui.

### 3.2 UI cells

```ts
/** UI-owned state for selectors; setting a cell writes no DOM (the next flush does). */
export interface UiCell<T> {
  value: T;
  set(value: T): void;
  update(change: (value: T) => T): void;
  /** Increments on every set that changes the value (Object.is). */
  readonly version: number;
  readonly label: string;
}
```

Cells are deliberately dumb boxes: no subscriptions, no derived cells. A selector reads
`cell.value`; the pull model does the rest.

### 3.3 Composition rules

- Derive from the World, not from other Bound Values. A selector may read `otherBound.value`, which
  holds this flush's value if `otherBound` was bound earlier (registration order) and last Frame's
  value otherwise; engine code never relies on that.
- One Bound per displayed value. A widget showing "Parts 2 of 11" binds `count` and `total`
  separately (or through `ui.message` with per-argument selectors, §5.2), so no tuple allocates per
  Frame.

### 3.4 The flush (System `ui.flush`, postRender, after `input.haptics`, label `ui`)

Per Frame, in this order:

1. **Evaluate**: for each live Bound in registration order, run its selector, compare with `equals`,
   mark it changed. Also: the theme writer reads the Style Vector (§6), anchors compute projections
   (§7), toast and typewriter timers advance by `time.realDelta` (§12).
2. **Read**: run `schedule.read` callbacks queued for this flush (anchor element sizes not yet
   cached, custom widgets).
3. **Write**: for each changed Bound, call its watchers in subscription order; then theme variables,
   anchor transforms, toast and speech DOM, then `schedule.write` callbacks.
4. The automation write counters are updated after the write pass; settings persistence runs in the
   next System, `engine.settingsSave` (§13.2).

Headless Games run `ui.flush` as well (DOM writers target fakes or nothing). Rules that count
Ticks and flushes (exit criterion 1, I1, I3) are testable with `game.step(n)`: `step(3)` runs three
Ticks and exactly one flush. **Time-based UI is not:** `step` Frames have `time.realDelta === 0`
(M01 `beginStepFrame`) and ignore Tick Holds, so toasts, the typewriter, the 200 ms / 300 ms loading
windows, Screen leave transitions and navigation repeat never advance under `step`. Tests of those
drive Frames with the headless `game.advance(seconds)` (real-time Frames, holds honoured);
`ui_test_kit.ts` offers `advanceFrames(game, frames, secondsPerFrame = 1 / 60)`. A Screen's leave
transition ends after 300 ms of `realDelta` at the latest (§11.3); while `ui.reduceMotion` is true or
the Overlay root is a fake (no `animationend` events), the root is removed in the flush that follows
the close, so `ScreenHandle.closed` resolves after one Frame of any kind, `step` included.

`ui.flush` also runs during Tick Holds and pauses (Frames continue, ADR 0050), so loading screens,
toasts and transitions animate; Bound Values over Tick state simply do not change then.

Implementation note (review fixes): a watcher that unsubscribes itself (or another watcher) during
the write pass is only deactivated there; the list is compacted after the pass, so every later
watcher still runs in that flush in subscription order. The leave transition counts only an
`animationend` that arrives while the root is leaving (the enter animation ends on the same root).

### 3.5 The read/write schedule

```ts
/** Custom DOM work batched into the flush passes (reads before writes, I3). */
export interface UiSchedule {
  /** Runs `read` in the read pass of the next flush (once). */
  read(read: () => void): void;
  /** Runs `write` in the write pass of the next flush (once). */
  write(write: () => void): void;
}
```

Callbacks queued during a flush's write pass run in the next flush. A Game that needs both reads
`schedule.read(() => { h = el.offsetHeight; schedule.write(() => { ... }) })`; the nested write
runs in the same flush because the write pass starts after the read pass.

---

## 4. The Overlay (`@toyart/ui`, UI-01, UI-16)

### 4.1 Structure

The engine creates the Overlay root (M01) and hands it to the ui runtime at `start()`
(`attachOverlay`, internal). The ui runtime builds this exact structure once per Game:

```html
<div data-toyart-overlay class="toy-overlay" lang="en" data-toy-device="keyboardMouse"
  data-toy-touch-controls="false" data-toy-reduce-motion="false">
  <style data-toyart-ui>
  /* BASE_CSS, scoped to [data-toyart-overlay] */
  </style>
  <div data-toy-layer="world"></div>
  <!-- anchors, z-index 1 -->
  <div data-toy-layer="hud" class="toy-slots">
    <!-- z-index 2, 3 × 3 grid -->
    <div data-toy-slot="top-left"></div>
    <div data-toy-slot="top"></div>
    <div data-toy-slot="top-right"></div>
    <div data-toy-slot="left"></div>
    <div data-toy-slot="center"></div>
    <div data-toy-slot="right"></div>
    <div data-toy-slot="bottom-left"></div>
    <div data-toy-slot="bottom"></div>
    <div data-toy-slot="bottom-right"></div>
  </div>
  <div data-toy-layer="touch">
    <!-- M01 touch controls -->
  </div>
  <!-- z-index 3 -->
  <div data-toy-layer="fade" data-toyart-slot="engine-fade"></div>
  <!-- z-index 4 -->
  <div data-toy-slot="modal" data-toy-layer="modal"></div>
  <!-- z-index 5 -->
  <div data-toy-layer="toast">
    <!-- z-index 6, content-sized stack (bottom center) -->
    <div data-toy-slot="toast"></div>
    <div class="toy-visually-hidden" data-toy-announce="polite" aria-live="polite"></div>
    <div class="toy-visually-hidden" data-toy-announce="assertive" role="alert"></div>
  </div>
  <div data-toy-layer="dev">
    <!-- z-index 7, content-sized stack (top right): F3 panel, console, dev tools -->
  </div>
</div>
```

- Layers and slots have `pointer-events: none`; every direct child mounted into a slot and every
  Screen root gets `pointer-events: auto` from the base CSS (`[data-toy-slot] > *`).
- `world`, `hud`, `touch`, `fade` and `modal` cover the Overlay (`position: absolute; inset: 0`).
  The `toast` and `dev` layers do **not**: each is an absolutely positioned stack sized to its
  content (`toast`: bottom center, `max-width: min(24rem, 100% - 2 * var(--toy-gutter))`, above the
  bottom safe area; `dev`: top right below the top safe area, `max-height: 100%`, scrolling inside),
  and `[data-toy-layer="dev"]:empty` is `display: none`. They therefore never overlap the menu text
  of a Screen they do not visually cover, which keeps axe's contrast check decisive (§0.1, §19.2).
- The two `data-toy-announce` regions exist, empty, from attach on, outside every layer that
  becomes `inert`; `ui.announce` (§12.2) is the only writer. The toast slot itself has no live-region
  role.
- `lang` follows `localization.locale`; `data-toy-device` follows the Active Device, and
  `input.defaultDevice` while it is `"none"` (CSS may show hints per device:
  `[data-toy-device="gamepad"] .toy-hint--keyboard { display: none }`); `data-toy-touch-controls`
  is `"true"` while the M01 touch controls are shown (`input.defaultDevice === "touch"`).
- `data-toy-reduce-motion` is `"true"` when `settings.accessibility.reduceMotion` is `"on"`, or
  `"system"` while `(prefers-reduced-motion: reduce)` matches (engine glue listens to the media
  query's `change` event); `"off"` gives `"false"` even when the media query matches. It mirrors
  `ui.reduceMotion` (§4.2). `attachOverlay` writes its initial value (settings are loaded in
  `createGame`, the media query is read then) **before** queued Screens and mounts are attached, so
  a first Screen never plays the bounce for a reduced-motion Player; later changes are written in the
  flush's write pass.
- The M01 touch controls (`attachDevices` `overlay` target) and the Level fade move into their
  layers (engine glue passes the layer element instead of the root). The Level fade keeps the
  attribute `data-toyart-slot="engine-fade"` (e2e) and reads `--toy-fade` (renamed from
  `--toyart-fade`, which nothing outside the engine used). The F3 debug panel mounts into `dev`.

### 4.2 API

```ts
/** The Overlay Slots of UI-01, in DOM order. */
export const OVERLAY_SLOTS: readonly [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
  "modal",
  "toast",
];
export type OverlaySlotName = (typeof OVERLAY_SLOTS)[number];
/** Fixed Overlay layers (z-order bottom to top). */
export type OverlayLayerName = "world" | "hud" | "touch" | "fade" | "modal" | "toast" | "dev";

export interface UiRuntime {
  /**
   * Appends `node` to the slot (after the nodes already there, or by ascending `order`, default 0).
   * Before the Overlay is attached the node is queued and attached with it; in a headless Game
   * without `ui.document` nothing is ever attached. Unknown slot: TAE9404. Returns an idempotent
   * unmount (which also drops a still-queued node).
   */
  mount(slot: OverlaySlotName, node: UiNode, options?: { readonly order?: number }): () => void;
  /** The slot element; null until the Overlay is attached. */
  slot(slot: OverlaySlotName): UiElement | null;
  /** A layer element; null until the Overlay is attached. */
  layer(layer: OverlayLayerName): UiElement | null;
  /** The container's ownerDocument (browser Games, from createGame on), the `ui.document` test fake, or null headless. */
  readonly document: UiDocument | null;
  /**
   * True once the Overlay is attached: browser Games after start(), headless Games given
   * `ui: { document }` from createGame on (the ui Plugin builds the same structure on a fake root,
   * so Screens, focus groups, inert and localization behave as in the browser).
   */
  readonly attached: boolean;
  /**
   * Reduced motion in effect (settings "on", or "system" + prefers-reduced-motion). Drives
   * data-toy-reduce-motion, Screen transitions (§11.3) and the speech typewriter (§7.3). Default false.
   */
  readonly reduceMotion: boolean;
}
```

`UiNode`, `UiElement`, `UiText` and `UiDocument` (`src/dom/ui_dom.ts`) are structural subsets of
the DOM interfaces the runtime uses (`append`, `remove`, `setAttribute`, `toggleAttribute`,
`classList`, `style.setProperty`, `data`, `focus`, `inert`, `createElement`, `createElementNS`,
`createTextNode`, `querySelectorAll`, `contains`, `activeElement`), so real DOM nodes and
`src/testing/fake_dom.ts` fakes both satisfy them. Widget factories that create elements throw
**TAE9403** when `ui.document` is null.

Implementation note (stream 0): `ui_dom.ts` splits the element type in two so the real DOM types
stay assignable: `UiBaseElement` holds what every `Element` has (`document.activeElement`,
`children` and query results are `Element`s) and `UiElement` adds `style`, `tabIndex`, `focus` and
`blur`; `inert` and `click` are optional because SVG elements (Glyphs) lack them. `@toyart/ui` also
exports the types `UiBaseElement` and `UiRect` (the `getBoundingClientRect` result anchors measure).

### 4.3 Base CSS (API: custom properties and class names)

`BASE_CSS` (≈ 5 kB raw, ≈ 1.6 kB gzip) is injected once per Overlay root. Every selector is
prefixed with `[data-toyart-overlay]` so it never leaks into the host page or the editor (ADR 0022).
Public class names (stable API, documented in `packages/ui/README.md`):

| Class / attribute                                                                                                                                                 | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.toy-overlay`, `[data-toy-layer]`, `[data-toy-slot]`                                                                                                             | structure (§4.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.toy-panel`                                                                                                                                                      | cardboard/felt panel: `--toy-color-panel`, `--toy-border-width` border `--toy-color-border`, radius `--toy-radius-l`, `--toy-shadow-soft`                                                                                                                                                                                                                                                                                                                                                          |
| `.toy-button`, `.toy-button--primary`, `--secondary`, `--danger`                                                                                                  | chunky pressable button: display font, **`font-weight: 700; font-size: max(20px, 1.25rem)`** (bold ≥ 18.66 px is large text for WCAG and axe, so the 3:1 large-text ratio applies to labels), ≥ 44 px (`max(44px, var(--toy-touch-min))`, `min-height` in rem as well), depth shadow `0 var(--toy-depth) 0 var(--toy-color-<kind>-depth)` (decorative), hover scale 1.04 / 120 ms, press `translateY(var(--toy-depth))` 60 ms, labels in `--toy-color-on-primary` / `-on-secondary` / `-on-danger` |
| `.toy-icon-button`                                                                                                                                                | round pill (radius 999px), needs `aria-label`                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `.toy-pause-button`                                                                                                                                               | the touch pause button `openOn` mounts in `top-right` (48 px `.toy-icon-button`, `aria-label` `engine.pause`), shown only under `[data-toy-device="touch"]` (§11.2)                                                                                                                                                                                                                                                                                                                                |
| `.toy-backdrop`                                                                                                                                                   | full-layer element behind a modal Screen (`pointer-events: auto`, ink at 0.35 alpha; a click does nothing), so clicks beside a menu never reach the canvas (§11.2)                                                                                                                                                                                                                                                                                                                                 |
| `.toy-visually-hidden`                                                                                                                                            | visually hidden but read by screen readers (the announce regions, §4.1)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `.toy-heading`, `.toy-text`, `.toy-hud-text`                                                                                                                      | display heading; body text ≥ `--toy-text-min`; HUD text with a 3 px ink stroke (`paint-order: stroke`) for text over the 3D view                                                                                                                                                                                                                                                                                                                                                                   |
| `.toy-list`                                                                                                                                                       | `ul` reset for menus (`role="list"` kept)                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `.toy-screen`, `[data-toy-state="entering" \| "active" \| "leaving"]`                                                                                             | Screen root and its transition state (§11.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `.toy-dialog`, `.toy-toast`, `.toy-toast--success\|warning\|danger`, `.toy-bubble`                                                                                | widgets of §12; a toast is a `.toy-panel` body (text on `--toy-color-panel`) with a 6 px accent stripe and icon in the kind's colour, never a coloured fill                                                                                                                                                                                                                                                                                                                                        |
| `.toy-counter`, `.toy-counter__value`, `.toy-hearts`, `.toy-heart[data-fill="full"\|"half"\|"empty"]`, `.toy-bar`, `.toy-timer`, `.toy-objective`, `.toy-minimap` | HUD widgets (§12.3); a `.toy-bar` fill carries a `--toy-border-width` outline in `--toy-color-border`, so its edge reaches 3:1 against the track (WCAG 1.4.11)                                                                                                                                                                                                                                                                                                                                     |
| `.toy-loading`, `.toy-loading__bar`                                                                                                                               | default loading screen                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `.toy-conflict`                                                                                                                                                   | rebinding conflict message (sandbox, used by tests)                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `.toy-hint--keyboard`, `.toy-hint--gamepad`, `.toy-hint--touch`                                                                                                   | device-specific hints (hidden unless `data-toy-device` matches)                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `.toy-stepper`, `.toy-stepper__value`, `.toy-stepper__previous`, `.toy-stepper__next`                                                                             | Choice Stepper (§12.4); below 400 CSS px width the label stacks above the controls                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `.toy-focus-ring`                                                                                                                                                 | focus ring set by navigation on keyboard/gamepad focus moves (fallback where `focus({ focusVisible })` is unsupported)                                                                                                                                                                                                                                                                                                                                                                             |
| `[data-toy-focusable]`                                                                                                                                            | a non-native focus group item (the Choice Stepper's slider); items inside it are not group items                                                                                                                                                                                                                                                                                                                                                                                                   |
| `[data-toy-device]`, `[data-toy-touch-controls]`, `[data-toy-reduce-motion]`                                                                                      | root CSS hooks (§4.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `toy-glyph`                                                                                                                                                       | the Glyph element (§9.4), `display: inline-block; height: var(--toy-glyph-size, 1.5em); width: auto; vertical-align: middle` (1em until the integration review: keycap labels drew at 5–7 px); the SVG keeps its viewBox aspect, so wide keycaps ("Leertaste") grow instead of being squeezed                                                                                                                                                                                                      |

Focus: `:focus-visible, .toy-focus-ring:focus { outline: 3px solid var(--toy-color-focus);
outline-offset: 3px }`, instant (no transition), never removed. Navigation (§11.5) adds
`.toy-focus-ring` with every keyboard or gamepad focus move and removes it on `blur` and on the next
pointer-initiated focus. Motion: every transition and keyframe uses easeOutBack or the spring timing
of principles.md §11.2; `[data-toyart-overlay][data-toy-reduce-motion="true"]` replaces scale and
bounce with 120 ms opacity fades (no `@media` rule: the attribute already folds the media query in,
so the setting `"off"` really turns reduced motion off). Text sizes are root-relative with a px
floor, so the browser's font-size setting applies and A11Y-03 (M18) becomes one root multiplier:
`--toy-text-min` is `max(16px, 1rem)`, `max(18px, 1.125rem)` under `(pointer: coarse)`; buttons
and stepper rows size their height in rem. Text wraps instead of overflowing:
`[data-toyart-overlay] { overflow-wrap: anywhere; hyphens: auto }` (long German labels at 360 px,
§19.2 exit 6).

### 4.4 Safe areas and responsive layout (UI-16)

```css
[data-toyart-overlay] {
  --toy-safe-top: env(safe-area-inset-top, 0px);
  --toy-safe-right: env(safe-area-inset-right, 0px);
  --toy-safe-bottom: env(safe-area-inset-bottom, 0px);
  --toy-safe-left: env(safe-area-inset-left, 0px);
  --toy-gutter: 12px; /* TUNED; 8px below 400 CSS px width */
}
[data-toyart-overlay] .toy-slots,
[data-toyart-overlay] [data-toy-layer="modal"],
[data-toyart-overlay] [data-toy-layer="toast"] {
  padding: max(var(--toy-gutter), var(--toy-safe-top)) max(var(--toy-gutter), var(--toy-safe-right))
    max(var(--toy-gutter), var(--toy-safe-bottom)) max(var(--toy-gutter), var(--toy-safe-left));
}
```

The `hud` grid is `grid-template: auto 1fr auto / minmax(0, 1fr) auto minmax(0, 1fr)`; slots
shrink without overflow down to 360 × 640 and 640 × 360. Screens use `max-width: min(32rem, 100%)`
and scroll vertically inside (`overflow-y: auto`) when taller than the viewport. Tests set insets
through CDP (§19.2); a test may also override `--toy-safe-*` directly.

Touch controls (stream B, `touch_controls.ts`): the stick and buttons are positioned with
`left: calc(var(--toy-safe-left, 0px) + 24px); bottom: calc(var(--toy-safe-bottom, 0px) + 24px)`
(and the mirrored `right` values for the buttons) instead of fixed offsets, because absolutely
positioned children ignore a parent's padding. While they are shown the HUD keeps their area free:
`[data-toy-touch-controls="true"] .toy-slots` sets `padding-bottom: calc(max(var(--toy-gutter),
var(--toy-safe-bottom)) + 168px)` (TUNED to the 120 px stick plus margins), so a `bottom` slot hint
sits above the controls instead of under them.

Implementation note (review fixes): (1) the `hud` grid's centre column is `fit-content(40%)`
instead of `auto`, so a long `bottom` or `top` slot node (the demo's controls hint at 360 px)
wraps instead of squeezing the corner slots into narrow columns; (2) every child of the `modal`
layer except the backdrops gets `grid-area: 1 / 1`, so stacked Screens (pause > Controls > a
confirm dialog) overlay each other in one centred cell instead of splitting the layer into rows;
(3) `.toy-dialog__actions` is a wrapping row, matching the dialog's horizontal Focus Group;
(4) `<toy-glyph>` inside `.toy-hud-text` draws in `--toy-color-text` without the text stroke,
since HUD text is panel-coloured and the keycap background is the panel colour too.

---

## 5. DOM writers and localized text (`@toyart/ui`, UI-02, UI-08)

### 5.1 Writers

```ts
/** A text target: a Text node (writes .data) or an element (writes its single Text child's .data). */
export type TextTarget = UiText | UiElement;

export interface UiRuntime {
  /** Writes the selector's value as text; numbers use localization.formatNumber. */
  text(
    target: TextTarget,
    selector: Selector<string | number>,
    options?: BindOptions<string | number>,
  ): Bound<string | number>;
  /** Sets (string/number) or removes (null/false) an attribute; true writes "". */
  attribute(
    target: UiElement,
    name: string,
    selector: Selector<string | number | boolean | null>,
    options?: BindOptions<string | number | boolean | null>,
  ): Bound<string | number | boolean | null>;
  /** Adds the class while the selector returns true. */
  toggleClass(
    target: UiElement,
    className: string,
    selector: Selector<boolean>,
    options?: BindOptions<boolean>,
  ): Bound<boolean>;
  /** Sets a CSS property or custom property (name starting "--") via style.setProperty; null removes it. */
  styleVariable(
    target: UiElement,
    property: string,
    selector: Selector<string | number | null>,
    options?: BindOptions<string | number | null>,
  ): Bound<string | number | null>;
  /** Sets the `hidden` attribute while the selector returns true. */
  hidden(
    target: UiElement,
    selector: Selector<boolean>,
    options?: BindOptions<boolean>,
  ): Bound<boolean>;
}
```

Each writer creates one Bound, watches it with `{ immediate: true }` and writes in the write pass.
`text` creates the element's Text child once (first write) and from then on writes only
`Text.data`. Number text additionally re-writes when `localization.version` changes (a locale
switch reformats `1234` as `1.234`), still at most once per flush (I1).

### 5.2 Localized messages

```ts
/** Values of message arguments. */
export type MessageArgs = Readonly<Record<string, string | number | Date>>;
/** One selector per argument, compared one by one (no per-Frame object allocation). */
export type MessageArgSelectors = Readonly<Record<string, Selector<string | number | Date>>>;

export interface UiRuntime {
  /**
   * Writes the String Table message `key` formatted with the arguments. Re-writes when any argument
   * changes or localization.version changes; at most once per flush.
   */
  message(target: TextTarget, key: string, args?: MessageArgSelectors): Bound<number>;
  /** Translates every [data-toy-text] / [data-toy-label] / [data-toy-title] element under root now and after every locale change; returns a stop function (§10.5). */
  localize(root: UiElement): () => void;
}
```

`message` returns a Bound over a revision number (incremented when any argument or the locale
changes), so the write count is observable in tests.

---

## 6. The UI Theme (`@toyart/ui`, UI-09)

### 6.1 Variables (API)

`UI_THEME_VARIABLES` lists every variable ui writes on the Overlay root. Values come from the Style
Vector (V), the materialized preset (P), are derived (D) or static in `BASE_CSS` (S):

| Variable                                                                                                                                                                                                          | Source                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--toy-color-panel`, `-border`, `-primary`, `-on-primary`, `-secondary`, `-on-secondary`, `-success`, `-warning`, `-danger`, `-text`, `-focus`                                                                    | V `ui.colors.<key>` (OKLab, lerped by `time.alpha` between `previousVector` and `vector`, written as `#rrggbb`)                                                                                                                                                                                   |
| `--toy-color-<key>-depth` for panel, primary, secondary, success, warning, danger                                                                                                                                 | D: in OKLCH, L − 0.12 (TUNED) with the hue kept and chroma reduced until the colour is inside sRGB (gamut mapping, never per-channel clipping). Decorative (depth shadows), so exempt from contrast rules                                                                                         |
| `--toy-color-on-danger`, `--toy-color-on-success`, `--toy-color-on-warning`                                                                                                                                       | D: whichever of `text` and `panel` has the higher WCAG contrast on that fill (ties: `text`)                                                                                                                                                                                                       |
| `--toy-radius-s`, `-m`, `-l`                                                                                                                                                                                      | V `ui.radius.*` (px, rounded to 0.5)                                                                                                                                                                                                                                                              |
| `--toy-border-width`, `--toy-depth`                                                                                                                                                                               | V `ui.borderWidth`, `ui.depth` (px, rounded to 0.5)                                                                                                                                                                                                                                               |
| `--toy-shadow-soft`                                                                                                                                                                                               | D: `0 8px 20px rgb(<text> / 0.18)` (ink-tinted, never black)                                                                                                                                                                                                                                      |
| `--toy-font-display`, `--toy-font-body`                                                                                                                                                                           | P `style.preset.ui.fontDisplay` / `fontBody` (discrete, ADR 0033). With `settings.accessibility.readableFont`: both become `--toy-font-readable`, `--toy-letter-spacing` becomes `0.02em` and `--toy-text-min` grows by 2 px, so the toggle has a visible effect even before the font ships (§21) |
| `--toy-glyph-bg`, `--toy-glyph-accent`                                                                                                                                                                            | D: panel and primary                                                                                                                                                                                                                                                                              |
| `--toy-font-readable` (`"Atkinson Hyperlegible", system-ui, sans-serif`), `--toy-text-min`, `--toy-letter-spacing` (`normal`), `--toy-touch-min` (48px), `--toy-gutter`, `--toy-safe-*`, `--toy-fade` (`#1b1a2a`) | S (`--toy-text-min` and `--toy-letter-spacing` change with `readableFont`)                                                                                                                                                                                                                        |

```ts
/** Every custom property the theme writer owns, in write order. */
export const UI_THEME_VARIABLES: readonly string[];
/** Pure: the variable values for a set of UI tokens (tests, the editor, docs tooling). */
export function themeVariables(tokens: Readonly<UiTokens>): Readonly<Record<string, string>>;

export interface UiTheme {
  /** "style" follows the evaluated Style Vector; a Style Preset name pins the UI Theme to that preset. */
  readonly source: "style" | string;
  setSource(source: "style" | string): void; // unknown preset: TAE4003 from the style registry
  /** True when `source` is "style" or a registered Style Preset (settings check it before setSource). */
  isKnownSource(source: string): boolean;
  /** Swap the font variables for --toy-font-readable. */
  readableFont: boolean;
  /** Increments whenever any variable value changed (tests). */
  readonly version: number;
}
export interface UiRuntime {
  readonly theme: UiTheme;
}
```

Implementation note (stream A): `UI_THEME_VARIABLES` (and `themeVariables`) also list
`--toy-letter-spacing` (`normal`, `0.02em` with `readableFont`) and `--toy-text-boost` (`0px`, `2px`
with `readableFont`), which the writer owns so the `readableFont` toggle has its documented effect;
`BASE_CSS` defines `--toy-text-min` as `calc(max(16px, 1rem) + var(--toy-text-boost))` (18 px /
1.125rem under `(pointer: coarse)`).

### 6.2 Write rule

In the evaluate pass the writer reads `style.vector`/`previousVector` (or the pinned preset's
tokens) and computes each variable string into a preallocated slot; it marks a variable dirty only
when its string differs from the last written one; the write pass calls
`root.style.setProperty(name, value)` for dirty variables only. A still style writes nothing; a
Style Transition writes each changing variable once per Frame. Colors are formatted from OKLab with
`oklabToHex` (style); the formatter keeps a 64-entry cache per variable keyed by the quantized color
so a steady value allocates nothing. Contrast stays checked by style's existing UI table test;
`theme_variables_test.ts` adds, for both shipped presets: `--toy-color-border` vs
`--toy-color-panel` ≥ 3:1 (3.77 and 13.73 today); every button label token on its fill ≥ 3:1
(`on-primary`/`primary`, `on-secondary`/`secondary`, `on-danger`/`danger`; large bold text, §4.3);
`text` on `panel` ≥ 4.5:1 (toast and menu body text); every depth colour inside sRGB. The
depth hexes in `docs/art-style/diorama.md` and `storybook.md` are updated to the derived values,
and the test asserts docs and `themeVariables` agree within OKLab ΔE ≤ 0.02 (the repo's unscaled
OKLab unit), so the docs stay true.

---

## 7. World-anchored UI and speech bubbles (`@toyart/ui`, UI-07, UI-06)

### 7.1 Projection seam

```ts
/** Output of a projection: CSS px relative to the Overlay root, depth 0..1 (near..far). */
export interface OverlayPoint {
  x: number;
  y: number;
  depth: number;
}

/** Implemented by engine glue over the Renderer; absent in headless Games. */
export interface UiProjector {
  /**
   * Projects the Entity's rendered transform (alpha-interpolated, Floating-Origin-relative, the
   * Used Camera of the last drawn Frame) plus `offset` (meters, world axes) into `out`.
   * Returns false when the Entity has no render object or the point is behind the camera.
   */
  projectEntity(entity: Entity, offset: Readonly<Vec3>, out: OverlayPoint): boolean;
  /** Projects an absolute World Position (Floating-Origin aware) into `out`; false behind the camera. */
  projectPoint(position: Readonly<Vec3>, out: OverlayPoint): boolean;
}
```

Render adds the same two methods publicly (`Renderer.projectEntity(entity, offset, out)` and
`Renderer.projectPoint(position: Readonly<Vec3>, out): boolean` for absolute World Positions,
Floating-Origin aware), allocation-free, reading the camera state the last `render.draw` used.
`packages/engine/src/glue/ui_projector.ts` adapts it; ui never imports render.

Implementation note (stream A): `Renderer.projectEntity`, `projectPoint`, `wireframe` and
`setWireframe` are optional members of the `Renderer` interface (like M04's `models`), so Renderer
test doubles written before M05 stay valid; the browser render Plugin's Renderer always has them.
The `out` parameter type is render's structurally equal `ProjectedPoint` (`x`, `y`, `depth`), exported
from `@toyart/render`, so render does not import ui. The snapshot is taken after `render.draw`
(view-projection, near/far, CSS canvas size from `renderer.getSize`, Floating Origin);
`setWireframe` opens a settle window of the recompile guard because three.js keys pipelines by
material properties.

### 7.2 Anchors

```ts
export interface AnchorOptions {
  /** Follow this Entity's rendered transform. Exactly one of `entity` / `position` (TAE9405 otherwise). */
  readonly entity?: Entity;
  /** Or follow a World Position: a fixed point or a selector re-read every flush (a hit point for a damage number). */
  readonly position?: Readonly<Vec3> | Selector<Readonly<Vec3>>;
  /** Meters added to the Entity's origin or the position. Default { x: 0, y: 1.2, z: 0 } with `entity` (TUNED: above a toy's head), zero with `position`. */
  readonly offset?: Readonly<Vec3>;
  /** Keep the element inside the Overlay minus safe areas and this margin (px). Default false. */
  readonly clamp?: boolean | { readonly marginPx: number };
  /** Hide when the point is behind the camera. Default true. */
  readonly hideBehindCamera?: boolean;
  /** Optional occlusion test (e.g. a physics ray from the camera); true hides. Called once per Frame with the projected World Position (and the Entity when anchored to one). */
  readonly occluded?: (position: Readonly<Vec3>, world: World, entity: Entity | null) => boolean;
  /** Pixel offset applied after projection (e.g. center the element). Default: element centered horizontally, bottom at the point. */
  readonly align?: "bottom-center" | "center";
}
export interface Anchor {
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
  dispose(): void;
}
export interface UiRuntime {
  /** Moves `element` (mounted into the world layer by this call) to follow the Entity or the position. */
  anchor(element: UiElement, options: AnchorOptions): Anchor;
}
```

Per Frame (evaluate pass) each anchor projects; the element's size is measured once in a read pass
after attach and cached (and again after a locale change, since text width changes). In the write
pass the element gets `transform: translate3d(<x>px, <y>px, 0)` with x and y rounded to 0.25 px,
written only when the rounded values or visibility changed; hidden anchors get `hidden`. A despawned
Entity disposes its anchor automatically (query hook on removal) and removes the element; a
`position` anchor lives until `dispose()`. Headless (no projector): anchors stay hidden, logic still
runs (tests use a fake projector). `anchors_test.ts` covers both forms, a moving `position`
selector, and TAE9405 for neither or both.

Implementation note (stream A): the write pass sets the element's `--toy-anchor-x` /
`--toy-anchor-y` custom properties (each axis string cached per 0.25 px value), and `BASE_CSS` gives
every child of the `world` layer `transform: translate3d(var(--toy-anchor-x), var(--toy-anchor-y), 0)`;
this is the documented transform without building a new transform string per Frame, which keeps a
moving anchor allocation-free (I14). A not yet measured element is shown with `visibility: hidden`
for one Frame so the read pass can measure it before it appears. The clamp box is read from the
`top-left` and `bottom-right` HUD slots, whose padding is `max(--toy-gutter, --toy-safe-*)`.

Implementation note (review fixes): an anchored element's `hidden` attribute belongs to the
anchor; hide it through `occluded` (called once per Frame), not with `ui.hidden` on the same element
(the sandbox goal prompt does so). `ui.anchor` localizes the element like `ui.mount` (`data-toy-text`
inside a bubble anchored after the first flush gets its text), and the localization stops on
dispose. After a locale switch the size is measured in the flush **after** the one that wrote the
new text (the write pass flags it; a shown element keeps its old size for that one flush instead of
hiding to measure). The clamp box is read only when the Overlay root's `clientWidth` or
`clientHeight` changed, since every `getBoundingClientRect` allocates a rect in browsers (the fake
DOM now returns a copy per call, so the allocation gate sees it). Speech bubbles hold the whole text
from the start, the unrevealed rest in a `visibility: hidden` span, so they are measured once at
their final size and lines do not reflow while typing.

### 7.3 Speech bubbles

```ts
export interface SpeechOptions {
  /** Literal text, or a String Table key with arguments. Exactly one of text/key (TAE9405 otherwise). */
  readonly text?: string;
  readonly key?: string;
  readonly args?: MessageArgs;
  /** Characters per second of the typewriter; 0 shows everything at once. Default 40 (TUNED). */
  readonly charactersPerSecond?: number;
  /** Seconds the full text stays before the bubble closes; null keeps it until dismissed. Default 3. */
  readonly holdSeconds?: number | null;
  readonly offset?: Readonly<Vec3>;
}
export interface SpeechHandle {
  /** True once every character is shown. */
  readonly revealed: boolean;
  /** Shows the rest of the text at once. */
  skip(): void;
  dismiss(): void;
  /** Resolves when the bubble is gone. */
  readonly closed: Promise<void>;
}
export interface UiRuntime {
  speech(entity: Entity, options: SpeechOptions): SpeechHandle;
}
```

The bubble is a `.toy-bubble` anchored with `align: "bottom-center"` and `clamp: true`. The
typewriter reveals grapheme clusters (`Intl.Segmenter` with the resolved locale) by `realDelta`,
writing the revealed prefix at most once per flush; the visible bubble is `aria-hidden="true"`
and the full text goes once to `ui.announce(text)` (§12.2) when the bubble opens, so screen readers
read it once, not per character, through a region that exists before the text and never becomes
`inert`. While `ui.reduceMotion` is true, `charactersPerSecond` is treated as 0. The typewriter and
`holdSeconds` advance by `realDelta` (test with `game.advance`, §3.4).

---
## 8. Input: Binding Contexts, rebinding, presets, capture, Active Device, focus capture (`@toyart/input`)

### 8.1 Names and default Bindings (INP-06)

```ts
export interface InputActions {
  jump: true;
  interact: true;
  dash: true;
  /** Since M05: opens the Game's pause Screen (gameplay context). */
  pause: true;
  /** Since M05: menu navigation (context "menu"). */
  menuUp: true;
  menuDown: true;
  menuLeft: true;
  menuRight: true;
  menuConfirm: true;
  menuBack: true;
}
```

| Target | Context | Default Bindings |
| --- | --- | --- |
| `jump`, `interact`, `dash`, `move`, `look`, `zoom` | gameplay | unchanged (M01/M02) |
| `pause` | gameplay | `Escape`, `Gamepad.Start` |
| `menuUp` | menu | `ArrowUp`, `KeyW`, `Gamepad.DPadUp`, `Gamepad.LeftStickUp` |
| `menuDown` | menu | `ArrowDown`, `KeyS`, `Gamepad.DPadDown`, `Gamepad.LeftStickDown` |
| `menuLeft` | menu | `ArrowLeft`, `KeyA`, `Gamepad.DPadLeft`, `Gamepad.LeftStickLeft` |
| `menuRight` | menu | `ArrowRight`, `KeyD`, `Gamepad.DPadRight`, `Gamepad.LeftStickRight` |
| `menuConfirm` | menu | `Enter`, `Space`, `Gamepad.South` |
| `menuBack` | menu | `Escape`, `Backspace`, `Gamepad.East`, `Gamepad.Start` |

`defaultInputOptions` gains these entries and `contexts` (below). Existing M02 Input Recordings
replay unchanged: Actions a recording lacks stay released (M02 §9.6); `apps/sandbox/src/replay_test.ts`
runs without regeneration. The sandbox's `levelHello`…`levelAssetsDemo` Actions stay in gameplay.

### 8.2 Context definitions

```ts
export interface InputOptions {
  // ...M01/M02 fields
  /**
   * Binding Contexts by name (camelCase). Merged over the defaults per name: a Game's `actions`/`axes`
   * are appended to the default context's lists; `below` replaces. "gameplay" may only set `doc`
   * (it owns every Action and Axis no other context lists).
   */
  readonly contexts?: { readonly [name: string]: BindingContextDefinition };
  /** Binding Presets by name, merged over BINDING_PRESETS (§8.5). */
  readonly presets?: { readonly [name: string]: BindingPreset };
}

export interface BindingContextDefinition {
  readonly doc?: string;
  /** Actions this context owns (each Action belongs to exactly one context; TAE3011). */
  readonly actions?: readonly ActionName[];
  /** Axes this context owns. */
  readonly axes?: readonly AxisName[];
  /** What contexts below get while this one is the top active context. Default "block". */
  readonly below?: "block" | "pass";
  /**
   * For a "pass" context: the context it is normally pushed over (conflict scope, §8.4). Default
   * "gameplay". Ignored for "block" contexts. Unknown name: TAE3011.
   */
  readonly over?: string;
}
```

Built-in definitions: `gameplay` (bottom, everything unclaimed), `menu` (`actions`: the six menu
Actions, `below: "block"`), `blocked` (no Actions or Axes, `below: "block"`). `editor` is reserved
for M08 and fixed now: `below: "block"`, it will own the editor shortcut Actions and is pushed by the
editor while edit mode has keyboard focus (TAE3011 when a Game defines it). Validation collects every problem (TAE3011): unknown
Action or Axis names in a context, a target listed by two contexts, a bad name, `gameplay` with
lists.

### 8.3 The stack (`input.contexts`)

```ts
export interface BindingContexts {
  /** Active stack bottom to top; always starts with "gameplay". Allocation-free to read. */
  readonly stack: readonly string[];
  /** The top of the stack. */
  readonly top: string;
  /** Every defined context name. */
  readonly names: readonly string[];
  /** True when the context currently receives input (it is the top, or every context above it passes). */
  isActive(name: string): boolean;
  /**
   * Pushes `name` (TAE3010 when unknown or "gameplay") and returns its release. Releases may happen
   * in any order; a released entry leaves the stack wherever it is. Calling a release twice is a
   * no-op. `reason` shows in automation and logs. Push and release throw TAE3017 inside
   * preTick/tick/postTick (`world.phase`); call them from frame phases, DOM handlers or outside phases.
   */
  push(name: string, options?: { readonly reason?: string }): () => void;
  /** Increments on every push and release. */
  readonly version: number;
}
export interface Input {
  // ...M01/M02 members
  readonly contexts: BindingContexts;
}
```

Routing is recompiled at once on every push, release and Binding change. All of these (and
`releaseAll`) are **refused inside Tick phases with TAE3017** (`world.phase` is `preTick`, `tick` or
`postTick`), so the routing every Tick sees is fixed for the whole Tick and Tick reads never depend
on System order. Frame phases (`ui.navigation` runs in `input`), DOM event handlers, automation and
code outside phases may change it.

1. The **active** contexts are the top context and, while the current one has `below: "pass"`, the
   next one down, until a `"block"` context or the bottom. The same name pushed twice counts once.
2. Each physical control (each key of a composite and each analog control counts separately) drives
   the Bindings of the **highest** active context that binds it; lower contexts never see it, through
   any of their Bindings. The claim is stored **per (target, control)** at every recompilation, so
   `setButton`, `input.poll` and `input.latch` stay as cheap as in M04 (no per-event walk):
   - each `ButtonSlot` gets a `claimedBy: ActionSlot[]` list (the Actions of the claiming context
     that bind it) used to decide which Actions to refresh;
   - each `ActionSlot.buttons` is **rebuilt** from the controls this Action still owns after the
     claim (a preallocated array, refilled in place), so `refreshDeviceHeld(action)` walks only
     unclaimed controls: with the `prompt` context of §18.10 pushed, holding Space and then changing
     `Touch.ButtonA` never makes `jump` held through Space;
   - Axis sources get a per-source `claimed` flag, and composite sources (`keys2d`, `keys1d`) get one
     flag per key; `readSource` reads a claimed key as up, so an upper pass context that claims KeyW
     leaves `move` driven by A, S and D only;
   - analog sources (sticks, triggers, mouse delta) are claimed as a whole.
   `control_routing_test.ts` covers: the Space/`Touch.ButtonA` case above, one claimed key of a WASD
   composite, a claimed stick, and the same control bound twice in one context.
3. **Slot mechanics on every recompilation** (`input_slots.ts`; `ActionSlot` gains `live: boolean`,
   `ButtonSlot` gains `suppressed: boolean`, Axis slots gain `live: boolean`). For each Action:
   - **live → not live:** when `deviceHeld` is true it becomes false and `ups += 1` (counters stay
     balanced). While not live, `refreshDeviceHeld` skips the Action and `updateActionView` (both the
     Frame view in `input.poll` and the Tick view in `input.latch`) writes `released = view.held`
     (exactly one `released` edge when the view last reported held), then `pressed = false`,
     `held = false`, `value = 0`, and syncs the cursors `downsSeen = downs`, `upsSeen = ups`.
     Pending `pressed` edges are therefore dropped and Tick code never sees a stale press after a
     held pause.
   - **not live → live:** `downsSeen = downs` and `upsSeen = ups` in **both** the Frame view and
     the Tick view (cursor sync), so transitions counted while it was not live never surface. This
     closes the M04 stale-edge seam for the Frame view too.
   - **Axes:** a not-live Axis reads `{ x: 0, y: 0 }` / 0; relative accumulators (mouse delta,
     wheel) are drained, not carried.
4. **Suppression:** every control physically down at the moment of the change gets
   `suppressed = true` and drives no target in any context until its next up transition clears the
   flag (`refreshDeviceHeld` ignores suppressed buttons). Gamepad buttons, triggers, sticks
   (suppressed until back inside the deadzone, then the stick button controls of §8.6 re-arm) and
   touch buttons follow the same rule.
5. Injections (`input.press`, `setAxis`) and replays ignore contexts, liveness and suppression: they
   are the Tick truth for tests, agents and recordings exactly as in M02, and recordings store
   Action results (I5). `consume()` stays Tick-only.

`input.releaseAll(): void` applies rules 3 (live → not live, then live again with cursor sync) and 4
to every Action without changing the stack (used by INP-13 when a text-entry element gains focus).
Window blur and `visibilitychange` → hidden do **not** suppress keyboard and mouse buttons (their
keyup may never arrive, so suppression would swallow the next real press): they set every keyboard
and mouse button up exactly as M01 does, apply rule 3 to every Action, and suppress only gamepad and
touch controls (re-polled, so their up transition is seen). `keyboard_test.ts`: hold W, blur, no
keyup, focus, press W → `pressed(move)` on that first press; AltLeft from an Alt+Tab is up after
focus returns.

A context with `below: "pass"` is the pattern for a prompt that claims a few controls while the
Player keeps moving: see §18.10.

Implementation note (stream B): the routing lives in `contexts/input_routing.ts` (`InputRouting`),
to which `InputRuntime`'s §20.2 seams delegate; `setRouting()` performs the whole change (claims,
liveness, suppression of every held control, refresh), so callers need not also call
`suppressHeldControls()`. Rule 3's "not live" state is kept per view (`ActionView.dropPending`),
so a push and a release before the next poll or latch still report one `released` edge, and
`releaseAll` reuses it. On blur and a hidden page, **touch buttons go up** like keys (M01) instead
of being suppressed, because their pointerup may never arrive either and a suppressed button with
a lost pointerup would stay stuck; the touch stick and every gamepad control are suppressed. The
runtime adds three device-facing members for the adapters: `isRouted(id)` (keydown
`preventDefault` only for keys an active context reads), `capture` (the pending capture the
keyboard, gamepad and window listeners feed) and `routingChangeAllowed()` (focus-driven
`releaseAll` skipped inside Ticks).

Implementation note (review fixes): rule 4 is narrowed for push, release and Binding changes so it
matches §18.10: a held control is suppressed only when the set of live targets it drives changed
(`contexts/held_readers.ts`). Under a pass prompt that claims Space, held Space is suppressed (it
moved from `jump` to `accept`) while held W and the left stick keep driving `move` through the push
and the release. `releaseAll` and `suppressHeldControls()` still suppress every held control. The
gamepad adapter tracks all of its controls from attach (`input.trackButton`), so an unbound pad
button that is held while routing changes (for example the one that resolved a capture) is known and
stays suppressed when a later rebind binds it. An abort of a capture's `signal` inside a Tick
phase is recorded and ends the capture at the next `input.poll` (releasing `blocked` there), since
the release may not happen inside a Tick (TAE3017).

### 8.4 Rebinding (`input.bindings`, INP-07, A11Y-01)

```ts
/** An Action or an Axis. */
export type BindingTarget = ActionName | AxisName;
/** Device kinds of Bindings (the Active Device values without "none"). */
export type BindingDeviceKind = "keyboardMouse" | "gamepad" | "touch";

export interface BindingConflict {
  /** "binding": another target of the same context uses the control; "reserved": the engine uses it. */
  readonly kind: "binding" | "reserved";
  /** The contested control (a single control id, never a composite). */
  readonly control: Binding;
  /** The other target (null for "reserved"). */
  readonly target: BindingTarget | null;
  readonly context: string;
  /**
   * Owner of a reserved control: "editor", "debugOverlay", "physicsDebug", "devTools",
   * "devConsole", "menu" (the menu safeguard below), or a Game's name.
   */
  readonly reservedBy: string | null;
}

export interface RebindOptions {
  /** For a composite of an Axis: which key to replace. Omit to replace a whole Binding. */
  readonly part?: "up" | "down" | "left" | "right" | "negative" | "positive";
  /**
   * Default "refuse": change nothing and return the conflicts. "swap": the other target receives
   * this target's previous Binding of the same device kind when both targets have the same dimension
   * (button ↔ button, or the same composite part of two Axes of the same dimension); otherwise, or
   * when there is no previous Binding, swap falls back to "unbind" for that conflict and reports it
   * in `resolved` with `fallback: "unbind"`. "unbind": the other target loses the control (a composite
   * keeps its other keys and the lost key becomes unbound in it). Reserved conflicts are never resolved.
   */
  readonly onConflict?: "refuse" | "swap" | "unbind";
}

export type RebindResult =
  | {
    readonly applied: true;
    readonly resolved: readonly (BindingConflict & { readonly fallback?: "unbind" })[];
  }
  | { readonly applied: false; readonly conflicts: readonly BindingConflict[] };

export interface BindingsControl {
  /** Current Bindings of a target (frozen; the same array until the target changes). */
  of(target: BindingTarget): readonly Binding[];
  /** The Game's resolved defaults (createGame input options over the engine defaults). */
  defaults(target: BindingTarget): readonly Binding[];
  /** The context owning the target. */
  contextOf(target: BindingTarget): string;
  /** Every target, Actions first, in declaration order. */
  readonly targets: readonly BindingTarget[];
  /**
   * Replaces a target's list (TAE3002 unknown control, TAE3003 dimension). No conflict check
   * between targets, but the menu safeguard applies: a list that breaks it throws TAE3016.
   */
  set(target: BindingTarget, bindings: readonly Binding[]): void;
  /**
   * Replaces the target's first Binding whose device kind equals bindingDevice(binding) (appends
   * when it has none; with `part`, replaces that key of its first keyboard composite). Throws
   * TAE3016 for a `part` on a target without a keyboard composite, a non-key control with `part`,
   * or a Binding of the wrong dimension (a single key or button on an Axis without `part`, an Axis
   * composite on an Action); TAE3002 for an unknown control.
   */
  rebind(target: BindingTarget, binding: Binding, options?: RebindOptions): RebindResult;
  /** Conflicts `binding` would cause on `target`, without changing anything. */
  conflicts(target: BindingTarget, binding: Binding): readonly BindingConflict[];
  /** Every conflict among the current Bindings (after load(), a Game update or set()); recomputed on change. */
  allConflicts(): readonly BindingConflict[];
  /** Back to defaults (one target, or all). */
  reset(target?: BindingTarget): void;
  /** Applies a Binding Preset (TAE3014 unknown); "default" equals reset(). */
  applyPreset(name: string): void;
  /** Name of the last applied preset ("default" initially). */
  readonly preset: string;
  /** Targets whose list differs from the defaults, as canonical Binding strings (JSON-safe). */
  overrides(): Readonly<Record<string, readonly string[]>>;
  /**
   * Replaces all overrides. Every per-target problem skips that target with a warning and keeps its
   * default: unknown target (TAE3015), bad string (TAE3012), unknown control (TAE3002), wrong
   * dimension (TAE3003), an override that breaks the menu safeguard (TAE3016, logged as warn).
   * Then runs a full conflict scan and logs TAE3018 once per conflict found. `options.preset` is the
   * name `preset` reads afterwards (TAE3014 when unknown; default "default"); see the note below.
   */
  load(
    overrides: Readonly<Record<string, readonly string[]>>,
    options?: { readonly preset?: string },
  ): void;
  /** Marks a control as reserved by an owner until the returned release runs. */
  reserve(control: Binding, owner: string): () => void;
  /** The control a Glyph shows: the first Binding of the device kind, or null. Allocation-free. */
  glyphControl(target: BindingTarget, device: BindingDeviceKind): Binding | null;
  /** Increments on every change. */
  readonly version: number;
  /** Called after every change (rebind, set, reset, preset, load). */
  onChange(listener: () => void): () => void;
}

export interface Input {
  readonly bindings: BindingsControl;
  /** INP-13 and window blur: release every Action, suppress every held control. */
  releaseAll(): void;
  /** The next control the Player presses (§8.6). */
  captureNext(options?: CaptureOptions): Promise<Binding | null>;
}
```

Conflict scope: the target's context, every context that can be active **together** with it (a
`below: "pass"` context defined to sit directly above it, such as `prompt` over gameplay: rebinding
`jump` to a control `prompt` binds would leave `jump` dead whenever the prompt shows), plus reserved
controls; the conflict names the other context. A `block` context never conflicts with what lies
below it (Escape is `pause` in gameplay and `menuBack` in menu by design). "Sits directly above" is
known from the definitions: a `pass` context is assumed to be pushed over `gameplay` unless its
definition says otherwise (`BindingContextDefinition.over`, default `"gameplay"`). The engine
reserves `F3` and `F4` while the debug overlay keys are bound (resolved `debug`), `F1` while
`editor: true`, `F2` and `Backquote` while dev tools are allowed (§15).

**Menu safeguard** (every device kind): a change through `rebind` (any `onConflict`), `set`,
`reset`, `applyPreset` or `load` that would leave `menuConfirm`, `menuBack`, `menuUp` or `menuDown`
without a Binding on a device kind that had one before the change is refused: `rebind` returns a
`reserved` conflict with `reservedBy: "menu"`, `control` set to the menu target's last Binding of
that device kind and `target` set to the menu target; `set` and `applyPreset` throw TAE3016 before
changing anything; `load` skips that override (warn). So a keyboard-only and a gamepad-only Player
can always move, confirm and leave a menu. Rebinding updates routing at once; a control held
during the change is suppressed (§8.3 rule 4). Every changing method (`set`, `rebind`, `reset`,
`applyPreset`, `load`, `reserve` and its release) throws TAE3017 inside Tick phases (§8.3); reads
(`of`, `defaults`, `conflicts`, `allConflicts`, `glyphControl`, `overrides`) work everywhere.

Implementation note (stream B): the `Binding` type has no way to leave one key of a composite
empty, so **"unbind" (and a swap that falls back to it) removes a composite that reads the lost key
as a whole** (`move` loses `WASD` but keeps `Arrows`, the sticks and touch). `allConflicts()`
reports one entry per target that uses a contested control (`target` is that target, also for
reserved controls), so a settings UI can mark every affected row; TAE3018 is logged once per
group. `reset` is a change under the menu safeguard and throws TAE3016 like `set` (only possible
after `set` added a device kind the defaults lack). `conflicts(target, binding)` reports binding
and reserved conflicts only; the menu safeguard shows up in `rebind`'s result. `reserve` does not
call `onChange` listeners (no Binding changed).

Implementation note (review fixes): for the `keyboardMouse` kind the menu safeguard counts **keys**
only. `Mouse.*` Bindings never reach menu Actions inside a modal Screen (its backdrop hides the
canvas the mouse adapter listens on), so `set("menuBack", ["Mouse.Right", "Gamepad.East"])` throws
TAE3016 and the violation names the target's last key Binding.

### 8.5 Binding Presets (A11Y-01)

```ts
/** Replaces the Bindings of one device kind for the listed targets; other device kinds stay. */
export interface BindingPreset {
  readonly doc: string;
  readonly device: BindingDeviceKind;
  readonly bindings: Readonly<Record<string, readonly string[]>>;
}
export const BINDING_PRESETS: Readonly<Record<"keyboardLeftHand" | "keyboardRightHand" | "gamepadLeftHalf", BindingPreset>>;
```

| Preset | Device | Bindings (only these targets change) |
| --- | --- | --- |
| `keyboardLeftHand` | keyboardMouse | move `WASD`; jump `Space`; interact `KeyE`; dash `ShiftLeft`; pause `Escape`; look `2d:KeyR/KeyF/KeyQ/KeyT`; zoom `1d:KeyZ/KeyX` |
| `keyboardRightHand` | keyboardMouse | move `Arrows`; jump `ShiftRight`; interact `Enter`; dash `ControlRight`; pause `Backspace`; look `2d:KeyI/KeyK/KeyJ/KeyL`; zoom `1d:KeyO/KeyP` |
| `gamepadLeftHalf` | gamepad | move `Gamepad.LeftStick`; look `Gamepad.DPad`; jump `Gamepad.L1`; interact `Gamepad.L2`; dash `Gamepad.LeftStickPress`; pause `Gamepad.Select`; menuConfirm `Gamepad.L1`; menuBack `Gamepad.L2`, `Gamepad.Select` (menuUp/Down/Left/Right keep the D-pad and left stick, already on the left half) |

The menu targets live in the `menu` context, so reusing L1/L2 there conflicts with nothing. With
`gamepadLeftHalf` a Player who uses only the left half of a pad can move, look, act, pause, and
navigate, confirm and leave every menu. A Game's own Actions keep their Bindings unless the Game's
`presets` list them. `binding_presets_test.ts` asserts that no shipped preset creates a conflict in
the §8.4 scope, that every preset keeps the menu safeguard, and that `gamepadLeftHalf` binds no
control on the right half (face buttons, R1, R2, RightStick).

Implementation note (stream B): a `keyboardMouse` preset keeps a target's `Mouse.*` Bindings unless
its list for that target names a mouse control, so `keyboardLeftHand` and `keyboardRightHand`
leave mouse look and the wheel to the other hand (the keys are an addition for Players without a
mouse, not a removal of the mouse). Game presets are validated when the input Plugin is created
(TAE3005 per problem: device kind, unknown target, a string of the wrong device kind or dimension).

### 8.6 Controls, Binding strings and capture

`KeyCode` widens (additive) by `Comma`, `Period`, `Slash`, `Semicolon`, `Quote`, `BracketLeft`,
`BracketRight`, `Backslash`, `IntlBackslash`, `CapsLock`, `Insert`, `Delete`, `Home`, `End`,
`PageUp`, `PageDown`, `Numpad0`…`Numpad9`, `NumpadAdd`, `NumpadSubtract`, `NumpadMultiply`,
`NumpadDivide`, `NumpadDecimal`, `NumpadEnter`. `Binding` adds the button controls
`Gamepad.DPadUp|DPadDown|DPadLeft|DPadRight` (indices 12–15, also still feeding `Gamepad.DPad`) and
`Gamepad.LeftStickUp|LeftStickDown|LeftStickLeft|LeftStickRight` (pressed at ≥ 0.5 on that half
axis after the deadzone, released below 0.35; TUNED `STICK_BUTTON_PRESS`/`STICK_BUTTON_RELEASE`).

```ts
/** Canonical string of a Binding: plain ids unchanged; "2d:<up>/<down>/<left>/<right>"; "1d:<negative>/<positive>". */
export function formatBinding(binding: Binding): string;
/** Inverse of formatBinding; TAE3012 on anything else (with didYouMean). */
export function parseBindingString(text: string): Binding;
/** Device kind of a Binding (composites and Mouse.* are keyboardMouse). */
export function bindingDevice(binding: Binding): BindingDeviceKind;

export interface CaptureOptions {
  /** Device kinds to accept. Default ["keyboardMouse", "gamepad"]; a rebinding cell passes its own kind only. */
  readonly devices?: readonly ("keyboardMouse" | "gamepad")[];
  /** Controls that cancel (resolve null). Default ["Escape", "Gamepad.Start"] (both already mean back). */
  readonly cancel?: readonly Binding[];
  /** The element whose pointer down captures a Mouse.* button (a rebinding cell). Absent: mouse buttons are not captured. */
  readonly pointerTarget?: UiElement | EventTarget;
  /** Resolves null after this many seconds of real time. Default 8 (TUNED). */
  readonly timeoutSeconds?: number;
  readonly signal?: AbortSignal;
}
```

`captureNext` pushes `blocked`, ignores every control already down when it starts (suppression),
and resolves with the first control that goes down next: any `KeyCode` (the keyboard adapter
reports unbound keys while capturing), any gamepad button id including the directional ones, and
`Mouse.Left|Right|Middle` only for a pointer down on `pointerTarget` with `pointerType === "mouse"`.
It resolves **null** (cancel) on: a `cancel` control, a touch or pen pointer down anywhere, a pointer
down outside `pointerTarget`, window `blur`, `visibilitychange` → hidden, `signal` abort, and the
timeout. Modifier keys (`ShiftLeft/Right`, `ControlLeft/Right`, `AltLeft/Right`) resolve on their
**keyup** when no other key went down in between, so an Alt+Tab or a Shift+key chord never binds the
modifier. Keys outside `KeyCode` (Meta, ContextMenu, PrintScreen, media keys) are ignored. A second
`captureNext` while one is pending is TAE3013. The event that resolves or cancels a capture is
`preventDefault`ed. `capture_test.ts` covers each cancel path, the modifier rule and the per-device
filter.

Implementation note (stream B): the timeout counts `time.realDelta` in `input.poll` (no timer, so
`step()` never times out and tests drive it with real-time Frames). The window listeners the
keyboard adapter installs (keydown, keyup, focusin, blur, `visibilitychange` from the document,
pointerdown) feed the capture; `pointerTarget`'s own pointerdown listener runs first, so a pointer
down that bubbles to the window after resolving on the target cancels nothing. A capture that
resolves releases `blocked` before its promise settles, so the resolving control is suppressed.

### 8.7 Active Device (INP-09) and focus capture (INP-13)

```ts
export interface Input {
  // ...M01/M02 members (device, tickDevice unchanged)
  /** Increments whenever `device` (the Active Device) changes. Glyph and hint selectors read it. */
  readonly deviceVersion: number;
  /**
   * The device assumed while `device` is "none" (no input yet): "touch" while the M01 touch
   * controls are shown (touchControls "on", or "auto" with `(pointer: coarse)`), else
   * "keyboardMouse". Set by attachDevices; headless Games: "keyboardMouse".
   */
  readonly defaultDevice: BindingDeviceKind;
}

/**
 * New in M05. True for text-entry elements: `textarea`, `select`, contentEditable, and `input`
 * without a type or of type text, search, email, url, tel, password, number, date, time,
 * datetime-local, month, week. Range, checkbox, radio, color, file and button inputs (button,
 * submit, reset, image) are NOT text entry.
 */
export function isTextEntryTarget(target: unknown): boolean;
/** Unchanged M01 rule: any `input`, `textarea`, `select` or contentEditable owns its keys. */
export function isEditableTarget(target: unknown): boolean;

/** Where this Game's menus and dev panels live (attachDevices option, set by engine glue). */
export interface KeyboardScope {
  /** The Game's `modal` layer, or null (headless, before attach). */
  readonly menuLayer: () => Element | null;
  /** The Game's `dev` layer, or null. */
  readonly devLayer: () => Element | null;
}
```

**Who owns a keydown** (keyboard adapter, in this order; `keyboard_test.ts` covers each row):

1. A reserved dev key (Backquote, F2, F3, F4 while reserved) → the engine, wherever focus is.
2. Target inside `devLayer()` → the element (no Action, no `preventDefault`): the console input,
   the dev tools panel's slider, checkboxes and selects keep their native keys.
3. Target inside `menuLayer()` → the element when `isTextEntryTarget(target)`; otherwise the Game
   (menu Actions drive range inputs, checkboxes, buttons and Choice Steppers, §11.5).
4. Any other target → the element when `isEditableTarget(target)` (the M01 rule: a host-page or
   editor form control keeps its keys); otherwise the Game. Body, the document and the canvas are
   the Game's, as in M01.

The narrowed rule thus applies only inside this Game's modal Screens; the host page, the M08
editor and the dev panels keep M01 behaviour. (Keys typed into another split-view pane's page body
still reach every Game, as in M01.)

- `input.device` is the **Active Device** (CONTEXT.md, §20.4). Mouse motion counts only after 6 px
  of accumulated `movementX/Y` within one Frame (TUNED `MOUSE_DEVICE_SWITCH_PX`); clicks, wheel and
  keys switch at once. Gamepad and touch rules are unchanged (M01). Device events between Frames
  are applied before `input.poll`; gamepad activity is seen in `input.poll` itself, so
  `deviceVersion` is final for the Frame when `ui.navigation` and `ui.flush` read it.
- Keyboard adapter: a `focusin` on an element the Game does not own by the table above (text entry
  in a Screen, any form control elsewhere, anything in the dev layer) calls `releaseAll()`. Window
  `blur` and `visibilitychange` → hidden follow §8.3 (keys and mouse buttons set up as in M01, only
  gamepad and touch suppressed) and cancel a pending `captureNext`. So typing in the dev console or a
  Game's text field never drives an Action, while a focused range slider or checkbox in a menu
  still receives menuLeft/menuRight/menuConfirm. `keyboard_test.ts` covers every listed input type
  both ways, a focused range input in the dev layer (no Action, no `preventDefault`) and the same
  input inside a Screen (menu Actions).
- Bound keys are `preventDefault`ed only when an **active** context binds them (a key bound only in
  `menu` scrolls the page normally during gameplay).

Implementation note (review fixes): a modal Screen's backdrop sits above the canvas, so the mouse
and touch adapters never saw pointer use in menus. `DeviceTargets.uiPointer` (the engine passes the
Overlay root) adds `devices/ui_pointer.ts`: a mouse or pen pointer down there switches to
`keyboardMouse` at once, a touch pointer down to `touch`, and mouse motion after
`MOUSE_DEVICE_SWITCH_PX` within one Frame; it drives no control and skips a pointer down an engine
control already `preventDefault`ed (the on-screen touch controls).
---

## 9. Glyphs (`@toyart/ui` + `@toyart/input`, INP-08, UI-13)

### 9.1 Two steps

1. **Which control**: `input.bindings.glyphControl(target, device)` (allocation-free).
2. **How it looks**: `ui.glyphs.describe(control)` → the active Glyph Set's entry, else the engine
   default generated in code (§9.3).

The device is the Active Device; `"none"` (no input yet) resolves to `input.defaultDevice` (§8.7).

### 9.2 Glyph Sets (`glyphSet` v1, replaceable Assets)

```ts
/** A Glyph as data: never markup. */
export type GlyphDescription =
  | { readonly kind: "key"; readonly label: string }
  | { readonly kind: "face"; readonly position: "south" | "east" | "west" | "north" }
  | { readonly kind: "text"; readonly label: string }
  | {
    readonly kind: "shape";
    readonly viewBox: readonly [number, number, number, number];
    readonly paths: readonly { readonly d: string; readonly role: "fg" | "bg" | "accent" }[];
  };

export interface GlyphSetDocument {
  readonly type: "glyphSet";
  readonly formatVersion: 1;
  readonly id: string;
  readonly doc?: string;
  /** Keyed by control id (`formatBinding` of a non-composite Binding) or "WASD" / "Arrows". */
  readonly glyphs: Readonly<Record<string, GlyphDescription>>;
}
/** type "glyphSet", formatVersion 1, assetType "data", fileSuffix ".glyphs.json". Registered by the ui Plugin. */
export const glyphSetFormat: DocumentFormat<GlyphSetDocument>;
```

Schema rules (fields + `validate`, TAE7201 with paths): keys must be known control ids; `label` 1–12
characters; `viewBox` four finite numbers with positive width and height; `d` matches
`^[MmLlHhVvCcSsQqTtAaZz0-9 ,.eE+-]{1,4096}$`; at most 16 paths. `kind` decides which fields are
allowed (others are TAE7201). Example (`apps/demo/content/glyphs/felt.glyphs.json`, excerpt-free):

```json
{
  "type": "glyphSet",
  "formatVersion": 1,
  "id": "data.glyphs-felt",
  "doc": "Felt-patch keycaps and touch buttons for the playroom.",
  "glyphs": {
    "KeyE": { "kind": "key", "label": "E" },
    "Gamepad.South": { "kind": "face", "position": "south" },
    "Touch.ButtonA": {
      "kind": "shape",
      "viewBox": [0, 0, 32, 32],
      "paths": [
        { "d": "M16 3a13 13 0 1 0 0.01 0Z", "role": "bg" },
        { "d": "M10 23l6-14 6 14M12.5 18h7", "role": "fg" }
      ]
    }
  }
}
```

The demo ships this set as the M05 example of a replaceable Glyph Set; the sandbox uses the engine
defaults.

### 9.3 Engine default Glyphs (vendor-neutral, generated)

`defaultGlyph(control, style)` returns a `GlyphDescription` or an internal generated shape for:
keycaps (`key`, width grows with the label; labels from `navigator.keyboard.getLayoutMap()` when
available, else from the code: `KeyE` → `E`, `Digit1` → `1`, named keys from
`engine.keycap.<id>` in the String Table), the face-button diamond (four dots, the bound position
filled with `--toy-glyph-accent`) or, with `gamepadStyle: "numbered"`, a round pad with the digit
1–4 by position (south 1, east 2, west 3, north 4), bumpers and triggers (`L1`/`R1` as a rounded bar,
`L2`/`R2` as a taller rounded trigger, each with a side marker), sticks (ring with direction tick or
press dot), D-pad (cross with the bound arm filled, or all arms for `Gamepad.DPad`), the two center
buttons (`Select` = left pill, `Start` = right pill with three short lines), mouse (left, right,
middle, wheel, motion), touch (`Touch.Stick`, `Drag`, `Pinch`, `ButtonA`/`ButtonB` matching the M01
touch buttons' "A"/"B"), `WASD` and `Arrows` (four small keycaps). Every SVG uses `currentColor`,
`var(--toy-glyph-bg)` and `var(--toy-glyph-accent)`, viewBox height 32, `aria-hidden="true"`,
`focusable="false"`. No vendor letters, symbols or colours exist anywhere (§20 scan test greps the
glyph sources and String Tables for a deny-list of vendor terms).

Implementation note (integration review): keycap label font sizes are 18 viewBox units for one or two
characters and 14 for longer labels (were 15 and 11), and the default Glyph height is 1.5em. At 1em
the labels drew at 5–7 px next to 16 px body text, far below `--toy-text-min`; now a short label
draws at 13.5 px and a long one at 10.5 px.

**Keycap labels** (`glyphs/keyboard_labels.ts`): for character keys (`Key*`, `Digit*`, the
punctuation codes of §8.6) the label is the layout map's character when
`navigator.keyboard.getLayoutMap()` resolved and contains the code, else the code's own character
(`KeyE` → `E`, `Digit1` → `1`); a single letter is uppercased with `toLocaleUpperCase(resolved
locale)` (real Chromium reports `k`, §0.1). Named keys (Space, Enter, Shift, arrows, F-keys, numpad)
always use `engine.keycap.<code>` from the String Table. The layout map is queried at attach, on the
window's `focus` event and on `navigator.keyboard`'s `layoutchange` event where it exists; a
rejection (Firefox, Safari, cross-origin iframes without the `keyboard-map` permissions policy) or a
missing API falls back to code labels silently. `ui.glyphs.version` increments only when a label
actually changed. `keyboard_labels_test.ts` drives the path with a fake layout map (AZERTY: `KeyQ` →
"A", lowercase input uppercased, a rejecting map), since the Playwright headless shell returns an
empty map.

Accessible names: a character key's accessible name is **its visible label** (so an AZERTY Player
hears "A" for the key showing "A", WCAG 2.5.3); every other control's name comes from the String
Table: `engine.control.Gamepad.South` = "bottom face button" (de "untere Aktionstaste"),
`…Gamepad.L1` = "left bumper", `…Gamepad.R2` = "right trigger", `…Gamepad.Select` = "Select
button", `…Gamepad.Start` = "Start button", numbered style `engine.control.numbered.1` = "button 1",
`engine.keycap.Space` = "Space" / "Leertaste", and so on for every non-character control id (test:
each has an `en` and `de` entry).

### 9.4 `<toy-glyph>` (UI-13)

```ts
export interface UiGlyphs {
  /** Asset ID of the active Glyph Set; null = engine defaults only. */
  readonly set: string | null;
  /** Loads and activates a Glyph Set (assets.document), or null for the defaults. */
  use(id: string | null): Promise<void>;
  /** Face-button style of the engine defaults (Player setting). */
  gamepadStyle: GamepadGlyphStyle;
  describe(control: Binding): GlyphDescription;
  /** Accessible name of a control in the current locale. */
  label(control: Binding): string;
  /** A detached <svg> for the control (custom widgets). */
  render(control: Binding, document: UiDocument): UiElement;
  /** Increments when the set, the style or the keyboard layout labels change. */
  readonly version: number;
}
export type GamepadGlyphStyle = "position" | "numbered";
export interface UiRuntime {
  readonly glyphs: UiGlyphs;
}

/**
 * Defines <toy-glyph> on a CustomElementRegistry once (idempotent). The engine calls it at start().
 * The element class is created inside this call (importing @toyart/ui never touches HTMLElement).
 * `resolveUi` lets a host outside an Overlay (the M08 editor's key-binding panel) supply the runtime
 * for an element; the default looks up the closest `[data-toyart-overlay]`.
 */
export function defineToyGlyphElement(
  registry: CustomElementRegistry,
  options?: { readonly resolveUi?: (element: Element) => UiRuntime | null },
): void;
```

The element's view logic lives in the internal `bindGlyph(ui, element: UiElement, attributes: {
action, control, device, label }): { update(attributes): void; dispose(): void }`
(`glyphs/bind_glyph.ts`), which the element class only forwards to. `toy_glyph_test.ts` runs
`bindGlyph` on a `FakeUiElement` in Deno (no `HTMLElement`, no custom elements); Playwright covers
the element itself.

Markup: `<toy-glyph action="jump"></toy-glyph>`.

| Attribute | Values                                                                 | Meaning                                                                                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action`  | an Action or Axis name                                                 | required unless `control` is set                                                                                                                                                                                                                                                   |
| `control` | a control id (`formatBinding` form)                                    | show this control regardless of Bindings                                                                                                                                                                                                                                           |
| `device`  | `keyboardMouse`, `gamepad`, `touch` (absent: follow the Active Device) | force a device                                                                                                                                                                                                                                                                     |
| `label`   | `full` (default), `control`, `none`                                    | accessible name: `full` = `engine.glyph.full` ("{action}: {control}", e.g. "Jump: Space"); `control` = the control label only ("Space"); `none` = decorative: `aria-hidden="true"`, no `role`, no `aria-label`. Glyphs inserted by `data-toy-glyph-*` default to `control` (§10.5) |

The element renders one inline `<svg>` child (`aria-hidden="true"`, `focusable="false"`) and
reflects `data-device` and `data-control` (tests and CSS). With `label="full"` or `"control"` it sets
`role="img"` and `aria-label`; the control label of a composite joins its keys' labels with spaces;
the Action name comes from `action.<name>`, then `engine.action.<name>`, then the raw name; without
`action` (only `control`) `full` behaves like `control`. Use `label="none"` when the Glyph sits next
to visible text that already names the Action and control (hint rows, rebinding cells whose button
has its own accessible name), and `label="control"` next to a visible Action name ("Jump" + Glyph).

On connect the element finds its Game through the closest `[data-toyart-overlay]` (a page-global
`WeakMap<Element, UiRuntime>` filled at attach) and binds one Bound whose selector returns a
revision number that changes when the control (`glyphControl(action, device)` identity, with the
device from `input.device`/`input.defaultDevice`, tracked through `input.deviceVersion`),
`ui.glyphs.version`, `localization.version` or the `label` attribute changes. So the element re-renders in the same
`ui.flush` as the Frame in which `input.device` changed (exit criterion 4), once. On disconnect it
disposes its Bound. Outside an Overlay (and without a `resolveUi` answer) it renders its `control`
attribute's default Glyph (or nothing) and logs TAE9507 once per element. An unbound target on the
keyboardMouse or gamepad device renders a `?` keycap labelled `engine.glyph.unbound` and logs
TAE9506 once per target and device. On the **touch** device a target without a Touch Binding (the
menu Actions, `pause`) renders nothing: the element gets `hidden`, no warning, so touch Players never
see "?"; Games put a `.toy-hint--touch` alternative ("Tap Play") next to such hints. Rendering clones
a cached `<template>` per (control, style, set version) key (§0.1).

Implementation note (stream D): `glyphs/glyph_templates.ts` caches a tree of SVG node specs per
(control, style, Glyph and label versions) key and builds every `<svg>` from it with
`createElementNS`, attributes and `textContent`; nothing in `@toyart/ui` uses `innerHTML`. The
structural `UiDocument` has no `<template>`/`cloneNode`, and keycap labels come from String Tables
and the keyboard layout, which must never be parsed as markup. Engine default shapes may carry
positioned labels (WASD and composite keycaps, the touch buttons "A"/"B"); Glyph Set entries never
do. Arrow keys draw an arrow on the keycap (accessible name `engine.keycap.Arrow*`). `WASD` is named
like a composite, by its four visible key labels ("W A S D", "Z Q S D" on AZERTY, WCAG 2.5.3), so it
has no `engine.control.WASD` entry. A Glyph Set `face` entry follows the numbered style too. An
unbound target with `label="full"` is named `engine.glyph.full` with `engine.glyph.unbound` as the
control ("Dash: not bound"). TAE9507 "once per element" is a symbol-keyed flag on the element (no
module state, I8).

---

## 10. Localization (`@toyart/ui`, UI-08)

### 10.1 String Tables (`stringTable` v1)

```ts
export interface StringTableDocument {
  readonly type: "stringTable";
  readonly formatVersion: 1;
  readonly id: string;
  readonly doc?: string;
  /** BCP 47 subset: ^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$ */
  readonly locale: string;
  /** Message per key; keys ^[a-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)*$, at most 128 characters. */
  readonly strings: Readonly<Record<string, string>>;
}
/** type "stringTable", formatVersion 1, assetType "data", fileSuffix ".strings.json". Registered by the ui Plugin. */
export const stringTableFormat: DocumentFormat<StringTableDocument>;
```

Validation compiles every message (§10.2); a parse error is a document problem at
`strings.<key>` with the offset (TAE7201 lists them all). Messages are at most 2,000 characters
(TUNED); a table holds at most 10,000 strings (M04 `maxKeysPerObject`). Keys under `engine.` are
engine-owned (a Game table may override them to change engine wording). Game Actions are named in UI
through `action.<name>` keys (the rebinding screen falls back to `engine.action.<name>`, then the
raw name).

Example (`apps/demo/content/strings/de.strings.json`):

```json
{
  "type": "stringTable",
  "formatVersion": 1,
  "id": "data.strings-de",
  "doc": "German texts of the playroom demo.",
  "locale": "de",
  "strings": {
    "action.interact": "Aufziehen",
    "hud.parts": "{count, plural, one {# Teil} other {# Teile}} von {max}",
    "menu.language": "Sprache",
    "menu.paused": "Pause",
    "menu.quality": "Grafik",
    "menu.quit": "Zum Titel",
    "menu.resume": "Weiter",
    "prompt.windUp": "Aufziehen",
    "title.play": "Spielen",
    "title.pressToStart": "Drücke {glyph} zum Starten"
  }
}
```

The `en` table has the same keys (`"hud.parts": "{count, plural, one {# part} other {# parts}} of {max}"`).
A `{glyph}` argument is replaced by a `<toy-glyph label="control">` element when the message is
rendered through `data-toy-text` with `data-toy-glyph-<arg>="<action>"` (§10.5), so "Drücke {glyph}
zum Starten" reads "Drücke Eingabetaste zum Starten"; `t()` renders it as the control's label
text.

Language names offered to Players are **endonyms** (`language.de` = "Deutsch" in every table) and
the element showing one gets `lang="<code>"` (the Choice Stepper sets it on its value for choices
whose `lang` is given, §12.4), so a screen reader pronounces each name in its own language.

### 10.2 The message subset

```ts
/** A compiled message: format(args, locale) with cached Intl objects. */
export interface CompiledMessage {
  readonly source: string;
  /** Argument names and kinds used ("string" | "number" | "date" | "plural" | "select"). */
  readonly args: Readonly<Record<string, string>>;
  format(args: MessageArgs | undefined, locale: string): string;
}
/** Compiles one message; TAE9501 with the offset on a syntax error. */
export function compileMessage(source: string): CompiledMessage;
```

Grammar (everything else is TAE9501): literal text; `{name}`; `{name, number}`,
`{name, number, integer}`, `{name, number, percent}`; `{name, date, short|medium|long}`;
`{name, plural, =0 {…} one {…} other {…}}` with `=N` exact matches, the categories `zero`, `one`,
`two`, `few`, `many`, `other` (`other` required) and `#` (the number formatted in the table's
locale); `{name, selectordinal, …}` (same, ordinal rules); `{name, select, a {…} other {…}}`
(`other` required); nesting; `''` for a literal apostrophe and `'{…}'` for literal braces. `offset:`
is rejected. A missing argument renders as `{name}` and logs TAE9505 once per key and argument.
Formatting uses the locale of the table that supplied the message (so German plural rules apply to
German text even when the requested locale was `de-AT` without its own table). `Intl.PluralRules`,
`NumberFormat` and `DateTimeFormat` objects are cached per (locale, options).

Implementation note (review fixes): as in ICU, `#` is the number only in the direct case bodies of
a `plural` or `selectordinal`; inside a `select` nested in one it is literal text (`{n, plural, other
{{g, select, a {# A} other {B}}}}` renders `# A`), and so is `'#'` there.

### 10.3 Locales and fallback

```ts
/** First match of `requested` in `available` (exact, then by language subtag), else `fallback`. */
export function resolveLocale(
  requested: readonly string[],
  available: readonly string[],
  fallback: string,
): string;

export interface Localization {
  /** The resolved locale (one of `locales`). */
  readonly locale: string;
  /** The locale last asked for (settings, option or setLocale). */
  readonly requested: string;
  /** The project's default locale (option ui.defaultLocale, default "en"). */
  readonly defaultLocale: string;
  /** Locales with at least one loaded table (engine tables count), sorted. */
  readonly locales: readonly string[];
  /** Increments on setLocale (when the resolved locale changes), table load and hot reload. */
  readonly version: number;
  /**
   * Resolves and switches; a locale without a table logs TAE9503 and resolves by fallback. Persists
   * to settings (§13). `null` returns to "follow the browser": the stored `locale` is removed and the
   * initial request order below applies again.
   */
  setLocale(locale: string | null): void;
  /** True while no locale is pinned (settings hold no `locale` and setLocale(null) or nothing was called). */
  readonly followsBrowser: boolean;
  /** The formatted message; a key missing in every table returns the key and logs TAE9502 once per key and locale. */
  t(key: string, args?: MessageArgs): string;
  has(key: string): boolean;
  formatNumber(value: number, options?: Intl.NumberFormatOptions): string;
  formatDate(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  /** Adds a table given as data (engine tables, tests); validated like a loaded document. */
  addTable(table: StringTableDocument): void;
  /** Loads tables by Asset ID (assets.document) and adds them; hot reload re-adds them (assets.onChange). */
  load(ids: readonly string[]): Promise<void>;
  onChange(listener: () => void): () => void;
}
export interface UiRuntime {
  readonly localization: Localization;
}
```

Lookup for key `k` in resolved locale `L`: the Game tables of `L`, the Game tables of `L`'s language
(if different and loaded), the Game tables of `defaultLocale`, then the engine tables in the same
order and finally the engine `en` table. Initial request order: `settings.locale` (when present),
`ui.locale` option, `navigator.languages` (browser only), `defaultLocale`. Headless Games never read
`navigator`. Engine tables `en` and `de` are code-imported JSON (like Style Presets, ADR 0039).

### 10.4 Checking tables

```ts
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
export function compareStringTables(
  tables: readonly StringTableDocument[],
  defaultLocale: string,
): StringTableReport;
```

`deno task assets:check` / `assets:import` call it for every project's `stringTable` documents:
mismatches fail (TAE9504, every problem listed), missing keys and incomplete plurals are printed as
warnings. App tests assert all three lists are empty for the shipped tables.

Implementation note (stream E): the importer's check lives in `tools/assets/string_table_check.ts`
(called by `import_documents.ts` with `project.ui.defaultLocale`, default "en"); missing keys and
incomplete plurals are TAE9502 warnings (one per key and locale, the reason in the problem), and
mismatches one TAE9504 error listing every problem.

### 10.5 Declarative translation and runtime switching

`ui.localize(root)` (called automatically for every node passed to `ui.mount` and every Screen
root) translates, now and after every `localization.version` change, all elements under `root` with:

| Attribute                         | Effect                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `data-toy-text="key"`             | text content = `t(key, args)` (only when the result changed)                                                                          |
| `data-toy-label="key"`            | `aria-label`                                                                                                                          |
| `data-toy-title="key"`            | `title`                                                                                                                               |
| `data-toy-args='{"total": 11}'`   | static arguments (JSON object of strings and numbers; invalid JSON logs TAE9508)                                                      |
| `data-toy-glyph-<arg>="<action>"` | renders argument `<arg>` as a `<toy-glyph action="<action>" label="control">` inside the text (the sentence names the Action already) |

The scan runs in the write pass of the flush after the version change, so a locale switch
re-renders every visible string within one Frame (exit criterion 5). `ui.message` and number
`ui.text` writers re-write at the same time; the Overlay root's `lang` follows the locale.

Implementation note (stream D): `localization.onChange` listeners also run when only `requested` or
`followsBrowser` changed (`setLocale("de-AT")` while `de` is resolved), so the settings write-back
sees every request. TAE9503 is checked after pending `load()` calls finish, so a Game-only locale
pinned by settings before its table loads does not warn. `load()` of a document that is not a
`stringTable` (and `ui.glyphs.use` of one that is not a `glyphSet`) rejects with TAE9405. The scan
after a locale change walks the whole Overlay root (so nodes mounted before attach are covered) plus
the roots passed to `localize` outside it; `localize`'s stop function applies to those outside
roots. Without a document (headless, no fake) a `data-toy-glyph-<arg>` argument renders as the
control's label text. The engine tables (`packages/ui/strings/*.strings.json`, ids
`data.strings-engine-en|de`) also hold the `language.en`/`language.de` endonyms and the `engine.dev.*`
row labels of the dev tools panel; `engine.rebind.conflict` takes `{control}` and `{action}`.

---
## 11. Screens, focus groups, menu navigation and accessible menus (`@toyart/ui`, UI-10, UI-11, A11Y-06)

### 11.1 Defining a Screen

```ts
export interface ScreenDefinition<P = void> {
  /** camelCase, optionally with one dotted prefix ("pause", "demo.title"); TAE9402 otherwise. */
  readonly name: string;
  readonly doc: string;
  /** Binding Context pushed while this Screen is on the stack. Default "menu"; null pushes none (HUD-like Screens). */
  readonly context?: string | null;
  /** Hold Ticks (time.hold("ui.screen:<name>")) while on the stack. Default false (multiplayer cannot hold). */
  readonly holdTicks?: boolean;
  /** Modal: backdrop, aria-modal, Tab contained, everything below inert. Default true. */
  readonly modal?: boolean;
  /**
   * Whether menuBack closes the Screen when its view has no onBack (or onBack returns false).
   * Default true. Root Screens such as a title Screen set false: Escape or gamepad Start then does
   * nothing there.
   */
  readonly dismissible?: boolean;
  /** Slot the root mounts into. Default "modal". */
  readonly slot?: OverlaySlotName;
  /** String key for the accessible name when the Screen has no element with data-toy-screen-title. */
  readonly labelKey?: string;
  /** Builds the Screen's content into host.element; returns hooks (or nothing). */
  mount(host: ScreenHost<P>): ScreenView | void;
}
export interface ScreenHost<P> {
  /** The Screen root (<section class="toy-screen toy-panel" role="dialog" aria-modal="true"> when modal). */
  readonly element: UiElement;
  readonly props: P;
  readonly ui: UiRuntime;
  readonly world: World;
  /** Closes this Screen (wherever it is on the stack) with an optional result. */
  close(result?: unknown): void;
  /** Declares a focus group inside the Screen (§11.4); groups are navigated in declaration order. */
  focusGroup(container: UiElement, options?: FocusGroupOptions): FocusGroup;
  /** Bound Values created through host.ui are disposed with the Screen automatically. */
}
export interface ScreenView {
  /** Back (menuBack, Escape, gamepad East/Start): return true when handled; otherwise the Screen pops when dismissible. */
  onBack?(): boolean;
  /** Called after the Screen became the top again (a Screen above it closed). */
  onResume?(): void;
  dispose?(): void;
}
export function defineScreen<P = void>(definition: ScreenDefinition<P>): ScreenDefinition<P>;
```

A Screen's content may be built with plain DOM calls (§18.3) or with Preact through
`mountPreact(host.ui, host.element, <Content />)` from `@toyart/engine/preact`, whose unmount the
view's `dispose` returns (§14, §18.5).

### 11.2 The stack (`ui.screens`)

```ts
export interface ScreenHandle<R = unknown> {
  readonly name: string;
  /** Resolves with the close() result (undefined on pop/clear) once the root is removed (§3.4, §11.3). */
  readonly closed: Promise<R | undefined>;
  close(result?: R): void;
}
export interface OpenOnOptions {
  /** Also open when this Game loses pointer lock the Player released (Escape under pointer lock never reaches the page). Default true. */
  readonly onPointerLockExit?: boolean;
  /** Also open when the document leaves fullscreen (browsers consume that Escape too). Default true. */
  readonly onFullscreenExit?: boolean;
  /** Also open when the window loses focus. Default false. */
  readonly onWindowBlur?: boolean;
  /** Mount the touch pause button (`.toy-pause-button` in `top-right`, shown on the touch device). Default true. */
  readonly touchButton?: boolean;
}
export interface ScreenStack {
  /** Names bottom to top (queued Screens included before attach). */
  readonly names: readonly string[];
  readonly top: string | null;
  readonly version: number;
  push<P>(screen: ScreenDefinition<P>, props: P): ScreenHandle;
  push(screen: ScreenDefinition<void>): ScreenHandle;
  /** Pops the top Screen (no-op on an empty stack). */
  pop(): void;
  /** Pops the top Screen and pushes `screen` without exposing the one below (no context flicker). */
  replace<P>(screen: ScreenDefinition<P>, props: P): ScreenHandle;
  /** Pops everything. */
  clear(): void;
  isOpen(name: string): boolean;
  /**
   * While the stack is empty (or its top is non-modal), a `pressed` edge of `action` (Frame view,
   * read in ui.navigation) pushes `screen`. Returns a stop function (also unmounts the touch button).
   */
  openOn(action: ActionName, screen: ScreenDefinition<void>, options?: OpenOnOptions): () => void;
}
export interface UiRuntime {
  readonly screens: ScreenStack;
  /** How the last menu activation happened (§11.5): "gamepad" clicks carry no user activation. */
  readonly lastActivation: "pointer" | "keyboard" | "gamepad" | null;
}
```

`push` does, synchronously and in this order:

1. Validate, then push the Binding Context (`input.contexts.push(context, { reason:
   "ui.screen:<name>" })`) and hold Ticks if `holdTicks`. These two steps happen at once even
   before the Overlay is attached, so a title Screen pushed before `start()` holds Ticks from the
   first Frame on.
2. If the Overlay is not attached yet (`ui.attached` false: browser Games before `start()`), the
   Screen is **queued** with its props and stops here; `names` already lists it. `attachOverlay`
   runs steps 3–5 for queued Screens in push order, after the reduce-motion attribute and before
   queued mounts. Localized text appears once the ui Plugin's `load` has added the String Tables
   (start() awaits it before attach). A headless Game without `ui.document` keeps the Screen queued
   for its whole life (context and hold still apply, which is what headless logic tests need).
3. Create the root in the slot (`data-toy-state="entering"`, `pointer-events: auto`,
   `role="dialog"`, `aria-modal="true"`, `aria-labelledby` the element with
   `data-toy-screen-title` or `aria-label` from `labelKey`); a modal Screen gets a `.toy-backdrop`
   sibling right before its root. Call `mount` (a throw logs TAE9406, removes the root, releases the
   context and hold, and rejects nothing: the handle's `closed` resolves `undefined`).
4. Set `inert` on every lower Screen and, for modal Screens, on the `world`, `hud` and `touch`
   layers (the `dev` and `toast` layers stay live). Call `document.exitPointerLock()` only when
   `document.pointerLockElement` is inside this Game's container (another split-view pane keeps its
   lock).
5. Remember `document.activeElement`, localize the root (§10.5), and focus the first item of the
   first focus group (`focus({ focusVisible: true })` unless the push came from a pointer click) —
   but only when `document.activeElement` is inside this Game's container, is `body`, or is the
   canvas; otherwise (an editor inspector field, a host-page input) focus stays where it is and the
   item gets the roving `tabindex="0"`.

`pop` reverses it: leave transition, context release, hold release, backdrop removal, `inert`
removal, focus restore (the remembered element if still connected and not inert, else the new top's
first item, under the same "inside this Game" rule), `onResume` on the new top. The context switch
releases held gameplay Actions (§8.3), which is the exit criterion's "releases all held gameplay
Actions". Popping a still-queued Screen just drops it (context and hold released).

**Pointer lock and fullscreen** (`openOn` and input):

- input requests pointer lock on a canvas pointer down only while `input.contexts.isActive("gameplay")`
  (mouse.ts), so a click under or beside an open menu never re-locks the pointer; the backdrop
  catches such clicks anyway.
- `onPointerLockExit` opens the Screen only for a lock exit the Player caused: it ignores exits while
  a Screen is open or being pushed, while a `block` context other than gameplay is on top (console,
  capture), exits the engine caused (`push` step 4, the console or panel opening), and lock changes
  whose element was not inside this Game's container.
- `onFullscreenExit` listens to `fullscreenchange` the same way (browsers consume the Escape that
  leaves fullscreen, so `pause` never fires).
- Re-acquiring pointer lock after the Screen closes is the Game's job and needs a fresh canvas click:
  browsers refuse `requestPointerLock` for about 1 s after an Escape exit, and a gamepad-confirmed
  Resume carries no user activation (§11.5).

**Touch:** with `touchButton` (default true) `openOn` mounts a `.toy-pause-button` (`aria-label`
`engine.pause`, a self-drawn two-bar icon) in `top-right`, visible only under
`[data-toy-device="touch"]` (the M01 touch controls have no pause control and M05 adds no Touch
Binding, §0.2). Activating it pushes the Screen like the Action would.

`push`, `pop`, `replace`, `clear`, `ScreenHandle.close`, `host.close`, `ui.dialog` and `ui.confirm`
throw **TAE9408** inside Tick phases (even for a Screen with `context: null`), because they change
Binding Contexts and Tick Holds; Tick code that wants a Screen sets a Resource flag that a
frame-phase System or `openOn` reads. Toasts and speech bubbles may be shown from anywhere.

Same-Frame pause: reading the M04 source suggests `Simulation.advance` reads Tick Holds after the
`input` phase, so a Frame whose `ui.navigation` pushes a `holdTicks` Screen would run no Tick. This
is **not** treated as verified: stream C pins it with
`packages/core/src/loop/hold_after_input_test.ts` (a hold taken by an `input`-phase System stops
that Frame's Ticks in `advance`; `step(n)` runs its Ticks regardless, as in M04). Correctness does
not depend on it: a Tick that still runs in that Frame sees `jump` not live, so it gets only the
single `released` edge (§8.3 rule 3). Because `step(n)` ignores holds, tests that show a Screen
holding Ticks assert `time.holds` or drive Frames with `game.advance` (§3.4).

Implementation note (stream C): the probe holds; `hold_after_input_test.ts` passes (a hold taken
in the `input` phase stops that Frame's Ticks in `advance`). Steps 4 and 5 (the layers' `inert`
aside) apply to **modal** Screens only: a non-modal Screen (HUD-like, `modal: false`) gets no
implicit focus group, takes no focus, exits no pointer lock and carries `role="region"` (a landmark
once named). Every Screen root also carries `data-toy-screen="<name>"` (automation and tests read
it). The "inside this Game" rule uses the Overlay root's parent as the container (the root itself
when that parent is the page body, as for the headless fake root) and applies to focus recovery
(§11.5) and focus restore too, so a host-page or editor field never loses focus to a Screen.

### 11.3 Transitions

The root enters with `data-toy-state="entering"`, becomes `"active"` in the next flush's write pass
(CSS keyframe `toy-pop-in`: scale 0.9 + 8 px down → 1, 220 ms easeOutBack) and leaves with
`"leaving"` (`toy-pop-out`, 160 ms). Removal happens on `animationend` or after 300 ms of
`realDelta` (TUNED fallback, counted in the flush, no timers). While `ui.reduceMotion` is true
(`data-toy-reduce-motion="true"`): 120 ms opacity fades. When `ui.reduceMotion` is true or the
Overlay root is a fake document's element, the root is removed in the first flush after the close
(no animation to wait for), so `closed` resolves under `step` too (§3.4).
The Binding Context and holds change at push/pop time, not at the end of the animation.

### 11.4 Focus groups (UI-10)

```ts
export interface FocusGroupOptions {
  /** Default "vertical". "grid" moves by `columns`. */
  readonly orientation?: "vertical" | "horizontal" | "grid";
  readonly columns?: number;
  /**
   * Wrap at the group's own ends. Default: true when the group is the Screen's only group and its
   * orientation is vertical or horizontal; false otherwise (several groups wrap at Screen level, §11.5).
   */
  readonly wrap?: boolean;
  /** Items: default "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [data-toy-focusable]". */
  readonly selector?: string;
}
export interface FocusGroup {
  /** Current items (re-queried when the group's subtree changes, at most once per flush). */
  readonly items: readonly UiElement[];
  readonly index: number;
  readonly orientation: "vertical" | "horizontal" | "grid";
  focusFirst(): void;
  focusIndex(index: number): void;
  /**
   * Moves focus along the group's axis. False at an edge without wrap, and false for a direction
   * across the group's axis (left/right in a vertical group, up/down in a horizontal one), so
   * navigation can try the neighbouring group (§11.5).
   */
  move(direction: "up" | "down" | "left" | "right"): boolean;
  dispose(): void;
}
```

Roving tabindex: the focused item has `tabindex="0"`, the others `-1`; clicking or tabbing to an item
updates the index. Elements inside a `[data-toy-focusable]` item (the Choice Stepper's arrow buttons)
are never items themselves. A Screen without focus groups gets one implicit vertical group over its
root. An empty group logs TAE9407 once.

Implementation note (stream C): a group starts at the item whose `tabindex` attribute is `"0"` when
it is first queried (else at the first item); `ui.dialog` uses this to pre-select its first
non-danger action. Items under a `[hidden]` element inside the group are not items. The item list
is cached and re-queried after the Screens part invalidates it, once per flush and before each
navigation Frame.

Implementation note (review fixes): `FocusGroup.dispose()` also removes the group from its Screen's
navigation, so a group may be declared for content that comes and goes (the sandbox Controls Screen
declares its conflict row, Swap and Cancel, a horizontal group while it shows, so menu directions
reach Swap). `ScreenStack.replace(screen)` gained the props-less overload `push` already had.

### 11.5 Navigation (System `ui.navigation`, phase input, after `input.poll`)

Every Frame: (1) `openOn` triggers (only when the stack is empty or its top is non-modal);
(2) when a modal Screen is on top, attached, and its context (default `menu`) is active, and no
loading screen is visible (§12.5): `menuUp/Down/Left/Right` pressed or repeating (first repeat after
400 ms held, then every 120 ms of real time; TUNED `NAV_REPEAT_DELAY_S`, `NAV_REPEAT_INTERVAL_S`)
move focus as below; `menuConfirm` pressed calls `click()` on the focused item; `menuBack` pressed
calls the top view's `onBack` and, when it returns false or is absent, pops the Screen if it is
`dismissible` (default) and does nothing otherwise. Gamepad and keyboard therefore share one code
path; mouse and touch use the DOM directly.

The **focused item** is `document.activeElement.closest("[data-toy-focusable]")` when that exists
inside the top Screen, else `document.activeElement` itself, so a click on a Choice Stepper's arrow
button (which keeps focus on the stepper anyway, §12.4) still counts as the stepper.

**Moves.** A direction first goes to the focused item's group (`move`). When that returns false:
`up`/`left` go to the last item of the previous group in declaration order, `down`/`right` to the
first item of the next group; from the last group `down`/`right` wrap to the first group and from
the first group `up`/`left` wrap to the last (Screen-level wrap). With a single group, a
perpendicular direction does nothing. So in a vertical pause list ArrowRight on a button does
nothing, ArrowDown from the last button of group 1 reaches group 2, and gamepad-only Players reach
every item of every group. `navigation_test.ts` covers two vertical groups with default options
(menuDown from the last item of group 1 lands on group 2's first item; from group 2's last item on
group 1's first), a horizontal group under a vertical one, and the perpendicular no-op.

**Value controls** take horizontal steps instead of moving focus: on a focused `input[type=range]`,
`menuLeft`/`menuRight` change the value by its `step` and dispatch `input` and `change`; on a
focused Choice Stepper (§12.4) they select the previous/next choice and `menuConfirm` selects the
next one. Vertical steps on them move focus as usual. Native `<select>` elements get no special
handling (Game menus do not use them, I12); a focused `select` is text entry (§8.7), so input
ignores keys while it has focus and the Player leaves it with Tab or the mouse.

**Activation source.** `ui.lastActivation` is set before each `click()` navigation makes
(`"keyboard"` or `"gamepad"` from the control that pressed `menuConfirm`) and to `"pointer"` by a
capture-phase pointer listener on the Overlay root. A gamepad press is never a user-activation
event in browsers, so handlers that need activation (`requestPointerLock`, `requestFullscreen`,
`AudioContext.resume`, clipboard writes) fail when the south face button activates the button;
such handlers check `ui.lastActivation === "gamepad"` and defer the call to the next pointer or key
event (for pointer lock: the next canvas click). Documented in `packages/ui/README.md`;
`navigation_test.ts` asserts the reported source.

**Focus ring.** Every focus move made by navigation calls `focus({ focusVisible: true })` and adds
`.toy-focus-ring` to the new item (removed from the old one); pointer-initiated focus never gets the
class (§4.3).

**Containment and recovery** (`screen_focus.ts`):

- Tab and Shift+Tab are contained in the top modal Screen: from its last tabbable element Tab wraps
  to the first and Shift+Tab from the first to the last (keydown on the Screen root,
  `preventDefault` only at the ends). While the dev console is open its input is exempt, so Tab
  there completes command names (§15.2).
- In each flush's read pass, when `document.activeElement` is disconnected, is `body` while a modal
  Screen is on top, or is outside the top Screen (and outside the dev layer), the write pass
  re-focuses the item at the group's clamped last index, without `.toy-focus-ring` when the last
  activation was a pointer. So a focused button removed by the Screen's own code (the rebinding
  conflict row, §16.6) never leaves `menuConfirm` with nothing to click.
- The console remembers `document.activeElement` when it opens and restores it on close, like a
  Screen pop.
- `screen_stack_test.ts` covers Tab wrap both ways, removal of the focused node, and console close
  over an open Screen.

### 11.6 Accessible menus (A11Y-06)

Rules every Screen built with M05 APIs satisfies (tests in §19): the root has `role="dialog"` and
`aria-modal="true"` (modal) with an accessible name; headings are real `h1`/`h2` elements; lists are
`ul role="list"` of `li`; actions are `<button type="button">`; toggles are `button aria-pressed` or
`input type="checkbox"` inside a `label`; sliders are `input type="range"` inside a `label`; choices
among a few values are Choice Steppers (a `role="slider"` with `aria-valuetext` and
`aria-labelledby`, §12.4), never a native `select`; Glyphs have `role="img"` + `aria-label` or are
decorative with `label="none"`; no positive `tabindex`; every target ≥ 44 × 44 px; text contrast as
principles.md §11.1 (panel backgrounds behind all menu text; button labels are large bold text,
§4.3). The sandbox and demo pause menus are the reference implementations checked by axe (§19.2).
---

## 12. Dialogs, toasts, HUD widgets, the Choice Stepper and the loading screen (`@toyart/ui`)

### 12.1 Dialogs (UI-06)

```ts
export interface DialogAction {
  readonly id: string;
  readonly labelKey?: string;
  readonly label?: string;
  readonly kind?: "primary" | "secondary" | "danger";
}
export interface DialogOptions {
  readonly titleKey?: string;
  readonly title?: string;
  readonly bodyKey?: string;
  readonly body?: string;
  readonly args?: MessageArgs;
  /** 1–3 actions (TAE9405 otherwise). The first action whose kind is not "danger" is focused. */
  readonly actions: readonly DialogAction[];
  /**
   * Id returned on menuBack. Default: the first action whose kind is not "danger". TAE9405 when
   * every action is "danger" and no cancelId is given.
   */
  readonly cancelId?: string;
}
export interface UiRuntime {
  /** Pushes the built-in Screen "uiDialog" (context menu, modal, holdTicks false); resolves with the chosen action id. */
  dialog(options: DialogOptions): Promise<string>;
  /** Yes/No dialog (engine.dialog.yes / engine.dialog.no); resolves true for yes; No is focused and is the cancel. */
  confirm(options: Omit<DialogOptions, "actions" | "cancelId">): Promise<boolean>;
}
```

So Enter on a fresh `[Delete (danger), Cancel]` dialog cancels, and Back on `[Cancel, Delete]`
returns "Cancel" (`dialog_test.ts`). The dialog's Promise resolves when the Screen closes (its
`closed`), so under `step` it resolves one Frame after the choice (§3.4).

Implementation note (review fixes): when a body is given, the dialog root gets
`aria-describedby` pointing at the body paragraph (a generated id), so screen readers read the
question with the dialog's name. The action list is a wrapping row (`.toy-dialog__actions`),
matching its horizontal Focus Group.

### 12.2 Toasts (UI-12) and announcements

```ts
export interface ToastOptions {
  readonly text?: string;
  readonly key?: string;
  readonly args?: MessageArgs;
  /** Default "info"; "danger" toasts are announced assertively. */
  readonly kind?: "info" | "success" | "warning" | "danger";
  /** Minimum seconds visible (real time). Default 3 (TUNED); see the length rule below. */
  readonly durationS?: number;
}
export interface ToastHandle {
  dismiss(): void;
  readonly closed: Promise<void>;
}
export interface UiToasts {
  show(options: ToastOptions): ToastHandle;
  /** Visible plus queued toasts. */
  readonly count: number;
  clear(): void;
}
export interface UiRuntime {
  readonly toasts: UiToasts;
  /**
   * Speaks `text` through the Overlay's persistent live regions (§4.1): polite by default,
   * `assertive` uses the `role="alert"` region. Writes at most once per flush per region (the texts
   * of one flush are joined with ". "); an identical text within 1 s is coalesced. No-op headless
   * without a document. Never makes the text visible.
   */
  announce(text: string, options?: { readonly assertive?: boolean }): void;
}
```

At most 3 toasts are visible (TUNED `MAX_VISIBLE_TOASTS`); more wait in a FIFO queue. A toast stays
visible for `max(durationS, 1 s + 0.06 s × characters)` of real time (TUNED; a long German string
gets the time to be read, WCAG 2.2.1), and its timer pauses while the pointer hovers it or focus is
inside the toast layer. Timers advance by `time.realDelta` in the flush, so toasts expire during
pauses and Tick Holds (tests use `game.advance`, §3.4). A toast is a `.toy-panel` body with an
accent stripe in its kind's colour (§4.3), so its text is always `text` on `panel` (≥ 4.5:1, §6.2).
Toasts never take focus and never push a Binding Context; each one is announced once through
`ui.announce` (danger: assertive) when it becomes visible. The toast slot carries no live-region
role of its own (no nested or duplicate announcements). Speech bubbles (§7.3), the loading screen
(start and end, §12.5) and opt-in HUD counters (§12.3) use `ui.announce` too.

### 12.3 HUD widgets (UI-05)

```ts
export interface HudWidget {
  readonly element: UiElement;
  dispose(): void;
}
/** Options every HUD widget accepts. */
export interface HudWidgetOptions {
  /** Label of the widget's main Bound (logs, TAE9401, automation `boundWrites(label)`). Default "hud.<kind>#<n>". */
  readonly label?: string;
}
export function hudCounter(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Message with arguments {count} and {max} (max only when given), e.g. "hud.parts". */
    readonly key: string;
    readonly count: Selector<number>;
    readonly max?: Selector<number>;
    /** Optional icon node (a <toy-glyph> or an SVG) shown before the text. */
    readonly icon?: UiNode;
    /**
     * Screen-reader announcements of the value. "off" (default): no live region, because a value
     * changing every Tick would flood screen readers. "settled": `ui.announce` of the full text once
     * the value has not changed for 1 s of real time (TUNED).
     */
    readonly announce?: "off" | "settled";
  },
): HudWidget;
export function hudHearts(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Health in hearts; halves render as half hearts (2.5 → two full, one half). */
    readonly value: Selector<number>;
    readonly max: Selector<number>;
    /** aria-label message with {value} and {max}. Default "engine.hud.hearts". */
    readonly labelKey?: string;
  },
): HudWidget;
export function hudBar(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** 0..1 (clamped). */
    readonly value: Selector<number>;
    readonly labelKey: string;
    readonly kind?: "primary" | "success" | "warning" | "danger";
  },
): HudWidget;
export function hudTimer(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Seconds to show; written as m:ss (h:mm:ss above an hour), re-written only when the shown text changes. */
    readonly seconds: Selector<number>;
    readonly labelKey: string;
  },
): HudWidget;
export function hudObjective(
  ui: UiRuntime,
  options: HudWidgetOptions & {
    /** Message key of the current objective, or null to hide. */
    readonly key: Selector<string | null>;
    readonly args?: MessageArgSelectors;
  },
): HudWidget;
export function hudMinimap(
  ui: UiRuntime,
  options?: HudWidgetOptions & { readonly sizePx?: number },
): HudWidget;
```

Widgets create elements through `ui.document` (TAE9403 headless without a fake), bind through the
§5 writers only (the `label` option is passed to the main writer's `BindOptions`), and use the
classes of §4.3: a counter is
`<div class="toy-counter toy-panel">[icon]<span class="toy-counter__value">…</span></div>` (no
live-region role; `announce: "settled"` speaks through `ui.announce`); hearts are
`<div class="toy-hearts" role="img" aria-label="…">` with one `.toy-heart[data-fill]` per heart
(fills written only when changed); bars use `role="meter"` with `aria-valuenow` (0–100, written on
change) and an outlined fill (§4.3); `hudMinimap` is an empty, square, themed container whose
content belongs to the Game. The caller mounts `widget.element` (`ui.mount("top-left",
widget.element)`).

Implementation note (stream C): `ui.message` takes no `BindOptions`, so `hudCounter` and
`hudObjective` write through `ui.text` with a selector that re-formats the message only when the
key, an argument or `localization.version` changed (a steady value allocates nothing); the `label`
therefore reaches that text Bound, whose `boundWrites` are the Text node's `data` writes plus the
first write (which creates the Text node). `hudHearts` floors health to half hearts (2.75 shows
2.5) and clamps it to the maximum; its `label` names the fill Bound. `hudBar` adds the classes
`toy-bar--<kind>` and a `.toy-bar__fill` child and writes the custom property `--toy-bar-value`
(0..1, from the same rounded percentage as `aria-valuenow`); `hudTimer` carries `role="timer"`;
bar and timer are named by `labelKey` through `data-toy-label`. Default labels are `hud.<kind>#<n>`
with `n` counted per runtime. Engine String Table keys the widgets use: `engine.pause`,
`engine.dialog.yes`, `engine.dialog.no`, `engine.loading.title`, `engine.loading.progress`,
`engine.loading.done`, `engine.hud.hearts`, `engine.stepper.previous`, `engine.stepper.next`.

### 12.4 Choice Stepper (menu-friendly select)

Speech bubbles are in §7.3. Menus pick one of a few values with the Choice Stepper instead of a
native `<select>` (which owns the arrow keys and opens a native popup no gamepad can drive):

```ts
export interface ChoiceStepperOptions<T extends string> {
  /** String key of the visible label; it is also the slider's accessible name. */
  readonly labelKey: string;
  /**
   * 2..32 choices (TAE9405 otherwise); `key` is the String Table key of the shown text; `lang`
   * (optional) marks the text's language (endonyms in a Language stepper, §10.1).
   */
  readonly choices: readonly { readonly value: T; readonly key: string; readonly lang?: string }[];
  /** The current value, re-read every flush (a value outside `choices` shows the first choice). */
  readonly value: Selector<T>;
  /** Called with the new value on every step (the selector shows it from the next flush on). */
  readonly onChange: (value: T) => void;
  /** Wrap from the last choice to the first and back. Default true. */
  readonly wrap?: boolean;
}
/** Builds a Choice Stepper; mount `widget.element` inside a Screen's focus group container. */
export function choiceStepper<T extends string>(
  ui: UiRuntime,
  options: ChoiceStepperOptions<T>,
): HudWidget;
```

DOM (classes and attributes are API, §4.3):

```html
<div class="toy-stepper">
  <span id="toy-stepper-3-label" class="toy-text" data-toy-text="menu.language">Language</span>
  <div class="toy-stepper__control" role="slider" tabindex="-1" data-toy-focusable
    aria-labelledby="toy-stepper-3-label" aria-orientation="horizontal" aria-valuemin="0"
    aria-valuemax="1" aria-valuenow="1" aria-valuetext="Deutsch">
    <button type="button" class="toy-icon-button toy-stepper__previous" tabindex="-1"
      data-toy-label="engine.stepper.previous"><span aria-hidden="true">‹</span></button>
    <output class="toy-stepper__value" aria-hidden="true" lang="de">Deutsch</output>
    <button type="button" class="toy-icon-button toy-stepper__next" tabindex="-1"
      data-toy-label="engine.stepper.next"><span aria-hidden="true">›</span></button>
  </div>
</div>
```

- The `role="slider"` element is the focus group item (`[data-toy-focusable]`, roving
  `tabindex`). A slider is an interactive widget role, so screen readers switch to focus mode on it
  and let Left/Right reach the page, and they announce the label plus `aria-valuetext`, and every
  value change of the focused control. The `<output>` is `aria-hidden` (no live region: a locale
  switch rewriting every stepper announces nothing by itself).
- The arrow buttons are `tabindex="-1"` mouse and touch targets (≥ 44 px), never focus group items,
  and call `preventDefault` on `pointerdown`/`mousedown` so a click keeps focus on the slider.
- `menuLeft`/`menuRight` and the arrow buttons step the value; `menuConfirm` steps forward (§11.5).
  At an end without `wrap` the arrow button is `disabled` and the step is a no-op.
- The `<output>` text and `aria-valuetext` are `t(<key of the current choice>)` and `aria-valuenow`
  is the index, written by one Bound whose selector combines `value` and `localization.version`, so
  they re-render at most once per flush on a step or a locale change (I1); `lang` follows the
  choice's `lang` (absent: removed).
- Below 400 CSS px width the label stacks above the control (§4.3).
- Ids are generated per runtime (`toy-stepper-<n>-label`), never module-global (I8).

Implementation note (integration): the DOM above puts the arrow buttons inside the
`role="slider"` element, which axe reports as `nested-interactive` (serious; a negative
`tabindex` does not hide them from assistive technology), so exit criterion 7 could not pass. The
buttons are now siblings of the slider: `.toy-stepper` holds the label, `.toy-stepper__previous`,
the slider `.toy-stepper__control` (only the `<output>` inside; at least 44 × 44 px) and
`.toy-stepper__next`. Navigation finds the arrow buttons through the slider's `.toy-stepper`, and
focus groups skip them (only the slider is an item). Every other rule above is unchanged.

Implementation note (review fixes): (1) the upper limit of 32 choices is gone (it existed only
because the Bound packed `version * 64 + index` into one number); the Bound now tracks the index
and its `equals` also reports a change when the text was rendered in an older
`localization.version`, so the "at most once per flush" rule holds; TAE9405 remains for fewer than 2
choices. (2) Each arrow button has an id and `aria-labelledby="<its id> <label id>"`, so it is named
"Next option Language" rather than six identical "Next option" buttons in one menu. (3) `lang` marks
only the visible `<output>` text (fonts, hyphenation); the spoken `aria-valuetext` follows the
Overlay's language, so an endonym is not read in its own language.

### 12.5 Loading screen (UI-14)

World additive (`@toyart/world`, `LevelControl`):

```ts
export interface LevelControl {
  // ...M04 members
  /** Progress of the preload of the pending Level while phase === "loading"; null otherwise. */
  readonly progress: Readonly<LoadProgress> | null;
}
```

It is filled from the same `onProgress` stream M04 already produces, for every request after
`start()` (Level Portals included). `LevelControl.phase` and its M04 values are unchanged.
ui does not read `LevelControl`: engine glue (`ui_wiring.ts`) calls
`UiRuntimeInternal.setLoadingSource(() => level.progress)` (§20.2), and the loading screen is
"loading" exactly while that source returns non-null.

The engine's **start-up preload** (inside `start()`, before the first Frame) shows no M05 loading
screen: no Frame runs during `start()`, so no flush could show or animate it (§0.2). A Game that
wants something on screen during start-up puts a static splash in its `index.html` and removes it
after `await game.start()`.

```ts
export interface LoadingView {
  /** Called in the write pass whenever progress changed (fraction 0..1, items, bytes). */
  update(progress: Readonly<LoadProgress>): void;
  dispose(): void;
}
/** Builds a loading view into `element` (inside the modal slot). */
export type LoadingScreenFactory = (element: UiElement, ui: UiRuntime) => LoadingView;
```

Default behaviour: while the loading source is non-null for longer than 200 ms (TUNED
`LOADING_SCREEN_DELAY_S`, real time), the ui mounts a `.toy-loading` panel in the `modal` slot
**above every Screen** (it is always the slot's last child, with its own backdrop), with
`role="dialog"`, `aria-busy="true"`, `aria-labelledby` its `engine.loading.title` heading, a
`.toy-loading__bar` (`role="progressbar"`, `aria-valuemin="0"`, `aria-valuemax="100"`,
`aria-valuenow` written on change) and the percentage (`engine.loading.progress`,
`{fraction, number, percent}`). While it is visible it pushes the `blocked` Binding Context, sets
`inert` on every Screen root (so a title or pause Screen underneath can neither be clicked nor
confirmed with Enter or the south button) and `ui.navigation` ignores menu Actions; it announces
`engine.loading.title` once. Once shown it stays visible for at least 300 ms of real time (TUNED
`LOADING_SCREEN_MIN_VISIBLE_S = 0.3`, counted in the flush, no timers), so a load that ends just
after the delay does not flicker; it then fades out when the source returns null, releasing
`blocked`, removing the `inert` it set, re-focusing the top Screen's last item and announcing
`engine.loading.done`. Ticks are not held for the extra visible time (the Level is live underneath;
the panel only covers it). A Game replaces the view with `createGame({ ui: { loadingScreen: factory
} })` (the stacking, `blocked` and `inert` rules still apply to the factory's element) or disables it
with `loadingScreen: false`. `loading_screen_test.ts` drives it with `game.advance` (§3.4).

Implementation note (stream C): the panel is a `div[data-toy-loading]` host (its `.toy-backdrop`
plus a `section role="dialog" aria-busy="true"` that the default view or the factory fills) and is
removed in the flush that hides it, without a fade-out (a removed element cannot animate; a
leaving state like a Screen's can be added later without an API change). The default view adds `.toy-loading__fill` (length
`--toy-bar-value`) and `.toy-loading__percent`. `LevelControl.progress` is implemented in
`world/src/level/level_control_state.ts` (the M04 split of `level_control.ts`, which no stream
owns), from a wrapper around the request's `onProgress`; it reports zeros while loading before the
first report.

---

## 13. Local settings (`@toyart/engine`, CORE-18)

### 13.1 The `settings` document (v1)

```ts
export interface SettingsDocument {
  readonly type: "settings";
  readonly formatVersion: 1;
  /**
   * Requested locale. **Absent** = follow the browser / project default (core field schemas have no
   * null: `field.optional(field.string(...))`, and the defaults omit the key).
   */
  readonly locale?: string;
  /** "style" (follow the evaluated Style Vector) or a Style Preset name. */
  readonly theme: string;
  /**
   * The Player's Quality Preset choice, or "auto" (REN-23 autoQuality). **Absent** = the Player has
   * not chosen: the Game's `createGame({ quality })` (or the engine default) applies.
   */
  readonly quality?: "auto" | "low" | "medium" | "high";
  readonly input: {
    /** Binding overrides as canonical Binding strings (input.bindings.overrides()). */
    readonly bindings: Readonly<Record<string, readonly string[]>>;
    /** Last applied Binding Preset. */
    readonly preset: string;
    readonly gamepadGlyphs: "position" | "numbered";
    /** Haptics intensity 0..1. */
    readonly hapticsIntensity: number;
  };
  readonly accessibility: {
    /** "system" follows prefers-reduced-motion. */
    readonly reduceMotion: "system" | "on" | "off";
    /** Readable font plus wider letter spacing and +2 px minimum text (§6.1). */
    readonly readableFont: boolean;
    /** Camera shake scale 0..1 (renderer.shakeScale). */
    readonly cameraShake: number;
  };
  /** Game-owned values (strings; parse your own). Keys: ^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)*$ */
  readonly game: Readonly<Record<string, string>>;
}
/**
 * type "settings", formatVersion 1, no assetType (never an Asset), fileSuffix ".settings.json"
 * (nominal: `DocumentFormat.fileSuffix` is required; the format is not registered in
 * `assets.formats`, so the content plugin and the importer never look for that suffix). Its JSON
 * Schema shows `locale` and `quality` as optional properties.
 */
export const settingsFormat: DocumentFormat<SettingsDocument>;
```

Defaults: `{ theme: "style", input: { bindings: {}, preset: "default", gamepadGlyphs: "position",
hapticsIntensity: 1 }, accessibility: { reduceMotion: "system", readableFont: false,
cameraShake: 1 }, game: {} }` (no `locale`, no `quality`). A stored example:

```json
{
  "type": "settings",
  "formatVersion": 1,
  "accessibility": { "cameraShake": 0.5, "readableFont": false, "reduceMotion": "system" },
  "game": { "demo.tutorialSeen": "true" },
  "input": {
    "bindings": { "jump": ["KeyK", "Gamepad.South", "Touch.ButtonA"] },
    "gamepadGlyphs": "numbered",
    "hapticsIntensity": 0.8,
    "preset": "default"
  },
  "locale": "de",
  "theme": "style"
}
```

Audio volumes join in M14 as `formatVersion: 2` with a migration that adds `audio` defaults (and a
fixture), per ADR 0042.

### 13.2 Store and storage

```ts
/**
 * Where settings text lives. No method may throw: `get` returns null on failure; `set` and
 * `remove` catch every error (QuotaExceededError, SecurityError), log TAE9015 once and switch the
 * storage to memory (`persistent` becomes false).
 */
export interface SettingsStorage {
  get(key: string): string | null;
  set(key: string, text: string): void;
  remove(key: string): void;
  /** False for memory storage and when localStorage is unavailable. */
  readonly persistent: boolean;
  /** Calls `listener` when another tab changed `key` (localStorage `storage` event); memory storage never calls it. */
  watch?(key: string, listener: (text: string | null) => void): () => void;
}
/** localStorage-backed storage; falls back to memory (TAE9015 once) when access throws. */
export function localSettingsStorage(storage?: Storage | null): SettingsStorage;
export function memorySettingsStorage(initial?: Readonly<Record<string, string>>): SettingsStorage;

/** A deep partial of SettingsDocument without type/formatVersion: objects merge key by key; arrays, records (`bindings`, `game`) and scalars replace. */
export type DeepPartial<T> = T extends readonly unknown[] ? T
  : T extends object ? { readonly [K in keyof T]?: DeepPartial<T[K]> }
  : T;
export type SettingsPatch =
  & {
    readonly [
      K in Exclude<keyof SettingsDocument, "type" | "formatVersion" | "locale" | "quality">
    ]?: DeepPartial<SettingsDocument[K]>;
  }
  & {
    /** A locale, or null to remove it (follow the browser again). */
    readonly locale?: string | null;
    /** A Quality Preset or "auto", or null to remove the Player's choice (follow the Game again). */
    readonly quality?: "auto" | "low" | "medium" | "high" | null;
  };

export interface SettingsStore {
  /** Current settings (frozen). */
  readonly value: Readonly<SettingsDocument>;
  readonly version: number;
  /** True when the storage persists across reloads and this session may write it (false after a newer stored version, below). */
  readonly persistent: boolean;
  /** The storage key ("toyart.<project name or 'game'>.settings"). */
  readonly key: string;
  /**
   * Merges, validates (TAE9013 with every problem), applies to the Game and schedules a save (end of
   * Frame). A patch touching `input` inside a Tick phase throws TAE3017 before anything changes.
   */
  update(patch: SettingsPatch): void;
  /** Back to defaults: one section or all. */
  reset(section?: "input" | "accessibility" | "all"): void;
  /** Sets (string) or deletes (null) one Game value. */
  setGame(key: string, value: string | null): void;
  onChange(listener: (value: Readonly<SettingsDocument>) => void): () => void;
}
```

**Load** (synchronous, inside `createGame`, before the first Frame), never throwing (I11):

1. `storage.get(key)`; null → defaults, no warning.
2. `JSON.parse`; a parse error or a non-object → defaults, the text saved under `key + ".broken"`,
   TAE9014 (reason "parse").
3. A `formatVersion` newer than 1 (an older deploy or a cached build opened after a newer one) →
   defaults for this session, TAE9014 (reason "newer"), and the store becomes **non-persistent**:
   nothing is written to `key` this session, so the newer build later finds its own settings intact.
4. Migrate (M04 §3.4), then validate **per unit** against the matching part of the field schema.
   The units are `locale`, `theme`, `quality`, `input.bindings`, the rest of `input`,
   `accessibility` and `game`. An invalid unit is replaced by its default and named in one TAE9014
   (reason "invalid", with the Problems list); valid units survive, so `hapticsIntensity: 1.2` resets
   the `input` scalars but keeps every Binding override. The original text goes to
   `key + ".broken"` (one slot holding the latest rejected text). The assembled document then passes
   `loadDocument(settingsFormat, …)` (normalize, limits, freeze).
5. Watch: when `storage.watch` exists, a change of `key` from another tab re-runs steps 2–4 on the
   new text and re-applies it; this tab's next save writes its full document again (last writer
   wins, documented in `packages/engine/README.md`).

**Apply** (`apply_settings.ts`, at load and after every `update`), each field in its own
`try`/`catch`, so one bad field never stops the others: a failing field falls back to its default
and logs **TAE9020** `staleSettingsValue` (warn, naming the field and the reason).

- `locale` present → `localization.setLocale(locale)`; absent → the initial request order (§10.3).
- `theme` → `ui.theme.setSource(theme)` when `ui.theme.isKnownSource(theme)`; an unknown Style
  Preset (renamed or removed in a later Game version) → `"style"` with TAE9020 and the store value
  corrected on the next save.
- `quality` → precedence **URL `?quality=` > stored Player choice > `createGame({ quality })` >
  engine default** (browser; ignored headless). Absent → nothing is applied, so a Game's explicit
  `createGame({ quality: "high" })` stays high with `autoQuality` off (the split view's
  `PANE_QUALITY` keeps working). Present → `renderer.setQuality` or `autoQuality` for `"auto"`. The
  URL value is never written back.
- `input.bindings` → `input.bindings.load` (per-target problems are skipped there, §8.4).
- `input.preset` → recorded only (the overrides already contain the preset's effect); an unknown
  name is recorded as `"default"` with TAE9020.

Implementation note (review fixes): `input.bindings` and `input.preset` are applied together as one
field: `input.bindings.load(overrides, { preset })`, so `input.bindings.preset` reads the stored name
after a reload (a preset Choice Stepper shows the right choice, and the next write-back stores it
again instead of `"default"`). `load()` without `options.preset`, as after a settings reset, sets
`preset` to `"default"`. An unknown stored name still logs TAE9020 (field `input.preset`) and is
recorded as `"default"`; the overrides still apply.

- `gamepadGlyphs` → `ui.glyphs.gamepadStyle`; `hapticsIntensity` → `haptics.intensity`.
- `reduceMotion` → push/release the M03 `reduceMotion` Style Layer (`"system"` =
  `prefers-reduced-motion`, as M03's `applyReducedMotion`) **and**
  `UiRuntimeInternal.setReduceMotion(on)` (§20.2), which drives `ui.reduceMotion` and the Overlay's
  `data-toy-reduce-motion` (§4.1); the media query's `change` event re-applies `"system"`.
- `readableFont` → `ui.theme.readableFont`; `cameraShake` → `renderer.shakeScale`.

`settings_store_test.ts` and `apply_settings_test.ts` cover every I11 case: empty, corrupt, newer
(no write to the key afterwards), unknown Action names, a wrong-dimension Binding, an unknown
Style Preset in `theme`, an unknown `input.preset`, `hapticsIntensity: 1.2` (Bindings survive),
throwing `get`/`set` storage, a `storage` event from another tab, and an untouched document with
`createGame({ quality: "high" })` (quality stays high, `autoQuality` off).

**Write-back**: changes made through `input.bindings` (any method) and `localization.setLocale`
update the store automatically (`input.bindings.onChange` → `update({ input: { bindings:
overrides(), preset } })`; `setLocale(x)` → `update({ locale: x })`, `setLocale(null)` →
`update({ locale: null })`), so a rebinding screen needs no settings code and "rebinding `jump`
persists across a reload" holds for every Game. Other runtime changes (e.g. `renderer.setQuality`
from Game code) are not written back; settings UIs call `settings.update`. The canonical text
(`formatDocument`) is written at most once per Frame (System `engine.settingsSave`, postRender, after
`ui.flush`) and on `pagehide`, only while `persistent` is true. Storage: browser Games use
`localSettingsStorage()`; headless Games and `createGame({ settings: { storage: "memory" } })` use
memory storage (the split view's panes 1–2 do, so three Games never fight over one key).

Implementation note (stream E): `SettingsStoreInternal.attach` takes a `SettingsTarget`
(`{ ui, input, haptics, style, renderer?, qualityFromUrl?, reducedMotionQuery? }`; `qualityFromUrl`
is true when the page URL carried `?quality=`, `reducedMotionQuery` defaults to `matchMedia`) and
applies every field at once; attaching the same `ui`/`input` again is a no-op. The store gains
`dispose()` (write-back listeners, the reduced-motion layer, the storage watch, `pagehide`), and it
installs the `pagehide` save itself when the storage is persistent. `flushToStorage` writes memory
storage too (it is a no-op only after a newer stored version), so two Games sharing one memory storage
behave like a reload (`settings_bindings_test.ts`). The URL quality wins at load only; a later
`update({ quality })` applies, and `quality: null` restores the renderer's quality and `autoQuality`
from before the stored choice was applied. The `reduceMotion` Style Layer is pushed only when no layer
of that id is active, so createGame's M03 `applyReducedMotion` call must go (settings drive it now).
Locale write-back also polls `localization.followsBrowser`/`requested` once per Frame, because
`setLocale` announces only resolved-locale changes. Stale Binding overrides that `load()` skipped
are dropped from the stored document with the next save. `input.preset` names are checked against
`"default"`, `BINDING_PRESETS` and the Game's presets from the input runtime's resolved options.

---

## 14. The Preact binding (`@toyart/ui/preact` = `@toyart/engine/preact`, UI-03)

```ts
// packages/ui/preact/mod.ts; packages/engine/preact.ts is `export * from "@toyart/ui/preact";`
import type { ComponentChildren, VNode } from "preact";
import type { ReadonlySignal } from "@preact/signals";

/** Provides the UiRuntime to useUi(). */
export function UiProvider(
  props: { readonly ui: UiRuntime; readonly children?: ComponentChildren },
): VNode;
/** The UiRuntime from the nearest UiProvider (throws TAE9409 without one). */
export function useUi(): UiRuntime;
/**
 * Binds a selector for the component's lifetime and returns its current value; the component
 * re-renders only in flushes where the value changed. `deps` re-create the Bound when they change.
 */
export function useBound<T>(
  selector: Selector<T>,
  options?: BindOptions<T>,
  deps?: readonly unknown[],
): T;
/** A read-only signal mirroring a Bound Value; its value is set in the flush's write pass. Disposing the Bound freezes it. */
export function boundSignal<T>(bound: Bound<T>): ReadonlySignal<T>;
/**
 * Renders `vnode` wrapped in UiProvider. With an Overlay Slot name: into a fresh `div` mounted in
 * that slot (`ui.mount`, queued before attach). With an element: directly into it (a Screen's
 * `host.element`, editor chrome outside the Game container); the element's existing children are
 * replaced. Returns an idempotent unmount that unrenders (and removes the fresh `div`).
 */
export function mountPreact(
  ui: UiRuntime,
  target: OverlaySlotName | UiElement,
  vnode: VNode,
): () => void;

// JSX type of the Glyph element, so `<toy-glyph action="jump" label="none" />` type-checks in .tsx
// (Preact 11's IntrinsicElements has no index signature).
declare module "preact" {
  namespace JSX {
    interface IntrinsicElements {
      "toy-glyph": HTMLAttributes<HTMLElement> & {
        action?: string;
        control?: string;
        device?: "keyboardMouse" | "gamepad" | "touch";
        label?: "full" | "control" | "none";
      };
    }
  }
}
```

Rules: the adapter adds no state of its own beyond one signal per Bound; `useBound` uses
`ui.bind` + `bound.watch` and a `useState` tick (no `useSyncExternalStore` polyfill). A signal used
directly as a JSX text child updates its text node without a component render (Preact signals'
fast path), still once per flush. The adapter is ≈ 60 lines; its test
(`preact/preact_adapter_test.ts`, Deno, no DOM) checks that `boundSignal` changes exactly once per
flush with per-Tick changes and stops after `dispose`, and that `mountPreact` with an element
target unrenders on unmount (a fake render root). The JSX augmentation is checked by a `.tsx`
fixture under `deno check` (`preact/toy_glyph_jsx_check.tsx`). Rendering is covered by the
sandbox's Preact Controls Screen in `ui.e2e.ts` (which also guards against a second Preact copy,
§0.1). A Preact Screen is the §18.5 pattern: `mount(host) { return { dispose:
mountPreact(host.ui, host.element, <Controls />) }; }`, so its content sits inside the
`role="dialog"` root, is covered by `inert`, focus restore and Tab containment, and is reachable by
`host.focusGroup`.

Game code imports `@toyart/engine/preact` (statically or with `import()`); a Game that never imports
it ships zero Preact bytes. App-local `.tsx` needs, in the app's `vite.config.ts` (the sandbox gets
it in M05): `oxc: { jsx: { importSource: "preact" } }` (build and dev transform) **and** the same
import source for Vite's dependency optimizer, `optimizeDeps: { rolldownOptions: { transform: {
jsx: { importSource: "preact" } } } }`; the oxc option alone leaves the dependency scan failing on
`react/jsx-runtime`, which silently disables pre-bundling for the whole dev server (§0.1). Stream G
confirms the optimizer key against Vite 8.3.8 with `apps/sandbox/e2e/dev_server.e2e.ts`
(starts `vite` in dev mode, requests the page and the lazy `.tsx`, fails on the log line "Failed to
run dependency scan"); if the key does not take, the fallback is `optimizeDeps.entries` excluding
`src/**/*.tsx`. The same lines go into `packages/ui/README.md` for Games outside the repo.

Implementation note (stream F): `useBound` subscribes in `useLayoutEffect` (synchronous in
Preact's commit) and re-renders once when a flush changed the value between render and
subscription; it disposes its Bound in the same effect's cleanup. `mountPreact` with an element
target clears it with `replaceChildren()` first, because Preact would otherwise try to reuse the
foreign children. `preact_adapter_test.ts` renders components that return `null` into a minimal fake
render root (no DOM operations), so it needs no DOM shim.

Implementation note (stream G): the optimizer key `optimizeDeps.rolldownOptions.transform.jsx`
takes in Vite 8.3.8 (no "Failed to run dependency scan"). The scan does not follow dynamic imports
into workspace modules, though, so on a cold cache the first lazy load of the Controls Screen (or a
dev panel) optimized `preact`, `preact/hooks` and `@preact/signals` late and reloaded the page; the
sandbox therefore also lists those three in `optimizeDeps.include`. `dev_server.e2e.ts` opens the
Controls Screen without a reload and checks the log.

---

## 15. Dev console and dev tools panel (`@toyart/engine`, DEV-13, DEV-20)

### 15.1 Console Commands

```ts
export interface ConsoleArg {
  readonly name: string;
  readonly kind: "string" | "number" | "boolean" | "assetId" | "entity";
  readonly doc: string;
  /** Optional arguments come last. */
  readonly optional?: boolean;
}
export interface ConsoleContext {
  readonly game: GameBase;
  readonly world: World;
  /** Prints a line to the console output (and the log at info). */
  print(line: string): void;
}
export interface ConsoleCommand {
  /** camelCase with at most one dotted prefix ("spawn", "net.json"). */
  readonly name: string;
  readonly doc: string;
  readonly args?: readonly ConsoleArg[];
  run(
    args: Readonly<Record<string, string | number | boolean>>,
    context: ConsoleContext,
  ): string | void | Promise<string | void>;
}
export interface ConsoleResult {
  readonly ok: boolean;
  readonly output: string;
  /** Present when ok is false. */
  readonly error?: { readonly code: string; readonly message: string };
}
export interface ConsoleCommands {
  /** TAE9019 on a duplicate name. Returns an unregister function. */
  register(command: ConsoleCommand): () => void;
  /** Parses and runs one line ("spawn prefab.gear 0 1 0"); never throws: errors become ok: false. */
  run(line: string): Promise<ConsoleResult>;
  list(): readonly { readonly name: string; readonly doc: string; readonly usage: string }[];
}
export interface GameBase {
  readonly commands: ConsoleCommands;
}
```

Parsing: whitespace-separated tokens, `"…"` quotes with `\"` escapes; `number` accepts finite
decimal numbers, `boolean` accepts `on|off|true|false|1|0`, `assetId` must pass `isAssetId`,
`entity` accepts an EntityId or a Stable ID. Unknown command: TAE9016 with did-you-mean; bad
arguments: TAE9017 with the usage line; a command that throws: TAE9018 with the error's message
(`ok: false`, the Game keeps running). Commands run outside phases (from the console UI, automation
or a test); commands that change the World queue their change to the next Tick boundary when they
spawn (`spawnPrefab` already queues inside phases; outside it is immediate, as M04).

Built-ins (registered in dev and automation builds and in headless Games run by Deno; never in a
plain production build, headless or not, because registration sits behind the literal gate of
§15.2): `help [command]`, `spawn <prefab:assetId> [x y z]` (default: 2 m in front of the Player
Character; `run` first awaits `game.assets.preload([prefab])`, so a Prefab the current Level did
not preload still spawns; an unknown id fails with the world's TAE7401 as an `ok: false` result), `teleport <x> <y> <z>` (the Player Character, through physics `teleport`),
`setStyle <preset> [seconds]`, `quality <auto|low|medium|high>`, `timeScale <0..4>`,
`pause`, `resume`, `step [ticks]`, `level <assetId|name>`, `physicsDebug <on|off>`,
`wireframe <on|off>`, `locale <code>`, `bind <target> <binding>` (rebind with `onConflict:
"refuse"`, printing conflicts), `resetBindings [target]`, `toast <text>`. The name `net.json` is
reserved for M09's net Plugin (registering it before is allowed only from the net Plugin; nothing
in M05 registers it).

Implementation note (stream E): `registerBuiltinCommands(commands: ConsoleCommands): () => void`
(returns an unregister-all function). A ToyArtError thrown by a command keeps its own code (so
`spawn` of an unknown Prefab reports TAE7401); any other throw is TAE9018. `quality` switches the
renderer directly (it does not write settings) and prints "No renderer in a headless Game." headless,
as does `wireframe`; `level` goes through `game.automation.loadLevel`, which also knows code Level
names; `physicsDebug` writes `physics.debugView`.

### 15.2 Console UI and dev tools panel

Both are Preact components under `packages/engine/src/dev/panels/`, loaded by one
`import("./panels/mount_dev_panels.tsx")` the first time a dev key is pressed. **The gate.** That
import, the dev-key listener that leads to it, and the call of `registerBuiltinCommands` are each
guarded by this exact expression, written inline in the guarding statement (or as a `const` built
from it in the **same** module):

```ts
// @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
if (import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true") {
  const { mountDevPanels } = await import("./panels/mount_dev_panels.tsx");
  // ...
}
```

Vite 8 folds it to `false` in a plain production build, so neither the panel chunk (with Preact
and the `data-toyart-dev-console` / `data-toyart-dev-tools` markers) nor the built-in command code
is emitted; with `VITE_TOYART_AUTOMATION=true` (the e2e build) both are; under Deno
(`import.meta.env` undefined) it is `true`, so headless tests get the built-ins (VERIFIED, §0.1).
`devToolsAllowed()` or a gate const imported from another module is **not** folded and is
forbidden at these sites (scan rule, §2). `builtin_commands.ts` has no top-level side effects, so a
folded call drops the whole module from the eager chunk (it would otherwise count against the
25 kB cap). Resolved `debug` (URL, option) still decides at runtime whether the dev keys are
installed inside the gated code. The panels mount into the `dev` layer.

- **Console** (Backquote): a `.toy-panel` with an output log (`role="log"`, last 200 lines) and a
  text input (`aria-label` `engine.console.input`). Opening pushes the `blocked` Binding Context
  (the Game stops reacting; the input is in the dev layer, so typed keys never drive Actions, §8.7);
  Enter runs the line, ArrowUp/ArrowDown walk history (in-memory, 50 entries), Tab completes command
  names, Escape or Backquote closes; focus returns to the element focused before it opened (§11.5).
  Opening it never opens the pause Screen (an engine-caused pointer-lock exit, §11.2). Output marker attribute `data-toyart-dev-console` (`check:bundle`
  forbidden string).
- **Dev tools panel** (F2): a docked `.toy-panel` (top-right, below the safe area) that does not push
  a context (controls are clicked with the mouse; it never blocks gameplay). Rows: pause / resume /
  step 1, time scale slider 0–4 (`time.setScale`); Quality Preset select; Style Preset select with
  a "transition 2 s" checkbox (`style.set` / `style.transition`); toggles physics debug
  (`game.debug.physics`), wireframe (`game.debug.wireframe`), F3 overlay (`game.debug.overlay`);
  locale select; UI Theme select (`style` + every registered preset); gamepad Glyph style; and a
  disabled row "Net JSON mode (needs networking, M09)". Marker `data-toyart-dev-tools`. The panel
  is mouse-driven and pushes no context, so it may use native `select` elements (I12 covers Game
  menus only).
- Both panels label every row, button and input through `engine.dev.*` String Table keys (I15).

Implementation note (stream F): the panels' `.tsx` files start with the pragma
`/** @jsxImportSource preact */`: Vite's oxc transform does not read Deno's `jsxImportSource` for
workspace files, and without the pragma an automation build of an app without the §14 oxc option
(the demo) fails on `react/jsx-runtime`. The engine-facing types (`DevPanelsHost`, `DevPanels`,
`DevPanelsModule`) live in `src/dev/dev_panels_host.ts`, outside `dev/panels/` and free of Preact, so
the static graph can name them; `glue/ui_wiring.ts` holds both gated sites (`installDevKeys`, which
also reserves Backquote and F2 as `devConsole`/`devTools`, and the panel import), and the browser
handle calls it only when resolved `debug` is true. Every dev tools control carries
`data-toyart-dev-tool="<name>"` (`pause`, `resume`, `step`, `timeScale`, `quality`, `style`,
`transition`, `physicsDebug`, `wireframe`, `overlay`, `locale`, `theme`, `gamepadGlyphs`, `netJson`)
for e2e tests; the console's input is `[data-toyart-dev-console] input`. The F3 panel
(`dev/debug_overlay.ts`, M01 DEV-08) keeps its technical English row names (no String Table keys
exist for them) and is exempt from the I15 scan; it is now a `position: relative` item of the
`dev` layer's stack instead of being pinned at the top left. `game.debug.wireframe` reads and
writes `renderer.wireframe` / `setWireframe`.

Render additive (stream A): `Renderer.wireframe: boolean` and `setWireframe(on: boolean): void`
set `wireframe` on every toy material and hull (both backends) without a Quality switch; exposed as
`BrowserGame.debug.wireframe` (get/set) and in the automation `RenderInfo` as `wireframe: boolean`
(additive, stream F). Headless: no-op.

---
## 16. Engine wiring, options, schedule, automation, exports; sandbox and demo content

### 16.1 Plugins and options

Plugin order (`resolve_options.ts collectPlugins`): style, procgen, input, assets, animation,
physics, render, world, **ui**, engine, project Plugins, then `options.plugins`.

```ts
/** UI options (createGame and ProjectDefinition; createGame wins per field). */
export interface UiOptions {
  /** Default locale and last fallback for Game strings. Default "en". */
  readonly defaultLocale?: string;
  /** Requested locale when settings hold none (browser: before navigator.languages). */
  readonly locale?: string;
  /** String Table Asset IDs, loaded by the ui Plugin's load (awaited by start()). */
  readonly strings?: readonly string[];
  /** Glyph Set Asset ID; null/absent = engine defaults. */
  readonly glyphs?: string | null;
  /** Replace (factory) or disable (false) the default loading screen. */
  readonly loadingScreen?: LoadingScreenFactory | false;
  /** Headless tests only: a fake document for widgets and Screens (browser Games use the container's). */
  readonly document?: UiDocument;
}
export interface SettingsOptions {
  /** Default: "local" in browser Games, "memory" headless. */
  readonly storage?: "local" | "memory" | SettingsStorage;
  /** Storage key. Default "toyart.<project.name or 'game'>.settings". */
  readonly key?: string;
}
export interface GameOptionsBase {
  // ...M01–M04 fields
  readonly ui?: UiOptions;
  readonly settings?: SettingsOptions;
}
export interface ProjectDefinition {
  // ...M04 fields
  readonly ui?: UiOptions;
}

export interface GameBase {
  // ...
  /** Resource "ui". */
  readonly ui: UiRuntime;
  /** Resource "settings". */
  readonly settings: SettingsStore;
  /** Resource "consoleCommands". */
  readonly commands: ConsoleCommands;
}
export interface BrowserGame extends GameBase {
  // ...
  readonly debug: {
    overlay: boolean;
    physics: boolean;
    /** Since M05 (DEV-20): wireframe on every toy material. */
    wireframe: boolean;
    readonly draw: DebugDraw;
  };
}
```

`createUiPlugin(options: UiPluginOptions)` (exported from `@toyart/ui` for tests and the editor;
`UiPluginOptions = UiOptions`; the default device comes from `input.defaultDevice`, §8.7) registers the Resource `ui`,
the formats `stringTable` and `glyphSet` (`assets.formats.register` in setup), the engine String
Tables, and the Systems of §16.2. Its `load` loads `strings` and `glyphs` (headless too, with the
project's asset source).

Browser `createGame`: resolves the container, sets `ui.document`, creates the settings store
(synchronous load, §13.2) and applies it. Screens pushed and nodes mounted from here until
`start()` attaches the Overlay are queued (§4.2, §11.2). `start()` keeps the M01 §8.3 order (the
renderer and every Plugin's `load`, the ui Plugin's String Tables included, then the Overlay root,
the first Level, then the Frame loop); no Frame runs before the first Level has loaded, so nothing
UI-related is visible during `start()` (§12.5). Additions, in order, right after the Overlay root
exists (M01 §8.3 step 5): `ui` attaches the Overlay (reduce-motion attribute first, then layers,
`BASE_CSS`, `defineToyGlyphElement` on the container window's `customElements`, queued Screens, then
queued mounts); `attachDevices` receives the `touch` layer as `overlay` and a `KeyboardScope` over
the `modal` and `dev` layers (§8.7); the F3 panel mounts into `dev`; the Level fade into `fade`;
after renderer start the `UiProjector` is set; inside the literal dev gate (§15.2) `ui_wiring.ts`
installs the dev keys (Backquote, F2) when resolved `debug` is true, reserving them in
`input.bindings`; outside it, the `pointerlockchange`, `fullscreenchange` and window `blur` sources
`openOn` needs. Teardown reverses all of it (listeners, Bound Values, Screens, contexts, holds; the
Overlay root is removed as in M01).

Headless `createGame` with `ui: { document }` (tests): the ui Plugin builds the full Overlay on a
fake root from that document in `setup`, so `attached` is true from the start and Screens, focus
groups, `inert`, Tab containment and localization behave as in the browser (`pause_screen_test.ts`,
`demo_smoke_test.ts`). Without `document`, Screens stay queued (contexts and holds apply) and
mounts are no-ops.

Implementation note (stream F): browser Games need `ui.document` from `createGame` on but must
not get the headless fake-root attach, so `createUiPlugin` takes an engine-only second parameter
`browser?: { document }` (`collectPlugins` passes it for browser Games; `options.document` is then
ignored). The document is the container element's `ownerDocument`, or the page's `document` for a
selector, so a missing container still throws TAE9001 in `start()` as in M01. The settings store
is attached in `createGame` for both kinds of Game (headless without a renderer), with
`qualityFromUrl` from `?quality=`; `stop()` writes a pending change (`flushToStorage`) and disposes
the store before the Simulation. The loading source is set right after the initial Level loaded
(both kinds), so the start-up load never shows the loading screen. The Level fade drives the `fade`
layer element itself (background `var(--toy-fade, #1b1a2a)`, opacity, visibility) instead of
appending a child, so exactly one element carries `data-toyart-slot="engine-fade"`.

### 16.2 Schedule (M05 additions marked +)

Headless (what `hello_level_test.ts` asserts; the M04 headless table plus the `+` rows):

```text
input       1   input.poll                input
input       2 + ui.navigation             ui         after input.poll
preTick     1   input.latch               input
...         (M01–M04 headless rows unchanged)
preRender   1   style.debugDraw           style
postRender  1   input.haptics             input
postRender  2 + ui.flush                  ui         after input.haptics
postRender  3 + engine.settingsSave       engine     after ui.flush
```

Browser (adds the browser-only rows; `engine.overlay` gains `before: ["ui.flush"]`, so the edge
lives on the System that exists only in browser Games and headless resolution never references a
missing name, TAE1102):

```text
render      1   render.draw               render
postRender  1   input.haptics             input
postRender  2   engine.overlay            engine     before ui.flush
postRender  3 + ui.flush                  ui         after input.haptics
postRender  4 + engine.settingsSave       engine     after ui.flush
```

`ui.flush` and `ui.navigation` carry the label `ui`. `apps/sandbox/src/hello_level_test.ts`
asserts the headless table (stream 0 writes it on day 1); `engine/src/create_game_test.ts` asserts
that headless systems still do not include `engine.overlay`, and that a schedule built with
`createEnginePlugin` given an overlay System (as `createBrowserGame` does) resolves and orders
`engine.overlay` before `ui.flush`. No new Tick-phase System; ui and settings Systems read real time only in frame phases (lint
`no_nondeterminism_in_tick` unchanged).

### 16.3 Glue

- `engine/src/glue/ui_projector.ts`: `createUiProjector(renderer): UiProjector` (calls
  `renderer.projectEntity`).
- `engine/src/glue/ui_wiring.ts`: Overlay attach, `setLoadingSource(() => level.progress)` (Level
  loads after `start()` only, §12.5), the `(prefers-reduced-motion: reduce)` listener feeding
  `setReduceMotion` with the setting, the `KeyboardScope` for `attachDevices`, dev keys inside the
  literal gate, reserved controls, pointer-lock, fullscreen and blur sources for `openOn` (each
  marked engine-caused when the engine itself exits the lock, §11.2). (`input.defaultDevice` is set
  by `attachDevices` itself; there is no ui-side device seam.)
- `engine/src/settings/apply_settings.ts`: §13.2 apply and write-back.
- The M03 `applyReducedMotion` stays and is driven by `settings.accessibility.reduceMotion`.

Implementation note (review fixes): `applyReducedMotion` (and its `prefersReducedMotion` helper) is
removed: since the §13.2 note createGame no longer called it, and `settings/apply_settings.ts` pushes
and releases the `reduceMotion` layer itself. `glue/reduce_motion.ts` keeps only the
`REDUCE_MOTION_LAYER` id.

Implementation note (stream F): the `(prefers-reduced-motion: reduce)` listener lives in the
settings applier (stream E), which also calls `setReduceMotion`, so `ui_wiring.ts` adds none.
`attachUiWiring` takes the Overlay root, the container, the page `window`/`document` (structural
types, tested on fakes) and an optional `ui` runtime; a pointer-lock exit counts as the Player's
unless `wiring.exitPointerLock()` (the dev console) caused it, and only when the lock element was
inside this Game's container; a fullscreen exit counts when the fullscreen element was the
container, inside it or an ancestor of it.

### 16.4 Automation (`ToyArtAutomation` stays `version: 1`, additive)

```ts
export interface UiAutomation {
  /** UI state snapshot (JSON-safe). */
  ui(): {
    screens: string[];
    contexts: string[];
    /** The focused element inside the Overlay: its Screen, id, data-toy-text key (a Choice Stepper reports its label's key), role and text. */
    focused: { screen: string | null; id: string | null; key: string | null; role: string | null; text: string } | null;
    locale: string;
    locales: string[];
    device: string;
    theme: string;
    glyphSet: string | null;
    flushes: number;
    toasts: number;
  };
  setLocale(locale: string): void;
  /** What a <toy-glyph> for this target shows now. */
  glyph(target: string): { device: string; control: string | null; label: string };
  /** Current Bindings of every target as canonical strings. */
  bindings(): Record<string, string[]>;
  rebind(target: string, binding: string, options?: { part?: string; onConflict?: "refuse" | "swap" | "unbind" }): {
    applied: boolean;
    conflicts: { kind: string; control: string; target: string | null; context: string; reservedBy: string | null }[];
  };
  resetBindings(target?: string): void;
  applyBindingPreset(name: string): void;
  settings(): Record<string, unknown>;
  updateSettings(patch: Record<string, unknown>): void;
  /** Watcher calls of the Bound with this label (mutation-count tests); 0 when unknown. */
  boundWrites(label: string): number;
  /** Pops the top Screen. */
  popScreen(): void;
  runCommand(line: string): Promise<{ ok: boolean; output: string; error?: { code: string; message: string } }>;
}
export interface ToyArtAutomation extends StyleAutomation, WorldAutomation, UiAutomation {
  /* M01–M04 members unchanged */
}
```

### 16.5 `packages/engine/mod.ts` additions

```ts
// ui
export type {
  Anchor, AnchorOptions, Bound, BindOptions, ChoiceStepperOptions, DialogAction, DialogOptions, Equality,
  FocusGroup, FocusGroupOptions, GamepadGlyphStyle, GlyphDescription, GlyphSetDocument, HudWidget,
  HudWidgetOptions,
  LoadingScreenFactory, LoadingView, Localization, MessageArgs, MessageArgSelectors, OpenOnOptions,
  OverlayLayerName, OverlayPoint, OverlaySlotName, QuerySelector, ScreenDefinition, ScreenHandle,
  ScreenHost, ScreenStack, ScreenView, Selector, SpeechHandle, SpeechOptions, StringTableDocument,
  StringTableReport, TextTarget, ToastHandle, ToastOptions, UiCell, UiDocument, UiElement, UiGlyphs,
  UiNode, UiOptions, UiProjector, UiRuntime, UiSchedule, UiText, UiTheme, UiToasts, CompiledMessage,
} from "@toyart/ui";
export {
  choiceStepper, compareStringTables, compileMessage, defineScreen, glyphSetFormat, hudBar, hudCounter, hudHearts,
  hudMinimap, hudObjective, hudTimer, OVERLAY_SLOTS, resolveLocale, shallowEqual, stringTableFormat,
  themeVariables, UI_THEME_VARIABLES, uiInfo,
} from "@toyart/ui";
// input
export type {
  BindingConflict, BindingContextDefinition, BindingContexts, BindingDeviceKind, BindingPreset,
  BindingsControl, BindingTarget, CaptureOptions, RebindOptions, RebindResult,
} from "@toyart/input";
export {
  BINDING_PRESETS, bindingDevice, formatBinding, isEditableTarget, isTextEntryTarget,
  parseBindingString,
} from "@toyart/input";
// engine
export type {
  ConsoleArg, ConsoleCommand, ConsoleCommands, ConsoleContext, ConsoleResult,
} from "./src/dev/console/console_commands.ts";
export type { SettingsDocument } from "./src/settings/settings_format.ts";
export type {
  DeepPartial, SettingsPatch, SettingsStorage, SettingsStore,
} from "./src/settings/settings_store.ts";
export type { SettingsOptions } from "./src/game_options.ts";
export type { UiAutomation } from "./src/automation_ui.ts";
export { settingsFormat } from "./src/settings/settings_format.ts";
export { localSettingsStorage, memorySettingsStorage } from "./src/settings/settings_store.ts";
```

`createUiPlugin`, `getUi`, `defineToyGlyphElement` and `defaultGlyph` stay package-level
(engine wires them). `packages/engine/deno.json` `exports` gains `"./preact": "./preact.ts"`;
`engine_preact_export_test.ts` asserts the subpath re-exports exactly the five runtime names of §14
(the `<toy-glyph>` JSX augmentation is a type-only module declaration and adds no export) and that
`deno info packages/engine/mod.ts` contains no `preact`.

Implementation note (stream 0): two names of this list collide with existing `@toyart/engine`
exports. `DeepPartial` stays core's (already exported, the same shape without `readonly`), so the
settings module's `DeepPartial` is not re-exported; `SettingsPatch` uses it unchanged. Input's
`CaptureOptions` is re-exported as **`ControlCaptureOptions`**, because render's `CaptureOptions`
(`renderer.capture`, M03) owns the plain name; `@toyart/input` keeps `CaptureOptions`.

Implementation note (stream F): `deno info packages/engine/mod.ts` lists dynamically imported
modules too (the dev panels reach Preact), so `engine_preact_export_test.ts` asserts that no Preact
module is reachable without crossing a dynamic import, and that the panels stay reachable through
theirs.

### 16.6 Sandbox M05 content (`apps/sandbox/`)

- `index.html`: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`, `<html lang="en">`.
- `vite.config.ts`: `oxc: { jsx: { importSource: "preact" } }` plus the optimizer JSX option of
  §14.
- `src/ui/sandbox_ui_plugin.ts`: `createSandboxUiPlugin()`, added by `apps/sandbox/main.ts` on the
  single-Game page only and only when `?ui=0` is absent (like the demo's HUD Plugins: HUD exists only
  on the page). The `?view=split` branch never adds it, so the split-view panes have no HUD and no
  pause Screen and `split_view.e2e.ts` pane screenshots are unchanged. In `setup`: HUD (below),
  `ui.screens.openOn("pause", pauseScreen)`, the goal prompt and bubble, the `coinStress` command.
- **Screenshot-based e2e tests pass `ui=0`**: an element screenshot of the canvas includes Overlay
  DOM painted over it, while `capturePixels` reads the canvas only. `apps/sandbox/e2e/capture.e2e.ts`
  (U9, shard `capture-hello-quality`, stream G) adds `ui=0` to its URL; `visual.e2e.ts` uses
  `capturePixels` only and the visual runner passes `ui=0` anyway. The default loading screen is not
  visible at capture time in either (the Level loads inside `start()`, which shows none, §12.5).
- HUD: `hudCounter(ui, { key: "hud.gears", count: (w) => w.resource("sandboxProgress").gears, icon:
  gearIcon, label: "sandbox.gears" })` in `top-left` (the roadmap's "coin counter"; the sandbox's
  collectible is the gear; attribute `data-toy-hud="gears"` for tests; the Bound label
  `sandbox.gears` is what `boundWrites` reads in exit 1) and `hudHearts(ui, { value: (w) =>
  Math.max(0, 3 - w.resource("sandboxProgress").splashes), max: () => 3 })` in `top-right`.
  Hearts are derived from the existing splash count, so no simulation state, Input Recording or
  State Hash changes.
- Goal prompt: a world-anchored `<toy-glyph action="interact">` + `data-toy-text="prompt.goal"`
  bubble over the platformer course's goal flag while the Player Character is within 3 m; reaching
  the goal shows `ui.speech(goal, { key: "speech.goal" })`.
- `src/ui/pause_screen.ts`: `defineScreen({ name: "pause", holdTicks: true, ... })`: `h1` "Paused",
  one vertical focus group with buttons Resume, Controls (lazy `import("./rebinding_screen.tsx")`),
  a Language Choice Stepper ("English" / "Deutsch" as endonyms with `lang`, plus "System" which
  calls `localization.setLocale(null)`; `onChange` → `localization.setLocale`), a UI Theme Choice
  Stepper (follow style / Diorama / Storybook, `onChange` → `settings.update({ theme })`), Restart
  Level; Glyph hint row ("<menuConfirm glyph> Select  <menuBack glyph> Back", Glyphs with
  `label="none"` next to the visible words, inside `.toy-hint--keyboard`/`--gamepad`). No native
  `select`.
- `src/ui/rebinding_screen.tsx`: a Preact Screen (`mount(host)` returns `{ dispose:
  mountPreact(host.ui, host.element, <Controls />) }`, §14) importing only `@toyart/engine/preact`
  and `@toyart/engine`. Rows (focus group 1, a grid of two columns, keyboard and gamepad):
  - `jump`, `interact`, `dash`, `pause`: one keyboard cell and one gamepad cell, each a button
    showing the current Glyph;
  - `move`: four keyboard cells (up, down, left, right), each rebinding one key of the WASD
    composite with `rebind("move", key, { part })`, and one gamepad cell that is a Choice Stepper
    over `Gamepad.LeftStick` / `Gamepad.DPad` (`rebind("move", choice)` replaces its gamepad
    Binding; a single captured button is not a 2D Binding, so this cell never captures).
  `rebinding_test.ts` covers one `part` rebind of `move` and the stepper's `rebind`.
  Activating a button cell runs `input.captureNext({ devices: [cellDevice], pointerTarget: cell })`
  (cell text `engine.rebind.waiting`), then `input.bindings.rebind(target, binding, { part })`; on
  conflict a `.toy-conflict` paragraph (`role="alert"`) shows `engine.rebind.conflict` with "Swap"
  and "Cancel" buttons; resolving it removes the paragraph and returns focus to the activating cell
  (the §11.5 recovery is the fallback). Group 2: a Binding Preset Choice Stepper and "Reset all",
  which asks `ui.confirm({ titleKey: "rebind.resetAllConfirm" })` before `reset()`, so it is
  reachable and safe with keyboard and gamepad alone. Each cell's `<toy-glyph>` uses
  `label="none"` (the cell button's `aria-label` is "<Action>, keyboard: <control>"). Changes
  persist through settings write-back.
- `src/ui/sandbox_commands.ts`: `coinStress <on|off>` enables the Tick System `sandbox.coinStress`
  (increments `sandboxProgress.gears` every Tick; disabled by default, never in recordings).
- Content: `content/strings/en.strings.json`, `de.strings.json` (`data.strings-en`, `data.strings-de`);
  `toyart.project.ts` gains `ui: { strings: ["data.strings-en", "data.strings-de"] }`.
- Split view: panes 1–2 pass `settings: { storage: "memory" }`; no pane gets the sandbox UI Plugin.

Implementation note (stream G): the Plugin is named `sandboxUi` (a Plugin named `sandbox` would
read as the whole app, next to `sandboxPhysics` and `sandboxReference`), so the System is
`sandboxUi.coinStress`, switched by the Resource `sandboxCoinStress`. The HUD mounts in the
Plugin's `load`, which runs after the ui Plugin's `load` has added the String Tables, so no
TAE9502 is logged for `hud.gears` before they exist; `openOn` stays in `setup`. The Controls Screen
has three focus groups instead of two: (1) the Action grid (`jump`, `interact`, `dash`, `pause` ×
keyboard, gamepad), (2) the four `move` keys (horizontal), (3) the `move` gamepad Choice Stepper,
the Binding Preset Choice Stepper and "Reset all"; a Choice Stepper takes Left/Right itself, so
inside the grid it would block horizontal moves, and the four part cells do not fit two columns.
The conflict row is not a focus group (it is often empty, TAE9407); its Cancel button takes focus,
and Swap/Cancel return focus to the cell. Preact state lives in UI cells, so the Screen imports only
`@toyart/engine` and `@toyart/engine/preact`; the capture and rebind logic is plain TypeScript in
`src/ui/rebinding_actions.ts` with a headless test. The Language stepper's order is System,
English, Deutsch. `pause_screen_test.ts` sees `released("jump")` in the Frame view of the Frame
after the one whose `ui.navigation` pushed the Screen (that Frame's view was latched before the
push).

### 16.7 Demo M05 slice (`apps/demo/`, public API only)

- `index.html`: viewport meta as the sandbox; the old `#hud` container is removed (HUD lives in
  Overlay Slots).
- `toyart.project.ts`: `ui: { strings: ["data.strings-en", "data.strings-de"], glyphs: "data.glyphs-felt" }`.
  `pause` comes from the engine defaults (docs/demo-game.md's controls table updated).
- **Title screen** (`src/ui/title_screen.ts`): `defineScreen({ name: "demo.title", holdTicks:
  true, dismissible: false })` pushed by `main.ts` before `start()`: the push is queued, its `menu`
  context and Tick hold apply at once, and the Screen appears when `start()` resolves, with the
  loaded Tabletop frozen behind it (no Screen is visible during `start()` itself, §12.5; the demo's
  `index.html` keeps a static title splash until then). Content: `h1` (`title.name`), Play
  (focused), a Language Choice Stepper (English / Deutsch endonyms, "System"), and the line
  `title.pressToStart` rendered through `data-toy-text` with `data-toy-glyph-glyph="menuConfirm"`
  (a `<toy-glyph label="control">`, §10.5) inside `.toy-hint--keyboard`/`.toy-hint--gamepad`, plus a
  `.toy-hint--touch` line `title.tapToStart`. Play closes it; Ticks run. Escape and gamepad Start do
  nothing on it (`dismissible: false`).
- **HUD parts counter** (`src/ui/parts_counter.ts`): `hudCounter(ui, { key: "hud.parts", count:
  (w) => w.resource("progress").collected.size, max: () => DEMO_GEAR_COUNT })` in `top-right`,
  element id `parts-counter` (replaces `#gear-counter`; `demo.e2e.ts` updated). The M02
  `gear_counter.ts` Plugin and its test are removed.
- **Pause menu** (`src/ui/pause_menu.ts`): `defineScreen({ name: "demo.pause", holdTicks: true })`
  opened with `ui.screens.openOn("pause", pauseMenu)` (Escape / gamepad Start): Resume, a Quality
  Choice Stepper (auto / low / medium / high, `settings.update({ quality })`; replaces
  `quality_menu.ts`, whose `QualitySelect` stand-in test moves to `pause_menu_test.ts`), a Language
  Choice Stepper, a read-only Controls list showing the Action name plus
  `<toy-glyph label="control">` for `move`, `jump`, `dash`, `interact`, and "Back to title"
  (`ui.screens.replace(titleScreen)`). No native `select`. `openOn` also mounts the touch pause
  button (§11.2), so phone Players reach Language, Quality and "Back to title".
- **Input glyphs**: the title line, the pause Controls list, and a bottom-center hint
  ("<move> Move  <jump> Jump", Glyphs with `label="none"` because the words are visible) shown for
  the first 10 s of play, all switching with the Active Device;
  Glyphs drawn from `data.glyphs-felt` (§9.2) over the engine defaults.
- **Two languages**: `content/strings/en.strings.json`, `de.strings.json`; `src/strings_test.ts`
  asserts `compareStringTables` is clean and the plural forms for 0, 1, 2 parts in both locales.
- Tests: `demo_smoke_test.ts` (headless, `ui.document` fake, so the Overlay is attached: HUD counter
  text follows a collected gear; while the title Screen is open `time.holds` contains
  `"ui.screen:demo.title"` and `game.advance(0.5)` runs no Tick; after Play it does; `step(n)` is not
  used for the hold because it ignores holds, §3.4), `demo.e2e.ts` (title → Play with Enter; Escape
  opens the pause menu; ArrowDown to the Language stepper, ArrowRight switches to Deutsch and Resume
  reads "Weiter"; axe on the pause menu). The German check lives on the pause menu only.

Implementation note (stream H): `interact_prompt.ts` (§2) is not created: §16.7 names no interact
target and the demo has no interact mechanic before a later slice. The bottom hint shows `move` plus
the Level's action: `dash` on the top-down Tabletop (which has no jump) and `jump` on side-scrolling
Levels. The pause menu is one vertical focus group over the whole Screen (Resume, Graphics,
Language, Back to title; the Controls list has nothing to focus), so ArrowRight on a button does
nothing. The Language stepper's choices are System language / English / Deutsch, so `demo.e2e.ts`
presses ArrowRight twice to reach Deutsch from the browser's English. The Graphics stepper shows the
stored choice, else the renderer's state. Headless tests use a demo-local fake document
(`src/testing/fake_document.ts`, public types only) and a demo-local `e2e/axe.ts` (the demo imports
nothing from the sandbox). The axe step ignores `color-contrast` "incomplete" nodes inside
`<toy-glyph>` (SVG keycap labels over the keycap's own background, which axe cannot measure; they
are UI Theme text on panel, held to 4.5:1 by the theme tests). The demo String Tables override
`engine.pause`, which the engine tables lack.

Implementation note (integration): the engine String Tables now hold `engine.pause`
(`engine_strings_test.ts` also scans keys set as `data-toy-label`), so the demo's override is
gone. TAE9502 for a key looked up before the ui Plugin's `strings` have loaded (text mounted in a
Plugin's `setup`) now waits until they are in and is logged only if the key is still missing.

Implementation note (review fixes): §16.6 and §16.7 prescribed `label="none"` for the sandbox hint
rows, the goal prompt and the demo's controls hint, but those rows show only the Action word, and
§9.4 reserves `none` for Glyphs whose Action **and** control are named by nearby text. They use
`label="control"` now (screen readers hear "Enter Select", "W A S D Move"); the rebinding cells keep
`none` (the button's own `aria-label` names both). The demo hint is `.toy-panel .toy-text` (it sat
on a panel with panel-coloured HUD text before).
---

## 17. Errors

Catalogs: `uiErrors` (`@toyart/ui`, new), additions to `inputErrors` and `engineErrors`.
`errors_catalog_test.ts` adds `{ pkg: "ui", prefix: /^TAE9[45]\d\d$/ }` and narrows engine to
`/^TAE9[0-3]\d\d$/`; `docs/errors.md`'s range table gains "TAE94xx ui: Overlay, bindings, Screens,
widgets" and "TAE95xx ui: localization, Glyphs, theme" (TAE96xx–97xx reserved for the editor, M08).
Every code gets an anchor and heading in `docs/errors.md`; `engine/src/catalog/error_catalogs.ts`
lists `uiErrors` (engine catalog regenerated by `deno task codegen`).

| Code    | Name                       | Level                      | What / why / fix (short)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------- | -------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TAE3010 | unknownBindingContext      | error                      | `contexts.push("x")`: no such Binding Context (or "gameplay", which is always the bottom). Define it in `createGame({ input: { contexts } })`; did-you-mean.                                                                                                                                                                                                                                                                                   |
| TAE3011 | invalidBindingContexts     | error                      | Context definitions are inconsistent: a target in two contexts, unknown names, `gameplay` with lists, the reserved `editor`, an unknown `over`. Every problem listed; give each Action/Axis one context.                                                                                                                                                                                                                                       |
| TAE3012 | invalidBindingString       | error (warn inside `load`) | "Gamepad.Souht" is not a Binding string. Use `formatBinding` output: a control id, `2d:up/down/left/right` or `1d:negative/positive`.                                                                                                                                                                                                                                                                                                          |
| TAE3013 | captureInProgress          | error                      | `captureNext()` while another capture is pending. Await or abort the first one.                                                                                                                                                                                                                                                                                                                                                                |
| TAE3014 | unknownBindingPreset       | error                      | `applyPreset("x")`: no such preset; lists the names.                                                                                                                                                                                                                                                                                                                                                                                           |
| TAE3015 | staleBindingOverride       | warn                       | Stored Bindings name a target this Game no longer has ("jumpp"); the entry is skipped. Remove it with `resetBindings` or let the next save drop it.                                                                                                                                                                                                                                                                                            |
| TAE3016 | invalidRebind              | error (warn inside `load`) | `rebind` with a `part` on a target without a keyboard composite, a Binding of the wrong dimension (a single key on an Axis without `part`, an Axis composite on an Action), or a `set`/`applyPreset`/stored override that would leave `menuConfirm`, `menuBack`, `menuUp` or `menuDown` without a Binding on a device kind (the menu safeguard, §8.4). Use `part`, a Binding of the right dimension, or keep one menu Binding per device kind. |
| TAE3017 | inputChangeInsideTick      | error                      | `contexts.push`, a context release, `releaseAll` or a Binding change (`set`, `rebind`, `reset`, `applyPreset`, `load`, `reserve`, `captureNext`) ran inside `preTick`/`tick`/`postTick`. A mid-Tick switch would make Tick reads depend on System order. Do it from a frame-phase System, a DOM handler or outside phases.                                                                                                                     |
| TAE3018 | bindingConflictDetected    | warn                       | After `load()` (stored overrides plus a Game update) two targets in one conflict scope share a control ("KeyQ: dash and throw"); once per conflict. A settings UI can list `bindings.allConflicts()` and let the Player resolve them.                                                                                                                                                                                                          |
| TAE9013 | invalidSettings            | error                      | `settings.update(patch)` fails validation (Problems list, e.g. `input.hapticsIntensity: must be 0..1`). Pass values of the documented ranges.                                                                                                                                                                                                                                                                                                  |
| TAE9014 | storedSettingsRejected     | warn                       | Stored settings could not be used in full (reason "parse": the text is kept under `<key>.broken`, defaults used; "invalid": the named units reset to defaults, the others kept; "newer": a newer formatVersion, defaults for this session and the key is never overwritten). Usually a downgrade or a hand edit.                                                                                                                               |
| TAE9015 | settingsStorageUnavailable | warn                       | `localStorage` threw on read, write or remove (private mode, blocked storage, quota); settings live in memory for this page.                                                                                                                                                                                                                                                                                                                   |
| TAE9016 | unknownConsoleCommand      | error (result)             | No command "spwan"; did-you-mean "spawn"; `help` lists them.                                                                                                                                                                                                                                                                                                                                                                                   |
| TAE9017 | invalidConsoleArguments    | error (result)             | Wrong argument count or kind; prints the usage line.                                                                                                                                                                                                                                                                                                                                                                                           |
| TAE9018 | consoleCommandFailed       | error (result)             | The command threw; message included; the Game keeps running.                                                                                                                                                                                                                                                                                                                                                                                   |
| TAE9019 | duplicateConsoleCommand    | error                      | `register` of a name that exists. Unregister the old one or pick another name.                                                                                                                                                                                                                                                                                                                                                                 |
| TAE9020 | staleSettingsValue         | warn                       | A stored setting could not be applied (an unknown Style Preset in `theme`, an unknown `input.preset`, a failing apply); that field fell back to its default. Usually a Game update renamed or removed the value.                                                                                                                                                                                                                               |
| TAE9401 | uiSelectorFailed           | warn                       | A Bound selector threw or changed the World (label in details); the last value stays. Make selectors pure reads. Once per Bound.                                                                                                                                                                                                                                                                                                               |
| TAE9402 | invalidScreenName          | error                      | Screen names are camelCase with at most one dotted prefix ("pause", "demo.title").                                                                                                                                                                                                                                                                                                                                                             |
| TAE9403 | uiNeedsDocument            | error                      | A widget factory or `mountPreact` needs a document to create elements: headless Games pass `ui: { document }` (tests) or skip UI. (Screens do not throw: they stay queued without one, §11.2.)                                                                                                                                                                                                                                                 |
| TAE9404 | unknownOverlaySlot         | error                      | `mount("hud-top", …)`: not an Overlay Slot; lists the eleven names.                                                                                                                                                                                                                                                                                                                                                                            |
| TAE9405 | invalidUiArguments         | error                      | Options of a UI call are inconsistent (both `text` and `key`, 0 or 4 dialog actions, only danger actions without `cancelId`, an anchor with neither or both of `entity`/`position`, negative duration). Problems listed.                                                                                                                                                                                                                       |
| TAE9406 | screenMountFailed          | error (logged)             | A Screen's `mount` threw; the Screen was removed and its context released. The cause is attached.                                                                                                                                                                                                                                                                                                                                              |
| TAE9407 | emptyFocusGroup            | warn                       | A focus group has no focusable items; gamepad and keyboard navigation cannot reach the Screen. Add buttons or fix the selector. Once per group.                                                                                                                                                                                                                                                                                                |
| TAE9408 | screenChangeInsideTick     | error                      | `ui.screens.push/pop/replace/clear`, a Screen `close` or `ui.dialog`/`ui.confirm` ran inside a Tick phase. Screens change Binding Contexts and Tick Holds, which must not change mid-Tick. Set a Resource flag and open the Screen from a frame-phase System (or use `openOn`).                                                                                                                                                                |
| TAE9409 | missingUiProvider          | error                      | `useUi()` (or `useBound`) ran in a component outside `UiProvider`. Render through `mountPreact`, which wraps the tree, or wrap it in `<UiProvider ui={…}>`.                                                                                                                                                                                                                                                                                    |
| TAE9501 | invalidMessage             | error                      | A message does not parse (offset, expected token): missing `other`, unsupported `offset:`, unbalanced braces, unknown argument type.                                                                                                                                                                                                                                                                                                           |
| TAE9502 | missingString              | warn                       | No table of the locale chain has key "hud.partz"; the key is shown. Once per key and locale.                                                                                                                                                                                                                                                                                                                                                   |
| TAE9503 | unknownLocale              | warn                       | `setLocale("fr")` but no French table is loaded; resolved to the fallback ("en"). Add a String Table or offer only `localization.locales`.                                                                                                                                                                                                                                                                                                     |
| TAE9504 | stringTableMismatch        | error                      | A locale's message uses other arguments than the default locale's (key, expected, actual), raised by `assets:check` and app tests.                                                                                                                                                                                                                                                                                                             |
| TAE9505 | missingMessageArgument     | warn                       | A message needs `{count}` but the call passed none; rendered as `{count}`. Once per key and argument.                                                                                                                                                                                                                                                                                                                                          |
| TAE9506 | unboundGlyph               | warn                       | `<toy-glyph action="dash">` on the keyboardMouse or gamepad device without a Binding for `dash`; shows "?" (on touch the Glyph hides silently, §9.4). Bind the Action for that device or hide the hint. Once per target and device.                                                                                                                                                                                                            |
| TAE9507 | glyphOutsideOverlay        | warn                       | A `<toy-glyph>` is not inside a Game's Overlay, so it cannot know Bindings or the Active Device. Mount it through `ui.mount` or a Screen. Once per element.                                                                                                                                                                                                                                                                                    |
| TAE9508 | invalidStaticArguments     | warn                       | An element's `data-toy-args` is not a JSON object of strings and numbers; the message renders without them (missing arguments show as `{name}`). Fix the attribute's JSON.                                                                                                                                                                                                                                                                     |

---

## 18. Usage examples

### The Game Developer path (what a Game writes, end to end)

This part is normative only where it names an API; it exists so a Game Developer or an agent can
copy one shape and be done. The demo's M05 slice (§16.7) is exactly this shape.

**Step 1: one String Table per locale in the Content Folder** (found by the content plugin and the
importer like every Data Document; no import run needed in dev).

```json
{
  "type": "stringTable",
  "formatVersion": 1,
  "id": "data.strings-en",
  "locale": "en",
  "strings": {
    "hud.parts": "{count, plural, one {# part} other {# parts}} of {max}",
    "menu.language": "Language",
    "menu.paused": "Paused",
    "menu.resume": "Resume"
  }
}
```

**Step 2: the Project Definition lists them** (`toyart.project.ts`, M04 `defineProject`).

```ts
export const project = defineProject({
  // ...M04 fields (name, projectUrl, plugins, startLevel)
  ui: { strings: ["data.strings-en", "data.strings-de"], defaultLocale: "en" },
});
```

**Step 3: a Plugin mounts the HUD and wires the pause Screen** (Screen definition as in §18.3).

```ts
import { definePlugin, hudCounter } from "@toyart/engine";
import { pauseScreen } from "./pause_screen.ts";

export const hudPlugin = definePlugin({
  name: "myHud",
  doc: "Parts counter and the pause menu.",
  setup(world) {
    const ui = world.resource("ui");
    const parts = hudCounter(ui, {
      key: "hud.parts",
      count: (w) => w.resource("progress").collected.size,
      max: () => 11,
    });
    const unmount = ui.mount("top-right", parts.element);
    const stopPause = ui.screens.openOn("pause", pauseScreen); // Escape / gamepad Start
    return () => {
      stopPause();
      unmount();
      parts.dispose();
    };
  },
});
```

Without more code the Game gets: the UI Theme from its Style Preset (a Diorama ↔ Storybook switch
re-themes live), the default loading screen on every Level load, Glyphs that follow the Active
Device, rebinding persistence through Local Settings, the `pause` and menu Actions with keyboard and
gamepad Bindings, keyboard and gamepad menu navigation, focus capture for text fields, toasts,
`en`/`de` engine strings, and (in dev builds) the dev console and Dev Tools Panel.

What to remember (the whole mental model):

| You want                         | You write                                                                                                               |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A value from the World as text   | `ui.text(target, (world) => world.resource("progress").collected.size)`                                                 |
| Text that follows the language   | `ui.message(target, "hud.parts", { count: (w) => …, max: () => 11 })`, or `data-toy-text="key"` on an element you mount |
| A value for your own widget code | `const b = ui.bind((world) => …)`, then `b.value` / `b.watch(apply)`                                                    |
| UI-local state (a selected tab)  | `const tab = ui.cell("controls")`, `tab.set("audio")`; selectors read `tab.value`                                       |
| Something on screen              | `ui.mount(slot, element)` (one of the eleven Overlay Slots)                                                             |
| A menu                           | `defineScreen({ name, doc, mount })`, then `ui.screens.push(screen)`                                                    |
| A pause menu on Escape / Start   | `ui.screens.openOn("pause", pauseScreen)`                                                                               |
| A choice in a menu               | `choiceStepper(ui, { labelKey, choices, value, onChange })`                                                             |
| A button prompt                  | `<toy-glyph action="jump">` (add `label="none"` next to visible words)                                                  |
| A notification                   | `ui.toasts.show({ key: "toast.saved", kind: "success" })`                                                               |
| A yes/no question                | `if (await ui.confirm({ titleKey: "quit.title" })) …`                                                                   |
| A label over an Entity           | `ui.anchor(element, { entity, offset })`                                                                                |
| A persisted option               | `game.settings.update({ quality: "low" })`; your own: `game.settings.setGame("myGame.hints", "off")`                    |
| A debug command                  | `game.commands.register({ name, doc, args, run })`                                                                      |
| A Preact component               | `mountPreact(ui, slot, <Panel />)` from `@toyart/engine/preact`; in a Screen `mountPreact(host.ui, host.element, …)`    |
| A damage number at a hit point   | `ui.anchor(element, { position: hitPoint })`                                                                            |
| Something read aloud             | `ui.announce(text)` (toasts, speech and the loading screen already do)                                                  |

### 18.1 A bound HUD counter (framework-agnostic)

```ts
import { createGame, hudCounter } from "@toyart/engine";

const game = createGame({
  container: "#game",
  project,
  ui: { strings: ["data.strings-en", "data.strings-de"] },
});
const parts = hudCounter(game.ui, {
  key: "hud.parts", // "{count, plural, one {# part} other {# parts}} of {max}"
  count: (world) => world.resource("progress").collected.size,
  max: () => 11,
});
game.ui.mount("top-right", parts.element);
await game.start();
```

### 18.2 Binding any DOM by hand

```ts
const label = document.createElement("span");
game.ui.mount("bottom", label);
game.ui.text(label, (world) => world.resource("progress").collected.size, { label: "parts" });
game.ui.toggleClass(label, "is-done", (world) => world.resource("progress").collected.size === 11);
```

### 18.3 A pause Screen opened by Escape / gamepad Start

```ts
import { defineScreen } from "@toyart/engine";

export const pauseScreen = defineScreen({
  name: "pause",
  doc: "Pause menu: resume, language, back to title.",
  holdTicks: true, // single player: freeze the simulation
  mount(host) {
    const doc = document; // browser Game code; host.element is a real element here
    const title = doc.createElement("h1");
    title.className = "toy-heading";
    title.dataset.toyText = "menu.paused"; // translated by ui.localize, re-rendered on locale switch
    title.dataset.toyScreenTitle = ""; // the Screen's accessible name
    const resume = doc.createElement("button");
    resume.type = "button";
    resume.className = "toy-button toy-button--primary";
    resume.dataset.toyText = "menu.resume";
    resume.addEventListener("click", () => host.close());
    const item = doc.createElement("li");
    item.append(resume);
    const list = doc.createElement("ul");
    list.className = "toy-list";
    list.setAttribute("role", "list");
    list.append(item);
    host.element.append(title, list);
    host.focusGroup(list); // arrows, D-pad and left stick move focus; Enter / south button clicks
  },
});

game.ui.screens.openOn("pause", pauseScreen); // Escape or gamepad Start; menuBack closes it
```

### 18.4 Rebinding with a conflict

```ts
const binding = await game.input.captureNext(); // Player presses E
if (binding !== null) {
  const result = game.input.bindings.rebind("jump", binding);
  if (!result.applied) {
    // [{ kind: "binding", control: "KeyE", target: "interact", context: "gameplay", reservedBy: null }]
    showConflict(result.conflicts[0]);
    // Player chooses "Swap": interact receives Space, jump receives E.
    game.input.bindings.rebind("jump", binding, { onConflict: "swap" });
  }
}
// Persisted automatically (settings write-back); after a reload jump is still E.
```

### 18.5 A Preact component (Game code)

```tsx
import { defineScreen } from "@toyart/engine";
import { mountPreact, useBound, useUi } from "@toyart/engine/preact";

function Timer() {
  const seconds = useBound((world) => Math.floor(world.resource("time").elapsed));
  return <p class="toy-panel toy-hud-text">{seconds}</p>;
}
mountPreact(game.ui, "top", <Timer />); // a HUD element in an Overlay Slot

function Controls() {
  const ui = useUi();
  const jump = useBound(() => ui.localization.t("action.jump"));
  return (
    <ul class="toy-list" role="list">
      <li>
        <button type="button" class="toy-button">
          {jump} <toy-glyph action="jump" label="control" />
        </button>
      </li>
    </ul>
  );
}
// A Preact Screen: the tree renders into the Screen root, so it is inside role="dialog", covered by
// inert, focus restore and Tab containment, and reachable by host.focusGroup.
export const controlsScreen = defineScreen({
  name: "controls",
  doc: "Controls list rendered with Preact.",
  mount(host) {
    const unmount = mountPreact(host.ui, host.element, <Controls />);
    host.focusGroup(host.element.querySelector("ul")!); // Preact's first render is synchronous
    return { dispose: unmount };
  },
});
```

### 18.6 A Console Command from a Plugin

```ts
const confetti: Plugin = {
  name: "confetti",
  doc: "Confetti burst and its console command.",
  setup(world) {
    const commands = world.resource("consoleCommands");
    return commands.register({
      name: "confetti",
      doc: "Bursts confetti at the Player Character.",
      args: [{ name: "count", kind: "number", doc: "Particles", optional: true }],
      run: ({ count }) => `burst ${burstConfetti(world, Number(count ?? 40))}`,
    });
  },
};
// toyart.runCommand("confetti 80") → { ok: true, output: "burst 80" }
```

### 18.7 A world-anchored prompt

```ts
const glyph = document.createElement("toy-glyph");
glyph.setAttribute("action", "interact");
const label = document.createElement("span");
label.dataset.toyText = "prompt.open";
const prompt = document.createElement("span");
prompt.className = "toy-bubble toy-hud-text";
prompt.append(glyph, " ", label);
game.ui.anchor(prompt, { entity: chest, offset: { x: 0, y: 0.8, z: 0 }, clamp: true });
game.ui.hidden(prompt, (world) => !isNear(world, chest, 2));
```

### 18.8 A headless UI test

```ts
import { createGame } from "@toyart/engine";
import { FakeUiDocument } from "../../ui/src/testing/fake_dom.ts"; // repo-internal test kit (engine test)

const document = new FakeUiDocument();
const game = createGame({ headless: true, plugins: [counterPlugin], ui: { document } });
const text = document.createTextNode("");
game.ui.text(text, (world) => world.resource("counter").value);
for (let frame = 0; frame < 20; frame++) game.step(3); // counter changes every Tick
assertEquals(text.writes, 20); // one write per Frame, never per Tick

// Time-based UI needs real-time Frames: step() Frames have realDelta 0 (§3.4).
game.ui.toasts.show({ text: "Saved" });
game.advance(0.5);
assertEquals(game.ui.toasts.count, 1);
game.advance(3); // past max(3 s, 1 s + 0.06 s × 5 characters)
assertEquals(game.ui.toasts.count, 0);
```

(Test kits are imported by relative path inside the repo, like `input/src/testing/fakes.ts`; there
is no public `testing` subpath.)

### 18.9 A Choice Stepper in a Screen

```ts
import { choiceStepper } from "@toyart/engine";

// inside a ScreenDefinition's mount(host), after creating the list `ul` of §18.3:
const language = choiceStepper(host.ui, {
  labelKey: "menu.language",
  choices: [{ value: "en", key: "language.en" }, { value: "de", key: "language.de" }],
  value: () => host.ui.localization.locale,
  onChange: (locale) => host.ui.localization.setLocale(locale), // persisted by write-back (§13.2)
});
const item = document.createElement("li");
item.append(language.element);
list.append(item); // the stepper is one item of the list's focus group; ArrowLeft/Right change it
```

### 18.10 A pass-through `prompt` context (INP-06, `below: "pass"`)

A wind-up prompt claims Space and the south button while the Player Character keeps moving:

```ts
declare module "@toyart/engine" {
  interface InputActions {
    accept: true;
  }
}

const game = createGame({
  container: "#game",
  project,
  input: {
    actions: { accept: ["Space", "Gamepad.South"] },
    contexts: {
      prompt: {
        doc: "A world prompt: accept claims its controls; movement stays live.",
        actions: ["accept"],
        below: "pass",
      },
    },
  },
});

// From a frame-phase System (or a DOM handler); never from Tick code (TAE3017).
let releasePrompt: (() => void) | null = null;
export function setPromptVisible(visible: boolean): void {
  if (visible && releasePrompt === null) {
    releasePrompt = game.input.contexts.push("prompt", { reason: "windUpPrompt" });
  } else if (!visible && releasePrompt !== null) {
    releasePrompt();
    releasePrompt = null;
  }
}
// While pushed: Space drives `accept` (prompt is the highest active context binding it, so `jump`
// never sees it); WASD and the left stick still drive `move` (gameplay stays active below a "pass"
// context). Tick code reads input.pressed("accept"); `accept` is live only while the prompt is up.
// A Space held when the prompt appeared is suppressed until released (§8.3 rule 4).
```

---

## 19. Tests, benches, Playwright and CI

### 19.1 Feature IDs → API → tests

Tests of time-based UI (toasts, typewriter, loading windows, transitions, navigation repeat) drive
Frames with `game.advance(seconds)` or `advanceFrames` from `ui_test_kit.ts`, never `step` (§3.4).

| Feature                                  | API (section)                                                                            | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI-01 Overlay and Overlay Slots          | `OVERLAY_SLOTS`, `ui.mount/slot/layer`, layers (§4)                                      | `ui/src/overlay/overlay_test.ts` (structure, z-order, content-sized toast and dev layers, announce regions present and empty at attach, mount queue before attach, headless with and without `document`, TAE9404), `engine/src/ui_wiring_test.ts` (touch/fade/F3 in their layers, `KeyboardScope`)                                                                                                                                           |
| UI-02 Reactive bindings                  | `bind`, `Bound`, `cell`, `schedule`, `ui.flush`, writers (§3, §5)                        | `bindings/flush_test.ts` (exit 1, headless, `step`), `bound_test.ts`, `schedule_test.ts` (reads before writes), `dom/writers_test.ts`, `flush_alloc_test.ts`, `ui.e2e.ts` mutation step                                                                                                                                                                                                                                                      |
| UI-03 Preact binding                     | `@toyart/engine/preact` (§14)                                                            | `ui/preact/preact_adapter_test.ts` (signal once per flush; `mountPreact` with an element target unrenders), `preact/toy_glyph_jsx_check.tsx` (`deno check`), `engine/src/engine_preact_export_test.ts`, `ui.e2e.ts` (Preact Controls Screen updates), `dev_server.e2e.ts` (dependency scan succeeds)                                                                                                                                         |
| UI-05 HUD widgets                        | `hudCounter`, `hudHearts`, `hudBar`, `hudTimer`, `hudObjective`, `hudMinimap` (§12.3)    | `ui/src/widgets/hud/*_test.ts` (fake DOM: writes only on change, ARIA attributes, half hearts, `label` reaches the Bound, counter `announce: "settled"` after 1 s via `advance`, no live-region role by default), `widgets/choice_stepper_test.ts` (`role="slider"`, `aria-valuetext`/`aria-valuenow` per step and per locale, `lang` per choice, output `aria-hidden`, wrap/no-wrap, arrow buttons not focus items and keep focus, TAE9405) |
| UI-06 Dialogs and speech bubbles         | `ui.dialog`, `ui.confirm`, `ui.speech` (§12.1, §7.3)                                     | `widgets/dialog_test.ts` (Promise result, focus on the first non-danger action, default cancel, TAE9405 for all-danger), `widgets/speech_test.ts` (typewriter by real time via `advance`, one write per flush, one `announce`, reduced motion)                                                                                                                                                                                               |
| UI-07 World-anchored UI                  | `ui.anchor`, `UiProjector`, `Renderer.projectEntity/projectPoint` (§7)                   | `anchors/anchors_test.ts` (fake projector: entity and position forms, a moving position selector, clamp, behind camera, despawn, 0.25 px rounding, TAE9405), `render/src/projection_test.ts` (Floating-Origin offset), `anchors_alloc_test.ts`                                                                                                                                                                                               |
| UI-08 Localization                       | `stringTableFormat`, `compileMessage`, `Localization`, `resolveLocale`, `localize` (§10) | `localization/message_format_test.ts`, `localization_test.ts` (incl. `setLocale(null)`), `resolve_locale_test.ts`, `localize_tree_test.ts` (glyph arguments get `label="control"`, TAE9508), `string_table_format_test.ts`, `compare_tables_test.ts` (incomplete plurals for `pl`), `intl_scan_test.ts`, `apps/demo/src/strings_test.ts`                                                                                                     |
| UI-09 Theming                            | `UI_THEME_VARIABLES`, `themeVariables`, `UiTheme` (§6)                                   | `theme/theme_variables_test.ts` (both presets: border/panel ≥ 3:1, button labels ≥ 3:1 incl. `on-danger`, text/panel ≥ 4.5:1, depth colours in gamut, art docs vs derived depth colours within OKLab ΔE ≤ 0.02), `theme_writer_test.ts` (still style writes 0; transition writes ≤ 1 per variable per Frame), `ui.e2e.ts` (Diorama → Storybook changes `--toy-color-primary`)                                                                |
| UI-10 Controller and keyboard navigation | focus groups, `ui.navigation` (§11.4–§11.5)                                              | `screens/focus_group_test.ts`, `navigation_test.ts` (repeat timing via `advance`, two groups with default options, Screen-level wrap, perpendicular no-op, confirm/back, `dismissible: false`, `lastActivation`), `ui.e2e.ts` keyboard walk + gamepad stub                                                                                                                                                                                   |
| UI-11 Screen stack                       | `defineScreen`, `ScreenStack`, `openOn` (§11.1–§11.3)                                    | `screens/screen_stack_test.ts` (contexts, holds, inert, backdrop, focus restore, push before attach, Tab containment, focus recovery, console close, focus kept outside the container, TAE9406), `open_on_test.ts` (engine-caused lock exits ignored, fullscreen exit, touch button), `apps/sandbox/src/ui/pause_screen_test.ts`                                                                                                             |
| UI-12 Toasts                             | `ui.toasts`, `ui.announce` (§12.2)                                                       | `widgets/toasts_test.ts` (queue, ≤ 3 visible, length-scaled duration, hover pause, real-time expiry during holds via `advance`, one announcement each, danger assertive), `overlay/announcer_test.ts` (one write per flush per region, coalescing)                                                                                                                                                                                           |
| UI-13 Glyph element                      | `<toy-glyph>`, `UiGlyphs` (§9.4)                                                         | `glyphs/toy_glyph_test.ts` (`bindGlyph` on fakes: switch in the same flush, two runtimes, TAE9506/9507, touch without Binding hides silently, `label` full/control/none), `keyboard_labels_test.ts` (fake layout map), `ui.e2e.ts` glyph step                                                                                                                                                                                                |
| UI-14 Loading screens                    | default loading screen, `LoadingScreenFactory`, `LevelControl.progress` (§12.5)          | `widgets/loading_screen_test.ts` (via `advance`: 200 ms delay, 300 ms minimum visible time on a load ending at 210 ms, above an open Screen, `blocked` pushed and Screens inert while visible, progressbar values, replace/disable), `world/src/level/level_progress_test.ts`                                                                                                                                                                |
| UI-16 Responsive layout and safe areas   | safe-area variables, gutters, 44 px (§4.4)                                               | `ui.e2e.ts` (360 × 640 portrait and 640 × 360 landscape with CDP insets, every target ≥ 44 px, touch controls inside the insets and not overlapping any slot, German without overflow), `apps/sandbox/src/index_html_test.ts`, `apps/demo/src/index_html_test.ts` (viewport-fit=cover), `input/src/devices/touch_controls_test.ts` (positions use the safe-area variables)                                                                   |
| INP-06 Binding Contexts                  | `input.contexts`, definitions, routing (§8.2–§8.3)                                       | `input/src/contexts/binding_contexts_test.ts`, `context_definitions_test.ts` (`over`), `control_routing_test.ts` (block/pass, suppression, the prompt pattern of §18.10, per-(Action, control) claims: Space held + `Touch.ButtonA` change, one claimed WASD key, claimed stick), `slot_liveness_test.ts`, `context_tick_guard_test.ts`, `context_replay_test.ts`                                                                            |
| INP-07 Runtime rebinding                 | `input.bindings`, `captureNext` (§8.4, §8.6)                                             | `bindings/rebinding_test.ts` (conflicts incl. a pass context above, swap incl. the dimension fallback, unbind, reserved, `part`, the menu safeguard per device kind in `rebind`/`set`/`applyPreset`/`load`, `allConflicts`, TAE3016/TAE3018), `capture_test.ts` (every cancel path, modifier keyup, device filter, `pointerTarget`), `binding_strings_test.ts`, `engine/src/settings/settings_bindings_test.ts` (write-back + reload)        |
| INP-08 Device-aware Glyphs               | `glyphControl`, `glyphSetFormat`, default Glyphs (§9)                                    | `glyphs/default_glyphs_test.ts` (every control id renders, no vendor terms, numbered style), `glyph_set_format_test.ts` (path validation, no markup), `bindings/glyph_control_test.ts`                                                                                                                                                                                                                                                       |
| INP-09 Active device detection           | `input.device`, mouse threshold (§8.7)                                                   | `input/src/devices/mouse_test.ts` (6 px; pointer lock only while gameplay is active), `active_device_test.ts` (`deviceVersion` increments once per change; `defaultDevice` touch/keyboardMouse by touch-control visibility; headless keyboardMouse), `tick_device_test.ts` (unchanged)                                                                                                                                                       |
| INP-13 Focus and UI capture              | `releaseAll`, `isTextEntryTarget`, `KeyboardScope`, blur (§8.7)                          | `input/src/devices/keyboard_test.ts` (the four ownership rows of §8.7; every text-entry type both ways; a range input in the dev layer gets no Action and no `preventDefault`, the same input in a Screen does; blur leaves no stuck key; capture cancelled on blur), `control_routing_test.ts`                                                                                                                                              |
| CORE-18 Local settings storage           | `settingsFormat`, `SettingsStore`, storages (§13)                                        | `engine/src/settings/settings_format_test.ts` (absent `locale`/`quality` valid, defaults round-trip), `settings_store_test.ts` and `apply_settings_test.ts` (every I11 case of §13.2, quality precedence, `.broken`, one write per Frame, `storage` event), `ui.e2e.ts` reload step                                                                                                                                                          |
| A11Y-01 Full remapping                   | every target rebindable, `BINDING_PRESETS` (§8.4–§8.5)                                   | `bindings/binding_presets_test.ts` (no conflicts in the §8.4 scope; menu safeguard kept; `gamepadLeftHalf` uses no right-half control), `rebinding_test.ts` (every default target rebinds on keyboard and gamepad)                                                                                                                                                                                                                           |
| A11Y-06 Accessible menus                 | §11.6 rules                                                                              | `screens/screen_stack_test.ts` (roles, names, no positive tabindex), `ui.e2e.ts` (axe on the pause menu in Diorama and in Storybook, no `color-contrast` in `incomplete`) + `demo.e2e.ts` axe on the pause menu, `ui/src/screens/focus_ring_test.ts` (`.toy-focus-ring` on keyboard/gamepad moves only), `ui/src/overlay/reduce_motion_test.ts` (on/off/system × media query; the first queued Screen's root animates with the fade)         |
| DEV-13 Dev console and commands          | `ConsoleCommands`, built-ins, console UI (§15)                                           | `engine/src/dev/console/console_commands_test.ts` (parsing, errors as results), `builtin_commands_test.ts` (headless: `spawn` of a not-preloaded Prefab, TAE7401 for an unknown id, teleport, setStyle, locale), `check:bundle` dev-gate rules (§19.5), `ui.e2e.ts` console step                                                                                                                                                             |
| DEV-20 Dev tools panel                   | panel, `debug.wireframe` (§15.2)                                                         | `ui.e2e.ts` (F2 opens it; time scale slider changes `state().timeScale`; the wireframe toggle sets `renderInfo().wireframe`; the physics-debug toggle sets `physicsDebug()`; Space on its focused checkbox toggles it and drives no Action), `render/src/backend/wireframe_test.ts`                                                                                                                                                          |

### 19.2 Exit criteria → tests

| # | Exit criterion                                                                                                                    | Proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| - | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | A bound counter updates the DOM at most once per Frame even when its value changes every Tick (mutation-count test)               | Headless `ui/src/bindings/flush_test.ts`: a Resource incremented every Tick, `game.step(3)` × 20 → the fake Text node has exactly 20 `data` writes with the per-Frame values; an unchanged Bound has 0. Browser `ui.e2e.ts`: `runCommand("coinStress on")`, a `MutationObserver` on `[data-toy-hud="gears"] .toy-counter__value` and a sampler of `__toyart.state().frame` over 120 rAF Frames: records ≤ Frames elapsed and ≥ 60 (it really updates), `boundWrites("sandbox.gears")` (the `label` option of the sandbox `hudCounter`, §16.6) equals the records.                                                                                                                                                                                                                                               |
| 2 | Esc / gamepad Start pushes the pause screen, switches to `menu` and releases held gameplay Actions; keyboard-only Playwright walk | Headless `apps/sandbox/src/ui/pause_screen_test.ts` (`ui: { document }` fake, so the Overlay is attached; fake keyboard): hold Space (jump held), press Escape → `ui.screens.names == ["pause"]`, `input.contexts.stack == ["gameplay", "menu"]`, Frame view `released("jump")`, `held("jump") === false`, `time.holds` contains `"ui.screen:pause"`; release Space, press Enter on Resume → stack empty, next Ticks never report `pressed("jump")`. `ui.e2e.ts`: (a) gamepad stub presses Start → pause open; (b) keyboard only: Escape opens, ArrowDown/ArrowUp walk every item (focused key sequence asserted through `ui().focused.key`), ArrowRight on a button does nothing, Enter opens Controls, ArrowDown, Escape back, Enter on Resume closes; no `page.click` and no `page.mouse` call in this step. |
| 3 | Rebinding `jump` persists across a reload; binding a used key shows a conflict                                                    | `input/src/bindings/rebinding_test.ts` (KeyE on jump → conflict with interact; refuse changes nothing; swap); `engine/src/settings/settings_bindings_test.ts` (memory storage shared by two Games = reload: the second Game's `of("jump")[0] === "KeyK"`). `ui.e2e.ts`: open Controls, activate the jump keyboard cell, press K, `page.reload()` in the same context, `bindings().jump[0] === "KeyK"` and `glyph("jump").label === "K"` (the headless shell's layout map is empty, so this is the code fallback; uppercasing of real layout characters is unit-tested, §9.3); then capture E for jump → `.toy-conflict` visible with the interact name, Cancel leaves `bindings()` unchanged and focus on the jump cell.                                                                                        |
| 4 | `<toy-glyph action="jump">` switches from a keyboard to a gamepad Glyph within one Frame of gamepad input                         | `ui/src/glyphs/toy_glyph_test.ts` (`bindGlyph` on a fake element; fake gamepad pressed before Frame N's poll → `data-device="gamepad"`, `data-control="Gamepad.South"` after Frame N's flush, one write). `ui.e2e.ts`: keyboard press first (keyboard Glyph), then `__pad.press(0)` from inside a rAF callback while a sampler records `state().frame` at injection and at the first Frame where the element's `data-device` is `gamepad`: difference ≤ 1.                                                                                                                                                                                                                                                                                                                                                      |
| 5 | `en` and `de` string tables with plurals and fallback pass unit tests; switching locale re-renders visible text                   | `message_format_test.ts`, `localization_test.ts` (en/de plural 0/1/2/5, `de-AT` → `de`, key missing in `de` → `en`, engine fallback, TAE9502 once), `apps/demo/src/strings_test.ts`; `localize_tree_test.ts` (one re-write per element after `setLocale`); `ui.e2e.ts` (pause open, `setLocale("de")`, Resume reads "Weiter" and the gear counter reformats within 2 Frames); `demo.e2e.ts` (Deutsch via the pause menu's Language Choice Stepper with ArrowRight, Resume reads "Weiter").                                                                                                                                                                                                                                                                                                                      |
| 6 | Overlay Slots respect safe-area insets at 360 × 640; touch targets ≥ 44 px                                                        | `ui.e2e.ts` in a 360 × 640 `isMobile`/`hasTouch` context with `Emulation.setSafeAreaInsetsOverride({ top: 47, bottom: 34 })`: `top-left` slot top ≥ 47, `bottom` slot bottom ≤ 606, no slot overflows the viewport, the touch stick and buttons lie inside the insets and overlap no slot's content box; landscape 640 × 360 with `{ left: 59, right: 59 }`; with the HUD and the pause menu open, every `button, [role=button], [role=slider], a[href], input, select` has `min(width, height) ≥ 44`; the same pause menu in German has `scrollWidth ≤ clientWidth` for every element of the Screen and the HUD; the touch pause button is visible. `index_html_test.ts` (both apps) for `viewport-fit=cover`.                                                                                                 |
| 7 | axe-core (or equivalent) check of the pause menu reports no violations                                                            | `ui.e2e.ts` and `demo.e2e.ts`: open the pause menu, `runAxe(page, { include: "[data-toy-slot='modal']", tags: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] })` → `violations.length === 0` **and** no `color-contrast` entry in `incomplete` (the content-sized toast and dev layers leave the menu text uncovered, §4.1, so contrast is decided, not skipped); helper `apps/sandbox/e2e/axe.ts`, `axe-core` 4.14.0 text import. The sandbox runs it twice, in the Diorama and the Storybook UI Theme (`setStyle storybook`), so both palettes are checked.                                                                                                                                                                                                                        |

Implementation note (integration, exit 7): axe leaves `color-contrast` "incomplete" for the SVG
`<text>` of keycap Glyphs and cannot decide it for any text drawn over SVG (a probe with axe 4.14.0:
over a `<path>` it reports an overlap, over an `<svg>` background or an HTML label laid over the SVG
it reports an "image node"). Only an HTML keycap would be measurable, which would change `<toy-glyph>`
and `ui.glyphs.svg` (§9.4). Both pause-menu checks therefore ignore undecided `color-contrast`
nodes that are `<text>` inside `<toy-glyph>`, and every other undecided contrast still fails.
The keycap contrast is held by unit tests instead: `glyph_templates_test.ts` (labels fill
`currentColor` over `--toy-glyph-bg`, which equals `--toy-color-panel` in both presets) and
`theme_variables_test.ts` (text on panel ≥ 4.5:1).

### 19.3 Other tests per package (beyond §19.1)

- ui: `ui_plugin_test.ts` (Resource, formats registered, Systems in phases), `ui_state_hash_test.ts`
  (engine; I4: two headless Games, one with 200 live Bound Values, equal State Hash for 300 Ticks),
  `glyph_templates_test.ts` (template cache keyed by control, style and set version),
  `layering_scan_test.ts` rules of §2 (incl. the dev gate rule), `vendor_terms_scan_test.ts`
  (glyph sources, String Tables, docs touched by M05 contain no entry of the deny-list),
  `localization/engine_strings_test.ts` and `engine/src/ui_strings_scan_test.ts` (I15).
- core: `packages/core/src/loop/hold_after_input_test.ts` (a Tick Hold taken by an `input`-phase
  System stops that Frame's Ticks in `advance`; `step(n)` unchanged), §11.2.
- input: `input_state_test.ts` and every existing input test pass unchanged after the stream-0
  split of `input_state.ts` (no behaviour change); `default_bindings_test.ts` (new defaults,
  contexts), `input_alloc_test.ts` extended, `gamepad_test.ts` (directional buttons with
  hysteresis), `apps/sandbox/src/replay_test.ts` unchanged (M02 recordings).
- engine: `create_game_test.ts` (ui/settings options, project `ui` merge, headless schedule without
  `engine.overlay`, browser-shaped schedule resolving), `automation_ui_test.ts`, `hello_level_test.ts`
  headless schedule, `check_production_bundle_test.ts` (new constants and markers).
- sandbox: the `check:bundle` dev-gate rules (§19.5), `apps/sandbox/e2e/dev_server.e2e.ts`
  (shard `ui`; the dev server's dependency scan succeeds with the app-local `.tsx`).

### 19.4 Playwright plan (`TOYART_E2E=1`)

New `apps/sandbox/e2e/ui.e2e.ts` (shard `ui`), one browser, one fresh context per step group,
sandbox preview build with automation,
`?level=platformerCourse&quality=low&automation=1&debug=1` (resolved `debug` installs the dev keys,
§16.1), 960 × 540 unless stated:

1. Mutation count (exit 1).
2. Pause via gamepad stub, then keyboard-only walk (exit 2; the walk crosses the Language and UI
   Theme Choice Steppers, where ArrowRight then ArrowLeft changes and restores the value, proving
   that no item traps the keyboard), axe on the pause menu in Diorama, then
   `runCommand("setStyle storybook")` and axe again in Storybook (exit 7).
3. Rebinding: before "Controls" is activated no request for the Preact Controls chunk has been made
   (`page.on("request")` records script URLs; the chunk name contains `rebinding_screen`); activating
   Controls makes exactly one such request; capture K, reload, persistence; conflict with E (exit 3);
   the Preact Controls Screen updates its cell.
4. Glyph switch timing (exit 4).
5. Locale switch to `de` with the pause menu open (exit 5); UI Theme to Storybook changes
   `--toy-color-primary`.
6. 360 × 640 portrait (with the German overflow check) and 640 × 360 landscape with CDP insets,
   44 px targets, touch controls inside the insets (exit 6).
7. Dev console: Backquote, `spawn prefab.gear 0 1 0` → `find({ with: ["prefabInstance"] }).length` grows by the
   Prefab's entity count (the sandbox `prefab.gear` has no `gear` Component; `spawn` preloads it,
   §15.1); dev tools panel F2: time scale slider to 0.5 → `state().timeScale === 0.5`; the wireframe
   toggle → `renderInfo().wireframe === true`; the physics-debug toggle → `physicsDebug() ===
   true`.

`apps/sandbox/e2e/dev_server.e2e.ts` (shard `ui`, ≈ 10 s): starts the sandbox dev server, loads the
page and the lazy Controls `.tsx`, and fails on "Failed to run dependency scan" in the server log.

Implementation note (stream G): the steps are split over `ui.e2e.ts` (exits 1, 2, 7, 3, 5) and
`ui_devices.e2e.ts` (exits 4, 6 and the dev tools), with shared helpers in `ui_page.ts`; both
match the shard prefix `ui`. Exit 7's axe runs in its own step (a fresh page) after the
keyboard walk. Exit 4 mounts a probe `<toy-glyph action="jump">` through `game.ui.mount` (the
sandbox exposes `game` in automation builds) and times the switch with a MutationObserver. Exit 6
allows one pixel in `scrollWidth ≤ clientWidth`, because the two are rounded separately.
`visual.e2e.ts` passes `ui=0` as well. The whole shard (build, both files, dev server) took about
45 s locally.

Helpers: `apps/sandbox/e2e/axe.ts` (`runAxe(page, { include, tags })`), `gamepad_stub.ts`
(`installGamepadStub(page)`: `addInitScript` defining `Navigator.prototype.getGamepads` and
`window.__pad.press(i)/release(i)/axis(i, v)`). `demo.e2e.ts` gains: title → Play with Enter;
Escape opens the pause menu; axe; ArrowDown to the Language stepper, ArrowRight to Deutsch →
"Weiter". `capture.e2e.ts` adds `ui=0` to its URL (§16.6).

### 19.5 Perf budgets and bundle rules

Benches report in the PR (reference machine; `deno task bench`); a number above its budget blocks
the merge until explained in the PR or fixed:

| Measure                                                                                    | Budget              | Bench                                                  |
| ------------------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------------ |
| `ui.flush` with the sandbox HUD, one open Screen and 10 anchors (fake DOM, PERF-01)        | ≤ 0.3 ms per Frame  | `packages/ui/src/bindings/flush_bench.ts`              |
| `ui.flush` with 1,000 unchanged primitive Bound Values                                     | ≤ 10 µs per Frame   | `packages/ui/src/bindings/flush_bench.ts`              |
| Locale switch with 100 bound texts (`setLocale` + the next flush, format + write)          | ≤ 2 ms              | `packages/ui/src/localization/localization_bench.ts`   |
| Compiling 200 messages (parse + compile, `en` engine and sandbox tables)                   | ≤ 3 ms              | `packages/ui/src/localization/message_format_bench.ts` |
| `input.poll` routing with 3 contexts on the stack and 40 Bindings                          | ≤ 0.02 ms per Frame | `packages/input/src/contexts/control_routing_bench.ts` |
| Routing recompile on push/release (40 targets, 5-deep stack)                               | ≤ 0.05 ms           | `packages/input/src/contexts/control_routing_bench.ts` |
| Pushing the sandbox pause Screen (mount 6 items, context, inert, localize) on the fake DOM | ≤ 2 ms              | `packages/ui/src/screens/screen_stack_bench.ts`        |
| 50 anchors, moving camera (fake projector)                                                 | ≤ 0.2 ms per Frame  | `packages/ui/src/anchors/anchors_bench.ts`             |

- **Bundle (`check_production_bundle.ts`):** `M03_EAGER_GZIP_BYTES` is replaced by
  `M04_EAGER_GZIP_BYTES` (the eager gzip bytes of both apps measured by stream E on the M04 merge
  commit before any M05 code, recorded in the PR), `ENTRY_GROWTH_BUDGET_BYTES = 18_000` (warning)
  and `ENTRY_GROWTH_CAP_BYTES = 25_000` (failure) over that base. Expected M05 eager growth ≈ 16 kB
  gzip (ui core ≈ 11 kB incl. `BASE_CSS` and the Glyph generator, input additions ≈ 2 kB, settings
  and the command registry ≈ 2 kB, engine String Tables ≈ 1 kB). New rules, checked on the real
  plain production build that `deno task build` just made (`check:bundle` runs right after it, so
  the dev gate of §15.2 is tested on actual bundler output, not on source):
  - **dev gate:** no emitted chunk of either app has a file name containing `mount_dev_panels`,
    `console_panel` or `dev_tools_panel`; `FORBIDDEN_STRINGS` adds `data-toyart-dev-console`,
    `data-toyart-dev-tools` and `Teleports the Player Character` (the `teleport` built-in's doc,
    standing for the built-in command module) for every chunk;
  - the Preact marker `dangerouslySetInnerHTML` appears in no eager chunk of either app and in no
    chunk of the demo (the demo imports the engine, so this also fails if the panel chunk leaks);
  - the signals marker `Cycle detected` appears in at most one chunk (single `@preact/signals-core`
    copy).
    `check_production_bundle_test.ts` unit-tests each rule on synthetic chunk lists (a panel file
    name, a marker in a lazy chunk). The positive side (the automation build does emit the panels) is
    the `ui.e2e.ts` console step.
- Lazy by construction: `@toyart/engine/preact` (only the sandbox Controls Screen and the dev panels
  import it, dynamically), the dev console and dev tools panel (dev-gated dynamic import),
  `axe-core` (tests only). Eager: the ui core, because the Overlay, Screens and loading screen are
  needed on the first Frame.

Implementation note (stream E): `M04_EAGER_GZIP_BYTES` = sandbox 268,866 B, demo 258,038 B
(plain `deno task build` of commit 675541c, the M04 merge plus docs, measured with `gzipSize`
over the eager chunks). `checkApp(app, distDir?)` is exported, and `check_production_bundle_test.ts`
also runs the dev-gate and Preact rules on the real build in `apps/*/dist` when that is a plain
production build (skipped without one or after the automation build of `deno task e2e`).

Implementation note (integration): the plain builds grew 53.8 kB (sandbox) and 54.7 kB (demo) gzip
over `M04_EAGER_GZIP_BYTES`, not ≈ 16 kB. A source-map breakdown of the sandbox's eager chunks
(each package's minified code gzipped on its own) gives ui ≈ 33 kB (97 kB minified: Screens and
navigation, localization and the message parser, the Glyph shapes, widgets, `BASE_CSS` and the
error catalog), input ≈ +8 kB (contexts, routing, rebinding, capture, presets), engine ≈ +8 kB
(settings, the command registry, automation and wiring) and both engine String Tables ≈ 3 kB.
The ui core alone is above the 25 kB cap, and this section keeps it eager (the Overlay, Screens
and loading screen serve the first Frame), so the cap could not be met by moving dialogs, speech,
capture or presets behind `import()` (together ≈ 4 kB, and `ui.speech`, `input.bindings.rebind`
and `captureNext` are synchronous APIs). `ENTRY_GROWTH_BUDGET_BYTES` is now 58,000 (warning) and
`ENTRY_GROWTH_CAP_BYTES` 62,000 (failure), so the check guards the measured size plus a little
room for fixes; M06 measures a new base on the M05 merge.

### 19.6 PERF-05 allocation gates (appended to `deno task test:alloc`)

`packages/ui/src/bindings/flush_alloc_test.ts` (1,000 unchanged primitive Bound Values, a still
UI Theme: 0 B per Frame after warm-up), `packages/ui/src/anchors/anchors_alloc_test.ts` (10 anchors,
moving Entities, fake projector: 0 B per Frame), `packages/input/src/contexts/contexts_alloc_test.ts`
(with `menu` and a `pass` context pushed: `glyphControl` and the routing of 20 keys through
`setButton`, `input.poll` and `input.latch`: 0 B; `contexts.push` itself is exempt because it returns
a fresh release function, I14).

Implementation note (stream F): the full-flush gates found per-flush allocations in stream C's
parts with nothing open: copies of the toast list (`[...toasts]`) and `realDelta` passed as a
double argument (boxed) to the speech and Screen evaluate hooks. Both now loop by index and take
the Frame info object, and both gates pass.

### 19.7 Layering test additions

`layering_test.ts`: `ALLOWED_PACKAGE_IMPORTS.ui = ["core", "input", "style", "assets"]`; the engine
static graph contains neither `preact` nor `@preact/signals`; `packages/ui/mod.ts`'s static graph
contains neither. `layering_scan_test.ts`: §2 scan rules.

### 19.8 CI impact (each job stays under 10 minutes)

| Job                              | Change                                                                          | Expected duration |
| -------------------------------- | ------------------------------------------------------------------------------- | ----------------- |
| deno (`deno task ci`)            | new unit tests (≈ 250 cases), alloc gates, codegen (two new schemas, catalog)   | 3m14s → ≈ 3m40s   |
| e2e `ui` (new shard, `only: ui`) | build both apps + `ui.e2e.ts` (≈ 100 s of tests) + `dev_server.e2e.ts` (≈ 10 s) | ≈ 3m05s           |
| e2e `rest`                       | `skip` adds `ui`; `demo.e2e.ts` +≈ 8 s                                          | ≈ unchanged       |
| e2e `capture-hello-quality`      | `capture.e2e.ts` adds `ui=0` to its URL (no time change)                        | unchanged         |
| others                           | unchanged                                                                       | ≤ 3m49s           |

`.github/workflows/ci.yml` gains `- { name: ui, only: "ui,dev_server", skip: "", visual: "" }`
and `rest`'s `skip` becomes
`"visual,style_transition,capture,hello,quality,platformer,assets,ui,dev_server"`;
`apps/sandbox/e2e/e2e_shards_test.ts` enforces that every e2e file runs in exactly one shard. No new visual baseline:
the sandbox UI Plugin is absent from every screenshot or capture e2e, because `main.ts` adds it only
when `?ui=0` is absent and outside `?view=split`, the visual runner and `capture.e2e.ts` pass
`ui=0`, and the split-view panes never get it (§16.6).

---

## 20. Implementation streams; doc, ADR and config changes; risks

### 20.1 Streams and file ownership

Merge order: **0 → (A, B, C, D, E in parallel) → F (after A, B, C, D) → (G, H in parallel, after E
and F) → I**. Files are disjoint; "after 0" means stream 0 creates the file and hands it over.
Stream 0 keeps `deno task ci` green from day 1 (the M02–M04 day-1 rules): every public export of
this document present with a working default (stubs return defaults, never throw "not
implemented"), the final schedule (§16.2) with stub System bodies, every format definition final
(`stringTable`, `glyphSet`, `settings`), every error template and its `docs/errors.md` heading,
the internal seams of §20.2, the new default Actions and contexts in `defaultInputOptions`, the
layering map entry, the engine `./preact` export, and the generated schemas/catalog for the new
formats.

| Stream                                        | Owns (creates or edits)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0 Skeleton**                                | `packages/ui/deno.json`, `src/ui_errors.ts` (final), every `src/**` part file as a stub (handed over), `preact/mod.ts` stub; the first versions of `mod.ts`, `src/ui_plugin.ts` and `src/ui_runtime.ts` (the final composition: every part created through a factory whose signature stream 0 fixes, so later streams fill their part files and never edit the composition; handed to A); `packages/input/src/input_names.ts`, `default_bindings.ts`, `bindings.ts` (types, `formatBinding`/`parseBindingString`), `input_errors.ts`, `input/mod.ts`, the behaviour-free split of `input_state.ts` into `input_state.ts` / `input_runtime.ts` / `input_runtime_devices.ts` (§2; done first, merged before stream B starts, existing tests unchanged), the `Input` type members of §8 (`contexts`, `bindings`, `releaseAll`, `captureNext`, `deviceVersion`, `defaultDevice`) with stub implementations; `packages/engine/preact.ts`, `deno.json`, `src/engine_errors.ts`, `src/game.ts` (types), `src/game_options.ts`, `src/project.ts` (`ui` field), `src/settings/settings_format.ts` (final), `src/catalog/error_catalogs.ts`, `errors_catalog_test.ts`, `layering_test.ts`/`layering_scan_test.ts`; `docs/errors.md` (range rows and every heading; nobody else edits it); `apps/sandbox/src/hello_level_test.ts` (headless schedule); regenerated `schemas/**` |
| **A UI core**                                 | `packages/ui/mod.ts`, `src/ui_plugin.ts`, `src/ui_runtime.ts` (after 0; the only stream that edits them; another stream that needs a composition change asks A), `src/bindings/**`, `overlay/**` (incl. `announcer.ts`), `dom/**`, `theme/**`, `anchors/**`, `testing/**`; the depth-colour hexes in `docs/art-style/diorama.md` and `storybook.md` (its theme test reads them, §6.2); render `projectEntity`/`projectPoint`/`setWireframe` (`packages/render/src/renderer.ts`, facade, backend files, `projection_test.ts`, `wireframe_test.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **B Input**                                   | `packages/input/src/contexts/**`, `src/bindings/**`, `input_runtime.ts`, `input_runtime_devices.ts`, `input_state.ts` (after 0), `input_slots.ts`, `resolve_input_options.ts` (`contexts`, `presets`), `devices/**` (incl. `isTextEntryTarget`, `KeyboardScope` in `device_targets.ts`, `deviceVersion`, `defaultDevice`, safe-area positions in `touch_controls.ts`, pointer lock only while gameplay is active), `input_plugin.ts`, `packages/input/README.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **C Screens and widgets**                     | `packages/ui/src/screens/**` (incl. `screen_focus.ts`, `pause_button.ts`, `.toy-focus-ring` handling), `src/widgets/**` (dialogs, toasts, speech, loading screen, HUD widgets, `choice_stepper.ts`), `world/src/level/level_control.ts` (`progress`) + `level_progress_test.ts`, `packages/core/src/loop/hold_after_input_test.ts` (new test only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **D Localization and Glyphs**                 | `packages/ui/src/localization/**`, `src/glyphs/**` (incl. `bind_glyph.ts`, `keyboard_labels.ts`), `packages/ui/strings/*.strings.json`, `vendor_terms_scan_test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **E Settings, console registry, CI plumbing** | `packages/engine/src/settings/**` (except the format file after 0), `src/dev/console/**`, `apps/sandbox/check_production_bundle.ts` (+ test, base measurement, dev-gate rules), root `deno.json` (`test:alloc` list, import map `axe-core`; nobody else edits it), `deno.lock`, `.github/workflows/ci.yml`, `apps/sandbox/e2e/e2e_shards_test.ts`, `tools/assets/import_documents.ts` (String Table check)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **F Engine integration, Preact, dev panels**  | `packages/engine/src/**` except settings, console, format and catalog files (`create_game.ts`, `browser_game_handle.ts`, `glue/ui_*.ts`, `automation_ui.ts`, `automation.ts`, `automation_style.ts` (`RenderInfo.wireframe`), `dev/debug_overlay.ts` mount target, `dev/debug_handle.ts`, `glue/level_fade.ts`, `dev/panels/**`, `resolve_options.ts`, `engine_preact_export_test.ts`, `ui_state_hash_test.ts`), `packages/engine/mod.ts`, `packages/ui/preact/**`, `packages/engine/README.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **G Sandbox**                                 | `apps/sandbox/**` except `check_production_bundle.ts` and `e2e_shards_test.ts` (`index.html`, `vite.config.ts`, `main.ts`, `toyart.project.ts`, `src/ui/**`, `src/split_view.ts`, `content/strings/**`, `e2e/ui.e2e.ts`, `e2e/dev_server.e2e.ts`, `e2e/capture.e2e.ts` (`ui=0`), `axe.ts`, `gamepad_stub.ts`, `src/ui/pause_screen_test.ts`, `index_html_test.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **H Demo**                                    | `apps/demo/**` (title, HUD, pause, Glyph Set, strings, tests, `demo.e2e.ts`, `demo_imports_test.ts` allow-list, `index.html` splash)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **I Docs and ADRs**                           | §20.3 (ADRs) and the §20.4 files not owned above: `CONTEXT.md`, `docs/features.md`, `docs/roadmap/m05-ui-layer.md` + `README.md` (feature status, exit-criterion proof links, CI durations), `docs/architecture/overview.md`, `docs/demo-game.md`, `docs/art-style/style-system.md`, `principles.md`, `packages/ui/README.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Cross-stream rule: a stream changes only its own files. Composition (`ui_runtime.ts`,
`ui_plugin.ts`, `packages/ui/mod.ts`) belongs to A after day 1 and engine wiring to F; the part
factories' signatures are fixed by stream 0 in §20.2, so C and D need no composition edit.

### 20.2 Internal seams fixed by stream 0

- `UiRuntimeInternal` (ui): `attachOverlay(root: UiElement, window: { customElements: CustomElementRegistry }): void`
  (writes the reduce-motion attribute, builds the structure, attaches queued Screens, then queued
  mounts), `detachOverlay(): void`, `setProjector(p: UiProjector | null): void`,
  `setLoadingSource(read: () => Readonly<LoadProgress> | null): void` (the only loading input; ui
  never reads `LevelControl`), `setReduceMotion(on: boolean): void`,
  `pointerLockLost(cause: "player" | "engine"): void`, `fullscreenLeft(): void`,
  `windowBlurred(): void`. (No device seam: ui reads `input.device`, `input.deviceVersion` and
  `input.defaultDevice`.)
- Part factories (ui, fixed in `ui_runtime.ts` by stream 0): `createOverlay`, `createBindings`,
  `createTheme`, `createAnchors` (A); `createScreens`, `createToasts`, `createDialogs`,
  `createLoadingScreen` (C); `createLocalization`, `createGlyphs` (D), each
  `(deps: UiPartDeps) => Part` with `UiPartDeps = { world, input, style, assets, document, schedule,
  overlay }`.
- `InputRuntime` (input, `input_runtime.ts` after the split): `setRouting()` recompile entry used by
  contexts and bindings, `assertRoutingChangeAllowed(operation: string)` (TAE3017 when `world.phase`
  is a Tick phase), `suppressHeldControls()`, `releaseForBlur()` (§8.3: keys and mouse up, gamepad
  and touch suppressed), `beginCapture(options, resolve)`, `endCapture()`, `cancelCapture()`.
- `attachDevices` option `keyboardScope?: KeyboardScope` (input, §8.7), passed by engine glue.
- `SettingsStoreInternal` (engine): `attach(game: { ui; input; haptics; style; renderer? })`,
  `flushToStorage()` (called by `engine.settingsSave` and `pagehide`, no-op while not persistent).
- Fake DOM (`packages/ui/src/testing/fake_dom.ts`): `FakeUiDocument`, `FakeUiElement` (attributes,
  classList, style properties, children, `inert`, `focus`, `closest`, `writes` counters per kind),
  `FakeUiText` (`data`, `writes`) — every stream's tests use it from day 1; `ui_test_kit.ts`
  `advanceFrames` (§3.4).

Implementation note (stream 0): `UiPartDeps` also carries `options` (the resolved `UiOptions`:
`defaultLocale`, `locale`, `loadingScreen`, ...) and `ui` (the composed runtime, late-bound: parts
call it from methods and flush hooks, never in a factory body, e.g. a toast announcing or a Screen
localizing its root). `createOverlay` takes `UiCoreDeps = Omit<UiPartDeps, "overlay">`, and A's
writers are one more factory, `createWriters`. Parts join the flush through `UiFramePart`
(`evaluate(frame)`, `read()`, `write()`, `dispose()`, `bindings/flush.ts`), walked in the order
the composition lists them. `attachOverlay`'s `window` may be null (the headless fake root defines
no custom element); the engine reaches the seams through `uiRuntimeInternal(ui)`, exported from
`@toyart/ui` with the `UiRuntimeInternal` type (which adds `flushFrame`, `navigateFrame`,
`boundWrites` and `dispose` for the Systems, automation and teardown). On the input side
`endCapture(binding)` resolves the pending capture with the pressed control,
`setDefaultDevice(device)` is the attachDevices entry for `defaultDevice`, `ResolvedInputOptions`
carries the resolved `contexts` and `presets`, and `CaptureOptions.pointerTarget` is typed
`EventTargetLike` (input never imports ui; a `UiElement` satisfies it).

### 20.3 New ADRs (next free number 0051)

| ADR                                     | Decision                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0051 UI state is pulled once per Frame  | Bound Values (`bind(selector)` / `bind(query, selector)`) evaluated by one postRender flush with read and write passes; no signals library or rAF in the core; Preact as a thin adapter exported as `@toyart/ui/preact` and, for Games, `@toyart/engine/preact` (refines ADR 0012's export path).                                        |
| 0052 Binding Contexts own their Actions | One context per Action/Axis, `block`/`pass`, release-and-suppress on switch through slot liveness and cursor sync in both views, no routing change inside Tick phases (TAE3017), Screens push contexts; conflicts as data; canonical Binding strings; vendor-neutral position-based Glyphs and structured Glyph Sets (refines ADR 0019). |
| 0053 Local settings are a Data Document | `settings` v1 in `localStorage`, migrated like ADR 0042 documents, defaults on any failure, write-back for Bindings and locale, Account mirroring in M06.                                                                                                                                                                                |
| 0054 String Tables and an ICU subset    | Per-locale `stringTable` documents, in-house message subset, per-key fallback chain, explicit `Intl` locales, declarative `data-toy-text`.                                                                                                                                                                                               |
| 0055 Error codes for `@toyart/ui`       | TAE94xx–95xx carved out of digit 9 (supersedes ADR 0027's first-digit rule for ui, like ADR 0038 did for procgen); 96xx–97xx reserved for the editor.                                                                                                                                                                                    |

### 20.4 Doc and config updates

- `CONTEXT.md` new terms (definition + _Avoid_): **Bound Value** (a selector over game state and its
  last result, re-evaluated once per Frame; _Avoid_: binding (that is input), observable, signal),
  **UI Cell**, **UI Theme** (the `--toy-*` CSS custom properties written from the Style Vector;
  _Avoid_: theme alone, skin), **Screen** and **Screen Stack** (_Avoid_: page, view, menu state),
  **Focus Group**, **Active Device** (the Frame-current `input.device` that drives Glyphs and UI
  hints; _Avoid_: last device, current device (for Tick code use Tick Device)), **Glyph Set**,
  **String Table** (_Avoid_: translation file, language pack), **Binding Preset** (_Avoid_: layout,
  scheme), **Local Settings** (_Avoid_: preferences, config), **Console Command** (_Avoid_: cheat,
  dev command), **Dev Tools Panel**, **Choice Stepper** (a menu control that steps through a few
  values with left/right; _Avoid_: dropdown, select), **Toast**, **Loading Screen** (the overlay
  panel shown during a Level load; it is not a Screen: it is not on the Screen Stack and pushes only
  `blocked`), **Anchor** (an Overlay element following an Entity's or a World Position's projection;
  _Avoid_: billboard, world label), **Safe Area**. Updated: **Overlay Slot** (the eleven names;
  "anchor" removed from its _Avoid_ list, since Anchor is now its own term), **Glyph** ("…on the
  Player's Active Device", mentions Glyph Sets), **Binding Context** ("a named, stackable owner of
  Actions and Axes; the top active one consumes the controls it binds, `block` hides the contexts
  below, `pass` lets unbound controls through").
- `docs/features.md`: INP-08 wording: "common gamepad face-button layouts (position-based and
  numbered; Games add their own Glyph Sets)". `features.md` has no status column ("Implementation
  status is tracked per milestone"), so no status is written there.
- `docs/roadmap/m05-ui-layer.md` + `README.md` table: status, a **Feature status** table in the M04
  format, verification record, open issues; deliverable line "`packages/ui/preact` binding (Games:
  `@toyart/engine/preact`)". Partial features are recorded as such, not as done:
  A11Y-01 "Implemented for keyboard/mouse and gamepad, with `keyboardLeftHand`,
  `keyboardRightHand` and `gamepadLeftHalf` presets; touch rebinding deferred to M18 (INP-15)";
  CORE-18 "Implemented locally (`settings` v1); audio volumes M14, Account mirroring M06";
  INP-07 "Implemented with local persistence; Account persistence M06 (SRV-09)";
  UI-10 "Implemented with explicit focus groups; spatial navigation between arbitrary elements
  deferred (§21)". The other 20 M05 features: "Implemented".
- `docs/architecture/overview.md`: `ui --> core, input, style, assets`; ui Systems (`ui.navigation`
  input phase, `ui.flush` postRender); Game code imports `@toyart/engine`, `@toyart/engine/vite`,
  `@toyart/engine/preact`.
- `docs/demo-game.md`: import rule names the three subpaths; M05 slice marked done; controls table
  says `pause` is an engine default.
- `docs/errors.md` (stream 0): range rows and every new heading. `docs/art-style/style-system.md`:
  the UI Theme writer and the derived tokens; `principles.md` §11.1 token table gains
  `--toy-color-<key>-depth`, `--toy-color-on-danger|success|warning`, `--toy-safe-*`,
  `--toy-gutter`, and the button rule "bold, ≥ 20 px". `diorama.md` / `storybook.md` depth hexes
  (stream A, §6.2).
- Package READMEs: `packages/ui/README.md` (stream I: rewritten, correct slot names, the Vite JSX
  lines of §14, gamepad activation note of §11.5), `packages/input/README.md` (stream B: "Later"
  items done), `packages/engine/README.md` (stream F: settings incl. multi-tab behaviour, commands,
  preact subpath).
- `deno.json` (stream E): import map `"axe-core": "npm:axe-core@4.14.0"`; `test:alloc` list; no
  other new dependency.

### 20.5 Risks carried into implementation

| Risk                                                                                 | Mitigation                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The first Escape under pointer lock never reaches the page                           | `openOn(…, { onPointerLockExit: true })` default; sandbox and demo use `pointerLock: "off"` today.                                                                                                                                                                                                                                                                              |
| `focus({ focusVisible })` unsupported in some browsers                               | Navigation always adds `.toy-focus-ring` on keyboard and gamepad focus moves; base CSS draws the ring for `.toy-focus-ring:focus` as well as `:focus-visible` (§4.3).                                                                                                                                                                                                           |
| Eager bundle growth above 18 kB                                                      | Widgets are separate modules (tree-shaken when unused); dialogs/speech can move behind `import()` without API change if the cap is approached.                                                                                                                                                                                                                                  |
| A second Preact copy in a Game outside the repo layout                               | Documented in `packages/ui/README.md`; the e2e Preact check and the single-chunk marker rule guard the repo apps.                                                                                                                                                                                                                                                               |
| `navigator.keyboard.getLayoutMap` is Chromium-only (and empty in the headless shell) | Keycap labels fall back to the physical code's label; the layout path is unit-tested with a fake map (§9.3).                                                                                                                                                                                                                                                                    |
| The optimizer JSX key of §14 differs in Vite 8.3.8                                   | `dev_server.e2e.ts` fails loudly; the documented fallback (`optimizeDeps.entries` excluding app `.tsx`) keeps pre-bundling on.                                                                                                                                                                                                                                                  |
| A future Vite stops folding the inline dev gate                                      | `check:bundle` fails on the panel chunk name and markers (§19.5) before anything ships.                                                                                                                                                                                                                                                                                         |
| Theme writes during long Style Transitions on mobile                                 | Writes only on value change, overlay subtree only; measured in the flush bench.                                                                                                                                                                                                                                                                                                 |
| Players stuck with an unusable binding (e.g. `menuConfirm` unbound)                  | The engine-wide menu safeguard (§8.4) refuses, in every changing method, any change that leaves `menuConfirm`, `menuBack`, `menuUp` or `menuDown` without a Binding on a device kind that had one, so keyboard-only and gamepad-only Players always keep menu control; capture cancels with Escape or Start; the sandbox "Reset all" is a focus-group item behind `ui.confirm`. |

---

## 21. Deferred to later milestones

| Item                                                                                                                                         | Milestone                                 | Seam left in M05                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account mirroring of settings and Bindings (SRV-09, A11Y-11 "before the first Frame" from the Account)                                       | M06                                       | `SettingsStore` + `SettingsStorage`; settings already load before the first Frame locally                                                                                                                                                                      |
| Connection status screens (UI-17), `net.json` command, Net JSON toggle                                                                       | M09                                       | Screen Stack, reserved command name, disabled panel row                                                                                                                                                                                                        |
| Editor UI on the Overlay (ADR 0022)                                                                                                          | M08                                       | `@toyart/ui/preact`, `editor` context reserved, `dev` layer, scoped `BASE_CSS`                                                                                                                                                                                 |
| Audio volumes in settings, UI sounds (`uiClick`, `plink`, `paperRustle`), menu music lift                                                    | M14                                       | `settings` formatVersion 2 migration; Screen push/pop and button activation are the hook points                                                                                                                                                                |
| Subtitles (A11Y-05)                                                                                                                          | M14                                       | String Tables, `toast`/`modal` slots                                                                                                                                                                                                                           |
| Default screens (UI-04) and settings screens (UI-15)                                                                                         | M16                                       | sandbox/demo screens are the groundwork; `ui.dialog`, focus groups                                                                                                                                                                                             |
| On-screen touch controls restyled by the UI Theme (INP-10), touch layout customization (INP-15), touch rebinding (the rest of A11Y-01)       | M18                                       | `touch` layer, `Touch.*` Glyphs, safe-area positions                                                                                                                                                                                                           |
| Text scaling (A11Y-03), high contrast (A11Y-08), colorblind palettes (A11Y-02), the in-game reduced-motion toggle UI (A11Y-04)               | M18                                       | `settings.accessibility` (reduceMotion already persisted), theme variables, rem-based text tokens (§4.3)                                                                                                                                                       |
| A start-up loading screen (visible during `start()`)                                                                                         | with a start() order change, if needed    | `setLoadingSource`, queued Screens; a static `index.html` splash today (§12.5)                                                                                                                                                                                 |
| Self-hosted Fredoka / Nunito / Atkinson Hyperlegible fonts                                                                                   | M16 (with UI-04)                          | `--toy-font-*` variables with `system-ui` fallbacks                                                                                                                                                                                                            |
| Right-to-left localization                                                                                                                   | out of scope (features.md)                | `lang` on the Overlay root                                                                                                                                                                                                                                     |
| Spatial navigation between arbitrary elements                                                                                                | later, if focus groups prove insufficient | `FocusGroup.move`                                                                                                                                                                                                                                              |
| Per-Player input and Binding Contexts for local co-op on one shared camera (several Players on one device; true split-screen is not planned) | M20                                       | `GamepadAdapterOptions.acceptPad` (one adapter per Player reads only its pads; default all pads, §8.6); `@toyart/ui` reads input only through `resolveUiInput(world)` (`packages/ui/src/ui_input.ts`), so menus and Glyphs can follow the Player who owns them |
| DEV-08 frame-time graph, network stats, Chunk states                                                                                         | with their features                       | `dev` layer                                                                                                                                                                                                                                                    |
| A default occlusion test for anchors                                                                                                         | later                                     | `AnchorOptions.occluded` callback                                                                                                                                                                                                                              |
