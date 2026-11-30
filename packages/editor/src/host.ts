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

import type { Logger, RegistryView, TimeControl, Vec3, World } from "@toyart/core";
import type { AssetRegistry } from "@toyart/assets";
import type { NetClient } from "@toyart/net";
import type { Renderer } from "@toyart/render";
import type { StyleState } from "@toyart/style";
import type { LevelDocument } from "@toyart/world";
import type { EditorExtension } from "./extensions/define_extension.ts";

/** The input members the editor uses (the type of `game.input` satisfies it). */
export interface EditorInput {
  /** The Binding Context stack: the editor pushes `editor` while Edit Mode is active (§16.2). */
  readonly contexts: {
    push(name: string, options?: { readonly reason?: string }): () => void;
  };
  /** Current Bindings per Action, read for shortcut matching and labels (§16.2). */
  readonly bindings: {
    of(target: string): readonly string[];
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

/** A world-space hit of `renderer.pick` (§6.1). */
export interface PickHit {
  readonly entity: { readonly id: number };
  readonly point: Vec3;
  readonly normal: Vec3;
  readonly distance: number;
}

/** Options of the picking seams (§6.1). */
export interface PickOptions {
  readonly ignore?: (entity: { readonly id: number }) => boolean;
}

/** A screen rectangle in CSS px from the canvas' top-left. */
export interface ScreenRectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A ray filled by `screenRay`. */
export interface MutableRay {
  origin: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
}

/** A camera pose render draws through instead of the used camera (§8.1). */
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

/** The M08 render seams (§6.1, §8.1, §14.3, §15.3); optional because backend "none" lacks them. */
export interface EditorRenderSeams {
  pick?(x: number, y: number, options?: PickOptions): PickHit | null;
  pickRect?(rect: ScreenRectLike, options?: PickOptions): readonly { readonly id: number }[];
  screenRay?(x: number, y: number, out: MutableRay): boolean;
  setSelectionOutline?(entities: readonly { readonly id: number }[]): void;
  setViewOverride?(view: ViewOverride | null): void;
  currentView?(): ViewOverride | null;
  thumbnail?(
    target: { readonly mesh: string } | { readonly prefab: string },
    size?: number,
  ): Promise<string>;
  setEditorHidden?(entities: readonly { readonly id: number }[]): void;
  setEditorLocked?(entities: readonly { readonly id: number }[]): void;
}

/** What a hot reload changed (§18; the type of core's `HotReplaceReport`). */
export interface HotReplaceReport {
  readonly plugins: readonly string[];
  readonly components: readonly {
    readonly name: string;
    readonly added: readonly string[];
    readonly removed: readonly string[];
  }[];
  readonly skipped: readonly string[];
}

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
  readonly renderer: Renderer & EditorRenderSeams;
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
