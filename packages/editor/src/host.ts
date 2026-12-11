/**
 * The Editor Host (M08 §3.4): everything the engine hands the editor. The editor never imports
 * `@toyart/engine`; the engine's objects satisfy these types, which its
 * `await import("@toyart/editor")` call type-checks.
 *
 * `EditorInput`, `EditorUi` and `EditorPhysics` list only the members the editor uses. The render
 * seams of M08 (§6.1, §8.1, §14.3, §15.3) are optional members of {@link EditorRenderSeams}, so
 * the editor runs against a renderer without them (backend "none", headless tests).
 *
 * @module
 */

import type { HotReplaceReport, Logger, RegistryView, TimeControl, World } from "@toyart/core";
import type { AssetRegistry } from "@toyart/assets";
import type { Binding } from "@toyart/input";
import type { NetClient } from "@toyart/net";
import type { Renderer } from "@toyart/render";
import type { StyleState } from "@toyart/style";
import type { LevelDocument } from "@toyart/world";
import type { EditorExtension } from "./extensions/define_extension.ts";
import type { EditorOpenWorldSeam } from "./open_world_seam.ts";
import type {
  CriticalPreviewResult,
  LevelRecipeSetting,
} from "./generation/level_recipe_setting.ts";

export type { HotReplaceReport } from "@toyart/core";
export type {
  MutableRay,
  PickHit,
  PickOptions,
  ScreenRectLike,
  ViewOverride,
} from "@toyart/render";

/** The input members the editor uses (the type of `game.input` satisfies it). */
export interface EditorInput {
  /** The Binding Context stack: the editor pushes `editor` while Edit Mode is active (§16.2). */
  readonly contexts: {
    push(name: string, options?: { readonly reason?: string }): () => void;
  };
  /** Current Bindings per Action, read for shortcut matching and labels (§16.2). */
  readonly bindings: {
    of(target: string): readonly Binding[];
  };
}

/** A DOM element as far as the editor needs it (real elements satisfy it). */
export type EditorElement = HTMLElement;

/** The UI members the editor uses (the type of `game.ui` satisfies it). */
export interface EditorUi {
  /** A layer element; the editor mounts into the `editor` layer (§19). */
  layer(layer: string): unknown;
  /** Short notices ("Saved level.x"). */
  readonly toasts: {
    show(options: { readonly text: string }): unknown;
  };
  /** `ui.fonts` (M22 §4.4): the shell loads the Studio roles with the Studio Theme. */
  readonly fonts?: {
    load(roles: readonly ("ui" | "mono")[]): Promise<void>;
  };
}

/** The physics members the editor uses (the type of `game.physics` satisfies it). */
export interface EditorPhysics {
  /** Collider debug lines (the physics panel's "Show colliders"). */
  debugView: boolean;
  /** Applies transform and collider changes to the physics world now, without stepping (§15.2). */
  syncNow(): void;
  /** Collision layer names in bit order. */
  readonly layerNames: readonly string[];
}

/**
 * The M08 render seams the editor calls (§6.1, §8.1, §14.3, §15.3). They are optional members of
 * `Renderer` because backend "none" (headless tests) lacks them; the editor checks each before use.
 */
export type EditorRenderSeams = Pick<
  Renderer,
  | "pick"
  | "pickRect"
  | "screenRay"
  | "setSelectionOutline"
  | "setViewOverride"
  | "currentView"
  | "thumbnail"
  | "setEditorHidden"
  | "setEditorLocked"
>;

/** What the engine passes to {@link startEditor}. */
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
  /**
   * Previews a Level Recipe setting in the Room (M12 §14, wired to `game.critical.preview`); null
   * returns to the document's setting. Optional: absent, the Generation section previews nothing.
   */
  criticalPreview?(setting: LevelRecipeSetting | null): Promise<CriticalPreviewResult>;
  /**
   * Tells the engine the Edit State's working Level Recipe setting (M12 §14), so cosmetic override
   * edits show at once, locally; `undefined` returns to the document's setting. `levelId` is the
   * Edit State's document id: the setting applies only while that Level is loaded. Optional.
   */
  setWorkingLevelRecipe?(setting: LevelRecipeSetting | null | undefined, levelId?: string): void;
  /**
   * The Open World (M13 §16.2): the Terrain brush and World Map read and drive it. Optional:
   * absent, both show that they need an Open World Room (TAE9613, TAE9614).
   */
  readonly openWorld?: EditorOpenWorldSeam;
  /**
   * Since M22 (§12.1): engine tool panels (dev and automation builds); empty in production
   * editors. The editor docks each as an `EditorPanel`.
   */
  readonly toolPanels: readonly HostToolPanel[];
  /** Since M22 (§8.2): read each animation frame by the status bar (profiler, quality, room, work). */
  readonly status: EditorStatusSource;
  /**
   * Since M22 (§10): persistent thumbnails behind the session map, backed by the Generation Cache
   * (`toyart-generation`, kind `thumbnail`). Optional: absent, thumbnails last for the session.
   */
  readonly thumbnailCache?: EditorThumbnailCache;
}

/** What the status bar reads (M22 §8.2). */
export interface EditorStatusSource {
  fps(): number;
  quality(): string;
  connection(): { readonly state: "offline" | "connecting" | "online"; readonly rttMs?: number };
  jobs(): readonly { readonly name: string; readonly pending: number }[];
}

/** One engine tool panel (M22 §12.1). */
export interface HostToolPanel {
  readonly name: "devTools" | "profiler" | "network" | "console";
  readonly title: string;
  /** An `IconName`. */
  readonly icon: string;
  /** Binding string shown in tooltips ("F2"). */
  readonly hotkey: string;
  /** Mounts the panel into `element` (Studio-themed DOM); returns its disposer. */
  mount(element: HTMLElement): { dispose(): void };
}

/**
 * Persistent thumbnail storage (M22 §10): PNGs by key
 * (`<asset content hash or recipe@version:seed>:<THUMBNAIL_VERSION>`).
 */
export interface EditorThumbnailCache {
  get(key: string): Promise<Blob | undefined>;
  put(key: string, png: Blob): Promise<void>;
}
