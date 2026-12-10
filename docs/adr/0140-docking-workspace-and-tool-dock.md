# 0140. The editor is a docking workspace of versioned Workspace Layouts; engine tools dock in it or in the Tool Dock

- Status: Accepted
- Date: 2026-12-10

## Context

The M08 editor had three fixed docks. Each panel declared its dock, and the only things stored in
one global `localStorage` key were sizes and visibility. The F2 Dev Tools, the console, the network
section and the F3 overlay were separate engine surfaces with their own styles. They floated over
the editor when both were open. Game Developers expect to arrange panels, keep a layout per task,
and find the engine's diagnostics as panels.

## Decision

- **Model.** Three docks (left, right, bottom) around the viewport. Each dock holds tab groups
  split along its long axis, and each group has tabs. Floating windows are not in v1.
- **Data.**
  - A **Workspace Layout** names an arrangement.
  - The **Workspace State** stores the active layout, each layout's arrangement, the Studio
    variant and small view preferences.
  - The State is a versioned Data Document in `localStorage` per Project, with migrations,
    validation and a fallback to defaults. The M08 key is migrated once.
- **Layouts.** `level`, `terrain` and `debug` are built in. Games add more through
  `EditorExtension.workspaceLayouts`, and a reset command restores a layout's definition.
- **Interaction.**
  - Pointer drag of tabs onto tab strips (join), group edges (split) or empty docks.
  - A keyboard "Move to dock" menu with the same results, for accessibility.
- **Engine tools as panels.**
  - The engine gives the editor `HostToolPanel`s through the Editor Host. The editor still never
    imports the engine (M08).
  - In Edit Mode they dock in the workspace. Outside Edit Mode, the same panel implementation
    mounts in the **Tool Dock**, a small Studio-themed dock in the `dev` layer.
  - Their hotkeys work in both hosts, and a panel lives in one host at a time.

## Consequences

Positive:

- One place for every engine panel, with one look and one set of hotkeys.
- Layouts are data: they survive reloads, migrate with a version, and reset to a known state.
- Production builds still drop the editor and the tools entirely.

Negative:

- Docking is a known source of edge cases. The reducer is pure and heavily unit-tested, and only
  one drag behaviour is covered by e2e.
- Two hosts for tool panels means their mount code must not assume the editor exists.

## Alternatives considered

- **A general recursive split tree (any panel anywhere, the viewport movable).** More freedom than
  v1 needs, and much harder to make keyboard-accessible.
- **A third-party docking library.** None fits Preact, our token CSS and our test seams without
  pulling in a framework.
- **Keep the dev tools as overlays.** It keeps three styles and overlapping surfaces.
