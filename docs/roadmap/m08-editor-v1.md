# M08 Editor v1

**Status:** in progress · **Depends on:** [M02](m02-physics-and-controllers.md), [M06](m06-server-foundations.md) · **Features:** 22 · [Roadmap](README.md)

## Goal

Press F1 in a running Game to enter Edit Mode: simulation pauses, Entities can be selected, moved,
inspected and turned into Prefabs, every change is undoable, and Levels save to the server. Pressing F1
again resumes play from the edited state.

## Why now

From here on content is authored, not hand-written. Procedural Recipes (M11, M12), Open World editing
(M13) and the starter games (M16) all extend this editor; its schema-driven inspector also validates the
Component schemas from M01-M04 against real use.

## Scope

| Area              | Feature IDs                                    | Notes                                                                                                              |
| ----------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Shell and loading | EDT-01, EDT-02, EDT-14, EDT-18, PERF-09        | Lazy load on F1, play controls + restore pre-play state, shipping policy, command palette (Ctrl+K), code splitting |
| Level editing     | EDT-03, EDT-04, EDT-05, EDT-15, EDT-25, REN-25 | Picking, gizmos with 0.25 m / 15° snapping and 2.5D axis lock, hierarchy, editor camera, side-scroller layer tools |
| Data editing      | EDT-06, EDT-08, EDT-12, EDT-16, EDT-17, EDT-19 | Schema-driven inspector, Prefab editing, undo/redo, style editor, physics editing, editor extensions               |
| Content and save  | EDT-07, EDT-13, EDT-22, EDT-24, EDT-26         | Asset browser with upload, save with revision check + diff, problems panel, Level management, Behavior hot reload  |

## Deliverables

- `packages/editor` (Preact + `@preact/signals`), loaded with a dynamic `import()` from `@toyart/engine`.
- Prebuilt editor bundle added to the `ToyArtEngine.Client` package (DIST-02).
- Playwright suite `editor_e2e` running against the sandbox and the M07 template Game.

## Exit criteria

- The production build's initial bundle contains no editor code; F1 loads the editor chunk on demand.
- Entering Edit Mode stops ticks; Play resumes; stopping a test run restores the pre-play state exactly
  (deep-equal World dump).
- 100 random edits followed by 100 undos return a World deep-equal to the start; a gizmo drag is one undo step.
- E2E: open editor, box-select two props, move them 2 m with snapping, save, reload the page: props are at
  the new positions and, in Development, the Level JSON in `content/` changed.
- Saving with a stale revision shows a diff and offers merge or overwrite.
- A production build without the opt-in contains no editor; with the opt-in, entering Edit Mode requires
  the `editor` role.
- Editing a Behavior's TS file re-registers it without losing unsaved Level edits.
- The inspector renders every built-in Component without custom code.

## Demo

In the template Game, press F1, create a new side-scroller Level, place Prefabs on the XY plane with
cutout background layers, tweak the Style Preset Blend, save, press F1 and play the result.

## Dependencies

M06 (asset and project storage, roles), M02 (physics editing, cameras), M05 (overlay, Binding
Contexts), M04 (Levels, Prefabs, schemas). M07 lets the editor be verified inside a real Game.

## Risks / open questions

- Scope creep: anything not listed here waits for M11-M13 or the Should list.
- three.js `TransformControls` with `WebGPURenderer`: reuse or write minimal gizmos.
- Editor and game UI share one page: keep editor CSS scoped and its Binding Context on top.
- Undo history vs server saves: undo stays local; saving does not clear history.

## Related ADRs

[0022](../adr/0022-in-place-lazy-loaded-editor.md), [0012](../adr/0012-html-css-ui-with-preact-editor.md),
[0006](../adr/0006-code-first-authoring-with-json-assets.md)
