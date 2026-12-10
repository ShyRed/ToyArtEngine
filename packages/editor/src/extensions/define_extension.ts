/**
 * Editor Extensions (EDT-19, M08 §10.2): named bundles of panels, field editors, gizmos, tools
 * and palette commands a Game adds to the editor. A Project lists lazy loaders in
 * `editor.extensions` (functions returning a dynamic import of the extension module), so
 * extension code stays out of the Game bundle. The built-in panels use the same
 * {@link EditorPanel} interface.
 *
 * @module
 */

import type { VNode } from "preact";
import type { EditorHost } from "../host.ts";
import type { EditorSession } from "../session/editor_session.ts";
import type { IconName } from "../ui/ui_imports.ts";
import type { WorkspaceLayout } from "../workspace/workspace_layout.ts";

/** A named bundle of editor additions. */
export interface EditorExtension {
  readonly kind: "editorExtension";
  /** Unique, camelCase (TAE9604 on a duplicate). */
  readonly name: string;
  readonly panels?: readonly EditorPanel[];
  readonly fieldEditors?: readonly FieldEditor[];
  readonly gizmos?: readonly EditorGizmo[];
  readonly tools?: readonly EditorTool[];
  readonly commands?: readonly PaletteCommand[];
  /**
   * Since M22 (§7.1): Game-defined Workspace Layouts, offered after the built-ins in the layout
   * switcher and as `editorWorkspace.<name>` commands (TAE9616 on a name clash or an invalid layout).
   */
  readonly workspaceLayouts?: readonly WorkspaceLayout[];
}

/** Marks `extension` as an Editor Extension (the module's default export). */
export function defineEditorExtension(extension: Omit<EditorExtension, "kind">): EditorExtension {
  return { ...extension, kind: "editorExtension" };
}

/** What extension code receives: the host and the session. */
export interface EditorContext {
  readonly host: EditorHost;
  readonly session: EditorSession;
}

/** A dockable panel. */
export interface EditorPanel {
  /** camelCase, unique among panels (built-in names are reserved). */
  readonly name: string;
  readonly title: string;
  readonly dock: "left" | "right" | "bottom";
  /** Since M22 (§7): the tab's icon; absent, the tab shows its title only. */
  readonly icon?: IconName;
  /** Since M22 (§7.2): the smallest size in px across its dock the panel stays usable at. */
  readonly minSize?: number;
  render(context: EditorContext): VNode;
}

/** A custom inspector field editor. */
export interface FieldEditor {
  readonly name: string;
  /** Applies to a Component field path ("myComponent.curve") or to a field kind/format ("kind:color"). */
  readonly appliesTo: string;
  render(
    props: {
      readonly value: unknown;
      readonly onChange: (value: unknown) => void;
      readonly context: EditorContext;
      /** Stable ID of the inspected Entity (the inspector passes it). */
      readonly uid?: string;
      /** The inspected Component's whole data (the inspector passes it). */
      readonly data?: Readonly<Record<string, unknown>>;
    },
  ): VNode;
}

/** SVG drawn in the gizmo layer while an Entity with `component` is selected. */
export interface EditorGizmo {
  readonly name: string;
  /** Component name the gizmo draws for (when the Entity is selected). */
  readonly component: string;
  /** SVG elements. */
  render(props: { readonly uid: string; readonly context: EditorContext }): VNode;
}

/** A viewport tool (toolbar button; receives pointer events over the canvas while active). */
export interface EditorTool {
  readonly name: string;
  readonly title: string;
  /** Binding string, added to the editor context. */
  readonly shortcut?: string;
  onPointerDown?(event: EditorPointerEvent, context: EditorContext): void;
  onPointerMove?(event: EditorPointerEvent, context: EditorContext): void;
  onPointerUp?(event: EditorPointerEvent, context: EditorContext): void;
  /**
   * True: Alt + left drag goes to the tool instead of orbiting the camera (the Kit brush erases
   * with Alt, M11 §13.1). Right drag still looks and middle drag pans.
   */
  readonly capturesAltDrag?: boolean;
  /**
   * A key pressed over the editor (not in a text field) while the tool is active; return true when
   * the tool used it, so no shortcut runs (the Kit brush's `R`, `[` and `]`, M11 §13.1).
   */
  onKeyDown?(event: EditorKeyEvent, context: EditorContext): boolean;
  /** SVG elements drawn in the gizmo layer while the tool is active (hover previews). */
  overlay?(context: EditorContext): VNode | null;
}

/** A key event as an {@link EditorTool} sees it (`code` as in KeyboardEvent.code). */
export interface EditorKeyEvent {
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/** A pointer event over the canvas (CSS px from the canvas' top-left). */
export interface EditorPointerEvent {
  readonly x: number;
  readonly y: number;
  readonly buttons: number;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
}

/** A command of the palette (and of toolbar buttons and menus). */
export interface PaletteCommand {
  /** "myGame.spawnWave"; built-ins use "editor.<camelCase>". */
  readonly id: string;
  readonly title: string;
  /** Binding string ("Control+KeyK"). */
  readonly shortcut?: string;
  run(context: EditorContext): void | Promise<void>;
}

/** Field editors by `appliesTo`. */
export type FieldEditorRegistry = ReadonlyMap<string, FieldEditor>;
