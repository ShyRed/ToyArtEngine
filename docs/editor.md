# The in-game editor

Press **F1** in a running Game to edit its Level in place: select Entities, move them with Gizmos,
change their Components in the inspector, make Prefabs, and save the Level to the Game server.
Press F1 again to play what you built. Terms follow [CONTEXT.md](../CONTEXT.md); the binding API is
the [M08 runtime API contract](architecture/m08-runtime-api.md), and the package is
[`@toyart/editor`](../packages/editor/README.md).

## Open the editor

The editor is available in dev builds (`deno task dev`, `dotnet run --project Server` in a Game)
and in automation builds. Press **F1**: the first press loads the editor (a separate chunk, so
the Game's own bundle stays small), then the Game enters **Edit Mode**.

- F1 works everywhere in the editor except the command palette's text field. In Play Mode it is
  ignored while a Game text field has focus.
- Without a Game server (for example `deno task dev:vite`), or while nobody is signed in, the editor
  opens on the Level document the Game loaded, but Save, Level management and upload are
  disabled and show [TAE9606](errors.md#tae9606). The documents and uploads routes need a signed-in
  Account (in Development every Account, guests included, may edit).
- Code can do the same: `game.editor.open()`, `close()`, `toggle()`, and `game.editor.mode`
  (`"play"` or `"edit"`).

## Edit State and Test Runs

Edit Mode does not edit the game you were just playing. Entering it reloads the current Level from
its authored document, with the Level Script **not** run, and holds Ticks. That World is the
**Edit State**: the Level as authored plus your unsaved edits. Whatever happened while playing (a
moved Player, collected pickups) is discarded, so it can never end up in a save
([ADR 0063](adr/0063-edit-mode-edits-the-authored-level.md)).

To try your changes, start a **Test Run**:

| Control                       | What it does                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------ |
| F1 or Play (Ctrl+P)           | Starts a Test Run: the Edit State is remembered, the Level Script runs, Ticks run                |
| Play from here (Ctrl+Shift+P) | The same, with Entities that use the spawn point placed at the point under the view's centre     |
| Pause / Resume, Step          | Pause the Test Run, or run one Tick while paused                                                 |
| Time scale                    | 0.1, 0.25, 0.5, 1, 2 or 4; the previous scale comes back when the Test Run stops                 |
| F1 or Stop                    | Stops the Test Run and restores the Edit State exactly; your unsaved edits and undo history stay |

During a Test Run the panels hide and only a small play bar stays at the top. Edit Mode itself has
no Step, because a Tick would change the Edit State.

One thing to know: Behaviors that set up state in their own spawn hooks still run when the Edit
State loads, so that state is part of what you see. Saving writes only the keys a document
already authors (or that you changed), so runtime fields of Behaviors do not leak into the Level
file.

## The screen

| Area        | Contents                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Toolbar     | Tools, world/local space, snapping, views, Play and Play from here, the Level menu (Level ▾), Save (with a dot when unsaved), problem counts, palette |
| Left dock   | Hierarchy, Levels, Layers (side-scroller Levels), Kit Pieces                                                                                          |
| Right dock  | Inspector, Style, Physics, Level settings                                                                                                             |
| Bottom dock | Assets, Problems                                                                                                                                      |

Docks resize and collapse (a collapsed dock keeps only its row of tabs); which panels are open is
remembered per browser. The Game's own UI stays visible under the editor but receives no input
while you edit.

## Select

- **Click** an Entity in the view to select it. A click on a part of a Prefab instance selects
  the instance; hold **Alt** to select the part itself.
- **Shift+click** adds to the Selection, **Ctrl+click** toggles one Entity.
- **Drag on empty space** to box-select (Shift adds). **Esc** clears the Selection, **Ctrl+A**
  selects all.
- The palette commands "Select by name…" and "Select with Component…" and the hierarchy search
  select by text.

The last selected Entity is the primary one: the inspector shows it and Gizmos pivot around it.
Entities without a Stable ID (spawned by code) are shown greyed in the hierarchy and cannot be
selected or edited.

## Move, rotate, scale

| Key | Tool or toggle                                                |
| --- | ------------------------------------------------------------- |
| Q   | Select                                                        |
| W   | Move                                                          |
| E   | Rotate                                                        |
| R   | Scale                                                         |
| X   | World or local space                                          |
| G   | Snapping on or off (hold Ctrl while dragging to skip it once) |

Snapping is on by default: 0.25 m for moves, 15° for rotations and 0.1 for scale. The Level's
Perspective locks the axes: a **side-scroller** Level moves on X and Y, rotates around Z and scales
X and Y; a **top-down** Level moves on X and Z and rotates around Y; a **full 3D** Level uses all
three axes. The centre handle moves on the editing plane (XY at the active layer's depth in a
side-scroller, otherwise the XZ plane through the pivot).

All selected Entities move by the same amount and rotate and scale about the primary one. One drag
is one undo step; **Esc** during a drag cancels it.

## Camera

| Input                      | Action                                                                 |
| -------------------------- | ---------------------------------------------------------------------- |
| Right drag                 | Look around; with it held, WASD and Q/E fly (Shift is faster)          |
| Middle drag                | Pan                                                                    |
| Wheel                      | Dolly toward the cursor                                                |
| Alt + left drag            | Orbit the Selection (or the point under the cursor)                    |
| F                          | Frame the Selection                                                    |
| Numpad 7 / 1 / 3, Numpad 5 | Top, Side, Front (orthographic) views; toggle perspective/orthographic |

The editor camera starts from the Game camera: a side-scroller opens in the orthographic Side view
at the same height, top-down and 3D Levels at the Game camera's pose. It is a View Override, not
an Entity, so it is never saved; a Test Run plays through the Game camera and the editor view
comes back when it stops.

## Hierarchy and inspector

The **hierarchy** lists Entities with a Stable ID in document order, children under their parent
and Prefab instances as one foldable node. Rename with a double-click or **F2**, drag to reorder
or reparent (the world position stays), **Ctrl+D** duplicates (new Stable IDs, offset by one snap
step), **Delete** deletes with children. The search box filters by name, Stable ID or Component
(`c:transform`).

The **inspector** is generated from the Component schemas, so every Component works without
custom code: numbers and ranges with units, toggles, text, enums, colours (the active Style's
palette slots or a hex value), vectors, rotations as degrees, Asset ID pickers filtered by type,
Entity references (pick in the view or the hierarchy), lists, records and variants. Invalid input
stays in the field, marked, with its TAE code as a tooltip. **Add Component** lists every
registered Component the Entity lacks, Behaviors first; each Component has a remove item.

## Undo

**Ctrl+Z** undoes, **Ctrl+Shift+Z** or **Ctrl+Y** redoes. Every change in the editor is an
Editor Command: a gizmo drag, a slider drag or typing into one field is one step. The history is
unlimited until you open another Level or reload the page, and saving does not clear it.

## Save

**Ctrl+S** (or Save) writes the Edit State as the Level document through the Game server. It
needs the Game server, a signed-in Account and a Level that comes from a document (not one
defined in code). Saving keeps you in Edit Mode and keeps the undo history.

- **In Development** the server writes the Game's Content Folder (`client/content/` in a Game,
  `apps/sandbox/content/` in the engine repo), so a save changes the JSON file and shows up in
  git.
- **In Production** (a shipped editor) the files shipped with the Game are the read-only base and
  saves are stored by the server as newer revisions.

The saved file is canonical JSON: the same Level saved without changes is byte-identical, and an
edit changes only the values it touched.

### Conflicts

Every save sends the revision the editor loaded. If someone (or another tab, or a text editor on
the file) changed the document since, the save stops with [TAE9602](errors.md#tae9602) and the
**conflict dialog** shows what they changed and what you changed, grouped by Entity:

- **Merge** combines both when they changed different things. Where both changed the same value,
  pick "keep mine" or "take theirs" per value. The merged result becomes the Edit State (one undo
  step) and is saved.
- **Overwrite** saves your version over theirs.
- **Cancel** changes nothing; your edits stay unsaved.

### Drafts

While there are unsaved edits, the editor stores a **Draft** in the browser every 30 seconds and
when the page is hidden or reloaded. The next time you enter Edit Mode on that Level, it offers to
restore the Draft or discard it, also after a reload or a crash; when the Level changed on the
server since, the offer says that restoring and saving replaces those changes. A successful save
deletes the Draft. Drafts stay in this browser
and never reach the server ([ADR 0066](adr/0066-editor-saves-with-client-side-merge-and-drafts.md)).

## Levels

The **Level ▾** menu lists the Project's Levels: Open (asks to save unsaved edits first), New,
Duplicate, Rename and Delete. Renaming does not rewrite Portals that point to the old name; a
Toast reminds you.

**New Level** asks for a name (kebab-case), a Perspective (top-down, side-scroller or full 3D) and
a Preset Blend, then creates a Level with a ground and a spawn point and opens it.

The **Level settings** panel edits the Level's Perspective, Style, bounds (the box the camera keeps
to), kill plane (Entities that use the spawn point and fall below it go back to their spawn point),
camera rig, music and default spawn point. Bounds and kill plane are drawn while the panel is open.

## Prefabs

- **Create Prefab from selection** (palette or hierarchy menu): name it, and the selected Entities
  become `prefab.<name>`, replaced in the Level by one instance at the same place. Undo restores
  the Entities; the saved Prefab stays.
- **Edit in isolation** opens a Prefab on its own with Save and Close; Close returns to the Level
  exactly as you left it, undo history included. After a Prefab save, its instances in the Level
  update without losing your unsaved Level edits. While a Prefab is open, Ctrl+S saves the Prefab,
  and undo and redo cover only the Prefab's edits.
- **Overrides**: select an instance (or a part of it) and run **Revert the selected instance's
  overrides** or **Apply the selected instance's overrides to its Prefab** from the palette (Apply
  writes the Prefab, which cannot be undone; the confirmation says so). Per-field apply and revert
  in the inspector are not built yet.
- **Create variant** (asset browser) makes a Prefab Variant of a Prefab; editing it saves only the
  differences. Removing an Entity of the base Prefab in a variant is not supported yet.

## Assets

The **Assets** panel lists the Project's Assets and uploads by type, with search and a type
filter; meshes and Prefabs show rendered thumbnails (rendered once their row is on screen, so a
collapsed dock renders none). Drag a Prefab or mesh into the view to place
it at the point under the cursor, snapped. Drop image or mesh files from the desktop onto the panel
or the view to upload them: they appear at once and load after a reload too (upload errors show
[TAE9608](errors.md#tae9608) with the server's code). "Find usages" lists and selects the Entities
that reference an Asset.

Recipes are listed too: the Project's Recipe Assets (group "recipe" and "Project Recipes") and the
shipped Generator Presets ("Engine Recipes"), each with its tags; search matches names and tags.
Drag one into the view to place an Entity with a `recipe` Component at the point under the cursor:
a random seed, no overrides and a 64 m × 64 m area for step Recipes (one undo step). Render
generates the content; the Level stores only the Component.

## Kit Pieces

The **Kit brush** (toolbar "Kit brush", **B**) paints Kit Pieces of one Kit Set into the Level.
Pick a Kit Set in the **Kit Pieces** panel (the `kitPiece` Generator Presets, such as
`kit.stone-path` or `kit.hedge`); that also turns the brush on.

- Drag to paint cells; a fast drag fills every cell between two pointer samples. Hold **Alt** while
  pressing (or choose Erase in the panel) to erase. While the brush is active, Alt + drag erases
  instead of orbiting the camera; right drag still looks around and middle drag pans.
- **R** cycles the rotation in quarter turns, **[** and **]** change the height layer; the panel
  shows both and also overrides the piece (`auto` uses the Kit Set's own piece).
- Top-down and 3D Levels paint on the ground plane at the layer's height (`layer × layerHeight`);
  side-scroller Levels paint upright at the active depth layer (Layers panel). The cell under the
  pointer is outlined.
- Cells go into one Entity per Kit Set and plane (and depth layer) with a `kitGrid` Component; the
  first stroke creates it (`kit-<kit set>-1`). Auto-tiling is derived from the neighbours when the
  Level renders, so erasing never leaves stale edges
  ([ADR 0080](adr/0080-painted-kit-pieces-live-in-one-kit-grid-component.md)).
- One stroke is one undo step. An emptied grid stays in the Level; undo restores cells.
- Saving writes the `kitGrid` Component with the Level like any other Component.

## Grass

Grass Fields ([procedural-art.md](procedural-art.md#grass-fields)) are painted with the **Grass**
mode of the Kit brush (the third mode in the Kit Pieces panel, beside Paint and Erase) or the
**Grass** toggle of the Terrain brush:

- Choose Paint grass or Erase grass, a radius (0.25–16 m) and a strength (0.05–1, the density
  change at the brush centre per dab). Holding **Alt** while pressing erases too.
- The brush paints the nearest `grassField` whose area contains the point under the pointer. A
  stroke is one undo step and is saved with the Level.
- Without a field under the brush, the first stroke asks whether to create one
  (`editor.grass.createField`); on yes an empty field covering the brush area is added and painted,
  and undo removes both.
- In an Open World, grow grass with the Terrain brush's `paint` mode and the `grass` material
  instead: Chunks draw grass from the terrain's grass weight.

## Recipe overrides and baking

Selecting an Entity with a `recipe` Component shows its **overrides** in the inspector: every
tunable param of the Recipe (for a step Recipe, grouped by step and by placed Recipe) with its
resolved value. Changing one stores an override (`param`, `<stepId>.<param>` or
`<recipeName>.<param>`), dragging a slider is one undo step, and **Reset** removes it. The view
regenerates shortly after each change.

The palette command **Bake Recipe to GLB** bakes the selected single-Generator Recipe with its seed
and overrides into a GLB with Bake Metadata and uploads it as `<recipe name>-<seed>.glb`. Offline
or signed out it reports [TAE9608](errors.md#tae9608). Step Recipes are refused: bake their placed
Recipes one by one.

## Generation

The Level settings panel has a **Generation** section for the Level's **Level Recipe**
(`settings.recipe`, M12; guide: [critical-generators.md](critical-generators.md)):

- **Recipe** picks a step Recipe of the Project (or None) and **seed** sets the world seed, with a
  reroll button. Each change is one undo step and is saved with the Level.
- **Override rows**, grouped by step: cosmetic steps show the Generator's params (as the Recipe
  overrides above); critical steps show the params of the server's critical catalog (`GET
  /api/critical-generators`; sliders for numbers with ranges, booleans, enums and strings). Each
  row shows the effective value and a reset button. Without a Game server the critical rows are
  read-only and the section shows [TAE9612](errors.md#tae9612).
- **Live Preview**: a change of the Recipe, the seed or a critical override is sent to the Room
  (`game.critical.preview`); the server regenerates 300 ms after the last change and every Player
  in the Room sees the new terrain, layout and objects, usually within a second. Only Project
  editors may preview ([TAE8948](errors.md#tae8948)). Cosmetic overrides change only your own view,
  at once. Saving the Level ends the preview; Revert or Undo back to the saved setting ends it too.
- The Problems panel lists [TAE7918](errors.md#tae7918) (unknown Recipe) and
  [TAE7919](errors.md#tae7919) (an override naming no step or param).

The runtime Entities built from Critical Data (terrain, colliders, walls, Kit Grids of a layout)
are not in the hierarchy and are never saved; edit the Level Recipe instead.

## Open Worlds

In an Open World ([open-worlds.md](open-worlds.md)) the Level document describes the home Chunk
and the settings; everything else streams. Two tools change and inspect the live Game World:

- **Terrain brush** (toolbar "Terrain", shortcut `T`): pick a mode (raise, lower, smooth, flatten,
  paint), a radius (1–32 m), a strength (raise and lower 0.05–2 m per application, smooth and
  flatten 5–100 %) and, for paint, a material of the Chunk under the cursor. A circle previews the
  brush on the terrain. Dragging applies it at most every 100 ms (the 10 edits per second quota);
  flatten takes its target height from where the drag starts. Each application is the
  `EditTerrain` Game Action, so every Player sees it and it is saved with the Game World, not the
  Level document: strokes have no undo (the panel says so). Refused or failed strokes show as
  Problems with their String Table text. It also works in a Room on a Level with a critical terrain
  step; without a Room or terrain under the cursor the panel shows
  [TAE9613](errors.md#tae9613).
- **World Map** (dock panel): the Chunks around the ring centre (zoom ±16 to ±64 Chunks), colored
  by state (unloaded, low detail, render, simulate; stalled and failed marked), each with its Edit
  Layer op count, the Player's marker and the ring outlines. Click a Chunk to teleport to its
  centre, 2 m above the terrain. Project editors also see the server's Chunk list (Chunks outside
  your rings, Evicted, Idle or Active, with their Generator Versions), can select Chunks and press
  **Upgrade** to move them to the Recipe's current Generator Versions
  ([critical-generators.md](critical-generators.md#open-worlds-pins-and-upgrades)); the result is
  reported in the panel. Outside an Open World the panel shows [TAE9614](errors.md#tae9614).

The editor's Kit brush keeps editing Level documents; Players build in an Open World through
`EditKitPiece` instead.

## Style and physics

The **Style** panel changes the Level's Preset Blend and the Style overrides live, compares the
current view rendered with each Style Preset side by side, and saves the result as a new Style
Preset (`data.style-<name>`) that Levels can name.

The **Physics** panel shows colliders (they update as you edit, even with Ticks held), and adds a
collision layer dropdown and a Trigger checkbox for the selected Entity. Box, sphere and capsule
colliders get size handles in the view.

## Side-scroller layers

In a side-scroller Level the **Layers** panel lists the depth layers L0 (foreground, +4 m) to L6
(far background, −300 m). Make a layer active to place new and dragged-in Entities at its depth
(layers L2 and beyond also get their parallax layer), lock a layer so clicks go through it, or
hide it while editing. Panning the Side view shows the parallax as the Game camera would; Preview
switches to the Game camera's framing.

## Problems

The **Problems** panel lists what would break the Level: missing Assets, invalid Component data,
references to Stable IDs that do not exist, a missing default spawn point
([TAE9609](errors.md#tae9609)), spawn points outside the bounds or below the kill plane
([TAE9610](errors.md#tae9610)) and fields removed by a hot reload ([TAE9607](errors.md#tae9607)).
Click a problem to select the Entity and jump to the field. The toolbar shows the counts.

## Command palette and shortcuts

**Ctrl+K** opens the command palette: type a few letters of any command (every toolbar action,
"Show …" for each panel, "New Level", "Open Level…", "Frame Level", the views, and the commands of
Editor Extensions), Enter runs it, Esc closes it. Recent commands come first.

| Action          | Default              | Action            | Default      |
| --------------- | -------------------- | ----------------- | ------------ |
| Undo            | Ctrl+Z               | Select tool       | Q            |
| Redo            | Ctrl+Shift+Z, Ctrl+Y | Move tool         | W            |
| Save            | Ctrl+S               | Rotate tool       | E            |
| Delete          | Delete               | Scale tool        | R            |
| Duplicate       | Ctrl+D               | World/local space | X            |
| Frame Selection | F                    | Snapping          | G            |
| Command palette | Ctrl+K               | Rename            | F2           |
| Select all      | Ctrl+A               | Deselect          | Esc          |
| Play            | Ctrl+P               | Play from here    | Ctrl+Shift+P |

Shortcuts are Actions of the `editor` Binding Context (`editorUndo`, `editorSave`, …), so they are
rebound like any Binding and the overrides are kept with the Player's other Bindings. While you
type in an editor field, only Esc, Ctrl+S and Ctrl+Z/Y act as shortcuts.

## Behavior hot reload

In a dev build, saving a TypeScript file that the Project Definition reaches (its Plugins, their
Systems and Behavior Components) updates the running Game without a reload: Systems are replaced in
place, Behaviors' new fields get their defaults on every Entity, and removed fields stay in the
data until the next save and are listed as TAE9607 problems. The Edit State, your unsaved edits,
the Selection and the undo history stay; a running Test Run continues with the new code. Adding or
removing Plugins, Systems, Components or Resources still needs a page reload; files outside the
Project Definition's reach reload the page as before (the Draft keeps your edits).

## Editor Extensions

A Game adds its own panels, field editors, Gizmos, tools and palette commands as **Editor
Extensions**. List them in the Project Definition as lazy imports, so their code loads with the
editor and never reaches the Game's bundle:

```ts
// client/toyart.project.ts
export const project = defineProject({
  name: "mygame",
  projectUrl: import.meta.url,
  plugins: [gamePlugin],
  editor: { extensions: [() => import("./editor_ext.tsx")] },
});
```

An extension file default-exports `defineEditorExtension(...)`. It is the one place Game code
imports `@toyart/editor`:

```tsx
// client/editor_ext.tsx
import { defineEditorExtension, setFieldCommand } from "@toyart/editor";

export default defineEditorExtension({
  name: "marbleTools",
  commands: [{
    id: "marbleTools.raiseSelection",
    title: "Raise selection by 1 m",
    run({ host, session }) {
      const { world } = host;
      for (const uid of session.selection.uids.value) {
        const id = world.resource("stableIds").get(uid);
        const y = id === undefined ? 0 : world.get(id)?.transform?.position.y ?? 0;
        session.commands.run(setFieldCommand(uid, "transform", "position.y", y + 1));
      }
    },
  }],
  panels: [{
    name: "marbleStats",
    title: "Marbles",
    dock: "right",
    render: ({ session }) => <p>{session.selection.uids.value.length} selected</p>,
  }],
});
```

- Names are camelCase and unique; reusing one (or a built-in panel's name) fails with
  [TAE9604](errors.md#tae9604).
- Change the World only through Editor Commands (`session.commands.run`), so undo stays exact; a
  command that throws is rolled back ([TAE9605](errors.md#tae9605)).
- A `FieldEditor` replaces the inspector widget for one field (`"myComponent.curve"`) or a field
  kind (`"kind:color"`) and receives the inspected Entity's `uid` and Component `data`; an
  `EditorGizmo` draws SVG for a selected Entity with a given Component; an `EditorTool` gets
  pointer events in the view and, while active, keys (`onKeyDown`, return true to take one), an SVG
  `overlay` in the gizmo layer and, with `capturesAltDrag`, Alt + left drags.
- Address Entities by Stable ID, never by EntityId.

## Ship the editor in a Game

By default the editor exists only in dev and automation builds; a production build contains no
editor code. To let trusted Players edit in a shipped Game (for example Player-made Levels):

1. Build with the opt-in: `plugins: toyartVite({ editor: true })` in `client/vite.config.ts`.
2. Create the Game with the policy `"ship"`: `createGame({ ..., editor: "ship" })`.
3. Give the Accounts that may edit the `editor` (or `admin`) role on the server.

Entering Edit Mode then needs a signed-in Account with that role
([TAE9601](errors.md#tae9601)); the server checks every write anyway. With `"ship"` but without the
build opt-in, F1 fails with [TAE9611](errors.md#tae9611). `editor: false` turns the editor off
everywhere. In Production saves are stored as revisions in the server's database, not in files
([ADR 0065](adr/0065-editor-ships-as-ts-source-behind-a-build-opt-in.md)).

## For tests and agents

In dev and automation builds `window.__toyart.editor` exposes `open()`, `close()`, `toggle()` and,
once the editor is loaded, `state()` (mode, Test Run, Level, Selection, tool, dirty, undo state,
history, problem counts), `select(uids)`, `run(commandId)` (any palette command, such as
`editor.save` or `editor.viewTop`), `dump()` and `kitBrush()` (the Kit brush's Kit Set, mode,
layer, plane, the cells of the last stroke and the hovered cell). The editor's DOM carries stable attributes for
tests and extensions (`data-toyart-editor`, `data-editor-action`, `data-editor-panel`,
`data-editor-uid`, `data-editor-component`, `data-editor-field`, `data-editor-dialog`,
`data-editor-gizmo`, and for the Kit brush `data-editor-kit` and `data-editor-kit-cell`); class
names are not API. See the M08 contract §21.4 and the M11 contract §13.
