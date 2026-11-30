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
import type { AssetManifestDocument, AssetRegistry } from "@toyart/assets";
import type { Entity, Logger, RegistryView, Vec3, World } from "@toyart/core";
import type { StyleSpec } from "@toyart/style";
import type { LevelDocument, LevelSettings } from "@toyart/world";
import type { VNode } from "preact";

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

/** `@toyart/net` §12.1: one document of a Project. */
export interface ProjectDocumentInfo {
  readonly id: string;
  readonly type: string;
  readonly revision: string;
  readonly source: "files" | "database" | "base";
}

/** `@toyart/net` §12.1: a fetched document with its revision. */
export interface FetchedDocument {
  readonly id: string;
  readonly revision: string;
  /** Canonical JSON text, exactly as stored. */
  readonly text: string;
}

/** `@toyart/net` §12.1: the answer to a revision-checked write. */
export type PutResult =
  | { readonly ok: true; readonly revision: string }
  | { readonly ok: false; readonly conflict: true; readonly currentRevision: string };

/** `@toyart/net` §12.1: the typed documents client (the parts the editor uses). */
export interface ProjectDocumentsClient {
  list(prefix?: string): Promise<readonly ProjectDocumentInfo[]>;
  get(id: string): Promise<FetchedDocument | null>;
  put(id: string, text: string, revision: string | null): Promise<PutResult>;
  delete(id: string, revision: string): Promise<PutResult>;
}

/** `@toyart/net` §12.1: one uploaded Asset. */
export interface UploadedAssetInfo {
  readonly id: string;
  readonly kind: "texture" | "mesh";
  readonly mediaType: string;
  readonly fileName: string;
  readonly sha256: string;
  readonly size: number;
  readonly createdAt: string;
}

/** `@toyart/net` §12.1: the uploads client (the parts the editor uses). */
export interface ProjectAssetsClient {
  list(): Promise<readonly UploadedAssetInfo[]>;
  upload(file: Blob, fileName: string, assetId?: string): Promise<UploadedAssetInfo>;
  manifest(): Promise<AssetManifestDocument>;
}

/** The NetClient members M08 adds (§12.1). */
export interface ProjectNetLike {
  projectDocuments(projectId: string): ProjectDocumentsClient;
  projectAssets(projectId: string): ProjectAssetsClient;
}

/** Level format v3 settings (§13.1); equal to `LevelSettings` once the v3 type lands. */
export interface LevelSettingsV3 extends LevelSettings {
  readonly bounds?: { readonly min: Vec3; readonly max: Vec3 };
  readonly killPlaneY?: number;
  readonly cameraRig?: string;
  readonly music?: string | null;
  readonly spawnPoint?: string;
}

/** The renderer seams (§6.1, §14.3, §15.3) the content tools use; all optional (backend "none"). */
export interface ContentRendererLike {
  pick?(x: number, y: number): { readonly point: Vec3 } | null;
  thumbnail?(
    target: { readonly mesh: string } | { readonly prefab: string },
    size?: number,
  ): Promise<string>;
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
  /** The type of game.style (the members the style panel uses). */
  readonly style: { set(spec: StyleSpec): void };
  /** The type of game.physics (§15.2 members), or null without physics. */
  readonly physics: EditorPhysicsLike | null;
  loadEditState(document: LevelDocument): void;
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
  const net = host.net as Partial<ProjectNetLike> | null;
  if (net === null || host.projectId === null || typeof net.projectDocuments !== "function") {
    return null;
  }
  return net.projectDocuments(host.projectId);
}

/** The uploads client of the host's Game server, or null without one (E9, TAE9606). */
export function projectAssetsOf(host: EditorHostLike): ProjectAssetsClient | null {
  const net = host.net as Partial<ProjectNetLike> | null;
  if (net === null || host.projectId === null || typeof net.projectAssets !== "function") {
    return null;
  }
  return net.projectAssets(host.projectId);
}
