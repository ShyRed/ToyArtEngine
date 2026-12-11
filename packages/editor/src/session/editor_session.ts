/**
 * The editor session (EDT-02, M08 §4): Edit Mode on one Game. The first `enter()` loads the
 * current Level's authored document as the Edit State (Level Script not run) and holds Ticks
 * (E2); `leave()` starts a Test Run; F1 during a Test Run (`enter()`) stops it and restores the
 * Edit State. Every command runs through `commands`, followed by `syncHierarchy` and
 * `physics.syncNow()` so children and colliders follow while Ticks are held.
 *
 * @module
 */

import { computed, type ReadonlySignal, signal } from "@preact/signals";
import type { Perspective, Vec3 } from "@toyart/core";
import type { LevelDocument, LevelSettings } from "@toyart/world";
import { createEditorCamera } from "../camera/editor_camera.ts";
import type { CommandStack } from "../commands/command.ts";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { buildExtensionRegistry } from "../extensions/extension_registry.ts";
import type { EditorHost } from "../host.ts";
import { createSelection, type Selection } from "../selection/selection.ts";
import { CONTENT_COMMANDS, CONTENT_GIZMOS, CONTENT_PANELS } from "../content_panels.ts";
import { builtInCommands } from "../palette/builtin_commands.ts";
import { builtInPanels } from "../shell/builtin_panels.tsx";
import {
  PROCGEN_COMMANDS,
  PROCGEN_FIELD_EDITORS,
  PROCGEN_PANELS,
  PROCGEN_TOOLS,
} from "../procgen_contributions.ts";
import { OPEN_WORLD_PANELS, OPEN_WORLD_TOOLS } from "../open_world_contributions.ts";
import {
  createEditorUiState,
  registerSessionInternals,
  type SessionInternals,
  showPanel,
} from "./editor_state.ts";
import { loadBaseDocument } from "./mode.ts";
import { createTestRunControl, despawnRemoteCopies, type TestRunControl } from "./test_run.ts";
import {
  onWorkingDocumentChange,
  resetWorkingDocument,
  workingDocument,
} from "./working_document.ts";
import { syncHierarchy } from "@toyart/core";
import { runLevelScript } from "@toyart/world";
import { editLevelInPlace, rememberEditLevel } from "./edit_level.ts";
import { createSessionLoader, type SessionLoader } from "./session_loader.ts";
import { disposePreviewFollower } from "../generation/critical_preview_wiring.ts";
import { createTestHooks, type EditorTestHooks } from "./test_hooks.ts";
import { toolEditorPanels, toolPanelCommands } from "../tools/tool_panels.tsx";
import { workspaceCommands } from "../palette/workspace_commands.ts";
import { extensionWorkspaceLayouts } from "../workspace/extension_layouts.ts";
import {
  createWorkspaceController,
  WORKSPACE_PERSIST_INTERVAL_MS,
  type WorkspaceScheduler,
} from "../workspace/workspace_controller.ts";
import { BUILT_IN_WORKSPACE_LAYOUTS } from "../workspace/built_in_layouts.ts";
import {
  browserWorkspaceStorage,
  memoryWorkspaceStorage,
  type WorkspaceStorage,
} from "../workspace/workspace_store.ts";

/** Edit Mode on one Game. */
export interface EditorSession {
  readonly mode: ReadonlySignal<"edit" | "testRun">;
  /** The Level document the Edit State was loaded from, with unsaved edits applied on save. */
  readonly base: ReadonlySignal<LevelDocument | null>;
  /** True when the Edit State differs from `base` (commands since the last load or save). */
  readonly dirty: ReadonlySignal<boolean>;
  readonly commands: CommandStack;
  readonly selection: Selection;
  readonly testRun: TestRunControl;
  /** The Edit State's Level settings (base settings plus `setLevelSettingsCommand`s, §13.2). */
  readonly levelSettings: ReadonlySignal<LevelSettings>;
  /** After a save: `base` becomes `document` (the Edit State and the undo history stay). */
  setBase(document: LevelDocument, revision?: string | null): void;
  /** Opens another Level document as the Edit State (clears history and Selection, §13). */
  loadLevel(document: LevelDocument, revision: string | null): void;
  /** Selects `uid`, frames it and asks the inspector to show `component`/`path` (Problems panel). */
  focus(uid: string, component?: string, path?: string): void;
  /** Shows the game camera's view instead of the editor camera while `on` (layers "Preview"). */
  previewGameCamera(on: boolean): void;
  /** The §21.4 test hooks (`__toyart.editor` after load; the engine supplies open/close/toggle). */
  readonly testHooks: EditorTestHooks;
  /** Enters Edit Mode (called by the engine on open/toggle). */
  enter(): Promise<void>;
  /** Leaves Edit Mode into a Test Run. */
  leave(): void;
  /** Unmounts the shell and releases holds; the engine calls it on game.stop(). */
  dispose(): void;
}

/** Hooks the shell installs when it mounts (kept out of the pure session for headless tests). */
export interface SessionMount {
  /** Mounts the shell; returns its unmount. */
  (internals: SessionInternals): () => void;
}

/** Creates a session on `host` (not entered yet). `mount` draws the shell when a DOM exists. */
export function createEditorSession(host: EditorHost, mount?: SessionMount): EditorSession {
  const { world } = host;
  const base = signal<LevelDocument | null>(null);
  const inEdit = signal(false);
  let releaseHold: (() => void) | null = null;
  let releaseContext: (() => void) | null = null;
  const changes = signal(0);
  const workingVersion = signal(0);
  onWorkingDocumentChange(world, (document) => {
    workingVersion.value = document.version;
  });
  const afterChange = () => {
    syncHierarchy(world);
    host.physics?.syncNow();
    selection.refresh();
    changes.value = changes.peek() + 1;
  };
  const commands = createCommandStack(world, { afterChange });
  const selection = createSelection((uid) => entityByUid(world, uid) !== undefined);
  const ui = createEditorUiState();
  const camera = createEditorCamera({
    renderer: host.renderer,
    viewportHeight: () => host.renderer.canvas?.clientHeight ?? host.container.clientHeight ?? 1,
    pivot: () => internals.selectionCenter(),
  });

  const holdEdit = () => {
    releaseHold ??= host.time.hold("editor");
    releaseContext ??= host.input.contexts.push("editor", { reason: "editor" });
    inEdit.value = true;
  };
  const releaseEdit = () => {
    releaseContext?.();
    releaseContext = null;
    releaseHold?.();
    releaseHold = null;
    inEdit.value = false;
  };
  const perspective = (): Perspective => {
    const setting = workingDocument(world).settings.perspective;
    if (setting !== undefined) return setting;
    const has = host.registry.resources().some((resource) => resource.name === "perspective");
    return has ? world.resource("perspective").current : "full3d";
  };

  const testRun = createTestRunControl({
    world,
    time: host.time,
    step: (ticks) => host.step(ticks),
    runLevelScript: () => runLevelScript(world),
    leaveEdit: () => {
      camera.suspend();
      releaseEdit();
    },
    enterEdit: () => {
      holdEdit();
      camera.activate(perspective());
    },
    restored: () => {
      selection.refresh();
      changes.value = changes.peek() + 1;
    },
    rememberLevel: () => rememberEditLevel(host, base.peek()),
  });

  let unmount: (() => void) | null = null;
  let hooks: EditorTestHooks | null = null;
  const loader: SessionLoader = createSessionLoader({
    host,
    base,
    isEditing: () => inEdit.value,
    testRun,
    load: (target) => loadBaseDocument(target),
    begin(document) {
      if (document !== null) host.loadEditState(document);
      else editLevelInPlace(world);
      despawnRemoteCopies(world); // a World edited in place may still hold them
      resetWorkingDocument(world, document);
      commands.clear();
      selection.clear();
      holdEdit();
      camera.activate(perspective());
      changes.value = changes.peek() + 1;
      if (unmount === null && mount !== undefined) unmount = mount(internals);
    },
  });
  const session: EditorSession = {
    mode: computed(() => (inEdit.value ? "edit" : "testRun")),
    base,
    dirty: computed(() => commands.sinceSave.value > 0),
    commands,
    selection,
    testRun,
    levelSettings: computed(() => {
      void changes.value;
      void workingVersion.value;
      return workingDocument(world).settings;
    }),
    setBase(document, revision) {
      loader.setBase(document, revision === undefined ? loader.baseRevision.peek() : revision);
    },
    loadLevel(document, revision) {
      loader.loadEditState(document, revision);
    },
    focus(uid, component, path) {
      selection.set([uid]);
      showPanel(internals, "inspector");
      ui.focusField.value = component === undefined ? null : { uid, component, path: path ?? "" };
      void internals.runCommand("editor.focus");
    },
    previewGameCamera(on) {
      if (on) camera.suspend();
      else if (inEdit.value) camera.activate(perspective());
    },
    get testHooks(): EditorTestHooks {
      hooks ??= createTestHooks(session);
      return hooks;
    },
    enter: () => loader.enter(),
    leave() {
      if (inEdit.value && !testRun.active.value) testRun.start();
    },
    dispose() {
      workspace.dispose();
      unmount?.();
      unmount = null;
      if (testRun.active.value) testRun.stop();
      camera.suspend();
      releaseEdit();
      // M12 §14: a running live preview ends with the session (nothing else would end it).
      disposePreviewFollower(internals.context);
    },
  };

  const toolPanels = host.toolPanels ?? [];
  const panels = [
    ...builtInPanels(),
    ...CONTENT_PANELS,
    ...PROCGEN_PANELS,
    ...OPEN_WORLD_PANELS,
    ...toolEditorPanels(toolPanels),
  ];
  const everyPanel = [...panels, ...host.extensions.flatMap((extension) => extension.panels ?? [])];
  const gameLayouts = extensionWorkspaceLayouts(host.extensions, host.log);
  const extensions = buildExtensionRegistry(
    {
      panels,
      gizmos: CONTENT_GIZMOS,
      commands: [
        ...builtInCommands(everyPanel),
        ...CONTENT_COMMANDS,
        ...PROCGEN_COMMANDS,
        ...workspaceCommands([...BUILT_IN_WORKSPACE_LAYOUTS, ...gameLayouts]),
        ...toolPanelCommands(toolPanels),
      ],
      tools: [...PROCGEN_TOOLS, ...OPEN_WORLD_TOOLS],
      fieldEditors: PROCGEN_FIELD_EDITORS,
    },
    host.extensions,
  );
  const workspace = createWorkspaceController({
    ...workspacePersistence(host),
    project: host.projectId,
    log: host.log,
    panels: extensions.panels.map((panel) => ({
      name: panel.name,
      dock: panel.dock,
      ...(panel.minSize === undefined ? {} : { minSize: panel.minSize }),
    })),
    extensionLayouts: gameLayouts,
  });
  const internals: SessionInternals = {
    host,
    session,
    context: { host, session },
    ui,
    camera,
    extensions,
    workspace,
    loader,
    changes,
    commands: () => extensions.commands,
    async runCommand(id) {
      const command = extensions.commands.find((candidate) => candidate.id === id);
      if (command === undefined) throw new Error(`No editor command "${id}".`);
      try {
        await command.run(internals.context);
      } catch (error) {
        host.log.error(error instanceof Error ? error.message : String(error), error);
      }
    },
    perspective,
    selectionCenter(): Vec3 | null {
      const points = selection.uids.value
        .map((uid) => entityByUid(world, uid)?.transform?.position)
        .filter((point) => point !== undefined);
      if (points.length === 0) return null;
      const sum = points.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y, z: a.z + p.z }), {
        x: 0,
        y: 0,
        z: 0,
      });
      return { x: sum.x / points.length, y: sum.y / points.length, z: sum.z / points.length };
    },
    prompt: (title, initial = "") =>
      new Promise((resolve) => {
        ui.dialog.value = {
          name: "prompt",
          title,
          initial,
          resolve: (value) => {
            ui.dialog.value = null;
            resolve(value);
          },
        };
      }),
    confirm: (title, message) =>
      new Promise((resolve) => {
        ui.dialog.value = {
          name: "confirm",
          title,
          message,
          resolve: (value) => {
            ui.dialog.value = null;
            resolve(value);
          },
        };
      }),
  };
  registerSessionInternals(session, internals);
  return session;
}

/**
 * Where the Workspace State lives: localStorage with throttled writes in a page, memory with
 * immediate writes headless (no timers outlive a test).
 */
function workspacePersistence(
  host: EditorHost,
): { readonly storage: WorkspaceStorage | null; readonly schedule?: WorkspaceScheduler } {
  const view = host.container?.ownerDocument?.defaultView ?? null;
  const storage = view === null ? null : browserWorkspaceStorage();
  if (view === null || storage === null) return { storage: memoryWorkspaceStorage() };
  const schedule: WorkspaceScheduler = (run, ms) => {
    const timer = view.setTimeout(run, Math.min(ms, WORKSPACE_PERSIST_INTERVAL_MS));
    return () => view.clearTimeout(timer);
  };
  return { storage, schedule };
}
