/**
 * The Editor Host (M08 §3.4): the object the engine hands to `startEditor(host)`. The editor never
 * imports the engine; everything it touches comes through here. Built on the first open, with the
 * Project's Editor Extensions already loaded.
 *
 * `loadEditState(document)` loads a Level document as the Edit State: a cut request through the
 * `level` Resource with the Level Script not run (outside phases a document whose Assets are loaded
 * switches synchronously, M04 §6.6), then the Tick hold "editor" (E2). The engine releases that
 * hold when the session enters a Test Run and when the editor is disposed.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type Logger } from "@toyart/core";
import { sessionGenerationCacheOf } from "@toyart/procgen";
import type { LevelDocument, LevelRequestOptions } from "@toyart/world";
import type { BrowserGame } from "../game.ts";
import type { EditorExtensionLike, ProjectDefinition, ProjectEditorOptions } from "../project.ts";
import type { HotReplaceReportLike } from "../hot/project_hot_reload.ts";
import type { CriticalPreviewResult } from "../critical/critical_facade.ts";
import {
  type LevelRecipeSettingData,
  setWorkingLevelRecipe,
} from "../critical/critical_runtime.ts";
import type { HostToolPanel } from "../dev/tool_panel.ts";
import {
  createEditorOpenWorld,
  editorOpenWorldSource,
  type EngineEditorOpenWorld,
} from "./editor_open_world.ts";
import { createEditorStatusSource, type EngineEditorStatus } from "./editor_status_source.ts";
import { createEditorThumbnailCache, type EngineThumbnailCache } from "./editor_thumbnail_cache.ts";

/** The Editor Host as the engine builds it (the editor's `EditorHost` is its structural twin). */
export interface EngineEditorHost {
  readonly world: BrowserGame["world"];
  readonly registry: BrowserGame["registry"];
  /** The type of game.time. */
  readonly time: BrowserGame["time"];
  /** The type of game.input. */
  readonly input: BrowserGame["input"];
  /** The type of game.ui. */
  readonly ui: BrowserGame["ui"];
  /** The type of game.style. */
  readonly style: BrowserGame["style"];
  /** The type of game.assets. */
  readonly assets: BrowserGame["assets"];
  /** The type of game.renderer. */
  readonly renderer: BrowserGame["renderer"];
  /** The type of game.physics, or null when the Game has no physics. */
  readonly physics: BrowserGame["physics"] | null;
  readonly net: BrowserGame["net"];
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
  readonly extensions: readonly EditorExtensionLike[];
  /** Hot reload reports (§18); the editor shows them in the Problems panel. */
  onHotReplace(listener: (report: HotReplaceReportLike) => void): () => void;
  /** True in dev builds (Vite dev server). */
  readonly devBuild: boolean;
  /**
   * M12 §14: previews a Level Recipe setting in the Room (`game.critical.preview`); rejects
   * offline with TAE9023. null ends the preview.
   */
  criticalPreview(setting: LevelRecipeSettingData | null): Promise<CriticalPreviewResult>;
  /**
   * M12 §14: the Edit State's working Level Recipe setting (undefined: the document's) of Level
   * `levelId` (the Edit State's document id; default: the World's current Level). It applies only
   * while that Level is loaded; its cosmetic overrides reach the Level Recipe Entity at once,
   * locally.
   */
  setWorkingLevelRecipe(setting: LevelRecipeSettingData | null | undefined, levelId?: string): void;
  /** M13 §16.2: the Open World seam of the Terrain brush and the World Map (`game.openWorld`). */
  readonly openWorld: EngineEditorOpenWorld;
  /**
   * M22 §12.1: the engine tool panels (Dev Tools, profiler, Network, console) in dev and
   * automation builds; empty in production editors.
   */
  readonly toolPanels: readonly HostToolPanel[];
  /** M22 §8.2: fps, Quality, connection and pending Work Queues for the status bar. */
  readonly status: EngineEditorStatus;
  /** M22 §10: thumbnails kept in the Generation Cache (namespace `thumbnail`). */
  readonly thumbnailCache: EngineThumbnailCache;
}

/** What {@link createEditorHost} builds the host from. */
export interface EditorHostSource {
  readonly game: BrowserGame;
  readonly container: HTMLElement;
  readonly project: ProjectDefinition | undefined;
  /** The hot reload bridge (dev builds), or null. */
  readonly hot: {
    onHotReplace(listener: (report: HotReplaceReportLike) => void): () => void;
  } | null;
  readonly devBuild: boolean;
  /** M22 §12.1: the engine tool panels (loaded by the dev keys; default none). */
  readonly toolPanels?: readonly HostToolPanel[];
}

/** The host plus the engine's handle on the "editor" Tick hold. */
export interface EditorHostHandle {
  readonly host: EngineEditorHost;
  /** True while the engine's "editor" hold is active. */
  readonly holding: boolean;
  /** Releases the "editor" hold (a Test Run started, or the editor went away). */
  releaseEditHold(): void;
}

/** Reason of the Tick hold of Edit Mode (`time.holds` shows it). */
export const EDITOR_HOLD_REASON = "editor";

const log = getLogger("editor");

/**
 * Calls every loader once, in order; a loader that fails or returns no Editor Extension is logged
 * and skipped, so one broken extension never keeps the editor closed.
 */
export async function loadEditorExtensions(
  loaders: ProjectEditorOptions["extensions"],
  logger: Logger = log,
): Promise<EditorExtensionLike[]> {
  const extensions: EditorExtensionLike[] = [];
  for (const [index, loader] of (loaders ?? []).entries()) {
    try {
      const module = await loader();
      const extension = module?.default as Partial<EditorExtensionLike> | undefined;
      if (extension?.kind !== "editorExtension" || typeof extension.name !== "string") {
        logger.warn(
          `Editor extension loader ${index} returned no Editor Extension as its default export (use defineEditorExtension).`,
        );
        continue;
      }
      extensions.push(extension as EditorExtensionLike);
    } catch (error) {
      logger.error(
        isToyArtError(error)
          ? error
          : `Editor extension loader ${index} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
      );
    }
  }
  return extensions;
}

/** Builds the Editor Host of a started browser Game. */
export async function createEditorHost(source: EditorHostSource): Promise<EditorHostHandle> {
  const { game } = source;
  const extensions = await loadEditorExtensions(source.project?.editor?.extensions);
  let release: (() => void) | null = null;
  const hasPhysics = game.registry.resources().some((resource) => resource.name === "physics");
  const host: EngineEditorHost = {
    world: game.world,
    registry: game.registry,
    time: game.time,
    input: game.input,
    ui: game.ui,
    style: game.style,
    assets: game.assets,
    renderer: game.renderer,
    physics: hasPhysics ? game.physics : null,
    net: game.net,
    log,
    projectId: source.project?.name ?? null,
    container: source.container,
    step: (ticks) => game.step(ticks),
    loadEditState(document) {
      release ??= game.time.hold(EDITOR_HOLD_REASON);
      setWorkingLevelRecipe(game.world, undefined); // the new document's own setting

      // M08 §4.1: the authored Level, its Level Script not run (§13.3 `script: false`), with its
      // `persistence.editorOnly` entries spawned so the editor shows and saves them (M04 WLD-15).
      const options: LevelRequestOptions & { readonly script: false } = {
        script: false,
        spawnEditorOnly: true,
      };
      game.world.resource("level").request(document, options);
    },
    extensions,
    onHotReplace: (listener) => source.hot?.onHotReplace(listener) ?? (() => {}),
    devBuild: source.devBuild,
    criticalPreview: (setting) => game.critical.preview(setting),
    setWorkingLevelRecipe: (setting, levelId) =>
      levelId === undefined
        ? setWorkingLevelRecipe(game.world, setting)
        : setWorkingLevelRecipe(game.world, setting, levelId),
    openWorld: createEditorOpenWorld(editorOpenWorldSource(game)),
    toolPanels: source.toolPanels ?? [],
    status: createEditorStatusSource(game),
    thumbnailCache: createEditorThumbnailCache(() => sessionGenerationCacheOf(game.world)),
  };
  return {
    host,
    get holding() {
      return release !== null;
    },
    releaseEditHold() {
      release?.();
      release = null;
    },
  };
}
