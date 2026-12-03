# M13 implementation notes: stream F (editor)

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) §16 made by stream F.
Folded into the contract's "Implementation notes" at integration.

## Seam

- Implementation note (F): `EditorOpenWorldSeam.editTerrain` answers `TerrainEditResult`
  (`{ ok, code, key, text? }`, exported from `@toyart/editor`): `text` is the refusal's String
  Table text, localized by the engine through `game.actions.localize`, because the editor has no
  String Table access of its own. A rejection of `game.openWorld.editTerrain` (offline, the seed
  stub) becomes `{ ok: false, code: <TAE code or "">, key: "", text: <first message line> }`.
- Implementation note (F): the seam gains two optional members the World Map needs and §16.2 does
  not list: `rings?: StreamingRingRadii` (ring outlines; default `DEFAULT_STREAMING_RINGS`) and
  `playerPosition?(): Vec3 | null` (the Player marker: the `game.openWorld.focus` Entity, else the
  local Player Character).
- Implementation note (F): the engine side lives in `packages/engine/src/editor/editor_open_world.ts`
  (`createEditorOpenWorld`, `editorOpenWorldSource`); `editor_host.ts` only adds
  `openWorld: createEditorOpenWorld(editorOpenWorldSource(game))`. `heightAt`/`materialsAt` read the
  Chunk's Critical Data from the `criticalData` store (`criticalStoreOf`) and, when a Resource
  named `editLayers` is registered, `editLayers.editedTerrain(key, terrain)` (falling back to the
  generated terrain if it throws). Stream C/D must register `editLayers` under that name for edits
  to show in brush picking and teleport heights. `heightAt` works the same in Rooms on Levels (the
  Level's Chunk is in the same store).

## Terrain brush

- Implementation note (F): the tool is `terrainBrush` (toolbar "Terrain", `KeyT`); its panel is
  `terrain` ("Terrain", left dock). Both register through `src/open_world_contributions.ts`
  (`OPEN_WORLD_PANELS`, `OPEN_WORLD_TOOLS`), appended in `editor_session.ts`; `terrain` and
  `worldMap` are reserved panel names (`BUILT_IN_PANEL_NAMES`).
- Implementation note (F): the terrain under the cursor is found by marching the screen ray
  (0.5 m steps, 1,500 m, bisection) against `seam.heightAt`, not through the renderer's `pick`, so
  it works on summary and collider-less Chunks and in headless tests.
- Implementation note (F): rate: the press applies at once; drag points are coalesced and the
  latest one is applied when 100 ms have passed since the last application (a trailing timer, so
  the last point of a drag is applied after pointer up). There is no repeat while the pointer
  rests.
- Implementation note (F): paint with no material chosen takes the first material name of the
  Chunk under the press.
- Implementation note (F): refused brushes are kept per session (one Problem per code, cleared by
  the next accepted brush) and appended to the Problems list in `save/content_state.ts`
  (`refreshProblems` + one signal read in its debounce effect: a two-line hook in a content-tools
  file). Offline (`TAE8111`) and unsent brushes show TAE9613 in the panel instead; the notice is set
  once and cleared by the next accepted brush.

## World Map

- Implementation note (F): panel `worldMap` ("World Map", bottom dock), a 320 px canvas. Zoom steps
  ±16 → ±32 → ±64 Chunks. Map orientation: +x right, +z down. Op counts are written in squares of
  14 px or more (zoom ±16 at 320 px gives ~9.7 px squares, so counts appear in a larger dock only).
- Implementation note (F): a click teleports to the Chunk's centre at `heightAt + 2 m` (at 2 m when
  the client has no terrain there); a thrown teleport (TAE9026) is shown under the map.
- Implementation note (F): Project editors (Game server reachable, Account signed in, Project id
  known) get the server list: Shift+click on the map or the list's checkboxes select Chunks,
  "Upgrade N selected" posts `{ chunks: [{x, z}] }` and reports "Upgraded N Chunks, M failed." plus
  the error lines, then reloads the list. A 403 for non-editors shows as the request's error line.
  The parser accepts `state` as a name in any case or as the enum index (the server's JSON enum
  format is stream A's choice).

## Not done here

- `docs/editor.md` (the editor guide) is not updated by stream F; stream G owns `docs/`.
