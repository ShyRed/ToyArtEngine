/**
 * Collects the built-in and extension panels, field editors, gizmos, tools and palette commands
 * into one registry, enforcing unique names (TAE9604, M08 §10.2).
 *
 * @module
 */

import { editorErrors } from "../editor_errors.ts";
import type {
  EditorExtension,
  EditorGizmo,
  EditorPanel,
  EditorTool,
  FieldEditor,
  FieldEditorRegistry,
  PaletteCommand,
} from "./define_extension.ts";

/** Names of the built-in panels; extensions may not reuse them (§10.2). */
export const BUILT_IN_PANEL_NAMES: readonly string[] = [
  "hierarchy",
  "inspector",
  "assets",
  "problems",
  "style",
  "physics",
  "levelSettings",
  "levels",
  "layers",
  "kitPieces",
  "terrain",
  "worldMap",
  // M22: the History panel and the engine tool panels (§11, §12).
  "history",
  "devTools",
  "profiler",
  "network",
  "console",
];

/** Everything the editor shows, by kind. */
export interface ExtensionRegistry {
  readonly panels: readonly EditorPanel[];
  readonly fieldEditors: FieldEditorRegistry;
  readonly gizmos: readonly EditorGizmo[];
  readonly tools: readonly EditorTool[];
  readonly commands: readonly PaletteCommand[];
}

/** What the editor itself contributes (the same shapes extensions use). */
export interface BuiltInContributions {
  readonly panels: readonly EditorPanel[];
  readonly gizmos?: readonly EditorGizmo[];
  readonly commands: readonly PaletteCommand[];
  /** Built-in viewport tools (M11: the Kit brush). */
  readonly tools?: readonly EditorTool[];
  /** Built-in field editors (M11: `recipe.overrides`). */
  readonly fieldEditors?: readonly FieldEditor[];
}

/**
 * Merges the built-ins with `extensions`. Throws TAE9604 for a duplicate extension, panel, tool,
 * gizmo, field editor or command name, or an extension panel named like a built-in panel.
 */
export function buildExtensionRegistry(
  builtIns: BuiltInContributions,
  extensions: readonly EditorExtension[],
): ExtensionRegistry {
  const seen = new Map<string, Set<string>>();
  const claim = (kind: string, name: string) => {
    let names = seen.get(kind);
    if (names === undefined) seen.set(kind, names = new Set());
    if (names.has(name)) throw editorErrors.duplicateExtensionName({ kind, name });
    names.add(name);
  };
  for (const name of BUILT_IN_PANEL_NAMES) claim("panel", name);
  const panels: EditorPanel[] = [];
  for (const panel of builtIns.panels) {
    if (!BUILT_IN_PANEL_NAMES.includes(panel.name)) claim("panel", panel.name);
    panels.push(panel);
  }
  const gizmos: EditorGizmo[] = [];
  for (const gizmo of builtIns.gizmos ?? []) {
    claim("gizmo", gizmo.name);
    gizmos.push(gizmo);
  }
  const commands: PaletteCommand[] = [];
  for (const command of builtIns.commands) {
    claim("command", command.id);
    commands.push(command);
  }
  const fieldEditors = new Map<string, FieldEditor>();
  const tools: EditorTool[] = [];
  const addFieldEditor = (editor: FieldEditor) => {
    claim("field editor", editor.name);
    if (fieldEditors.has(editor.appliesTo)) {
      throw editorErrors.duplicateExtensionName({
        kind: "field editor target",
        name: editor.appliesTo,
      });
    }
    fieldEditors.set(editor.appliesTo, editor);
  };
  for (const editor of builtIns.fieldEditors ?? []) addFieldEditor(editor);
  for (const tool of builtIns.tools ?? []) {
    claim("tool", tool.name);
    tools.push(tool);
  }
  for (const extension of extensions) {
    claim("extension", extension.name);
    for (const panel of extension.panels ?? []) {
      claim("panel", panel.name);
      panels.push(panel);
    }
    for (const editor of extension.fieldEditors ?? []) addFieldEditor(editor);
    for (const gizmo of extension.gizmos ?? []) {
      claim("gizmo", gizmo.name);
      gizmos.push(gizmo);
    }
    for (const tool of extension.tools ?? []) {
      claim("tool", tool.name);
      tools.push(tool);
    }
    for (const command of extension.commands ?? []) {
      claim("command", command.id);
      commands.push(command);
    }
  }
  return { panels, fieldEditors, gizmos, tools, commands };
}
