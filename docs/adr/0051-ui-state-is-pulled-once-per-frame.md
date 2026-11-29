# 0051. UI state is pulled once per Frame

- Status: Accepted
- Date: 2026-11-29
- Supersedes: only the Game-facing import path of the optional Preact binding in
  [ADR 0012](0012-html-css-ui-with-preact-editor.md): Games import `@toyart/engine/preact`, engine
  packages and the editor keep `@toyart/ui/preact` (everything else in 0012 stands).

## Context

UI-02 asks for framework-agnostic bindings from Components and Resources to the DOM that update
"only when values change, at most once per frame". Game state lives in Components and Resources
written by Tick Systems that know nothing about UI; a Frame runs 0 to 5 Ticks. The M05 probes
measured the candidates on the reference machine: writing on every change made 3 DOM writes per
Frame at 3 Ticks per Frame; a microtask flush ran once per browser task, so input events added
flushes; a `requestAnimationFrame` flush requested on change showed values one Frame late; a flush
inside the engine's own Frame after render showed them with no lag. Evaluating 100 unchanged
selectors cost 1.1 µs per Frame, 1,000 cost 5.7 µs. Interleaving DOM reads and writes for 200 bound
elements forced 6,001 layouts in 30 Frames; a read pass followed by a write pass forced 31. ADR 0012
expected `@preact/signals` to map onto game-state bindings, and the roadmap warns that the Preact
binding must stay a thin adapter, not a second API.

## Decision

- **Pull, not push.** A **Bound Value** (`ui.bind(selector)` or `ui.bind(query, selector)`) is a
  selector over the World plus its last result. Selectors read Components and Resources directly;
  nothing in game code calls `set()`. A **UI Cell** (`ui.cell(initial)`) holds UI-owned state such
  as a selected tab; game state that is saved or hashed never lives in cells.
- **One flush per Frame, after render.** The System `ui.flush` (phase `postRender`, after
  `input.haptics`, label `ui`) evaluates every live selector once in registration order, compares
  with `Object.is` or a given equality and runs watchers only on change. It runs three passes:
  evaluate (no DOM access), read callbacks (`ui.schedule.read`, anchor measurements), write
  callbacks (watchers, `ui.schedule.write`). Headless `step(n)` runs the frame phases once, so the
  rule holds in tests too; UI timers run on real time, which `advance(seconds)` drives.
- **No scheduling of its own.** No module of `@toyart/ui` calls `requestAnimationFrame`,
  `queueMicrotask`, `setTimeout` or `setInterval`, and no signals library sits in the core (a scan
  test enforces both). Every higher feature (DOM writers, localized text, `<toy-glyph>`, the UI
  Theme, anchors, toasts, the loading screen, HUD widgets) is built from Bound Values.
- **UI never changes simulation state through Components.** Selectors are pure reads; UI changes
  the Game only through public APIs (`input`, `time`, `style`, `level`, `commands`, `settings`). A
  Game with live bindings has the same State Hash per Tick as one without.
- **Preact is a thin adapter.** `packages/ui/preact/mod.ts` exports five names (`UiProvider`,
  `useUi`, `useBound`, `boundSignal`, `mountPreact`): a Bound Value's watcher sets a signal inside
  the flush, so Preact re-renders at most once per Frame. It is exported as `@toyart/ui/preact` and
  re-exported unchanged as **`@toyart/engine/preact`**, the only path Game code uses, so the rule
  "Games import `@toyart/engine` and its public subpaths" holds. `@toyart/engine`'s static graph
  never contains Preact; a Game that never imports the subpath ships no Preact bytes.

## Consequences

Positive:

- A counter that changes every Tick writes the DOM at most once per Frame, with no lag and no
  layout thrash; a value that never changes costs one function call per Frame and writes nothing.
- Tick Systems stay unaware of UI, and the State Hash, Input Recordings and headless tests are
  unaffected by UI.
- The core runs headless under `deno test` with injected fake DOM targets; Playwright covers the
  real browser.
- Preact and plain DOM code share one primitive, so the Preact binding cannot drift into a second
  state model.

Negative:

- Every live selector runs every Frame, even when nothing changed; a Game with thousands of Bound
  Values pays microseconds per Frame that a dirty-tracking store would not.
- Selectors must be pure and cheap; an expensive selector costs every Frame (`ui.bind` warns with
  TAE9401 only when a selector throws or changes the World).
- UI reacts in the Frame after the Tick that changed the state, never mid-Frame.

## Alternatives considered

- **A signals store (`@preact/signals-core`) as the core.** Push graphs need every write site to
  call `set()`, but game state is written by Tick Systems through plain field writes.
- **Flushing in `requestAnimationFrame` or a microtask.** One Frame late, or extra flushes per input
  event.
- **Dirty flags or change detection on Components.** Touches every System and the hash path to save
  about a microsecond.
- **A widget kit with reactive props as the primary API.** A second reactive framework next to the
  Preact binding and a large public surface; M05 ships primitives, writers and optional HUD
  factories instead.
- **Games importing `@toyart/ui/preact` directly.** Breaks the public-API rule of the demo and the
  template; the engine subpath re-exports the same module.
