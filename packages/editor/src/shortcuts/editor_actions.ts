/**
 * The editor Actions of the `editor` Binding Context (M08 §16.2), their default bindings and the
 * palette command each one runs. `@toyart/input` declares the Actions (stream A1); the editor reads
 * their current bindings through `input.bindings.of(action)` and falls back to these defaults when
 * the input runtime does not know an Action yet.
 *
 * @module
 */

import type { Binding } from "@toyart/input";

/** One editor Action. */
export interface EditorActionDefinition {
  /** The Action name (`editorUndo`). */
  readonly action: string;
  /** The palette command it runs (`editor.undo`). */
  readonly command: string;
  /** Default binding strings. */
  readonly defaults: readonly string[];
}

/** Every editor Action of §16.2. */
export const EDITOR_ACTIONS: readonly EditorActionDefinition[] = [
  { action: "editorUndo", command: "editor.undo", defaults: ["Control+KeyZ"] },
  {
    action: "editorRedo",
    command: "editor.redo",
    defaults: ["Control+Shift+KeyZ", "Control+KeyY"],
  },
  { action: "editorSave", command: "editor.save", defaults: ["Control+KeyS"] },
  { action: "editorDelete", command: "editor.delete", defaults: ["Delete"] },
  { action: "editorDuplicate", command: "editor.duplicate", defaults: ["Control+KeyD"] },
  { action: "editorFocus", command: "editor.focus", defaults: ["KeyF"] },
  { action: "editorPalette", command: "editor.palette", defaults: ["Control+KeyK"] },
  { action: "editorSelectAll", command: "editor.selectAll", defaults: ["Control+KeyA"] },
  { action: "editorPlay", command: "editor.play", defaults: ["Control+KeyP"] },
  { action: "editorPlayHere", command: "editor.playHere", defaults: ["Control+Shift+KeyP"] },
  { action: "editorToolSelect", command: "editor.toolSelect", defaults: ["KeyQ"] },
  { action: "editorToolMove", command: "editor.toolMove", defaults: ["KeyW"] },
  { action: "editorToolRotate", command: "editor.toolRotate", defaults: ["KeyE"] },
  { action: "editorToolScale", command: "editor.toolScale", defaults: ["KeyR"] },
  { action: "editorToggleSpace", command: "editor.toggleSpace", defaults: ["KeyX"] },
  { action: "editorToggleSnap", command: "editor.toggleSnap", defaults: ["KeyG"] },
  { action: "editorRename", command: "editor.rename", defaults: ["F2"] },
  { action: "editorDeselect", command: "editor.deselect", defaults: ["Escape"] },
  // M22 §7.2 (TUNED): the built-in Workspace Layouts.
  {
    action: "editorWorkspaceLevel",
    command: "editorWorkspace.level",
    defaults: ["Control+Digit1"],
  },
  {
    action: "editorWorkspaceTerrain",
    command: "editorWorkspace.terrain",
    defaults: ["Control+Digit2"],
  },
  {
    action: "editorWorkspaceDebug",
    command: "editorWorkspace.debug",
    defaults: ["Control+Digit3"],
  },
];

/** Keys of the camera views (§8.2); palette shortcuts, not Actions. */
export const VIEW_SHORTCUTS = {
  "editor.viewTop": "Numpad7",
  "editor.viewSide": "Numpad1",
  "editor.viewFront": "Numpad3",
  "editor.toggleProjection": "Numpad5",
} as const;

/** The current key bindings of an editor Action: the input runtime's, else the defaults. */
export function actionBindings(
  bindings: { of(target: string): readonly Binding[] },
  definition: EditorActionDefinition,
): readonly string[] {
  let current: readonly Binding[];
  try {
    current = bindings.of(definition.action);
  } catch {
    // The Action is not declared in this input runtime (a Game without the editor context).
    return definition.defaults;
  }
  // Shortcuts are keyboard Bindings (strings); composites and other devices never match a key.
  const keys = current.filter((binding): binding is Extract<Binding, string> =>
    typeof binding === "string"
  );
  return keys.length > 0 ? keys : definition.defaults;
}
