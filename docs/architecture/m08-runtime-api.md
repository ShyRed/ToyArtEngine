# M08 runtime API contract

- Status: accepted for implementation; **binding for M08** (milestone [M08 Editor v1](../roadmap/m08-editor-v1.md)). Where it disagrees with the M01–M07 contracts, this document wins.
- Date: 2026-11-30
- Toolchain: Deno 2.9.5 (TypeScript 6.0.3), Vite 8.3.8, three 0.187.0, Preact 11.2.0, `@preact/signals` 2.11.4, Playwright 1.63.0, .NET SDK 11.0.100. No new npm or NuGet package.

Several engineers implement M08 against this document **in parallel**. It fixes every new public
TS export, engine option, render, physics, input, world, core and net seam, editor module, document
format change, server endpoint, error code, task and test location of M08. The M01–M07 contracts
stay binding for everything this document does not change. Terms follow
[CONTEXT.md](../../CONTEXT.md) exactly; the terms M08 adds are listed in §22.4.

Approach in one paragraph: **the editor edits the same Component data the Game runs, through
commands, and only ever saves the authored Level.** F1 dynamically imports `@toyart/editor`
(never in a production build without the opt-in) and enters **Edit Mode**: Ticks are held and the
World is reloaded to the **Edit State**, the current Level's authored document plus the unsaved
edits, with Level Scripts not run. Every change is an **Editor Command** on Entities addressed by
Stable ID, so undo, redo and coalesced gizmo drags are exact. F1 (or Play) starts a **Test Run**:
the Edit State is dumped, the Level Script runs, Ticks run; stopping restores the dump exactly.
Saving writes `levelDocumentFromWorld(world, { base, removeMissing: true })` of the Edit State
through a typed project documents client with revision checks; a stale revision shows a diff and
offers merge or overwrite. Picking, the selection outline, the editor camera and editor-only
hiding are small render seams; gizmos are screen-space SVG in the Overlay, so the editor never
touches three.js. The inspector is generated from Component schemas; Game Developers add panels,
field editors, gizmos and tools as lazily loaded **Editor Extensions**.

How to read the signatures (same rules as M01–M07):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public members, options, tasks or error codes without updating this
  document.
- MUST, MUST NOT and "fails with TAEnnnn" are binding, and each one has a test (§21).
- Numbers marked **VERIFIED** were measured; numbers marked **TUNED** are chosen here and live in
  one named constant.
- A type written as "the type of `game.x`" is the exported type that `@toyart/engine` already uses
  for that member; the stream names it exactly and records an Implementation note if it is not
  exported from its package's `mod.ts`.

## Contents

0. Decisions at a glance (0.1 checks the design rests on, 0.2 considered and not adopted)
1. Invariants
2. Packages and file layout
3. Engine: editor policy, loading, F1 and the Editor Host (EDT-01, EDT-14, PERF-09)
4. Edit State, Test Runs and play controls (EDT-02)
5. Editor Commands and undo (EDT-12)
6. Selection and picking (EDT-03, REN-25)
7. Gizmos and snapping (EDT-04)
8. Editor camera (EDT-15)
9. Hierarchy panel (EDT-05)
10. Inspector and Editor Extensions (EDT-06, EDT-19)
11. Prefab editing (EDT-08)
12. Saving, conflicts and Drafts (EDT-13)
13. Level management and Level format v3 (EDT-24)
14. Asset browser and upload (EDT-07)
15. Style editor, physics editing, side-scroller layer tools (EDT-16, EDT-17, EDT-25)
16. Command palette and shortcuts (EDT-18)
17. Problems panel (EDT-22)
18. Behavior hot reload (EDT-26)
19. Editor shell, layout and CSS
20. Errors
21. Tests and CI
22. Implementation streams; ADRs; doc updates; terms; risks
23. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic                       | Decision                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What Edit Mode edits        | The **Edit State**: the current Level reloaded from its authored document (plus unsaved edits), Level Script not run, Ticks held. The play state is not edited and not saved. ADR 0063.                                                                                                                                                                    |
| Play from the editor        | F1 or Play starts a **Test Run**: dump the Edit State, run the Level Script, release the hold. F1 or Stop restores the dump (deep-equal, §4.4). Unsaved edits survive Test Runs.                                                                                                                                                                           |
| How edits are made          | Every change is an **Editor Command** (`do`/`undo`) on Entities addressed by **Stable ID**, never by Entity id, so despawn/respawn and undo are exact. A gesture (one gizmo drag, one slider drag) is one undo step.                                                                                                                                       |
| Gizmos                      | **Screen-space SVG** in the editor's Overlay layer, driven by render's projection and a new screen ray. No three.js `TransformControls`, no three.js import in the editor. ADR 0064.                                                                                                                                                                       |
| Editor camera               | A render **View Override** (pose, perspective or orthographic); no camera Entity, nothing saved, no Tick needed. ADR 0064.                                                                                                                                                                                                                                 |
| Picking (REN-25)            | CPU ray picking in `@toyart/render` against the derived meshes and Paper Cutouts (`renderer.pick`, `pickRect`, `screenRay`); usable by gameplay (click-to-move).                                                                                                                                                                                           |
| Shipping (EDT-14, PERF-09)  | `createGame({ editor })` takes `"dev"` (default: dev and automation builds only), `"ship"` (also production builds made with `toyartVite({ editor: true })`; entering Edit Mode needs the `editor` or `admin` role) or `false`. The dynamic `import()` sits behind a build-time literal, so a production build without the opt-in contains no editor code. |
| Editor in the NuGet package | The editor ships as **TS source** in `ToyArtEngine.Client` like every engine package; the Game's Vite builds it as a lazy chunk. No prebuilt bundle (DIST-02 wording updated). ADR 0065.                                                                                                                                                                   |
| Saving (EDT-13)             | Typed `projectDocuments` client in `@toyart/net` over the M06 documents API (If-Match / If-None-Match). A 409 shows a **document diff** and offers **merge** (three-way, by entry id and Component path) or **overwrite**. Drafts autosave locally. ADR 0066.                                                                                              |
| Level settings (EDT-24)     | **Level format v3** adds `bounds`, `killPlaneY`, `cameraRig`, `music` and `spawnPoint` to `settings`, with a v2→v3 migration (no data change) and a fixture.                                                                                                                                                                                               |
| Shortcuts (EDT-18)          | The reserved `editor` Binding Context gets the editor Actions with default bindings; binding strings gain modifier prefixes (`"Control+KeyZ"`). The editor matches DOM key events against the current bindings, because Ticks are held in Edit Mode.                                                                                                       |
| Extensions (EDT-19)         | `defineEditorExtension` in `@toyart/editor`; a Project lists lazy loaders (`editor: { extensions: [() => import("./editor_ext.ts")] }`), so extension code stays out of the Game bundle too.                                                                                                                                                               |
| Hot reload (EDT-26)         | In dev, `toyartVite()` makes the Project Definition module accept HMR; the engine replaces changed Plugins' Systems and Behavior schemas in place (`Registry.hotReplace`), fills new fields with defaults and reports removed fields. The World is not reloaded.                                                                                           |
| Uploads (EDT-07)            | The server adds `GET /api/projects/{id}/assets/manifest`: an Asset Manifest of uploaded textures and meshes; the engine merges it at start when a Game server is present, so uploads load after a reload without `assets:import`.                                                                                                                          |
| Errors                      | Range **TAE96xx: editor**, catalog `packages/editor/src/editor_errors.ts`.                                                                                                                                                                                                                                                                                 |

### 0.1 Checks the design rests on

- `levelDocumentFromWorld(world, { base, removeMissing: true })` writes the Edit State back onto
  its base document byte-identically when nothing changed (M04 §6.8, tested there). Every save
  test re-checks it on the edited Level.
- `world.spawn`, `add`, `remove` and `despawn` apply immediately outside a phase (M01 §3.4); the
  render sync compares every Frame and Frames keep rendering while Ticks are held (M01 §7.4,
  M01 §17). So commands are visible in the next Frame without a Tick.
- `time.hold(reason)` stops Ticks without `pause()`, and `step()` ignores holds (M02 §3). Edit
  Mode uses a hold; a paused Test Run uses `pause()` so Step works.
- `three` 0.187 `Raycaster` works on `Mesh` objects of a `WebGPURenderer` scene (CPU, no GPU
  read-back). Stream A1 MUST confirm with a test against the headless test backend and record an
  Implementation note if the derived objects need a different intersection path (hull children
  MUST be ignored).

### 0.2 Considered and not adopted

- **Editing the live play state.** Runtime changes (a collected coin, a moved Player) would leak
  into saves; separating them per Component is guesswork. ADR 0063.
- **three.js `TransformControls`.** Unproven with `WebGPURenderer`, needs Scene and camera access
  the render facade does not expose, and would put three.js into the editor bundle. ADR 0064.
- **A camera Entity for the editor camera.** Camera fields may only be written in Ticks (P9), it
  would need `persistence.editorOnly` everywhere, and orthographic views are not a rig.
- **A prebuilt editor bundle in the package.** `dotnet pack` runs without Deno in CI, the bundle
  would duplicate Preact and the engine in the Game, and Games already build engine TS. ADR 0065.
- **Server-side merge.** The server stays a revision store; merging needs the Component schemas
  the client has.

---

## 1. Invariants

- **E1 No editor in production builds without the opt-in.** A `deno task build` of the sandbox,
  the demo or the template contains no editor module, no editor CSS and no `data-toyart-editor`
  marker in any chunk (`check:bundle`). With the opt-in, the editor is in no eager chunk.
- **E2 Edit Mode holds Ticks.** While Edit Mode is active no Tick runs, except explicit Steps of a
  paused Test Run.
- **E3 Only the authored Level is saved.** Saves come from the Edit State, never from a Test Run
  or the play state.
- **E4 Exact restore.** Stopping a Test Run restores a World whose dump equals the dump taken when
  it started (`equalWorldDumps`, §4.4).
- **E5 Exact undo.** Any sequence of commands followed by the same number of undos gives a World
  whose dump equals the starting dump; redo after undo gives the dump after the commands.
- **E6 Stable IDs only.** Commands, Selection, Drafts and extension APIs address Entities by
  Stable ID. Entities without a Stable ID are visible but not selectable or editable (the
  hierarchy shows them greyed).
- **E7 No three.js in the editor.** `packages/editor/` imports no `three` module; the layering
  test enforces it.
- **E8 Scoped UI.** Editor CSS selectors are all prefixed with `[data-toyart-editor]`; the editor
  root lives in its own Overlay layer above `dev` and never changes Game UI nodes.
- **E9 Saves need the server.** Without a Game server (`game.net === null`) the editor runs but
  Save, Level management and upload are disabled with TAE9606; nothing is written by Vite.
- **E10 Determinism untouched.** Nothing the editor adds runs inside a Tick or changes a System's
  behaviour in Play Mode; `deno task test` replays and `stateHash` tests stay unchanged.

---

## 2. Packages and file layout

New and changed files per package (stream letters in brackets, §22.1). Files not listed keep their
owners and stay unchanged.

| Package / app             | Files                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/render` [A1]     | `src/picking/{pick,pick_rect,screen_ray}.ts`, `src/editor_view/{view_override,selection_outline,editor_hidden}.ts`, `src/thumbnails/thumbnail.ts`, additions to `renderer.ts` / `renderer_facade.ts`                                                                                                                                                                                                        |
| `@toyart/physics` [A1]    | `src/debug/debug_while_held.ts`, `syncNow` in the physics control                                                                                                                                                                                                                                                                                                                                           |
| `@toyart/input` [A1]      | `src/bindings/shortcut.ts` (modifier prefixes, `matchesShortcut`), editor Actions in `default_bindings.ts`, `input_names.ts`                                                                                                                                                                                                                                                                                |
| `@toyart/core` [A2]       | `src/schedule/hot_replace.ts` (`Registry.hotReplace`, `Simulation.replaceSystems`), `src/ecs/sync_hierarchy.ts`                                                                                                                                                                                                                                                                                             |
| `@toyart/world` [A2]      | `src/entities/{equal_world_dumps,restore_world_dump}.ts`, `src/ids/allocate_stable_id.ts`, `src/level/{level_v2_to_v3,level_settings_runtime,run_level_script}.ts`, `src/prefabs/{save_prefab,prefab_overrides}.ts`, `src/documents/document_diff.ts`, `src/documents/merge_documents.ts`                                                                                                                   |
| `@toyart/net` [A2]        | `src/projects/{project_documents,project_assets}.ts`, `src/testing/fake_server.ts` (routes added)                                                                                                                                                                                                                                                                                                           |
| `@toyart/assets` [A2]     | `src/registry/merge_manifest.ts` (`AssetRegistry.mergeManifest`)                                                                                                                                                                                                                                                                                                                                            |
| Server C# [A2]            | `Assets/AssetManifestEndpoint.cs` (+ tests in `server/tests/`)                                                                                                                                                                                                                                                                                                                                              |
| `@toyart/editor` [B1]     | `mod.ts`, `src/editor_errors.ts`, `src/host.ts`, `src/session/{editor_session,mode,test_run,play_controls}.ts`, `src/commands/*.ts`, `src/selection/*.ts`, `src/gizmos/*.ts(x)`, `src/camera/*.ts`, `src/hierarchy/*.tsx`, `src/inspector/*.ts(x)`, `src/extensions/*.ts`, `src/shortcuts/*.ts`, `src/palette/*.tsx`, `src/shell/*.tsx`, `src/css/editor_css.ts`                                            |
| `@toyart/editor` [B2]     | `src/save/*.ts(x)` (save, conflict dialog, diff view, drafts), `src/levels/*.tsx` (Level management, settings panel), `src/assets_panel/*.tsx`, `src/prefab_editing/*.ts(x)`, `src/style_panel/*.tsx`, `src/physics_panel/*.tsx`, `src/layers/*.ts(x)` (side-scroller layer tools), `src/problems/*.ts(x)`                                                                                                  |
| `@toyart/engine` [C]      | `src/editor/{editor_policy,editor_control,editor_loader,editor_host}.ts`, `src/hot/project_hot_reload.ts`, changes to `game_options.ts`, `game.ts`, `browser_game_handle.ts`, `glue/ui_wiring.ts`, `project.ts`, `automation.ts` (editor members), `build_flags.ts`                                                                                                                                         |
| `@toyart/assets/vite` [C] | `toyartVite({ editor })` option, the dev HMR transform for the Project Definition (`vite/project_hmr.ts`)                                                                                                                                                                                                                                                                                                   |
| Apps, template, CI [C]    | `apps/sandbox/check_production_bundle.ts` (editor markers), `apps/sandbox/e2e/{editor,editor_server}.e2e.ts`, `apps/sandbox/e2e/editor_page.ts`, `.github/workflows/ci.yml` (shards), `apps/sandbox/e2e/e2e_shards_test.ts`, `tools/template/template_smoke.ts` (editor step), sandbox/demo/template `main.ts` (policy), `templates/content/toyart-game/client/toyart.project.ts` (no extension; only docs) |
| Docs [D]                  | `CONTEXT.md`, `docs/features.md`, `docs/architecture/overview.md`, `docs/errors.md` (TAE96xx), `packages/editor/README.md`, `packages/*/README.md` touched by A1/A2/C, `docs/roadmap/m08-editor-v1.md`, `AGENTS.md`, `README.md`, `templates/content/toyart-game/{README.md,AGENTS.md}`, a new `docs/editor.md` (user guide: keys, panels, saving)                                                          |

The editor package's `deno.json` keeps `"exports": "./mod.ts"`; its `mod.ts` exports only what
§3–§18 list. Its imports: `@toyart/core`, `@toyart/render` (types and the renderer seams through
the host), `@toyart/input`, `@toyart/assets`, `@toyart/world`, `@toyart/net`, `@toyart/ui`,
`@toyart/ui/preact`, `@toyart/style`, `@toyart/physics` (types), `preact`, `@preact/signals`.
Never `@toyart/engine`, never `three`.

---

## 3. Engine: editor policy, loading, F1 and the Editor Host (EDT-01, EDT-14, PERF-09)

### 3.1 Options

```ts
// packages/engine/src/game_options.ts (BrowserGameOptions)
/**
 * Who may open the in-game editor (F1). "dev" (default): dev builds and automation builds only.
 * "ship": also production builds made with `toyartVite({ editor: true })`; entering Edit Mode then
 * needs the `editor` or `admin` role on the signed-in Account (EDT-14). false: never.
 * `true` is accepted as "dev" (M01 compatibility).
 */
readonly editor?: EditorPolicy | boolean;

// packages/engine/src/editor/editor_policy.ts (exported from @toyart/engine)
export type EditorPolicy = "dev" | "ship" | false;
```

```ts
// packages/engine/src/project.ts (ProjectDefinition)
/** Editor settings of this Project (EDT-19). */
readonly editor?: ProjectEditorOptions;

export interface ProjectEditorOptions {
  /** Lazy loaders of Editor Extensions; called once, when the editor first opens. */
  readonly extensions?: readonly (() => Promise<{ readonly default: EditorExtensionLike }>)[];
}
/** Structural type of `defineEditorExtension(...)`'s result (the engine never imports the editor). */
export interface EditorExtensionLike { readonly kind: "editorExtension"; readonly name: string }
```

### 3.2 Build gate (PERF-09)

```ts
// packages/engine/src/build_flags.ts
/** True when this build may contain the editor: dev, automation, or VITE_TOYART_EDITOR=true. */
export function editorInBuild(): boolean;
```

The loader MUST use the literal form Vite folds away (same pattern as `loadDevPanels`):

```ts
// packages/engine/src/editor/editor_loader.ts (internal)
export async function loadEditorModule(): Promise<typeof import("@toyart/editor") | null> {
  if (
    import.meta.env?.DEV !== false ||
    import.meta.env?.VITE_TOYART_AUTOMATION === "true" ||
    import.meta.env?.VITE_TOYART_EDITOR === "true"
  ) {
    return await import("@toyart/editor");
  }
  return null;
}
```

`toyartVite({ editor: true })` (`ToyartViteOptions.editor?: boolean`, default false) defines
`import.meta.env.VITE_TOYART_EDITOR` as `"true"` for builds. Without it the string is never
`"true"` in production and the `import()` is removed.

### 3.3 `game.editor`

```ts
// packages/engine/src/game.ts (BrowserGame); openEditor() stays and calls editor.open()
readonly editor: EditorControl;

// packages/engine/src/editor/editor_control.ts (exported types)
export type EditorMode = "play" | "edit";

export interface EditorControl {
  /** Policy allows it and the build contains the editor (does not check roles). */
  readonly available: boolean;
  /** "edit" while Edit Mode is active (a Test Run counts as "play"). */
  readonly mode: EditorMode;
  /** True once the editor module is loaded. */
  readonly loaded: boolean;
  /**
   * Enters Edit Mode, loading the editor chunk on first use. Fails with TAE9002 when not
   * available, TAE9601 when the policy is "ship" in a production build and the Account lacks the
   * `editor`/`admin` role. Resolves when the Edit State is loaded and the shell is mounted.
   */
  open(): Promise<void>;
  /** Leaves Edit Mode by starting a Test Run (§4.2). No-op in Play Mode. */
  close(): void;
  /** F1: open() in Play Mode before the first open; close()/re-enter otherwise (§4.1). */
  toggle(): Promise<void>;
  /** Called after every mode change. */
  onChange(listener: (mode: EditorMode) => void): () => void;
}
```

- F1 (the binding reserved as `editor`, M05) calls `toggle()` through a DOM `keydown` listener the
  engine installs when `available` (Ticks may be held, so it cannot be an Action read in a Tick).
  F1 is ignored while focus is in a Game text field outside the editor; inside the editor it
  works everywhere except the command palette's text field.
- Errors in `open()` are logged once and leave the Game in Play Mode.
- `automation.state()` gains `editor: { available: boolean; mode: EditorMode; loaded: boolean }`.
  `__toyart.editor` exposes `open()`, `close()`, `toggle()` and, after load, the session's test
  hooks (§21.3).

Implementation note (stream C): TAE9601 and TAE9611 are raised by the engine before the editor
loads, or in builds that do not contain it, so their templates live in
`packages/engine/src/editor/editor_gate_errors.ts`. The editor's catalog does not define them
again. The policy is pure (`editor/editor_policy.ts`: `resolveEditorPolicy`, `editorGate`,
`assertEditorMayOpen`). A headless Game has no `game.editor`, and its `state().editor` is
`{ available: false, mode: "play", loaded: false }`. TAE9002 is also raised after `game.stop()`.
`__toyart.editor` is an `EditorAutomation` (`automation_editor.ts`): `open`, `close` and `toggle`
always work. Before the editor loaded, `state()` returns Play Mode defaults, `run()` opens the
editor first, and `select()` and `dump()` throw TAE9002. After loading, the hooks are the
session's `testHooks` member, a §21.4 `EditorTestHooks` object without open, close and toggle,
which stream B1 adds to `EditorSession`. An F1 with Ctrl, Alt, Shift or Meta held is not a toggle.
In a text field outside the `editor` layer, F1 is ignored. Inside it, F1 is ignored only under
`[data-editor-dialog="palette"]`. The engine itself never writes `data-toyart-editor`
(`check:bundle`).

### 3.4 The Editor Host

The engine passes a host object to the editor; the editor never imports the engine.

```ts
// packages/editor/src/host.ts (exported type)
export interface EditorHost {
  readonly world: World;
  readonly registry: RegistryView;
  /** The type of game.time. */
  readonly time: TimeControl;
  /** The type of game.input. */
  readonly input: EditorInput;
  /** The type of game.ui. */
  readonly ui: EditorUi;
  /** The type of game.style. */
  readonly style: StyleState;
  /** The type of game.assets. */
  readonly assets: AssetRegistry;
  /** The type of game.renderer (with the M08 seams, §6.1, §8.1, §14.3, §15.3). */
  readonly renderer: Renderer;
  /** The type of game.physics, or null when the Game has no physics. */
  readonly physics: EditorPhysics | null;
  readonly net: NetClient | null;
  readonly log: Logger;
  /** Project id for the documents API (the Project Definition's name), or null. */
  readonly projectId: string | null;
  /** The game's container element (the Overlay root's parent). */
  readonly container: HTMLElement;
  /** Runs `ticks` Ticks now (the Game's step; ignores holds). */
  step(ticks?: number): void;
  /** Loads a Level document as the Edit State (§4.1). */
  loadEditState(document: LevelDocument): void;
  /** Extension modules from the Project Definition, already loaded. */
  readonly extensions: readonly EditorExtension[];
  /** Hot reload reports (§18); the editor shows them in the Problems panel. */
  onHotReplace(listener: (report: HotReplaceReport) => void): () => void;
  /** True in dev builds (Vite dev server). */
  readonly devBuild: boolean;
}

// packages/editor/mod.ts
/** Starts the editor in Edit Mode on `host`. Called once by the engine; later toggles reuse it. */
export function startEditor(host: EditorHost): EditorSession;
```

`EditorInput`, `EditorUi` and `EditorPhysics` are structural interfaces in `host.ts` listing only
the members the editor uses (Stream B1 writes them; the engine's objects MUST satisfy them, which
the engine's `await import("@toyart/editor")` call type-checks).

Implementation note (B1): `EditorInput` is `{ contexts.push(name, { reason }), bindings.of(target) }`;
`EditorUi` is `{ layer(name), toasts.show({ text }) }`; `EditorPhysics` is
`{ debugView, syncNow(), layerNames }`. `renderer` is typed `Renderer & EditorRenderSeams`, where
`EditorRenderSeams` (exported with `PickHit`, `PickOptions`, `ScreenRectLike`, `MutableRay` and
`ViewOverride`) lists the M08 render seams as optional members with the §6.1/§8.1/§14.3/§15.3
signatures, Entities written structurally as `{ id }`; stream A1's `Renderer` satisfies it and the
intersection can drop once A1 lands. `HotReplaceReport` is a structural copy of core's (§18).

Implementation note (stream C): the engine builds the host in `editor/editor_host.ts`
(`EngineEditorHost`, its structural twin), with `extensions` typed as `EditorExtensionLike[]`.
Each loader runs once; one that fails or does not default-export an Editor Extension is logged and
skipped. `loadEditState(document)` requests the document through the `level` Resource as a cut
with `{ script: false }` (`LevelRequestOptions.script`, which stream A2 or integration adds and
passes on to the document switch). Outside phases, a document whose Assets are loaded switches
synchronously (M04 §6.6); otherwise it switches once they are loaded. The call then takes the Tick
hold `"editor"` once. The engine releases that hold when the session's mode turns `"testRun"`
(`game.editor.mode` → `"play"`) and on `game.stop()`. When a Test Run stops, the editor holds
Ticks with its own `time.hold("editor")`. On the first open the engine calls `startEditor(host)`
and then `await session.enter()`, and every later open calls only `enter()`, so `enter()` must be
safe to call right after `startEditor`. `loadEditorModule` returns the structural
`EditorModuleLike<Host>` (the import is cast through `unknown` while the editor package is a
stub); integration replaces the cast with a typed assignment so the host is checked against
`EditorHost`.

---

## 4. Edit State, Test Runs and play controls (EDT-02)

### 4.1 Modes

```ts
// packages/editor/src/session/editor_session.ts
export interface EditorSession {
  readonly mode: ReadonlySignal<"edit" | "testRun">;
  /** The Level document the Edit State was loaded from, with unsaved edits applied on save. */
  readonly base: ReadonlySignal<LevelDocument | null>;
  /** True when the Edit State differs from `base` (commands since the last load or save). */
  readonly dirty: ReadonlySignal<boolean>;
  readonly commands: CommandStack;
  readonly selection: Selection;
  readonly testRun: TestRunControl;
  /** Enters Edit Mode (called by the engine on open/toggle). */
  enter(): Promise<void>;
  /** Leaves Edit Mode into a Test Run. */
  leave(): void;
  /** Unmounts the shell and releases holds; the engine calls it on game.stop(). */
  dispose(): void;
}
```

- **First enter** (from the Game's normal Play Mode): the editor fetches the current Level's
  document (§12.1 `get`, or `assets.document(id)` without a server) and calls
  `host.loadEditState(document)`. The engine implements it as `loadLevel` with the Level Script
  **not** run (`loadLevel(world, definition, spawnPoint, { script: false })`, §13.3), then
  `time.hold("editor")`. The play state is discarded. A Level without a document (code-defined)
  is edited too, but Save is disabled with TAE9606.
- **Later enters** are the end of a Test Run (§4.2).
- `mode` is `"edit"` while the hold is active, `"testRun"` otherwise; `game.editor.mode` mirrors
  it (`"edit"` / `"play"`).

### 4.2 Test Runs

```ts
export interface TestRunControl {
  /** Active between start() and stop(). */
  readonly active: ReadonlySignal<boolean>;
  readonly paused: ReadonlySignal<boolean>;
  /** Time scale of the Test Run (0.1..4, default 1). */
  readonly scale: ReadonlySignal<number>;
  /**
   * Starts a Test Run from the Edit State: dumps it (`dumpWorld`, purpose "dump"), runs the Level
   * Script (`runLevelScript`, §13.3), releases the editor hold. With `fromHere`, Entities with
   * `atSpawnPoint` are placed at `fromHere` first (EDT-02 "play from here").
   */
  start(options?: { readonly fromHere?: Vec3 }): void;
  /** Stops it: holds Ticks and restores the dump (§4.4). */
  stop(): void;
  pause(): void;
  resume(): void;
  /** One Tick while paused. */
  step(): void;
  setScale(scale: number): void;
}
```

- F1 in Edit Mode = `start()`; F1 during a Test Run = `stop()`. The shell hides while a Test Run
  is active except a small play bar (Pause, Step, scale, Stop) in the `top` slot.
- "Play from here": the point under the editor camera's centre (`renderer.pick` at the canvas
  centre, else the point 10 m in front of the camera, TUNED `PLAY_FROM_HERE_FALLBACK_M`).
- The Test Run's time scale is restored to the previous scale on stop.

### 4.3 Play controls in Edit Mode

The toolbar (§19) shows Play, Play from here, and, during a Test Run, Pause/Resume, Step, the
time-scale slider (0.1, 0.25, 0.5, 1, 2, 4) and Stop. Edit Mode itself has no Step (it would
change the Edit State).

Implementation note (B1, §4.1–§4.3): `enter()` is idempotent (a second call during the first load
returns the same promise) and `startEditor` calls it, so the engine may await `session.enter()`
right after `startEditor`. Before the first enter `mode` reads `"testRun"` (no hold yet). With a
Game server and a Project id the document comes from `net.projectDocuments(projectId).get(id)`
through `loadDocument(levelFormat, …)` (migrated), keeping the revision for saves; otherwise from
`assets.document(id)`; a missing `level` Resource or `currentId` edits the running World in place
(`base` null). The editor pushes the `editor` Binding Context with the hold and releases both when
a Test Run starts. Stopping a paused Test Run resumes the clock before the hold is taken again.

### 4.4 World dump equality and restore

```ts
// packages/world/src/entities/equal_world_dumps.ts (exported)
/**
 * Compares two World dumps for the editor's exact-restore and exact-undo guarantees: equal
 * `seed`, `level`, `componentVersions` and entities. Entities are matched by Stable ID; Entities
 * without one are compared in dump order; Entity references compare by the referenced Entity's
 * Stable ID (or dump position). `tick` and `purpose` are not compared.
 */
export function equalWorldDumps(a: WorldDumpDocument, b: WorldDumpDocument): boolean;
/** Human-readable differences (at most `limit`, default 20) for test failures and the editor log. */
export function describeWorldDumpDifferences(
  a: WorldDumpDocument,
  b: WorldDumpDocument,
  limit?: number,
): readonly string[];

// packages/world/src/entities/restore_world_dump.ts (exported)
/** Despawns every Entity, then `loadWorldDump(world, dump)`. Must be called outside a phase. */
export function restoreWorldDump(world: World, dump: WorldDumpDocument): void;
```

Implementation note (A2): `restoreWorldDump` inside a phase throws TAE1110. `loadWorldDump` rebases
`tick` field values ≥ 0 by `world tick − dump.tick` (M04 §5.5, the time left on timers is kept), so
after a Test Run that advanced N Ticks, those values in a new dump are N higher than in the dump
taken at its start; `equalWorldDumps` compares them as written. Edit States hold `-1` ("none") in
most tick fields (no Tick ran); a Component whose spawn hook writes the current Tick into a tick
field makes E4 fail by exactly N there, which the B1 test should treat as expected or avoid.
`-0` and non-finite values are compared through `negativeZero` / `nonFinite`, rewritten from
`entities[i]` to the entry's Stable ID (or dump position) so entry order does not matter.

Implementation note (review fixes, §4.1–§4.4): `host.loadEditState` requests the document with
`{ script: false, spawnEditorOnly: true }` (§13.3), so `persistence.editorOnly` entries and Prefab
instance children are part of the Edit State and are saved back; `testRun.start()` despawns them
after taking its dump (they never exist at runtime) and `stop()` brings them back with it. A Level
without a document that is a code Level is loaded again with `loadLevel(world, definition,
spawnPoint, { script: false })` on the first enter, so a Test Run runs its `setup` once; other
in-place Edit States are edited as they are. `start()` is all or nothing: a Level Script that
throws restores the dump and the time scale, leaves no Test Run active and rethrows. `stop()`
compares the `level` Resource with the Level remembered at `start()` and, when gameplay switched
Levels or a request is pending, loads the Edit State's Level again (the base document through
`host.loadEditState`, or the code Level with `script: false`) before restoring the dump, because a
dump restores Entities only; when that load finishes later (Assets loading) the dump is restored
once more then.

---

## 5. Editor Commands and undo (EDT-12)

```ts
// packages/editor/src/commands/command.ts (exported)
export interface EditorCommand {
  /** Shown in the history and the Edit menu ("Move 2 Entities"). */
  readonly label: string;
  do(world: World): void;
  undo(world: World): void;
}

export interface CommandStack {
  /** Runs `command` and pushes it (clears redo). Inside a gesture it joins the gesture's step. */
  run(command: EditorCommand): void;
  undo(): boolean;
  redo(): boolean;
  /** Starts a gesture: every run() until end() is one undo step labelled `label`. */
  beginGesture(label: string): { end(): void; cancel(): void };
  readonly canUndo: ReadonlySignal<boolean>;
  readonly canRedo: ReadonlySignal<boolean>;
  /** Labels, oldest first. */
  history(): readonly string[];
  /** Number of commands since the last save (the session's `dirty`). */
  readonly sinceSave: ReadonlySignal<number>;
  markSaved(): void;
  clear(): void;
}
```

Built-in command factories (`packages/editor/src/commands/`; all exported from `mod.ts` for
extensions):

```ts
export function setFieldCommand(
  uid: string,
  component: string,
  path: string,
  value: unknown,
): EditorCommand;
/** data undefined removes the Component; otherwise adds or replaces it. */
export function setComponentCommand(
  uid: string,
  component: string,
  data: unknown | undefined,
): EditorCommand;
/** Spawns entity documents (Stable IDs already allocated); undo despawns them. */
export function spawnEntitiesCommand(
  entries: readonly EntityDocument[],
  label?: string,
): EditorCommand;
/** Despawns Entities and their children; undo respawns them from a captured dump. */
export function despawnEntitiesCommand(uids: readonly string[]): EditorCommand;
export function reparentCommand(uid: string, parentUid: string | null): EditorCommand;
export function renameCommand(uid: string, name: string): EditorCommand;
/** Moves an entry within the working document's order (hierarchy reorder). */
export function reorderCommand(uid: string, index: number): EditorCommand;
export function setLevelSettingsCommand(patch: Partial<LevelSettings>): EditorCommand;
/** Several commands as one; undo runs them in reverse. */
export function compositeCommand(label: string, commands: readonly EditorCommand[]): EditorCommand;
```

- Every command MUST capture the state it replaces at `do` time (not at creation), so redo after
  unrelated undos stays exact.
- After each `do`/`undo` the session calls `syncHierarchy(world)` (§5.1) and
  `physics.syncNow()` (§15.2) so children and colliders follow while Ticks are held.
- Typing in a text or number field merges edits of the same field path into one step while the
  field keeps focus. A gizmo or slider drag is one gesture.
- History is unlimited within the session and survives saves (saving calls `markSaved()`, not
  `clear()`). Loading another Level clears it.
- Ctrl+Z / Ctrl+Shift+Z (and Ctrl+Y) are the default bindings of `editorUndo` / `editorRedo`
  (§16).

Implementation note (B1): commands are all-or-nothing instead of restoring the World after a
throw: built-in commands validate before they change anything, and `compositeCommand` undoes its
finished parts when one throws; the stack then reports TAE9605 (the cause attached) with the
history unchanged. `setFieldCommand` accepts a Stable ID string as the value of an `entity` field
(resolved at `do` time); captured values keep Entity references by Stable ID, so undo after a
respawn points at the respawned Entity. It rejects `uid` (the Stable ID is not edited through
fields). `spawnEntitiesCommand` spawns complete entries (no `$prefab`; instances are spawned by
§11/§14 flows) and fails when an id is live; its undo also removes the ids it appended to the
working order. `despawnEntitiesCommand` also captures references other Entities hold to the
despawned ones and restores them on undo. A gesture's step is labelled with the gesture label;
consecutive writes of the same field inside a gesture merge into one entry that keeps the first
capture. `sinceSave` is the distance from the saved position in the history (undoing past a save
counts too; after the saved state left the redo branch it stays > 0). Until stream A2 lands,
`syncHierarchy`, `allocateStableId`, `restoreWorldDump`, `equalWorldDumps`,
`describeWorldDumpDifferences` and `runLevelScript` are local versions with the contract's
signatures in `packages/editor/src/session/world_seams.ts` (the only place the editor reaches them;
the local `runLevelScript` takes the Edit State's document and runs its `script`).

Implementation note (review fixes): `CommandStack` also has `stash(): () => void`, which sets the
history aside (an open gesture ends first; the stack is empty and saved) until the returned
function brings back the undo and redo history and the saved point, dropping what ran meanwhile.
A Prefab edited in isolation (§11) uses it.

### 5.1 Core and world helpers

```ts
// packages/core/src/ecs/sync_hierarchy.ts (exported from @toyart/core)
/** Recomputes the transform of every Entity with `parent` now (what core.hierarchy does per Tick). */
export function syncHierarchy(world: World): void;

// packages/world/src/ids/allocate_stable_id.ts (exported from @toyart/world)
/**
 * A new Stable ID `<base>-<n>` (smallest n ≥ 1) not used by a live Entity nor listed in
 * `reserved` (the working document's ids and retiredIds). `base` is kebab-cased and cut to fit
 * ENTRY_ID_PATTERN.
 */
export function allocateStableId(
  world: World,
  base: string,
  reserved?: ReadonlySet<string>,
): string;
```

Implementation note (A2): `syncHierarchy` is the existing `applyHierarchy` (M04 §2) under the
editor's name. `allocateStableId` counts an id as used when it is the first segment of any live
Stable ID (so `crate-2` is taken while only `crate-2/lid` lives); a base without usable characters
becomes `entity`, and kebab-casing is the Level v1→v2 `kebabId` rule.

---

## 6. Selection and picking (EDT-03, REN-25)

### 6.1 Render seams

```ts
// packages/render/src/renderer.ts (Renderer additions; optional because backend "none" lacks them)
/** Closest Entity under a canvas point (CSS px from the canvas' top-left). */
pick?(x: number, y: number, options?: PickOptions): PickHit | null;
/** Entities whose projected bounds intersect the rectangle (CSS px), nearest first. */
pickRect?(rect: ScreenRectLike, options?: PickOptions): readonly Entity[];
/** World-space ray through a canvas point; false before the first Frame. */
screenRay?(x: number, y: number, out: MutableRay): boolean;
/** Editor highlight; replaces the previous set; [] clears (§6.3). */
setSelectionOutline?(entities: readonly Entity[]): void;

export interface PickOptions {
  /** Mesh layers to consider (default: every layer drawn in this Frame). */
  readonly layers?: readonly MeshLayer[];
  /** Skip an Entity (for example the dragged ones). */
  readonly ignore?: (entity: Entity) => boolean;
}
export interface PickHit {
  readonly entity: Entity;
  /** World-space hit point (absolute, not origin-relative). */
  readonly point: Vec3;
  readonly normal: Vec3;
  readonly distance: number;
}
export interface ScreenRectLike { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface MutableRay { origin: { x: number; y: number; z: number }; direction: { x: number; y: number; z: number } }
```

- Picking uses the last drawn view (the View Override when set, §8). Outline hulls, debug lines
  and editor-hidden Entities (§15.3) are never hit. A child mesh maps to its owning Entity.
- `pick` is CPU ray intersection on the derived objects' bounding spheres, then triangles
  (three `Raycaster`). Budget: ≤ 2 ms for 500 Entities on the reference machine (TUNED
  `PICK_BUDGET_MS`, bench in `packages/render/src/picking/pick_bench.ts`).

Implementation note (A1): §0.1 is confirmed: three 0.187's `Raycaster` intersects `three/webgpu`
meshes on the CPU (`pick_test.ts` uses the real module; the bench measures about 0.04 ms for 500
boxes), so no bounding-box fallback was needed. Candidates are the drawn mesh slots, glTF model slots
(every descendant mesh; skinned meshes with their current CPU bone pose) and Paper Cutouts (layer
`"props"`); children named `hull:` or `selection:` and invisible objects are skipped. `PickHit.distance`
is measured from the ray origin, which `screenRay` puts on the near plane (orthographic rays are
parallel). `pickRect` uses the projected corners of every mesh's geometry box and sorts by the
nearest corner's depth; a drag in any direction works. `MeshLayer` (the `mesh.layer` values) is
exported from `@toyart/render` for `PickOptions.layers`. Before `start()` the facade answers null, `[]`
and false. `ProjectionSnapshot` now keeps the view matrix's z row, so depths and rays are right for
orthographic views too.

### 6.2 Selection

```ts
// packages/editor/src/selection/selection.ts (exported)
export interface Selection {
  /** Selected Stable IDs; the last one is the primary (inspector, gizmo pivot). */
  readonly uids: ReadonlySignal<readonly string[]>;
  readonly primary: ReadonlySignal<string | null>;
  set(uids: readonly string[]): void;
  add(uids: readonly string[]): void;
  toggle(uid: string): void;
  clear(): void;
}
```

- Click: select the picked Entity (Prefab instance children select their instance root unless
  Alt is held). Shift+click adds, Ctrl+click toggles. Drag on empty space draws a box
  (`pickRect`); Shift adds. Esc clears.
- Select by name or Component: the hierarchy search (§9) and the palette commands "Select by
  name…" and "Select with Component…".
- Selection is not an undo step. Despawned uids drop out of the Selection; undo restores them.

Implementation note (B1): `pick`/`pickRect` hits map back through `world.get(id)`; a hit on an
Entity without a Stable ID selects nothing (E6). The selection outline is set from an effect over
the Selection and cleared during Test Runs.

### 6.3 Selection outline

Render draws the selected Entities with a screen-constant outline of 2 px (TUNED
`SELECTION_OUTLINE_PX`) in the editor accent `#FFB020` (TUNED `SELECTION_OUTLINE_COLOR`), for
meshes and Paper Cutouts, independent of Style outlines and Quality. It is editor-only derived
state: never in captures with `capture({ editor: false })` (default true while set), never saved.

Implementation note (A1): `CaptureOptions` gains `editor?: boolean` (default true). The outline is
one `selection:<id>` child per mesh of the render object sharing its geometry, an inverted hull
extruded in clip space by `SELECTION_OUTLINE_PX` × the pixel ratio (so 2 CSS px), along
`outlineNormal` when the geometry has it, else `normalLocal`; skinned primitives get a `SkinnedMesh`
bound to their skeleton (`createSkinnedHull`). It is re-attached every Frame when render sync replaced
the render object. Thumbnails always capture without it.

---

## 7. Gizmos and snapping (EDT-04)

- Tools: Select (Q), Move (W), Rotate (E), Scale (R) (`editorTool*` Actions, §16). Space: world
  or local (`editorToggleSpace`, X). Snapping on by default; holding Ctrl while dragging
  disables it (`editorToggleSnap` flips the default).
- Steps (TUNED, `packages/editor/src/gizmos/snapping.ts`): `MOVE_SNAP_M = 0.25`,
  `ROTATE_SNAP_DEG = 15`, `SCALE_SNAP = 0.1`. Move snaps the resulting position on the dragged
  axes to the grid; rotate snaps the drag angle; scale snaps the factor.
- **2.5D axis lock** by the Level's Perspective: `sideScroller` moves on X and Y, rotates around
  Z, scales X and Y; `topDown` moves on X and Z, rotates around Y; `full3d` all three axes. The
  centre handle moves on the **editing plane**: XY at the active layer depth (§15.3) for
  side-scroller, the XZ plane through the pivot otherwise.
- Pivot: the primary's position; all selected Entities move by the same delta, rotate and scale
  about the pivot. Children of selected parents are not moved twice.
- Rendering: one SVG in the editor layer; axes red/green/blue (`#E5484D`, `#30A46C`,
  `#3E63DD`), hovered handle in the accent colour; handle size 72 px (TUNED). Rotation rings are
  projected circles of 48 segments.
- A drag is one gesture: `beginGesture` on pointerdown, `setFieldCommand(transform...)` per move
  (replacing the previous value), `end()` on pointerup, `cancel()` (restores) on Esc.

```ts
// packages/editor/src/gizmos/gizmo_math.ts (exported for tests and extensions)
export function snap(value: number, step: number): number;
/** Signed distance along `axis` between where ray0 and ray1 cross the axis line through `origin`. */
export function axisDragDistance(ray0: Ray, ray1: Ray, origin: Vec3, axis: Vec3): number;
/** Delta on a plane (point + normal) between two rays; null when a ray is parallel to it. */
export function planeDragDelta(ray0: Ray, ray1: Ray, point: Vec3, normal: Vec3): Vec3 | null;
/** Angle (degrees, signed) swept around `axis` through `origin` between two rays. */
export function ringDragAngle(ray0: Ray, ray1: Ray, origin: Vec3, axis: Vec3): number;
export type GizmoAxes = {
  readonly move: readonly Axis[];
  readonly rotate: readonly Axis[];
  readonly scale: readonly Axis[];
};
export type Axis = "x" | "y" | "z";
/** The axis lock of a Perspective. */
export function gizmoAxesFor(perspective: Perspective): GizmoAxes;
```

Implementation note (B1): `Ray` is `{ origin: Vec3; direction: Vec3 }` (direction need not be
normalised) and is exported from `mod.ts` with the functions and the three snap constants. In
local space, Move snaps the dragged distance (not the world position). Scale divides the axis
drag by the handle's world length (`GIZMO_HANDLE_PX` projected at the pivot). `topDown` scales on
all three axes. An Entity with `parent` gets its local offsets (`parent.position`/`rotation`/
`scale`) written, since the hierarchy derives its `transform`. The gizmo is drawn from the
renderer's existing `projectPoint`; without it (backend "none") nothing is drawn.

---

## 8. Editor camera (EDT-15)

### 8.1 Render seam

```ts
// packages/render/src/renderer.ts (Renderer additions)
/** Draws through `view` instead of the used camera while set; null returns to the game camera. */
setViewOverride?(view: ViewOverride | null): void;
/** The view of the last drawn Frame (the game camera or the override). */
currentView?(): ViewOverride | null;

export interface ViewOverride {
  readonly position: Vec3;
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly projection: "perspective" | "orthographic";
  /** Vertical field of view (perspective). */
  readonly fovDeg: number;
  /** Visible height in metres (orthographic). */
  readonly orthoHeight: number;
  readonly near: number;
  readonly far: number;
}
```

While a View Override is set, render also draws the `editor` mesh layer (M01 §7.2). Orthographic
uses a real `OrthographicCamera`; the Style post chain runs unchanged (DoF is skipped in
orthographic).

Implementation note (A1): yaw and pitch follow the camera rigs (core yaw convention: yaw 0 looks
toward −Z, positive turns counterclockwise seen from above; pitch is the angle below the horizon, so
Top is pitch 90, Side yaw 0 pitch 0, Front yaw 90 pitch 0); the orientation is built from yaw and
pitch, not `lookAt`, so straight-down views have no singularity. `viewDirection(out, yaw, pitch)` is
exported for the editor camera. A perspective override overwrites the game camera after
`render.camera` (the rig re-applies its own projection once the override is cleared). Orthographic
views draw through their own camera and a second `PostPipeline` built for it on first use and after a
Quality switch (the scene pass and GTAO bind their camera at build time); DoF is skipped by zeroing
its weights each Frame. Edge ink and AO keep their perspective depth reconstruction in orthographic
views (an approximation). Lights, the light pool and the shadow fit keep following the game camera's
aim; layer culling measures from the override. Numbers are sanitized (finite, near > 0, far > near,
fov 1..170, height > 0). `currentView()` is null before the first Frame; for the game camera it gives
the rig's yaw and pitch, the camera's fov, near and far, and as `orthoHeight` the visible height at
the look-at distance. A new override projection opens a recompile-guard settle window.

### 8.2 Controller

`packages/editor/src/camera/editor_camera.ts`: starts from `currentView()` of the game camera,
then:

- Right mouse drag: look; with it held, WASD/QE fly at 8 m/s (Shift ×3) (TUNED
  `FLY_SPEED_M_S`). Middle drag: pan. Wheel: dolly toward the cursor. Alt+left drag: orbit the
  pivot (selection centre, else the picked point).
- F (`editorFocus`): frame the selection's bounds (fit with 20 % margin).
- Views (toolbar and palette): Perspective, Top (orthographic, looking −Y), Side (orthographic,
  looking −Z), Front (orthographic, looking −X). Numpad 7/1/3 and 5 (toggle
  projection) are the defaults.
- 2.5D-aware defaults on first enter: `sideScroller` → Side orthographic centred on the game
  camera's target with the same visible height; `topDown` → the game camera's pose; `full3d` →
  the game camera's pose, perspective.
- The override is cleared when a Test Run starts and restored when it stops.

Implementation note (B1, corrected at integration): the editor uses render's View Override
convention (`viewDirection`, §8.1): yaw 0 looks along −Z, positive yaw turns toward −X
(counter-clockwise seen from +Y), pitch is the angle below the horizon (Top is pitch 90); forward =
`(−sin yaw · cos pitch, −sin pitch, −cos yaw · cos pitch)` (`camera_math_test.ts` checks it against
`viewDirection`). Without `currentView()` the first pose is
`FALLBACK_VIEW` (`camera_math.ts`). Data has no mesh bounds, so F frames the selected positions
each grown by 1 m (with the 20 % margin); "Frame Level" uses `settings.bounds` when set. Look is
0.2°/px (TUNED `LOOK_DEG_PER_PX`); a wheel step dollies 15 % of the distance to the picked point
(perspective) or zooms the orthographic height by 13 %.

---

## 9. Hierarchy panel (EDT-05)

- A tree of Entities with a Stable ID: roots in working-document order (new ones appended),
  children under `parent`, Prefab instances as one node with their children folded (expandable,
  read-only names, editable through overrides). Entities without a Stable ID are listed at the
  end, greyed, not selectable (E6).
- Rename (double-click or F2 `editorRename`): `renameCommand` (writes `name.value`).
- Reorder and reparent by drag and drop: `reorderCommand` / `reparentCommand` (keeps the world
  transform).
- Duplicate (Ctrl+D `editorDuplicate`): copies the entries with new Stable IDs
  (`allocateStableId`), offset by one snap step on the first moveable axis, selects the copies.
- Delete (Delete `editorDelete`): `despawnEntitiesCommand` (children included).
- Search: filters by name, Stable ID or Component name (`c:transform`), highlights matches.
- Virtualised list: 10 000 Entities scroll without frame drops (TUNED `HIERARCHY_ROW_PX = 24`).

Implementation note (B1): the working-document order lists every entry id, as the Level's
`entities` do (children included); the hierarchy sorts roots by it and children by EntityId.
Reorder drops onto the upper half of a root row, reparent onto the lower half, Alt+drop
unparents. Duplicate serializes the copies with purpose "authored", so a copied Prefab instance
becomes plain Entities (instancing belongs to §11).

---

## 10. Inspector and Editor Extensions (EDT-06, EDT-19)

### 10.1 Schema-driven inspector

```ts
// packages/editor/src/inspector/inspector_model.ts (exported)
export type FieldWidget =
  | {
    readonly kind: "number";
    readonly path: string;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly unit?: Unit;
  }
  | {
    readonly kind: "integer";
    readonly path: string;
    readonly min?: number;
    readonly max?: number;
  }
  | {
    readonly kind: "range";
    readonly path: string;
    readonly min?: number;
    readonly max?: number;
    readonly unit?: Unit;
  }
  | { readonly kind: "boolean"; readonly path: string }
  | { readonly kind: "text"; readonly path: string; readonly maxLength?: number }
  | { readonly kind: "assetId"; readonly path: string; readonly assetType?: AssetType }
  | { readonly kind: "stableId"; readonly path: string }
  | { readonly kind: "enum"; readonly path: string; readonly values: readonly string[] }
  | { readonly kind: "literal"; readonly path: string; readonly value: unknown }
  | { readonly kind: "color"; readonly path: string; readonly paletteSlots: boolean }
  | { readonly kind: "vec2" | "vec3"; readonly path: string; readonly unit?: Unit }
  | { readonly kind: "quat"; readonly path: string }
  | { readonly kind: "entity"; readonly path: string }
  | {
    readonly kind: "list";
    readonly path: string;
    readonly item: FieldWidget;
    readonly maxLength?: number;
  }
  | { readonly kind: "object"; readonly path: string; readonly fields: readonly NamedWidget[] }
  | {
    readonly kind: "record";
    readonly path: string;
    readonly value: FieldWidget;
    readonly keys?: readonly string[];
  }
  | {
    readonly kind: "variant";
    readonly path: string;
    readonly tag: string;
    readonly cases: Readonly<Record<string, readonly NamedWidget[]>>;
  }
  | { readonly kind: "optional"; readonly path: string; readonly field: FieldWidget }
  | { readonly kind: "custom"; readonly path: string; readonly editor: string };
export interface NamedWidget {
  readonly name: string;
  readonly doc?: string;
  readonly widget: FieldWidget;
}

/** The widgets of a Component's authored fields (runtime fields omitted), custom editors applied. */
export function inspectorModel(
  component: RegisteredComponent,
  editors?: FieldEditorRegistry,
): readonly NamedWidget[];
```

- Every `FieldDef` kind of M01 §3.2 maps to a widget; there is **no "unsupported" case**. The
  exit criterion is the test that builds the model for every Component a full Game registers
  (sandbox registry) and the e2e that renders the inspector for one Entity of each built-in
  Component (§21.1).
- `tick` fields are runtime and never shown. `quat` edits as Euler degrees (XYZ). `color` offers
  the palette slots of the active Style and a hex picker. `assetId` opens a picker filtered by
  `assetType` (from the asset browser, §14). `entity` picks by clicking in the viewport or from
  the hierarchy and stores the Entity's Stable ID reference.
- Values are validated with `validateFieldValue` before a command runs; invalid input stays in
  the field, marked, with the TAE code as a tooltip.
- Add Component: a searchable menu of every registered Component not on the Entity; Behaviors
  (registry `behavior: true`) are listed first under "Behaviors". Remove: a menu item per
  Component (not for `uid`).
- A Prefab instance shows overridden fields in bold with "Revert" per field and "Apply to Prefab"
  (§11).

### 10.2 Editor Extensions

```ts
// packages/editor/src/extensions/define_extension.ts (exported)
export interface EditorExtension {
  readonly kind: "editorExtension";
  /** Unique, camelCase (TAE9604 on a duplicate). */
  readonly name: string;
  readonly panels?: readonly EditorPanel[];
  readonly fieldEditors?: readonly FieldEditor[];
  readonly gizmos?: readonly EditorGizmo[];
  readonly tools?: readonly EditorTool[];
  readonly commands?: readonly PaletteCommand[];
}
export function defineEditorExtension(extension: Omit<EditorExtension, "kind">): EditorExtension;

export interface EditorContext {
  readonly host: EditorHost;
  readonly session: EditorSession;
}
export interface EditorPanel {
  readonly name: string; // camelCase, unique among panels
  readonly title: string;
  readonly dock: "left" | "right" | "bottom";
  render(context: EditorContext): VNode;
}
export interface FieldEditor {
  readonly name: string;
  /** Applies to a Component field path ("myComponent.curve") or to a field kind/format ("kind:color"). */
  readonly appliesTo: string;
  render(
    props: {
      readonly value: unknown;
      readonly onChange: (value: unknown) => void;
      readonly context: EditorContext;
    },
  ): VNode;
}
export interface EditorGizmo {
  readonly name: string;
  /** Component name the gizmo draws for (when the Entity is selected). */
  readonly component: string;
  render(props: { readonly uid: string; readonly context: EditorContext }): VNode; // SVG elements
}
export interface EditorTool {
  readonly name: string;
  readonly title: string;
  readonly shortcut?: string; // binding string, added to the editor context
  onPointerDown?(event: EditorPointerEvent, context: EditorContext): void;
  onPointerMove?(event: EditorPointerEvent, context: EditorContext): void;
  onPointerUp?(event: EditorPointerEvent, context: EditorContext): void;
}
export interface EditorPointerEvent {
  readonly x: number;
  readonly y: number;
  readonly buttons: number;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
}
export interface PaletteCommand {
  readonly id: string; // "myGame.spawnWave"
  readonly title: string;
  readonly shortcut?: string;
  run(context: EditorContext): void | Promise<void>;
}
export type FieldEditorRegistry = ReadonlyMap<string, FieldEditor>;
```

The built-in panels (hierarchy, inspector, assets, problems, style, physics, Level settings,
layers) are written with the same `EditorPanel` interface (E: dogfooding); names are reserved
(TAE9604 when an extension reuses one).

Implementation note (B1, §10.1–§10.2): `hex` fields (Style Preset colours) map to
`{ kind: "color", paletteSlots: false }`; `tick` and `runtime: true` fields are omitted. Widgets of
list items and record values use the path placeholder `[]` (`items[]`, `items[].value`); the view
substitutes the index or key. Custom field editors match `"<component>.<path>"`, then
`"kind:<format>"` for `assetId`/`stableId` strings, then `"kind:<kind>"`; two field editors for the
same `appliesTo` are TAE9604. Validation runs `validateData` on a copy of the Component data with
the new value (core's `validateFieldValue` is not exported); messages without a code get
`TAE1003:`. The exit-criterion test builds the model for every authored Component of a full engine
Game (`createGame({ headless: true })`); the sandbox-registry variant belongs in `apps/sandbox`
(packages and apps type-check as separate programs). An `entity` field takes a Stable ID typed in
or the "use selected Entity" button; `assetId` is a text field until B2's asset picker registers a
`kind:assetId` field editor.

---

## 11. Prefab editing (EDT-08)

```ts
// packages/world/src/prefabs/save_prefab.ts (exported)
export interface PrefabSaveOptions {
  /** Existing document to merge onto (keeps entry order and authored keys), or null to create. */
  readonly base: PrefabDocument | null;
  /** New Prefab name when base is null. */
  readonly name?: string;
}
/**
 * Writes the Entity tree under `root` (by Stable ID) as a Prefab document: `root` becomes entry
 * "root", its descendants keep their paths. Component data relative to defaults, like
 * levelDocumentFromWorld. Fails with TAE7311 for data a document cannot express.
 */
export function prefabDocumentFromWorld(
  world: World,
  rootUid: string,
  options: PrefabSaveOptions,
): PrefabDocument;

// packages/world/src/prefabs/prefab_overrides.ts (exported)
/** The instance's overrides (root patch and $overrides by path) against its resolved Prefab. */
export function instanceOverrides(world: World, instanceUid: string): EntityDocument;
/** A Prefab document with the instance's overrides applied to it (apply). */
export function applyOverridesToPrefab(
  prefab: PrefabDocument,
  overrides: EntityDocument,
): PrefabDocument;
```

- **Create Prefab from selection** (palette, hierarchy menu): asks a name; the selected roots
  become the Prefab (one root: that Entity; several: a new root at their centre with them as
  children); saves `prefab.<name>` (create, §12); replaces the selection by one instance at the
  same place (one composite command; undo restores the Entities, the saved document stays).
- **Edit in isolation**: opens the Prefab as a temporary Edit State (a Level document with one
  instance entry expanded to plain Entities, the Level's Perspective and Style); the toolbar shows
  "Editing prefab.<name>" with Save and Close. Save writes `prefabDocumentFromWorld`; Close
  returns to the Level's Edit State (kept as a dump, restored exactly; its undo history kept).
- **Apply / revert overrides**: per field (inspector) and per instance (hierarchy menu). Apply
  saves the Prefab document with `applyOverridesToPrefab` and clears those overrides on the
  instance; revert clears them. Both are commands on the Level (the Prefab save is not undoable
  and says so in the confirmation).
- **Variants**: "Create variant" on a Prefab (asset browser) writes `prefab.<name>` with
  `base: "<original>"` and no entries; editing a variant in isolation saves only the patches
  (`$add` entries for added Entities; removing base entities stays unsupported, TAE7406, M04).
- After a Prefab save, Prefab instances in the Edit State refresh through the existing hot-apply
  path (`diffResolvedLevels` / `applyLevelDiff`, M04 §6.9) without losing unsaved Level edits.

Implementation note (A2):

- `prefabDocumentFromWorld` walks the tree through `parent` from the root. Entry ids: "root" for
  the root; for descendants the Stable ID after `<rootUid>/` ("lid"), else their own Stable ID,
  kebab-cased with "/" as "-" and suffixed `-2`… when taken. The root's `transform.position` is
  not written (instances place the Prefab; rotation and scale stay). References inside the tree
  become entry ids, references outside it absolute ("/<id>"). A descendant that is an instance
  root (`prefabInstance.path` "", or a base entry with `$prefab`) is written as an instance entry
  and covers its own children. A root that is an instance of `base.id` itself is written as plain
  Entities (never an instance of itself), so an unchanged Prefab spawned with `spawnPrefab(…, { id })`
  saves back byte for byte. Base entries whose Entity is gone move to `retiredIds`. A missing root
  is TAE1002.
- Variants: patches are written for the base's single-segment paths only; an edit below a nested
  instance of the base ("gear/arm") is not written (deeper paths belong to that instance's entry).
  `$add` entries are written for new single-segment paths.
- `instanceOverrides` is the instance entry `levelDocumentFromWorld` writes with no pins (TAE1002
  for an unknown uid, TAE7401 when the Entity is not a resolved instance root).
- `applyOverridesToPrefab` merges schema-free (objects key-wise, other values replace); `null` is
  kept in patch entries (instance entries, variant patches, `$overrides`) and deletes the key in
  full entries. New Components enter `componentVersions` at the document's version or 1; save
  through the loader, which checks versions.

Implementation note (B2, `src/prefab_editing/`): `prefabDocumentFromWorld` is called with
`name` = the kebab Prefab name (`"toy-crate"`, not the id). Several selected roots are grouped by
running a temporary composite (`spawnEntitiesCommand` of the group root + `reparentCommand` per
root), writing the document, then undoing it; the command the stack runs is
`compositeCommand([despawnEntitiesCommand(roots), spawnEntitiesCommand([{ id, $prefab, transform }])])`,
so `spawnEntitiesCommand` must accept instance entries (`$prefab`). Apply leaves the instance's
`transform` (its placement) out of the Prefab. Revert per instance respawns the instance from its
Prefab with the same Stable ID and placement (one composite command); revert per field sets the
value the Prefab chain authors (variants' patch entries over their bases) with `setFieldCommand`.
Isolation of a non-variant expands its entries into plain Level entries (`root` renamed to the
Prefab name, `"root"`/`"/x"` references rewritten); a variant is opened as one instance entry of
itself, so its save writes patches only. Close restores the Level's dump (`restoreDump`, the same
steps as `restoreWorldDump`).

Implementation note (review fixes, §11): isolation has its own undo history: opening it calls
`commands.stash()` and Close brings the Level's history back, so isolation edits never reach the
Level's stack or its `sinceSave`. Close loads the Level document again through
`host.loadEditState` before restoring the dump (`reloadEditState` in `src/save/restore_dump.ts`),
so the `level` Resource names the Level, not the temporary `level.<root>` document. While a Prefab
is isolated, `editor.save` (Ctrl+S, the toolbar's Save) saves the Prefab like the bar's Save, the
save controller refuses a Level save with TAE9603, and no Draft is stored. Apply and revert per
instance are the palette commands `editor.applyOverrides` (after a confirmation that says the
Prefab save is not undoable) and `editor.revertOverrides`, on the instance the primary selection
belongs to; Apply writes the Prefab and leaves the instance as it is until the Prefab hot-applies.
Per-field apply/revert in the inspector and a hierarchy context menu are not built (roadmap Open
issues).

---

## 12. Saving, conflicts and Drafts (EDT-13)

### 12.1 Typed clients in `@toyart/net`

```ts
// packages/net/src/projects/project_documents.ts (exported)
export interface ProjectDocumentInfo {
  readonly id: string;
  readonly type: string;
  readonly revision: string;
  readonly source: "files" | "database" | "base";
}
export interface FetchedDocument {
  readonly id: string;
  readonly revision: string;
  /** Canonical JSON text, exactly as stored. */
  readonly text: string;
}
export type PutResult =
  | { readonly ok: true; readonly revision: string }
  | { readonly ok: false; readonly conflict: true; readonly currentRevision: string };
export interface ProjectDocumentsClient {
  list(prefix?: string): Promise<readonly ProjectDocumentInfo[]>;
  /** null when the document does not exist (404 TAE8807). */
  get(id: string): Promise<FetchedDocument | null>;
  /** Creates (If-None-Match: *) when revision is null, otherwise updates (If-Match). A 409 resolves to a conflict. */
  put(id: string, text: string, revision: string | null): Promise<PutResult>;
  delete(id: string, revision: string): Promise<PutResult>;
  history(id: string): Promise<{ readonly source: "git" | "database"; readonly revisions: readonly DocumentRevisionInfo[] }>;
}
export interface DocumentRevisionInfo { readonly revision: string; readonly authorId: string | null; readonly createdAt: string; readonly contentHash: string; readonly deleted: boolean }

// packages/net/src/projects/project_assets.ts (exported)
export interface UploadedAssetInfo {
  readonly id: string;
  readonly kind: "texture" | "mesh";
  readonly mediaType: string;
  readonly fileName: string;
  readonly sha256: string;
  readonly size: number;
  readonly width?: number;
  readonly height?: number;
  readonly createdAt: string;
}
export interface ProjectAssetsClient {
  list(): Promise<readonly UploadedAssetInfo[]>;
  /** POST with X-ToyArt-File-Name (lower-cased by the client) and optional X-ToyArt-Asset-Id. */
  upload(file: Blob, fileName: string, assetId?: string): Promise<UploadedAssetInfo>;
  delete(id: string): Promise<void>;
  /** The uploads manifest (§14.2). */
  manifest(): Promise<AssetManifestDocument>;
}

// NetClient additions
projectDocuments(projectId: string): ProjectDocumentsClient;
projectAssets(projectId: string): ProjectAssetsClient;
```

Other problem answers throw TAE8002 as in M06. `packages/net/src/testing/fake_server.ts` gains
the documents and assets routes (in-memory revisions `r<n>`, 409 with `currentRevision`).

Implementation note (A2):

- `manifest()` returns `UploadsManifestDocument` (exported from `@toyart/net`), the same shape as
  `AssetManifestDocument` written out in net, because net imports only core (layering test). It is
  structurally assignable to `AssetManifestDocument`.
- `ProjectAssetsClient` adds `fetchFile(file): Promise<ArrayBuffer>`: the bytes of an uploads
  manifest `file` (`blobs/sha256-<hex>`, TAE8001 for any other path) fetched **with the access
  token** (the blob route is ProjectViewer, so a plain `httpAssetSource` gets 401). The engine's
  uploads source is `{ description, fetch: (file) => projectAssets(id).fetchFile(file) }`.
- `NetResponse` gains `text` (the body exactly as received; `get` returns it) and, with the new
  request option `binary: true`, `bytes`.
- `delete` succeeds with `{ ok: true, revision: "" }`; the server's 409 carries the current
  Revision as the problem item `{ path: "currentRevision", message: <revision> }`.
- The fake server keeps one Revision counter for every Project; `putDocument(projectId, id, text)`
  and `document(projectId, id)` change and read documents behind a client's back (conflict tests).
  Upload rules there are simplified (extension decides the kind, no image checks).

### 12.2 Save flow

- Save (Ctrl+S `editorSave`): text = `formatDocument(levelDocumentFromWorld(world, { base,
  removeMissing: true }))` with the working entry order (§9); `put(id, text, baseRevision)`.
  Success: `base` = the saved document, `markSaved()`, toast "Saved level.<name>".
- Saving does not leave Edit Mode and does not clear undo history.
- New Levels (§13) save with `revision: null`.

### 12.3 Conflicts

```ts
// packages/world/src/documents/document_diff.ts (exported)
export type DocumentChange =
  | { readonly kind: "entryAdded"; readonly id: string }
  | { readonly kind: "entryRemoved"; readonly id: string }
  | { readonly kind: "entryMoved"; readonly id: string; readonly from: number; readonly to: number }
  | {
    readonly kind: "valueChanged";
    readonly id: string | null;
    readonly path: string;
    readonly before: unknown;
    readonly after: unknown;
  };
/** Changes from `before` to `after` (entries by id; `id: null` for envelope/settings paths). */
export function diffDocuments(
  before: DocumentEnvelope,
  after: DocumentEnvelope,
): readonly DocumentChange[];

// packages/world/src/documents/merge_documents.ts (exported)
export interface MergeConflict {
  readonly id: string | null;
  readonly path: string;
  readonly ours: unknown;
  readonly theirs: unknown;
}
export interface MergeResult<D> {
  readonly merged: D;
  readonly conflicts: readonly MergeConflict[];
}
/**
 * Three-way merge by entry id and Component path. Non-overlapping changes combine; the same path
 * changed differently is a conflict and `merged` keeps `ours` there. Entry order: theirs, then
 * our added entries in our order.
 */
export function mergeDocuments<D extends DocumentEnvelope>(
  base: D,
  ours: D,
  theirs: D,
): MergeResult<D>;
```

On a conflict the editor fetches the current document and opens the **conflict dialog**: the
diff of theirs against our base and of ours against our base (`diffDocuments`, grouped by entry),
and three choices:

- **Merge**: `mergeDocuments(base, ours, theirs)`; when `conflicts` is empty the result is loaded
  as the Edit State (as one command, so it is undoable) and saved with the current revision;
  otherwise each conflict is listed with "keep mine" / "take theirs" radio buttons, then the same.
- **Overwrite**: `put` with the current revision and our text.
- **Cancel**: nothing changes; the Level stays dirty.

Implementation note (A2): diffs and merges work on leaf paths: a primitive, an array (compared
whole) or an empty object is a leaf, so `transform: {}` becoming `{ position: … }` is the leaf
`transform` removed plus the new `transform.position.*` leaves. `entryMoved` lists the fewest
moves that explain the new order (entries outside a longest increasing subsequence). An entry one
side removed and the other changed is a conflict on path "" (ours wins: removed or kept).
`componentVersions` merges to the union with the higher version per Component and `retiredIds` to
the union of all three sides minus ids still used; neither produces conflicts.

### 12.4 Drafts

- Every 30 s (TUNED `DRAFT_INTERVAL_MS`) while dirty and on `pagehide`, the editor stores a
  **Draft**: `{ id, baseRevision, savedAt, text }` in `localStorage` under
  `toyart.editor.draft.<projectId>.<documentId>` (wrapped in try/catch; disabled without
  storage).
- On enter, a Draft newer than the loaded revision's fetch is offered: "Restore unsaved edits from
  <time>?" Restore loads it as the Edit State (dirty); Discard deletes it. A successful save
  deletes the Draft. Drafts never reach the server.

Implementation note (B2, `src/save/`): the save flow, conflict model and Drafts report outcomes
(`{ kind, code, message }`) instead of throwing; the codes are TAE9602, TAE9603 and TAE9606 and the
messages go to the toasts. A Merge (and a Draft restore) is one command whose `do` dumps the World
and calls `host.loadEditState(document)` and whose `undo` restores that dump, so the Level stays on
its server base revision and is dirty. "Take theirs" writes theirs' value at the conflict path
(removing the key when theirs has none). After a save the session's `base` follows the saved
document through an optional `session.setBase(document)`; the save controller keeps the saved
document as its own base until the session loads another one. The editor tells the content tools
which document and revision the Edit State came from with `trackLevel(context, { id, revision,
fetchedAt })` (exported from `mod.ts`), which also offers a newer Draft; `ContentDialogs` renders
the conflict, Draft, New-Level and Create-Prefab dialogs.

Implementation note (review fixes, §12.2–§12.4):

- A Draft is offered whenever one is stored for the loaded document, not by comparing `savedAt`
  with the fetch time (every Draft written before a reload or a crash is older than the next
  fetch); `fetchedAt` is optional and unused. A Draft whose text equals the loaded Edit State's
  save text is deleted instead. One whose `baseRevision` differs from the loaded revision is
  offered with a note that saving it replaces the server's newer changes (`draftIsStale`).
- The Merge and Draft-restore command also resets the working document (entry order and Level
  settings) to the loaded document, and its undo puts the previous ones back, so later saves keep
  the merged settings and order.
- "Take theirs" on a whole-entry conflict (path "") removes the entry when theirs removed it, and
  restores their entry when we removed it, after the entry that precedes it in theirs' order.
- `SaveController.moved(document, revision)`: after the open Level is renamed (§13.2) the base,
  the target and the stack's saved point follow the renamed document, so later saves write the
  new id and name.
- `levelDocumentFromWorld` with `removeMissing` keeps a base entry that writes
  `persistence.editorOnly: true` when its Entity is absent, and an instance keeps the authored
  `$overrides` of a child that is not spawned (a safety net for Edit States loaded without
  editorOnly Entities).

---

## 13. Level management and Level format v3 (EDT-24)

### 13.1 Format v3

```ts
// packages/world/src/level/level_document.ts
export interface LevelSettings {
  readonly perspective?: Perspective;
  readonly style?: StyleSpec;
  readonly styleTransition?: StyleTransitionSpec;
  readonly recipe?: string | null;
  /** World-space box the camera and the editor's "frame Level" use (M08). */
  readonly bounds?: { readonly min: Vec3; readonly max: Vec3 };
  /** Entities with `atSpawnPoint` falling below this Y return to their spawn point (M08). */
  readonly killPlaneY?: number;
  /** Rig used where a camera's `rig` is "auto" (M08). */
  readonly cameraRig?: CameraRigName;
  /** Music Asset ID; stored now, played from M14 (AUD). */
  readonly music?: string | null;
  /** Name of the default spawn point (`spawnPoint.name`), default "default" (M08). */
  readonly spawnPoint?: string;
}
```

`levelFormat` goes to `formatVersion: 3`; migration `level_v2_to_v3.ts` changes only the version
(no field is required); fixture `packages/world/src/level/fixtures/level_v2.level.json` →
expected v3. `deno task assets:import --migrate` rewrites the repo's Levels; JSON Schemas and
the engine catalog regenerate (`deno task codegen`).

Runtime (`level_settings_runtime.ts`, a postTick System `world.levelSettings`):

- `bounds`: copied into the used camera's `bounds` when the camera has none.
- `killPlaneY`: an Entity with `atSpawnPoint` whose `transform.position.y` < `killPlaneY` is
  placed at its spawn point (`placeAtSpawnPoint`) and the event `levelFellOut` (Entity, spawn
  point) is emitted.
- `cameraRig`: replaces the Perspective-based resolution of `rig: "auto"`.
- `spawnPoint`: the default spawn point name for `loadLevel` when the caller passes none.

Implementation note (A2):

- The fixtures are `packages/world/testdata/level-v2.level.json` and its migrated form
  `level-v2-migrated.level.json` (the QA-09 fixture scan reads only `packages/<name>/testdata/`).
  `level-v1-migrated.level.json` now holds the current (v3) form of the v1 fixture.
- `cameraRig` is the world type `LevelCameraRig` (same values as render's `CameraRigName`; world
  does not import render), exported with `LEVEL_CAMERA_RIGS`. `music` is an Asset ID up to 96
  characters or null; `spawnPoint` 1–64 characters; `bounds` needs min ≤ max per axis.
- The System runs `after: ["physicsWriteback"], before: ["core.hierarchy"]`; the headless and
  browser schedule tables (`apps/sandbox/src/hello_level_test.ts`, `create_game_test.ts`) gain
  the row `postTick 3 world.levelSettings`. It does nothing (and allocates nothing) without v3
  settings, so recordings and `stateHash` tests are unchanged.
- World cannot change render's rig resolution, so the System (key `levelSettings`, postTick)
  writes `settings.cameraRig` into every camera whose `rig` is "auto" and `settings.bounds` into
  every camera without `bounds` (all cameras, not only the used one: render picks the used one),
  and undoes both when the Level document changes. Edit Mode runs no Tick, so Edit States and
  saves never see these writes.
- `killPlaneY` moves the Entity's `transform` in place to the Spawn Point the Level was loaded at
  (`level` resource; default `settings.spawnPoint`) and emits `levelFellOut { entity, spawnPoint }`
  (event `LevelFellOut`, exported). World does not import physics: a body follows only when a
  reader calls `teleport` (engine glue, stream C), otherwise physics writes its pose back.
- `spawnPoint` applies to Level documents only (code Levels keep "default"); an explicit
  `spawnPoint` option wins.
- `LevelRequestOptions` extends `LoadLevelOptions`, so `level.request(source, { script: false })`
  and `game.loadLevel(document, { script: false })` load a document without its Level Script too
  (the engine's `loadEditState` needs a document load). `runLevelScript` also places the
  `atSpawnPoint` Entities the script spawned (as a load does), leaves the others where they are,
  is a no-op before the first Level, and throws TAE1110 inside a phase.

### 13.2 Level management UI

- **Levels panel** (toolbar "Level ▾"): lists `projectDocuments.list("level.")`; Open (asks to
  save when dirty, then loads that Level as the Edit State); New; Duplicate (copy as
  `level.<name>-copy`, then open); Rename (create the new id from the current text, delete the old
  one with its revision; references from Portals are not rewritten, a toast says so); Delete
  (confirmation; `delete(id, revision)`).
- **New-Level dialog**: name (kebab, validated against the id pattern), Perspective
  (`topDown`, `sideScroller`, `full3d`), Preset Blend (sliders per registered Style Preset,
  normalised), then creates `{ type: "level", formatVersion: 3, settings, entities: [a ground
  and a spawn point] }` and saves it with `revision: null`.
- **Level settings panel**: the v3 settings, with bounds/kill plane drawn as editor lines
  (`debug` layer) while the panel is open; changes are `setLevelSettingsCommand`s.

Implementation note (B2, `src/levels/`): a new Level writes `formatVersion: 3` with
`settings.spawnPoint: "default"`, a 20 × 20 m ground (`mesh` box + `collider` box) and a spawn
point 1 m above it; a single-preset blend is written as the preset id. Each settings change is
checked first (bounds min ≤ max, finite kill plane, spawn point name 1-32 characters, music an
Asset ID or null) and refused with a message instead of running a command. The panels read the
working settings from an optional `session.levelSettings` signal, else from the base document.
Opening a Level uses an optional `session.loadLevel(document, revision)` (sets `base`, clears the
history), else `host.loadEditState`. Bounds and the kill plane are drawn through the World's
`debugDraw` Resource every animation frame while the panel is mounted.

### 13.3 World seams

```ts
// packages/world/src/level/level_control.ts (option added)
export interface LoadLevelOptions {
  readonly script?: boolean;
} // default true
export function loadLevel(
  world: World,
  level: LevelDefinition,
  spawnPoint?: string,
  options?: LoadLevelOptions,
): void;

// packages/world/src/level/run_level_script.ts (exported)
/** Runs the current Level's Level Script once now (what loadLevel does at load). */
export function runLevelScript(world: World): void;
```

Implementation note (review fixes): `LevelRequestOptions.spawnEditorOnly` (default false) spawns
`persistence.editorOnly` entries and Prefab instance children too; the Editor Host passes true
(M04's "the M08 editor passes false" for `skipEditorOnly` is this switch). `spawnPrefab` takes
`skipEditorOnly` (default true); the editor's instance spawns pass false.

---

## 14. Asset browser and upload (EDT-07)

### 14.1 Panel

- Lists every manifest Asset plus uploads (§14.2), grouped by type (mesh, texture, prefab,
  level, anim, data), with search (id, alias, file name) and a type filter.
- Thumbnails: textures show the image; meshes and Prefabs use `renderer.thumbnail` (§14.3),
  cached per Asset hash for the session; others show a type glyph.
- Drag an Asset into the viewport: a Prefab spawns an instance, a mesh spawns an Entity with
  `mesh` + `transform`, at the picked point (or the editing plane), snapped; one command;
  Stable ID from `allocateStableId(world, <prefab or mesh name>)`.
- Drop files from the desktop onto the panel or viewport: each is uploaded
  (`projectAssets.upload`); errors show the server's TAE code (TAE9608 wraps them). The upload
  is registered in the running registry at once (`assets.mergeManifest`) and appears in the panel.
- "Find usages" on an Asset: `assets.usages(id)` plus Entities in the Edit State referencing it;
  click selects.

Implementation note (B2, `src/assets_panel/`): a dropped mesh Asset spawns an Entity with
`model: { asset }` + `transform` (`model` draws mesh Assets; `mesh` is the procedural shape), at
the picked point, else where the screen ray meets the editing plane, snapped to 0.25 m on every
axis; in side-scroller Levels the entry is placed on the active layer. Textures show an image only
for uploads (the blob URL); manifest textures show a type glyph. Uploads are merged with
`assets.mergeManifest(manifest, httpAssetSource("/"))`.

### 14.2 Uploads manifest

- Server: `GET /api/projects/{projectId}/assets/manifest` (ProjectViewer) → an
  `assetManifest` Data Document (M04 §3) with one entry per uploaded texture or mesh: `id`,
  `type`, `hash: "sha256-<hex>"`, `size`, `url: "/api/projects/{id}/blobs/sha256-<hex>"`,
  `format` (`png`, `jpeg`, `webp`, `ktx2`, `glb`). ETag = hash of the response; 304 on match.
- Client: `AssetRegistry.mergeManifest(manifest: AssetManifestDocument, source: AssetSource):
  void` adds or replaces entries (uploads win over nothing; an id already in the base manifest
  is skipped with TAE7013 logged once). The engine merges the uploads manifest after the base
  manifest at start when `game.net` is present and the Project has an id; failures log TAE8002
  and continue.

Implementation note (A2): manifest entries must pass the `assetManifest` format, so the server
writes `{ type, file: "blobs/sha256-<hex>", hash, size, deps: [] }` with `file` **relative to
`/api/projects/{projectId}/`** (absolute paths are TAE7011) and, for textures, `meta { width,
height, colorSpace: "srgb", mipmaps: true, format }` (`png`, `jpg`, `webp`, `ktx2-uastc`; render
picks the decoder from `meta.format`); meshes have no `meta` (GLB and glTF JSON are told apart by
their bytes). `importer` is 0. The body is canonical JSON (2-space indent, ids sorted, trailing
newline); the ETag is `"sha256-<hex of the body>"`, `Cache-Control: private, no-cache`. A skipped
base ID is logged as a plain warning naming the ID (TAE7013's template describes aliases); merged
entries survive base manifest replacements (hot reload) and are dropped when the base gains the
ID. The source for the merge is the net client's `fetchFile` (§12.1 note).

Implementation note (stream C, engine side): the route needs ProjectViewer, i.e. a signed-in
Account, so the engine merges when an Account is signed in: after the session restore and after
every later sign-in (`net/uploads_manifest.ts`, `watchUploadsManifest`). Without a session no
request is made (Vite alone logs nothing). The start Level waits for a merge already running.
Uploaded bytes come from `projectAssets(id).source` when the client offers an `AssetSource` that
sends the access token; otherwise from a plain `fetch(serverUrl + "/" + file)`, which only works if
the blob route answers without a token (stream A2 decides; see the handoffs). The client and
`mergeManifest` are read structurally until A2's members exist.

### 14.3 Thumbnails

```ts
// packages/render/src/renderer.ts (Renderer addition)
/** A PNG data URL of an Asset or Prefab rendered alone (three-quarter view, Style lighting). */
thumbnail?(target: { readonly mesh: string } | { readonly prefab: string }, size?: number): Promise<string>;
```

Size default 96 px (TUNED). Rendered offscreen with the active Style; at most one in flight.

Implementation note (A1): render does not import `@toyart/world`, so `thumbnails/thumbnail_parts.ts`
reads Prefab documents itself (through `assets.document`): entries placed through `parent`, nested
`$prefab` instances with their Components and `$overrides`, Prefab Variants as their base with patch
and `$add` entries; only `mesh` and `model` entries are drawn (Paper Cutouts, lights and particles are
left out), and missing mesh Assets are skipped. The thumbnail is a deterministic capture in which its
group is alone in the scene (lights kept) at the game camera's aim point, seen from a three-quarter
View Override (yaw 35°, pitch 28°, fov 30°, 15 % margin, TUNED in `thumbnail.ts`); later calls queue.
The type `ThumbnailTarget` is exported. Before `start()`: TAE2002; without an Asset registry:
TAE2005.

---

## 15. Style editor, physics editing, side-scroller layer tools (EDT-16, EDT-17, EDT-25)

### 15.1 Style panel (EDT-16)

- Sliders for the Level's Preset Blend (one per registered Style Preset, normalised) and the
  override fields (schema from `stylePresetFields`, same widgets as the inspector). Changes apply
  live (`style.set`) and are `setLevelSettingsCommand({ style })` gestures.
- **Compare**: thumbnails of the current view rendered with each registered preset and with the
  blend side by side (`renderer.capture` after a temporary `style.set`, restored afterwards; one
  Frame each).
- **Save as Style Preset**: writes `data.style-<name>` (a Data Document
  `{ type: "stylePreset", formatVersion: 1, id, preset: StylePreset }`, format registered by
  `@toyart/style` as `stylePresetDocumentFormat`) through `projectDocuments.put`. At Game start
  and on document change the engine registers every loaded `data.style-*` document's preset by
  its `preset.id`, so Levels can name it.

Implementation note (A1): style imports only core (layering), so `stylePresetDocumentFormat` is a
structural `DocumentFormat<StylePresetDocument>` (no `defineDocumentFormat` call; the style test runs
it through `defineDocumentFormat` and `loadDocument`). Asset type `data`, file suffix
`.stylepreset.json`; `validate` reports the style rules the schema cannot express under `preset.` and
an id outside `data.style-` (TAE7201 when loading). `@toyart/style` also exports
`STYLE_PRESET_DOCUMENT_PREFIX` and the types `StylePresetDocument` and `StylePresetDocumentFormat`.
Registering the format and the loaded presets at start is stream C's part.

Implementation note (B2, `src/style_panel/`): one slider per shipped preset plus every preset the
blend names (the Style registry has no listing). The overrides are edited as a JSON list of Style
overrides until the inspector's widgets for `stylePresetFields` can be shared. Compare captures at
192 × 108 px. "Save as Style Preset" stores the resolved blend with `preset.id` = the name and
document id `data.style-<name>` (create only).

Implementation note (stream C): `glue/style_documents.ts` registers every `data.style-*` manifest
document before the start Level loads and again on each `assets.onChange` (added or changed); a
changed preset whose id is already registered with another value logs TAE4013 and applies after
a reload (the style registry has no replace). Registering `stylePresetDocumentFormat` in
`assets.formats` (one line in the engine Plugin's setup, next to `engineCatalogFormat`) is left to
integration, because the format comes from stream A1.

### 15.2 Physics panel (EDT-17)

- Toggle "Show colliders" (sets `physics.debugView`); while Ticks are held the debug lines are
  rebuilt every Frame (`debug_while_held.ts`) so edits show at once.
- The selected Entity's `collider` and `rigidBody` are edited in the inspector; the panel adds a
  layer dropdown (from the Game's collision layers) and a "Trigger" checkbox (`collider.sensor`).
- A box/sphere/capsule collider shows size handles in the gizmo layer (an `EditorGizmo`
  dogfooding §10.2).

Implementation note (B2, `src/physics_panel/`): a box face handle moves only its face (the size
grows by the drag, `collider.offset.position` moves by half of it); sphere and capsule handles
change the radius, the capsule's top handle its total height (never below 2 × radius); 0.01 m is
the smallest size. The gizmo is `CONTENT_GIZMOS` in `src/content_panels.ts` (handles
`data-editor-gizmo="collider-box+x"` …), drawn with `renderer.projectPoint` and dragged with
`renderer.screenRay`.

```ts
// physics control additions (the type of game.physics)
/** Applies transform and collider changes to the physics world now, without stepping (editor use). */
syncNow(): void;
/** Collision layer names in bit order. */
readonly layerNames: readonly string[];
```

Implementation note (A1): the System is `physics.debugHeld` (preRender, label `phaseEnd`, so it runs
last in preRender and the M05 schedule numbers stay); it does nothing unless `time.holds` is not
empty, `debugDraw.enabled` and `physics.debugView`. Each Frame it applies the Component changes
without stepping (the body of `syncNow()`) and draws the view in the Frame lifetime. Once per hold it
clears the Tick-lifetime shapes of the last Tick (they show where colliders were before the hold)
through the recorder's `clear("tick")`, which `DebugDraw` does not declare: core could expose that
seam. `syncNow()` is refused inside phases (TAE1110); Rapier 0.21 updates its scene-query structure
only in a step, so queries see the new poses after the next step (the debug view and the next step
see them at once). `layerNames` is the same list as `layers`. The sandbox's schedule table test
(`hello_level_test.ts`) gains the `physics.debugHeld` row.

### 15.3 Side-scroller layer tools (EDT-25)

- Shown when the Level's Perspective is `sideScroller`. A **Layers panel** lists depth layers
  L0–L6 with their default placement depth (TUNED, `LAYER_DEPTHS` from the Storybook content
  rules: L0 +4, L1 0, L2 −6, L3 −25, L4 −80, L5 −150, L6 −300) and, per layer: make active (new
  and dragged-in Entities get that Z and `parallaxLayer.layer` for L≥2), lock (not pickable),
  hide (not drawn in Edit Mode).
- Live parallax preview: panning the Side view moves layers with the game camera's parallax
  because the View Override is a real camera at the same depth; "Preview" toggles the game camera
  framing (perspective, the rig's fov) while editing.

```ts
// packages/render/src/renderer.ts (Renderer additions)
/** Entities not drawn and not pickable while set (editor hide/lock); [] clears. */
setEditorHidden?(entities: readonly Entity[]): void;
setEditorLocked?(entities: readonly Entity[]): void;   // drawn, not pickable
```

Implementation note (A1): editor hiding is applied by `render.cull` together with `hidden` (meshes
and models) and right after it for Paper Cutouts; blob shadows follow one Frame later, as with
`hidden`. The facade keeps the hidden, locked, selection and override settings made before `start()`
and applies them when the backend starts.

Implementation note (B2, `src/layers/`): `parallaxLayer.layer` stops at 5, so an Entity placed on
L6 gets `parallaxLayer: { layer: 5 }` and its layer is told from its depth. Placing on L0 or L1
removes `parallaxLayer`. The layer of an Entity is its `parallaxLayer.layer`, else the layer whose
depth is closest to its `transform.position.z`. "Preview" calls an optional
`session.previewGameCamera(on)`.

---

## 16. Command palette and shortcuts (EDT-18)

### 16.1 Bindings with modifiers (`@toyart/input`)

- Keyboard binding strings may carry modifier prefixes, in this order: `Control+`, `Alt+`,
  `Shift+`, `Meta+` (for example `"Control+Shift+KeyZ"`). Such a binding is pressed when the key
  goes down with exactly those modifiers held (left or right). Unprefixed bindings keep M05
  behaviour. Capture (`bindings/capture.ts`) records a chord when a non-modifier key goes down
  with modifiers held.

```ts
// packages/input/src/bindings/shortcut.ts (exported)
export interface KeyEventLike {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}
/** True when the DOM key event matches a keyboard binding string (with or without modifiers). */
export function matchesShortcut(event: KeyEventLike, binding: string): boolean;
/** "Control+Shift+KeyZ" → "Ctrl+Shift+Z" (platform-neutral label for menus). */
export function shortcutLabel(binding: string): string;
```

Implementation note (A1): `Binding` gains `ModifiedKeyBinding` (`${prefix}${KeyCode}`); a prefix in
another order or repeated is TAE3002 (TAE3012 for binding strings) with the canonical spelling as the
hint. The keyboard adapter reports a chord as its own button control (id = the binding string) on the
keydown of the key with exactly those modifiers held and releases it on that key's keyup; the plain
key is reported as before. `matchesShortcut` is exact for unprefixed bindings too (`"KeyS"` does not
match Ctrl+S), and ignores a modifier key's own flag. Capture takes the modifiers from the event's
flags, else from the modifier keys it saw go down. `@toyart/input` also exports `SHORTCUT_MODIFIERS`
and the types `ModifiedKeyBinding`, `ShortcutModifier`, `ShortcutPrefix`. `@toyart/ui`'s Glyph
`ControlId` excludes chords (a chord is a key plus modifiers; menus show it with `shortcutLabel`).

### 16.2 Editor Actions

The `editor` Binding Context (M05, reserved) gets these Actions and default bindings
(`default_bindings.ts`; names added to `ActionName`):

| Action            | Default                              | Action              | Default              |
| ----------------- | ------------------------------------ | ------------------- | -------------------- |
| `editorUndo`      | `Control+KeyZ`                       | `editorToolSelect`  | `KeyQ`               |
| `editorRedo`      | `Control+Shift+KeyZ`, `Control+KeyY` | `editorToolMove`    | `KeyW`               |
| `editorSave`      | `Control+KeyS`                       | `editorToolRotate`  | `KeyE`               |
| `editorDelete`    | `Delete`                             | `editorToolScale`   | `KeyR`               |
| `editorDuplicate` | `Control+KeyD`                       | `editorToggleSpace` | `KeyX`               |
| `editorFocus`     | `KeyF`                               | `editorToggleSnap`  | `KeyG`               |
| `editorPalette`   | `Control+KeyK`                       | `editorRename`      | `F2`                 |
| `editorSelectAll` | `Control+KeyA`                       | `editorDeselect`    | `Escape`             |
| `editorPlay`      | `Control+KeyP`                       | `editorPlayHere`    | `Control+Shift+KeyP` |

- The editor pushes the `editor` context while Edit Mode is active and releases it when a Test
  Run starts. It handles `keydown` on its root and the canvas, finds the Action whose current
  binding `matchesShortcut`, and runs it; keys typed into editor text fields are not shortcuts
  except `Escape`, `Control+KeyS` and `Control+KeyZ`/`Y` outside native undo fields.
- Rebinding uses `input.bindings.rebind` on the `editor` context; overrides persist like M05
  bindings (the Account copy of the settings when signed in).

Implementation note (A1): the defaults are exported as `EDITOR_DEFAULT_BINDINGS` and the names in
order as `EDITOR_ACTIONS` (the `editor` context's `actions`); the engine String Tables name every
editor Action (`engine.action.editor*`, en and de). In dev builds F2 is reserved for the dev tools
(`input.bindings.reserve("F2", "devTools")`), so the keyboard adapter never presses `editorRename`
there; the editor's own `keydown` matching still sees F2, and the engine's F2 handler toggles the dev
tools too unless the editor stops the event.

### 16.3 Palette

Ctrl+K opens a modal list of every `PaletteCommand` (built-ins and extensions) with fuzzy search
(subsequence match, ranked by match start and gaps), the shortcut label, and recent commands
first. Enter runs, Esc closes. Built-ins include every toolbar action, every panel's "Show …",
"Select by name…", "Select with Component…", "Create Prefab from selection", "New Level", "Open
Level…", "Frame Level", and the views.

Implementation note (B1, §16.1–§16.3): until stream A1 adds them to `@toyart/input`,
`matchesShortcut`, `shortcutLabel` and `KeyEventLike` live in
`packages/editor/src/shortcuts/shortcut_match.ts` with the contract's signatures; the editor
imports them only from there, so switching to `@toyart/input` changes one file. The editor reads
each Action's bindings with `input.bindings.of(action)` and falls back to the §16.2 defaults when
the runtime does not know the Action. The keydown listener sits on the Game's document (not only
the root and the canvas), ignores F1 (the engine's toggle) and keys typed into Game text fields
outside the editor. Ties in the palette ranking (equal start + gaps) keep the earliest match;
then recency, then title. The view keys (Numpad 7/1/3/5) are palette command shortcuts
(`editor.viewTop`, `editor.viewSide`, `editor.viewFront`, `editor.toggleProjection`), not Actions.

---

## 17. Problems panel (EDT-22)

```ts
// packages/editor/src/problems/problems.ts (exported)
export interface EditorProblem {
  readonly code: string; // "TAE7004"
  readonly severity: "error" | "warning";
  readonly message: string;
  /** Stable ID to jump to, when the problem belongs to an Entity. */
  readonly uid?: string;
  readonly component?: string;
  readonly path?: string;
}
/** Collects the problems of the Edit State (pure; rerun after each command, debounced 250 ms). */
export function collectProblems(
  world: World,
  registry: RegistryView,
  assets: AssetRegistry,
  settings: LevelSettings,
): readonly EditorProblem[];
```

Checks: missing Assets (TAE7004), invalid Component data (`validateData`, the field's TAE code),
references to missing Stable IDs (TAE7206), no spawn point named `settings.spawnPoint`
(TAE9609), a spawn point below `killPlaneY` or outside `bounds` (TAE9610), fields removed by a
hot reload (TAE9607, §18). Clicking a problem selects the Entity, focuses it and scrolls the
inspector to the field. The toolbar shows the error and warning counts.

Implementation note (B2, `src/problems/`): invalid data reports TAE1003 (the code
`validateData` problems throw with); only `authored` Components are checked; references are found
through the schema (`field.assetId`, `field.stableId`, `field.entity`, inside lists, objects,
records, variants and optionals). Data keys the schema no longer has are TAE9607 (detected in the
data, so no hot reload report is needed) and not also TAE1003. TAE9607, TAE9609 and TAE9610 are
warnings, the rest errors; errors are listed first. Clicking calls `selection.set([uid])` and an
optional `session.focus(uid, component, path)`. `problemCounts` gives the toolbar's counts.

---

## 18. Behavior hot reload (EDT-26)

```ts
// packages/core/src/schedule/hot_replace.ts (Registry addition; dev builds only)
export interface HotReplaceReport {
  /** Plugins whose Systems were replaced. */
  readonly plugins: readonly string[];
  /** Components whose schema changed: fields added (filled with defaults) and removed (kept in data, reported). */
  readonly components: readonly { readonly name: string; readonly added: readonly string[]; readonly removed: readonly string[] }[];
  /** Plugins or Components that could not be replaced (new names need a reload), with reasons. */
  readonly skipped: readonly string[];
}
/**
 * Replaces registered Plugins by name with new definitions: System functions, Behavior
 * Components' fields, defaults and docs. Adding or removing Plugins, Systems, Components or
 * Resources is skipped (full reload needed). Throws TAE1115 outside dev builds.
 */
hotReplace(plugins: readonly Plugin[]): HotReplaceReport;

// Simulation addition
/** Swaps System functions in place (same names, same phases and order). */
replaceSystems(systems: readonly SystemDefinition[]): void;
```

- `toyartVite()` in dev adds a transform to the Project Definition module (the file passed to
  `createGame({ project })`, found as the module that calls `defineProject`) that accepts HMR and
  calls `globalThis.__toyartHot?.projectChanged(newModule.default)`. The engine installs
  `__toyartHot` in dev builds; `projectChanged` runs `registry.hotReplace(project.plugins)` and
  updates Level Scripts (`levelScripts` re-registration of changed functions) at the next Frame
  boundary (never inside a Tick).
- Entities with a changed Component get the added fields' defaults (`mergeData`); removed fields
  stay in the Component data until the next save (where `levelDocumentFromWorld` drops unknown
  keys) and are reported as TAE9607 problems.
- The World, the Edit State, the Selection and the undo history are untouched; a running Test Run
  continues with the new code.
- Modules that are not reachable from the Project Definition keep Vite's default (full reload,
  which loses unsaved edits; the Draft (§12.4) is written on `pagehide` first).

Implementation note (A2, core part):

- `Registry` is internal (`game.registry` is a `RegistryView`), so the engine calls
  **`Simulation.hotReplace(plugins): HotReplaceReport`** (new): `Registry.hotReplace`, then it drops
  the World's cached schemas and fills the added fields' defaults into every Entity with a changed
  Component (removed fields stay in the data). Outside phases only (TAE1110). `HotReplaceReport`
  is exported from `@toyart/core`. The engine does not need its own `mergeData` pass.
- `replaceSystems` takes `Readonly<Record<string, SystemFunction | AnySystemDefinition>>` keyed by
  full System name ("hello.move"), because a `SystemDefinition` carries no name; only `run` is
  used, unknown names throw TAE1113 before anything changes. Both methods throw TAE1115 outside
  dev builds (core reads `import.meta.env.DEV` like assets does).
- Plugins are matched by name, depth-first through their `plugins`; an already registered Plugin
  object is left alone. Structural (skipped, reason in `skipped`): a Plugin not registered yet,
  Components/Behaviors, Resources or events added, removed or renamed, Systems added or removed,
  or a System's phase, queries, reads, after/before or labels changed. A Component counts as
  changed when its `fields` differ as JSON; `added`/`removed` are dotted field paths through
  `object` fields ("look.tint"). Docs, defaults, versions and flags are replaced too.

Implementation note (stream C): the transform (`project_hmr.ts`, plugin `toyart-project-hmr`,
`apply: "serve"`) marks the Game module that calls `defineProject({` in code (comments ignored,
engine sources and dependencies never); the footer passes `newModule.default` when it is a
Project Definition, else the first export shaped like one (the sandbox exports `sandboxProject`
by name). The engine installs `__toyartHot` only under `import.meta.hot` (dynamic import of
`hot/project_hot_reload.ts`, so production chunks never carry it) and applies a queued update
after the Frame (`applyPending`, the newest update wins). Level Scripts are swapped without
re-registering names: in browser dev builds the Project's Level Scripts are registered as
forwarders to a table (`hot/hot_level_scripts.ts`); new names are reported in `skipped`. Filling
added fields with defaults on live Entities is `Registry.hotReplace`'s job (core); the engine adds
nothing there. The report's type is the structural `HotReplaceReportLike` until core exports
`HotReplaceReport`.

---

## 19. Editor shell, layout and CSS

- The editor mounts with `mountPreact` into a new Overlay layer `editor` above `dev`
  (`OVERLAY_LAYERS` gains `"editor"` last; `@toyart/ui` change, stream C). Its root element has
  `data-toyart-editor` and `pointer-events: none`; panels and the toolbar set `auto`, so the
  canvas still receives pointer events for picking and the camera.
- Layout: toolbar along the top (tools, space, snap, views, Play / Play from here, Level ▾, Save
  with dirty marker, problem counts, palette button); left dock (Hierarchy, Levels, Layers);
  right dock (Inspector, Style, Physics, Level settings); bottom dock (Assets, Problems), each
  dock resizable and collapsible; panel visibility persists in `localStorage`
  (`toyart.editor.layout`).
- CSS: one `<style data-toyart-editor>` from `editor_css.ts`; every selector starts with
  `[data-toyart-editor]`; colours are editor-neutral (dark UI, accent `#FFB020`), not the Game's
  UI Theme; minimum text 12 px; every control is a real `<button>`/`<input>` with a label
  (keyboard reachable, `aria-*` on custom widgets).
- Game UI stays visible under the editor in Edit Mode; Game Screens do not receive input while
  the `editor` context is on top.

Implementation note (B1): the `<style data-toyart-editor>` element is the first child of the
editor root, so the root is still the first element matching `[data-toyart-editor]` in document
order. When `ui.layer("editor")` returns null (before stream C adds the layer) the root mounts into
the Game container. The shell renders with Preact's `render` into the root instead of
`mountPreact`, because the host's `EditorUi` is a structural subset of `UiRuntime`. A dock shows its
visible panels as tabs; only the active tab's panel is in the DOM.

Implementation note (stream C): the `editor` layer has `z-index: 8` (above `dev`), and the ui
focus keeper leaves focus inside the `editor` layer alone while a modal Game Screen is open
(`screen_focus_keeper.ts`), so editor fields keep focus above a Game menu.

---

## 20. Errors

New range **TAE96xx: editor** (catalog `packages/editor/src/editor_errors.ts`, `defineErrors`,
documented in `docs/errors.md` with What / Why / Fix; the errors catalog test learns it).

| Code    | Title                               | When                                                                              |
| ------- | ----------------------------------- | --------------------------------------------------------------------------------- |
| TAE9601 | Editor role required                | Policy "ship" in a production build and the Account lacks `editor`/`admin`.       |
| TAE9602 | Save conflict                       | The server answered 409 (stale revision); the conflict dialog opened.             |
| TAE9603 | Save failed                         | Any other save error (wraps TAE8002/TAE7311 with the document id).                |
| TAE9604 | Duplicate editor extension or panel | An Editor Extension, panel, tool, gizmo or field editor name is used twice.       |
| TAE9605 | Editor command failed               | A command's `do`/`undo` threw; the stack is unchanged and the World restored.     |
| TAE9606 | No Game server or document          | Save, Level management or upload without `game.net`, or for a code-defined Level. |
| TAE9607 | Field removed by hot reload         | A Component field in the data no longer exists in the reloaded schema.            |
| TAE9608 | Upload failed                       | The server rejected an upload (wraps its TAE88xx code).                           |
| TAE9609 | Default spawn point missing         | No `spawnPoint` Entity named `settings.spawnPoint`.                               |
| TAE9610 | Spawn point out of bounds           | A spawn point lies below `killPlaneY` or outside `bounds`.                        |
| TAE9611 | Editor not in this build            | `game.editor.open()` with policy "ship" in a production build without the opt-in. |
| TAE1115 | Hot replace outside dev builds      | `Registry.hotReplace` called in a production build (core range).                  |

---

## 21. Tests and CI

### 21.1 Exit criteria → tests

| Exit criterion                                                                                   | Test                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial production bundle has no editor; F1 loads the chunk on demand                            | `check:bundle`: the `data-toyart-editor` marker and the editor module names are in **no** chunk of the plain sandbox, demo builds (E1); `editor.e2e.ts`: before F1 no editor chunk was requested, after F1 a new JS chunk loads and the shell mounts                                      |
| Entering Edit Mode stops Ticks; Play resumes; stopping a Test Run restores the pre-play state    | `packages/editor/src/session/test_run_test.ts` (headless Game: tick counter frozen in Edit Mode; Test Run runs Ticks and changes the World; stop → `equalWorldDumps(before, after)`); `editor.e2e.ts` (same through F1 in the browser)                                                    |
| 100 random edits + 100 undos = start; a gizmo drag is one undo step                              | `packages/editor/src/commands/undo_fuzz_test.ts` (seeded, every command factory, 100 commands then 100 undos → `equalWorldDumps`; redo → equal to after); `gizmo_drag_test.ts` (simulated drag of 30 moves → history length +1)                                                           |
| E2E: box-select two props, move 2 m with snapping, save, reload: props moved; Level JSON changed | `editor_server.e2e.ts` against the DevHost (Development, files mode) on a copy of the sandbox Level `assets-demo` in a temp Content Folder: box select, Move gizmo drag of 2 m (snapped), Ctrl+S, reload, positions checked by Stable ID, file content checked                            |
| Stale revision shows a diff and offers merge or overwrite                                        | `save_conflict_test.ts` (fake server: change the document behind the editor; save → dialog model with the diff; merge and overwrite paths); `editor_server.e2e.ts` (edit the file on disk, save → dialog visible, Overwrite → saved)                                                      |
| No editor without the opt-in; with it, Edit Mode needs the `editor` role                         | `check:bundle` (no opt-in); `packages/engine/src/editor/editor_policy_test.ts` (production flags + "ship": TAE9601 without role, opens with `editor` and with `admin`; TAE9611 without the build opt-in)                                                                                  |
| Editing a Behavior's TS file re-registers it without losing unsaved Level edits                  | `packages/core/src/schedule/hot_replace_test.ts` (replace Systems and schema, added defaults, removed fields reported); `editor_dev.e2e.ts` against `deno task dev:vite`: edit, then touch a Behavior file in a temp copy of the sandbox → behaviour changes, the edit stays, dirty stays |
| The inspector renders every built-in Component without custom code                               | `inspector_model_test.ts` (every Component the sandbox registers → a model with no `custom` widget unless an editor is registered); `editor.e2e.ts` (spawn one Entity per built-in Component, select each, inspector rows count > 0, no console errors)                                   |

### 21.2 Other tests (per stream)

- Render: `pick_test.ts`, `pick_rect_test.ts`, `screen_ray_test.ts`, `view_override_test.ts`
  (headless/test backend), `pick_bench.ts`.
- Input: `shortcut_test.ts` (modifier parsing, `matchesShortcut`, labels, capture of chords),
  editor Actions present in `editor` context.
- Physics: `debug_while_held_test.ts`, `sync_now_test.ts`.
- Core: `sync_hierarchy_test.ts`, `hot_replace_test.ts`.
- World: `equal_world_dumps_test.ts`, `restore_world_dump_test.ts`, `allocate_stable_id_test.ts`,
  `level_v2_to_v3_test.ts` (+ fixture), `level_settings_runtime_test.ts`, `save_prefab_test.ts`,
  `prefab_overrides_test.ts`, `document_diff_test.ts`, `merge_documents_test.ts`.
- Net: `project_documents_test.ts`, `project_assets_test.ts` (fake server).
- Assets: `merge_manifest_test.ts`. Server: xUnit `AssetManifestEndpointTests`.
- Editor: one `*_test.ts` per module with logic (commands, selection, gizmo math, camera math,
  inspector model, palette ranking, problems, drafts, save flow, layers, Prefab flows); Preact
  components are covered by e2e. Deno tests use no DOM.
- Engine: `editor_control_test.ts` (toggle, modes, TAE9002), `editor_policy_test.ts`,
  `project_hot_reload_test.ts`, layering test (engine static graph never reaches editor; editor
  never imports engine or three).

### 21.3 E2E and CI

- `apps/sandbox/e2e/editor_page.ts`: helpers (`openEditor`, `pressShortcut`, `dragGizmo`,
  `boxSelect`, `editorState` through `__toyart.editor.state()`).
- `editor.e2e.ts` (vite preview, automation build): F1, chunk loading, Edit/Test Run/restore,
  selection, gizmo, undo, inspector for every built-in Component, palette, hierarchy, Levels
  disabled without server (TAE9606 shown).
- `editor_server.e2e.ts` (self-served: DevHost in Development with a temp Content Folder):
  save + reload, conflict dialog, New Level, upload of a small PNG (appears in the panel and
  survives reload via the uploads manifest).
- `editor_dev.e2e.ts` (self-served: Vite dev server on a temp copy of the sandbox): hot reload.
- CI shards: new `editor` (`only: editor`, sets up .NET for `editor_server`); `rest.skip` adds
  `editor`; `e2e_shards_test.ts` updated. Every job ≤ 10 minutes; if `editor` exceeds 8 minutes
  locally it splits into `editor` and `editor-server`.

  Implementation note (CI): split on the first CI run, where the shard took 9 min 25 s
  (`editor_server.e2e.ts` alone about 6.5 min): `editor` runs `editor.e2e.ts` and
  `editor_dev.e2e.ts` (`skip: editor_server`), `editor-server` runs `editor_server.e2e.ts` and is
  the shard that sets up .NET.
- QA-15 / template: `template_smoke.ts` step 7 also presses F1 after the first Frame, waits for
  `[data-toyart-editor]` and `__toyart.state().editor.mode === "edit"`, presses F1 again and
  expects `"play"`, with no console errors (the "editor_e2e against the template Game"
  deliverable). The template's `main.ts` keeps the default policy (`"dev"`).

### 21.4 Test hooks and DOM attributes (shared by B1, B2 and C)

The editor's DOM carries stable attributes for e2e tests and Editor Extensions; class names are
not API.

| Attribute                        | On                                                                                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data-toyart-editor`             | the editor root (one element)                                                                                                                       |
| `data-editor-action="<id>"`      | every toolbar button and menu item (`id` = the palette command id, §16.3)                                                                           |
| `data-editor-panel="<name>"`     | every panel's root (`hierarchy`, `inspector`, `assets`, `problems`, `style`, `physics`, `levelSettings`, `levels`, `layers`, extension panel names) |
| `data-editor-uid="<stable id>"`  | hierarchy rows                                                                                                                                      |
| `data-editor-component="<name>"` | inspector Component sections; fields carry `data-editor-field="<path>"`                                                                             |
| `data-editor-dialog="<name>"`    | dialogs (`conflict`, `newLevel`, `draft`, `confirm`, `prompt`, `palette`)                                                                           |
| `data-editor-gizmo="<handle>"`   | gizmo handles (`move-x`, `move-y`, `move-z`, `move-plane`, `rotate-x`…, `scale-x`…)                                                                 |

Built-in palette command ids: `editor.<camelCase>` (for example `editor.save`, `editor.undo`,
`editor.play`, `editor.newLevel`, `editor.createPrefab`, `editor.viewTop`).

```ts
// __toyart.editor after the editor loaded (engine wires the session's hooks; dev/automation only)
interface EditorTestHooks {
  open(): Promise<void>;
  close(): void;
  toggle(): Promise<void>;
  state(): {
    readonly mode: "play" | "edit";
    readonly testRun: boolean;
    readonly level: string | null; // Level document id of the Edit State
    readonly selection: readonly string[];
    readonly tool: "select" | "move" | "rotate" | "scale";
    readonly dirty: boolean;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly history: readonly string[];
    readonly problems: { readonly errors: number; readonly warnings: number };
  };
  select(uids: readonly string[]): void;
  /** Runs a palette command by id; resolves when it finished. */
  run(commandId: string): Promise<void>;
  /** The Edit State's dump (for equalWorldDumps checks in e2e). */
  dump(): WorldDumpDocument;
}
```

Implementation note (B1): the session's hooks come from
`editorTestHooks(session): EditorTestHooks` (exported from `@toyart/editor` with the type);
`open`/`close`/`toggle` default to `session.enter()`/`leave()` and the engine may replace them
with `game.editor`'s. `dump()` returns `dumpWorld` of the World now (during a Test Run that is the
play state). Gizmo handles are drawn by the SVG with `data-editor-gizmo`, but the SVG takes no
pointer events: the viewport input hit-tests the same layout on the canvas, so `dragGizmo` drags
at the handle's on-screen position. Inspector fields inside lists and records carry their concrete
path (`items[2].value`); the Add Component menu items carry
`data-editor-action="editor.addComponent.<name>"` and Remove buttons
`editor.removeComponent.<name>`.

---

## 22. Implementation streams; ADRs; doc updates; terms; risks

### 22.1 Streams and file ownership (parallel; disjoint files)

| Stream | Owns                                                                                                                                                                                                                                                                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1     | `packages/render` (picking, view override, selection outline, editor hidden/locked, thumbnails), `packages/physics` (debug while held, `syncNow`, `layerNames`), `packages/input` (modifier bindings, `matchesShortcut`, editor Actions), `packages/style` (`stylePresetDocumentFormat`)                                                                            |
| A2     | `packages/core` (`syncHierarchy`, `hotReplace`, `replaceSystems`, TAE1115), `packages/world` (§4.4, §5.1, §11, §12.3, §13), `packages/net` (§12.1 + fake server), `packages/assets` (`mergeManifest`, Level v3 re-import of repo content), server C# (§14.2) + tests, codegen outputs for the format change                                                         |
| B1     | `packages/editor`: host, session/mode/Test Runs, commands, selection, gizmos, camera, hierarchy, inspector, extensions, shortcuts, palette, shell, CSS, errors catalog                                                                                                                                                                                              |
| B2     | `packages/editor`: save/conflict/diff UI/Drafts, Levels panel and settings, assets panel and upload, Prefab editing, style panel, physics panel, layer tools, problems; registers its panels through B1's `EditorPanel` API                                                                                                                                         |
| C      | `packages/engine` (§3, §18 engine side, uploads-manifest merge at start, style document registration, `game.editor`, automation), `packages/ui` (`editor` Overlay layer), `packages/assets/vite` (`toyartVite({ editor })`, Project HMR transform), apps (main.ts, check:bundle, e2e files, shards), `tools/template/template_smoke.ts`, `.github/workflows/ci.yml` |
| D      | Docs (§22.3), `docs/editor.md`, `CONTEXT.md`, `docs/errors.md` TAE96xx rows                                                                                                                                                                                                                                                                                         |

B1 and B2 share `packages/editor` but no file: B2 writes only its folders and imports B1's
modules by the paths in §2 and the signatures above. B2 MUST NOT edit `mod.ts`; it adds its exports
in `src/content_exports.ts`, which B1's `mod.ts` re-exports (`export * from "./src/content_exports.ts"`).
B1 creates that file empty. The shell (B1) mounts B2's panels from `src/content_panels.ts`
(B2 exports `CONTENT_PANELS: readonly EditorPanel[]`; B1 creates a stub exporting `[]`).

Implementation note (B1): `src/content_panels.ts` also exports
`CONTENT_COMMANDS: readonly PaletteCommand[]` (stub `[]`), so B2's palette commands (`editor.save`,
`editor.newLevel`, `editor.openLevel`, `editor.createPrefab`, …) reach the palette, the toolbar
and the shortcut dispatch without editing B1 files. B2 reaches the session's shared state through
`sessionInternals(session)` (`src/session/editor_state.ts`): `loader` (`baseRevision`,
`loadEditState(document, revision)`, `setBase(document, revision)` after a save, `onLoaded` for
Drafts), `ui.problemCounts` (written by the Problems panel), `ui.layerDepth` (the active layer's Z),
`prompt`/`confirm` dialogs, `changes` (bumps after every command) and `perspective()`. The working
entry order and Level settings that saving writes are per World in
`src/session/working_document.ts` (`workingDocument(world).order` / `.settings`).

Implementation note (B2): B2's modules read the session, host and clients through structural
types in `src/save/seams.ts` (subsets of §3.4, §4.1, §5, §6.2, §10.2, §12.1, §13.1; the real
objects satisfy them), and get the command factories (§5) and the `@toyart/world` functions
(§5.1, §11, §12.3) from one `ContentTools` object the editor installs once with
`installContentTools(tools)` (exported through `content_exports.ts`) before mounting the panels;
flows take them as parameters, so tests pass fakes. `src/content_panels.ts` also exports
`CONTENT_GIZMOS` (the collider size gizmo) and `CONTENT_COMMANDS` (`editor.save`,
`editor.newLevel`, `editor.createPrefab`, `editor.closePrefab`, `editor.applyOverrides`, `editor.revertOverrides`, `editor.showColliders`,
`editor.refreshProblems`); `content_exports.ts` exports `collectProblems`, `EditorProblem`,
`PROBLEMS_DEBOUNCE_MS`, `LAYER_DEPTHS`, `DRAFT_INTERVAL_MS`, `ContentTools`,
`installContentTools`, `trackLevel`, `ContentDialogs` and `problemCounts`. The `EditorPhysics`
host type must carry `debugView`, `layerNames` and `syncNow` (§15.2).

### 22.2 New ADRs (next free number 0063)

- 0063 Edit Mode edits the authored Level; Test Runs restore a snapshot.
- 0064 Screen-space SVG gizmos and a render View Override for the editor camera.
- 0065 The editor ships as TS source behind a build-time opt-in.
- 0066 Editor saves: revision checks with client-side three-way merge and local Drafts.

### 22.3 Doc updates

`docs/features.md` statuses for the 22 features; DIST-02 note (no prebuilt editor, ADR 0065);
AST-08 thumbnails part; `docs/architecture/overview.md` (editor layer, host, View Override);
`docs/errors.md` (TAE96xx, TAE1115); package READMEs (editor, render, input, world, net, core,
engine, assets, ui, style, physics); `docs/editor.md` (new user guide); template `README.md` and
`AGENTS.md` (F1, saving, extensions); `docs/roadmap/m08-editor-v1.md` (status, deliverables,
verification, open issues); `AGENTS.md` status line and map; root `README.md` Status.

### 22.4 New terms (`CONTEXT.md`)

- **Edit State**: the World in Edit Mode: the current Level's authored document plus unsaved
  edits, Level Script not run, Ticks held. _Avoid_: edit world, scene.
- **Test Run**: playing from the Edit State inside the editor; stopping restores the Edit State
  exactly. _Avoid_: play-in-editor, preview.
- **Editor Command**: one undoable change made by the editor. _Avoid_: action (that is input),
  operation.
- **Selection**: the Stable IDs selected in the editor.
- **View Override**: a camera pose render draws through instead of the used camera (the editor
  camera). _Avoid_: editor camera Entity.
- **Draft**: unsaved edits stored locally by the editor.
- **Editor Extension**: a named bundle of panels, field editors, gizmos, tools and palette
  commands a Game adds to the editor.
- **Gizmo**: an on-screen handle for moving, rotating or scaling the Selection.

### 22.5 Risks carried into implementation

- `Raycaster` against `three/webgpu` derived objects (skinned meshes use their bind pose; hulls
  excluded); fallback: bounding-box picking with an Implementation note.
- Orthographic rendering through the Style post chain (outlines are clip-space hulls: thickness
  must stay screen-constant; DoF off).
- `loadLevel` without the Level Script: Behaviors that set up state in their own spawn hooks
  still run; that state is part of the Edit State and is saved only where it touches authored
  keys (`levelDocumentFromWorld` pins authored keys, M04 §6.8). Documented in `docs/editor.md`.
- Hot replace of Systems whose closures hold state: replaced as functions; state in Resources
  survives.
- e2e time: three editor e2e files must fit one 10-minute shard; split if not.

### 22.6 Integration notes

Implementation notes of the integration (the six streams merged on `feat/m08-editor-v1`). Where
a stream note above says "until stream X lands" or names a local stand-in, this section is the
current state.

- **Real seams.** The editor imports `syncHierarchy` (core), `restoreWorldDump`,
  `equalWorldDumps`, `describeWorldDumpDifferences`, `allocateStableId` and `runLevelScript`
  (world, which reads the current Level) and `matchesShortcut`/`shortcutLabel` (input) directly;
  the local copies are gone. `EditorHost.renderer` is render's `Renderer` (its M08 members are
  optional); `EditorRenderSeams` is `Pick<Renderer, …>` and the render types (`PickHit`,
  `ViewOverride`, …) and core's `HotReplaceReport` are re-exported. `EditorInput.bindings.of`
  returns input's `Binding[]`; shortcuts use the keyboard string Bindings only. The engine's
  `loadEditorModule` wraps `startEditor`, so `EngineEditorHost` is type-checked against
  `EditorHost` (no cast through `unknown`).
- **View convention.** The editor camera uses render's convention (pitch below the horizon, §8.2
  note); gizmos are projected through the editor camera's View Override in the editor
  (`projectThroughView`), so they follow a camera move in the same Frame instead of render's
  previous projection snapshot. `renderer.screenRect` projects through the View Override when one
  is set, like captures.
- **Session members** added for the content tools: `testHooks` (§21.4, without
  open/close/toggle), `levelSettings` (the working settings), `setBase(document, revision?)`,
  `loadLevel(document, revision)`, `focus(uid, component?, path?)` (selects, frames, shows the
  inspector and scrolls to the field) and `previewGameCamera(on)`. Docks keep their active tab in
  the UI state, so `editor.openLevel` (toolbar "Level ▾") shows the Levels panel.
- **Content tools.** `contentTools()` returns the real factories and world functions
  (`EDITOR_CONTENT_TOOLS`); `installContentTools` only replaces them in tests. The shell mounts
  `ContentDialogs`, registers `CONTENT_GIZMOS` and `CONTENT_COMMANDS`, tracks every loaded Edit
  State as the save target (`content_wiring.ts`), feeds the toolbar's problem counts and shows
  save, upload and Level toasts as Game toasts. Saving writes the working Level settings and entry
  order. `spawnEntitiesCommand` accepts Prefab instance entries (`$prefab`, own Components patch
  the root, `$overrides` the children); undo removes the instance's children too. A New Level
  opens after it is created unless the current Level has unsaved edits.
- **No Game server.** The documents and uploads routes need a signed-in Account, so the editor
  asks the server only while one is signed in; otherwise (and when the documents route is not
  answered, TAE8001 under Vite alone) it edits the Asset registry's document and Save logs
  TAE9606 (`editorErrors.noServerOrDocument`, a warning).
- **Uploads.** Merged with the uploads client's `fetchFile` as the Asset source (the blob route
  needs the token), by the engine at sign-in and by the editor after an upload; uploaded images
  in the asset browser are object URLs of `fetchFile` bytes.
- **Edited Level and hot reload.** Once the editor host exists, content changes of the current
  Level's own document do not hot-reload into the World (`LevelWiring.skipLevelChanges`): the
  Edit State is the source, and the editor's own saves would come back as a reload. Prefabs and
  other dependencies still hot-apply. Behavior hot reload goes through `Simulation.hotReplace`.
- **Kill plane.** A new postTick System `engine.levelFellOut` (after `world.levelSettings`,
  before `core.hierarchy`) teleports the physics body of an Entity `levelFellOut` names, so a body
  does not pull it back below the plane.
- **Errors.** TAE9601 and TAE9611 are only in the engine's gate catalog (listed under package
  `editor` in the engine catalog); the editor's catalog has TAE9602–TAE9610. The catalog tool
  passes it with `buildEngineCatalog(game, { errorCatalogs })`, because the engine's static graph
  must not reach the editor. The engine registers `stylePresetDocumentFormat`.
- **DOM.** `data-toyart-editor` is on the root only (not on its `<style>`); `data-editor-panel` is
  on the dock's tab panel only (panels do not repeat it). The content tools' classes
  (`toyart-editor-*`) got rules in `EDITOR_CSS`. The palette focuses its field on commit, and
  Escape closes it wherever focus is.
- **Bundle.** The render backend module (`browser_render_backend.ts` and what only it imports)
  is a lazy chunk fetched while the renderer initialises: the M08 seams had grown the eager chunks
  to 20.7 kB over M05, above the 12 kB cap of `check:bundle`.
- **Layering test.** E7 follows the editor's runtime imports: type-only imports of render and
  physics load nothing, so render's own lazy three.js imports are not editor edges.
- **e2e.** The tests frame the Selection (F) before a gizmo drag, because the docks can cover
  where the first view shows it; the hierarchy check searches each Stable ID (the tree is
  virtualised and Prefab instances start collapsed); the inspector check skips runtime-derived
  Components; the server test selects so that the gizmo pivot sits on the snapping grid and
  expands the bottom dock before the upload drop. `editor_server.e2e.ts` relaxes the DevHost CSP
  with `'unsafe-eval'` for its run only: three's Basis transcoder (KTX2 textures of
  `level.assets-demo`) builds functions with `new Function`, which the engine's default CSP
  blocks (an open problem of M08, see the roadmap).
- **Fixes from the full e2e run.** The empty `editor` Overlay layer is `display: none` like the
  `dev` layer, so axe can decide the contrast of Game Screens under it. Every editor `.tsx` file
  carries the `@jsxImportSource preact` pragma (a Game's Vite config, the demo's, does not set
  Preact as the JSX source; `jsx_pragma_test.ts`). The DevHost's files mode retries the atomic
  rename longer (8 attempts, growing delay): on Windows the rename fails while Vite still reads the
  file a test changed.
- **Fix from the browser check.** `renderer.setViewOverride(view)` places the override's camera
  and records its projection at once, so `projectPoint` and `projectEntity` follow a view change
  before the next Frame. Before, the collider size handles (and any extension gizmo drawn with
  `projectPoint`) stayed one camera move behind the editor's own gizmos.

---

## 23. Deferred to later milestones

- Kit Piece painting, terrain sculpting and Recipe editing (EDT-09, EDT-10, EDT-11; M11-M13), the
  Open World map view (EDT-21) and Chunk Edit Layers (M13), audio tools (EDT-20; M14, M15).
- Real-time collaborative editing (EDT-23), server-side merge, document history
  browsing beyond the list.
- Image Paper Cutouts (REN-14 image part) and terrain painting.
- Removing base entities in Prefab variants (format change, M04 TAE7406).
- Asset import, catalog and schema tools for Games (`deno task assets:import` in a Game): uploads
  are usable through the uploads manifest; source import pipelines stay engine-repo tools (M11
  or a tooling milestone).
- Visual regression baselines of the editor UI.
