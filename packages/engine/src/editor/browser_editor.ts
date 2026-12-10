/**
 * The in-game editor of one browser Game (M08 §3): the policy gate from `createGame({ editor })`
 * and the build flags, `game.editor`, F1 once the Overlay exists, and the Editor Host built on the
 * first open. The engine releases its "editor" Tick hold when a Test Run starts (mode "play") and
 * when the Game stops.
 *
 * Internal module: the browser Game handle creates one in its constructor.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { setWorkingLevelRecipe } from "../critical/critical_runtime.ts";
import { levelWiringOf } from "../level_wiring.ts";
import { devToolsAllowed, editorInBuild, isDevBuild } from "../build_flags.ts";
import type { BrowserGame } from "../game.ts";
import type { BrowserGameOptions } from "../game_options.ts";
import type { ProjectHotReload } from "../hot/project_hot_reload.ts";
import { createEditorControl, type EditorControlInternal } from "./editor_control.ts";
import type { HostToolPanel } from "../dev/tool_panel.ts";
import type { EditorHostHandle, EngineEditorHost } from "./editor_host.ts";
import { installEditorKey, type KeyListenerTarget } from "./editor_key.ts";
import { loadEditorModule } from "./editor_loader.ts";
import { type EditorBuildFlags, editorGate, resolveEditorPolicy } from "./editor_policy.ts";

/** Where {@link BrowserEditor.attach} installs F1 and finds the editor layer. */
export interface BrowserEditorAttach {
  readonly keyboard: KeyListenerTarget;
  readonly container: HTMLElement;
  /** The Overlay's `editor` layer. */
  readonly editorLayer: () => { contains(node: never): boolean } | null;
}

/** The editor wiring of one browser Game. */
export interface BrowserEditor {
  /** `game.editor` plus the engine's internals. */
  readonly control: EditorControlInternal;
  /** In start(), once the Overlay exists: F1 (when available) and the host's container. */
  attach(options: BrowserEditorAttach): void;
  /** Removes F1 (start rolled back or the Game stops). */
  detach(): void;
  /** game.stop(): disposes the session and releases the hold. */
  dispose(): void;
}

/** The build flags of this build (Vite's `import.meta.env`). */
export function viteEditorBuildFlags(): EditorBuildFlags {
  return {
    isDevBuild: isDevBuild(),
    devToolsAllowed: devToolsAllowed(),
    editorInBuild: editorInBuild(),
  };
}

/** The engine tools the Editor Host hands to the editor (M22 §12). */
export interface BrowserEditorTools {
  /** The engine tool panels (dev and automation builds; none otherwise). */
  toolPanels(): Promise<readonly HostToolPanel[]>;
}

/**
 * Creates the editor wiring; `hot` returns the hot reload bridge once installed (dev builds),
 * `tools` the engine tool panels for the Editor Host.
 */
export function createBrowserEditor(
  game: BrowserGame,
  options: BrowserGameOptions,
  hot: () => ProjectHotReload | null,
  tools: BrowserEditorTools = { toolPanels: () => Promise.resolve([]) },
  flags: EditorBuildFlags = viteEditorBuildFlags(),
): BrowserEditor {
  let container: HTMLElement | null = null;
  let hostHandle: EditorHostHandle | null = null;
  let removeKey: (() => void) | null = null;
  const log = getLogger("editor");
  const control = createEditorControl<EngineEditorHost>({
    gate: editorGate(resolveEditorPolicy(options.editor), flags),
    roles: () => game.net?.auth.account?.roles ?? null,
    load: () => loadEditorModule(),
    async createHost() {
      if (container === null) {
        throw new Error("game.editor.open() needs a started Game (await game.start() first)");
      }
      // The host and its M22 seams (status, thumbnails, Open World) load with the first open.
      const { createEditorHost } = await import("./editor_host.ts");
      hostHandle = await createEditorHost({
        game,
        container,
        project: options.project,
        hot: hot(),
        devBuild: flags.isDevBuild,
        toolPanels: await tools.toolPanels(),
      });
      // M08 §12.2: the edited Level is the Edit State's; its file changes (the editor's own saves
      // included) do not hot-reload into the World.
      levelWiringOf(game.world)?.skipLevelChanges((id) =>
        id === game.world.resource("level").document?.id
      );
      return hostHandle.host;
    },
    log,
  });
  // A Test Run (mode "play") runs Ticks: the engine's Edit Mode hold goes away (§4.2).
  control.onChange((mode) => {
    if (mode === "play") hostHandle?.releaseEditHold();
  });
  return {
    control,
    attach(attach) {
      container = attach.container;
      if (!control.available || removeKey !== null) return;
      removeKey = installEditorKey(control, {
        keyboard: attach.keyboard,
        editorLayer: attach.editorLayer,
      });
    },
    detach() {
      removeKey?.();
      removeKey = null;
    },
    dispose() {
      removeKey?.();
      removeKey = null;
      try {
        control.dispose();
      } finally {
        hostHandle?.releaseEditHold();
        levelWiringOf(game.world)?.skipLevelChanges(null);
        // M12 §14: the Edit State's working Level Recipe setting ends with the editor.
        if (hostHandle !== null) setWorkingLevelRecipe(game.world, undefined);
      }
    },
  };
}
