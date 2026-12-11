/**
 * Structural views of the editor session, host and clients the content tools (stream B2) use.
 *
 * Every type here is a subset of a type the M08 contract fixes elsewhere: the session and command
 * stack (§4.1, §5), the Selection (§6.2), the Editor Host (§3.4), the panel and gizmo interfaces
 * (§10.2), the project clients of `@toyart/net` (§12.1) and Level format v3 settings (§13.1).
 * Writing them structurally keeps these modules independent of where those types live; the real
 * objects satisfy them.
 *
 * @module
 */

import type { ReadonlySignal } from "@preact/signals";
import type { AssetRegistry } from "@toyart/assets";
import type { Entity, Logger, RegistryView, Vec3, World } from "@toyart/core";
import type { StyleSpec } from "@toyart/style";
import type {
  NetClient,
  ProjectAssetsClient as NetProjectAssetsClient,
  ProjectDocumentsClient as NetProjectDocumentsClient,
} from "@toyart/net";
import type { LevelDocument, LevelRecipeSetting } from "@toyart/world";
import type { VNode } from "preact";
import { gameServerUnavailable } from "../session/mode.ts";
import type { CriticalPreviewSeam } from "../generation/critical_preview.ts";

export type {
  FetchedDocument,
  ProjectDocumentInfo,
  PutResult,
  UploadedAssetInfo,
} from "@toyart/net";

/** One undoable change (contract §5 `EditorCommand`). */
export interface EditorCommandLike {
  readonly label: string;
  do(world: World): void;
  undo(world: World): void;
}

/** The parts of the command stack (§5 `CommandStack`) the content tools use. */
export interface CommandStackLike {
  run(command: EditorCommandLike): void;
  beginGesture(label: string): { end(): void; cancel(): void };
  markSaved(): void;
  /** Sets the history aside until the returned function is called (§5 `CommandStack.stash`). */
  stash?(): () => void;
}

/** The parts of the Selection (§6.2) the content tools use. */
export interface SelectionLike {
  readonly uids: ReadonlySignal<readonly string[]>;
  readonly primary: ReadonlySignal<string | null>;
  set(uids: readonly string[]): void;
}

/** The parts of the editor session (§4.1) the content tools use. */
export interface EditorSessionLike {
  readonly base: ReadonlySignal<LevelDocument | null>;
  readonly dirty: ReadonlySignal<boolean>;
  readonly commands: CommandStackLike;
  readonly selection: SelectionLike;
}

/** The documents client members the editor uses (§12.1; tests pass an in-memory store). */
export type ProjectDocumentsClient = Pick<
  NetProjectDocumentsClient,
  "list" | "get" | "put" | "delete"
>;

/** The uploads client members the editor uses (§12.1). */
export type ProjectAssetsClient = Pick<
  NetProjectAssetsClient,
  "list" | "upload" | "manifest" | "fetchFile"
>;

/** The NetClient members M08 adds (§12.1). */
export type ProjectNetLike = Pick<NetClient, "projectDocuments" | "projectAssets">;

/**
 * What `renderer.thumbnail` draws (M08 §14.3; Recipes and Toy Figures since M22 §10), mirroring
 * the render package's `ThumbnailTarget` (the editor does not import render).
 */
export type ContentThumbnailTarget =
  | { readonly mesh: string }
  | { readonly prefab: string }
  | { readonly recipe: string; readonly seed: number }
  | { readonly toyFigure: { readonly archetype: "humanoid" | "critter"; readonly seed: number } };

/** The renderer seams (§6.1, §14.3, §15.3) the content tools use; all optional (backend "none"). */
export interface ContentRendererLike {
  pick?(x: number, y: number): { readonly point: Vec3 } | null;
  thumbnail?(target: ContentThumbnailTarget, size?: number): Promise<string>;
  capture?(
    options?: { readonly width?: number; readonly height?: number; readonly editor?: boolean },
  ): Promise<Blob>;
  projectPoint?(
    position: Readonly<Vec3>,
    out: { x: number; y: number; depth: number },
  ): boolean;
  screenRay?(
    x: number,
    y: number,
    out: {
      origin: { x: number; y: number; z: number };
      direction: { x: number; y: number; z: number };
    },
  ): boolean;
  setEditorHidden?(entities: readonly Entity[]): void;
  setEditorLocked?(entities: readonly Entity[]): void;
}

/** The parts of the Editor Host (§3.4) the content tools use. */
export interface EditorHostLike {
  readonly world: World;
  readonly registry: RegistryView;
  readonly assets: AssetRegistry;
  readonly net: unknown;
  readonly log: Logger;
  readonly projectId: string | null;
  /** The Game's container element (drops onto the viewport land here). */
  readonly container: HTMLElement;
  readonly renderer: ContentRendererLike;
  /** The persistent thumbnail cache (M22 §10); absent: thumbnails live for the session. */
  readonly thumbnailCache?: {
    get(key: string): Promise<Blob | undefined>;
    put(key: string, png: Blob): Promise<void>;
  };
  /** The type of game.style (the members the style panel uses). */
  readonly style: { set(spec: StyleSpec): void };
  /** The type of game.physics (§15.2 members), or null without physics. */
  readonly physics: EditorPhysicsLike | null;
  loadEditState(document: LevelDocument): void;
  /** The live preview of the Level Recipe (M12 §14); absent on hosts without it. */
  readonly criticalPreview?: CriticalPreviewSeam;
  /** The engine's working Level Recipe setting (M12 §14); absent on hosts without it. */
  readonly setWorkingLevelRecipe?: (
    setting: LevelRecipeSetting | null | undefined,
    levelId?: string,
  ) => void;
}

/** The physics control members the physics panel uses (§15.2). */
export interface EditorPhysicsLike {
  debugView: boolean;
  /** Collision layer names in bit order. */
  readonly layerNames: readonly string[];
  /** Applies transform and collider changes now, without stepping. */
  syncNow(): void;
}

/** `EditorContext` (§10.2) as the content panels see it. */
export interface ContentContext {
  readonly host: EditorHostLike;
  readonly session: EditorSessionLike;
}

/** `EditorPanel` (§10.2). */
export interface ContentPanel {
  readonly name: string;
  readonly title: string;
  readonly dock: "left" | "right" | "bottom";
  render(context: ContentContext): VNode;
}

/** `EditorGizmo` (§10.2). */
export interface ContentGizmo {
  readonly name: string;
  readonly component: string;
  render(props: { readonly uid: string; readonly context: ContentContext }): VNode;
}

/** The documents client of the host's Game server, or null without one (E9, TAE9606). */
export function projectDocumentsOf(host: EditorHostLike): ProjectDocumentsClient | null {
  if (gameServerUnavailable(host)) return null;
  const net = host.net as Partial<ProjectNetLike> | null;
  if (net === null || host.projectId === null || typeof net.projectDocuments !== "function") {
    return null;
  }
  return net.projectDocuments(host.projectId);
}

/** The uploads client of the host's Game server, or null without one (E9, TAE9606). */
export function projectAssetsOf(host: EditorHostLike): ProjectAssetsClient | null {
  if (gameServerUnavailable(host)) return null;
  const net = host.net as Partial<ProjectNetLike> | null;
  if (net === null || host.projectId === null || typeof net.projectAssets !== "function") {
    return null;
  }
  return net.projectAssets(host.projectId);
}
