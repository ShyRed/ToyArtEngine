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
