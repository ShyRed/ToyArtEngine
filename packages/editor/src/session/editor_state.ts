/**
 * The session's UI state and internals (M08 §7, §16, §19): the active tool, space and snapping,
 * panel visibility, the open dialog, problem counts and the shared seams B2 panels read. Reached
 * through {@link sessionInternals}; not exported from `mod.ts`.
 *
 * @module
 */

import { type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { Perspective, Vec3 } from "@toyart/core";
import type { EditorCamera } from "../camera/editor_camera.ts";
import type { EditorContext, PaletteCommand } from "../extensions/define_extension.ts";
import type { ExtensionRegistry } from "../extensions/extension_registry.ts";
import type { GizmoTool } from "../gizmos/gizmo_drag.ts";
import type { EditorHost } from "../host.ts";
import type { EditorSession } from "./editor_session.ts";
import type { SessionLoader } from "./session_loader.ts";
import type { WorkspaceController } from "../workspace/workspace_controller.ts";

/** A modal dialog the shell shows (`data-editor-dialog`). */
export type DialogRequest =
  | {
    readonly name: "prompt";
    readonly title: string;
    readonly initial: string;
    readonly resolve: (value: string | null) => void;
  }
  | {
    readonly name: "confirm";
    readonly title: string;
    readonly message: string;
    readonly resolve: (value: boolean) => void;
  };

/** Tool, space, snapping and shell state of one session. */
export interface EditorUiState {
  readonly tool: Signal<GizmoTool>;
  /** Name of the active extension tool (it receives viewport pointer events), or null. */
  readonly extensionTool: Signal<string | null>;
  /** The gizmo handle under the pointer (`data-editor-gizmo` id), drawn in the accent colour. */
  readonly hoveredHandle: Signal<string | null>;
  /** The box-select rectangle being dragged (CSS px), or null. */
  readonly boxSelect: Signal<{ x: number; y: number; width: number; height: number } | null>;
  readonly space: Signal<"world" | "local">;
  /** Snapping by default (Ctrl while dragging inverts it). */
  readonly snap: Signal<boolean>;
  /** Since M22 (§8.1): multiplies the snapping steps (the viewport toolbar's step menu). */
  readonly snapScale: Signal<number>;
  /** Since M22 (§8.1): the editor's Quality preview (null: the Game's Quality). */
  readonly qualityPreview: Signal<string | null>;
  readonly paletteOpen: Signal<boolean>;
  readonly dialog: Signal<DialogRequest | null>;
  /** A panel to focus once it is drawn (set when a hotkey or command opens it), or null. */
  readonly focusPanel: Signal<string | null>;
  /** Written by the Problems panel (B2); read by the toolbar and the test hooks. */
  readonly problemCounts: Signal<{ readonly errors: number; readonly warnings: number }>;
  /** Z of the editing plane in side-scroller Levels (the active layer's depth, §15.3). */
  readonly layerDepth: Signal<number>;
  /** The inspector field a Problem asked to show (scrolled into view and focused once), or null. */
  readonly focusField: Signal<
    { readonly uid: string; readonly component: string; readonly path: string } | null
  >;
  /** Recently run palette command ids, most recent first. */
  readonly recentCommands: Signal<readonly string[]>;
}

/** Everything the shell, the built-in commands and B2 panels share. */
export interface SessionInternals {
  readonly host: EditorHost;
  readonly session: EditorSession;
  readonly context: EditorContext;
  readonly ui: EditorUiState;
  readonly camera: EditorCamera;
  readonly extensions: ExtensionRegistry;
  /** The Workspace State and the active Workspace Layout (M22 §7). */
  readonly workspace: WorkspaceController;
  /** Loading other documents, the base revision and save bookkeeping (B2: save, Levels, Drafts). */
  readonly loader: SessionLoader;
  /** Increments after every command, undo, redo, load and Test Run stop (panels re-read the World). */
  readonly changes: ReadonlySignal<number>;
  /** Every palette command (built-ins, content and extensions). */
  commands(): readonly PaletteCommand[];
  /** Runs a palette command by id; resolves when it finished (TAE-coded errors are logged). */
  runCommand(id: string): Promise<void>;
  /** The Perspective of the Edit State. */
  perspective(): Perspective;
  /** The Selection's centre, or null when nothing selected has a transform. */
  selectionCenter(): Vec3 | null;
  /** Asks for text (the `prompt` dialog); null when cancelled. */
  prompt(title: string, initial?: string): Promise<string | null>;
  /** Asks yes/no (the `confirm` dialog). */
  confirm(title: string, message: string): Promise<boolean>;
}

/** Fresh UI state with the defaults of §7 (Move tool, world space, snapping on). */
export function createEditorUiState(): EditorUiState {
  return {
    tool: signal<GizmoTool>("move"),
    extensionTool: signal<string | null>(null),
    hoveredHandle: signal<string | null>(null),
    boxSelect: signal<{ x: number; y: number; width: number; height: number } | null>(null),
    space: signal<"world" | "local">("world"),
    snap: signal(true),
    snapScale: signal(1),
    qualityPreview: signal<string | null>(null),
    paletteOpen: signal(false),
    dialog: signal<DialogRequest | null>(null),
    focusPanel: signal<string | null>(null),
    problemCounts: signal({ errors: 0, warnings: 0 }),
    layerDepth: signal(0),
    focusField: signal<{ uid: string; component: string; path: string } | null>(null),
    recentCommands: signal<readonly string[]>([]),
  };
}

const internals = new WeakMap<EditorSession, SessionInternals>();

/** Registers the internals of a session (createEditorSession only). */
export function registerSessionInternals(session: EditorSession, value: SessionInternals): void {
  internals.set(session, value);
}

/** The internals of a session made by `startEditor` (B2 panels and built-in commands use them). */
export function sessionInternals(session: EditorSession): SessionInternals {
  const value = internals.get(session);
  if (value === undefined) throw new Error("This EditorSession was not created by startEditor.");
  return value;
}

/**
 * Makes panel `name` visible and the active tab of its group, placing a closed panel in its home
 * dock (no-op for an unknown name). `focus` also moves keyboard focus into it once drawn.
 */
export function showPanel(internals: SessionInternals, name: string, focus = false): void {
  const panel = internals.extensions.panels.find((candidate) => candidate.name === name);
  if (panel === undefined) return;
  internals.workspace.showPanel(name, panel.dock);
  if (focus) internals.ui.focusPanel.value = name;
}
