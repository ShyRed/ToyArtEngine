/**
 * Editor keyboard input (M08 §16.2): matches DOM key events against the current bindings of the
 * editor Actions, palette command shortcuts and extension tool shortcuts, and runs the command.
 * Fly keys go to the camera while looking; Esc first cancels a gizmo drag. Keys in Game text
 * fields outside the editor and F1 (the engine's toggle) are left alone. A key the editor runs a
 * command for stops propagating, so the engine's dev keys (F2) never see it.
 *
 * @module
 */

import { actionBindings, EDITOR_ACTIONS } from "../shortcuts/editor_actions.ts";
import { findShortcut, isTextField, type ShortcutBinding } from "../shortcuts/shortcut_dispatch.ts";
import type { SessionInternals } from "../session/editor_state.ts";
import { toolToggleCommandId } from "../tools/tool_panels.tsx";

/**
 * The command bindings in priority order: engine tool hotkeys (M22 §12.3: F2 opens Dev Tools in
 * Edit Mode, ahead of the Rename Action's F2), Actions, palette shortcuts, extension tools.
 */
export function editorShortcutBindings(internals: SessionInternals): ShortcutBinding[] {
  const bindings: ShortcutBinding[] = (internals.host.toolPanels ?? []).map((panel) => ({
    command: toolToggleCommandId(panel.name),
    bindings: [panel.hotkey],
  }));
  for (const definition of EDITOR_ACTIONS) {
    bindings.push({
      command: definition.command,
      bindings: actionBindings(internals.host.input.bindings, definition),
    });
  }
  const taken = new Set(bindings.map((entry) => entry.command));
  for (const command of internals.commands()) {
    if (command.shortcut !== undefined && !taken.has(command.id)) {
      bindings.push({ command: command.id, bindings: [command.shortcut] });
    }
  }
  for (const tool of internals.extensions.tools) {
    if (tool.shortcut !== undefined) {
      bindings.push({ command: `tool:${tool.name}`, bindings: [tool.shortcut] });
    }
  }
  return bindings;
}

/** True when the active extension tool used the key (its `onKeyDown` returned true). */
function activeToolTakesKey(internals: SessionInternals, event: KeyboardEvent): boolean {
  const name = internals.ui.extensionTool.value;
  if (name === null) return false;
  const tool = internals.extensions.tools.find((candidate) => candidate.name === name);
  return tool?.onKeyDown?.({
    code: event.code,
    shiftKey: event.shiftKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
  }, internals.context) === true;
}

/** Installs the key listeners on `target` (the page); `root` is the editor root element. */
export function installKeyboardInput(
  internals: SessionInternals,
  target: EventTarget,
  root: HTMLElement,
  cancelDrag: () => boolean,
): () => void {
  const { session, ui, camera } = internals;
  const onKeyDown = (raw: Event) => {
    const event = raw as KeyboardEvent;
    if (session.mode.value !== "edit" || event.code === "F1") return;
    const element = event.target as Node | null;
    const insideEditor = element !== null && root.contains(element);
    const textField = isTextField(element);
    if (textField && !insideEditor) return; // a Game text field
    if (ui.paletteOpen.value && event.code === "Escape") {
      // The palette's field handles its own keys; Escape closes it wherever focus is.
      event.preventDefault();
      ui.paletteOpen.value = false;
      return;
    }
    if (ui.paletteOpen.value || ui.dialog.value !== null) return; // they handle their own keys
    if (!textField && camera.key(event.code, true, event.shiftKey)) {
      event.preventDefault();
      return;
    }
    if (event.code === "Escape" && cancelDrag()) {
      event.preventDefault();
      return;
    }
    if (!textField && activeToolTakesKey(internals, event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const command = findShortcut(event, editorShortcutBindings(internals), textField);
    if (command === null) return;
    event.preventDefault();
    // The editor consumed the key: the engine's dev keys on `window` (F2 toggles the dev tools)
    // must not see it too.
    event.stopPropagation();
    if (command.startsWith("tool:")) {
      const name = command.slice(5);
      ui.extensionTool.value = ui.extensionTool.value === name ? null : name;
      return;
    }
    if (command.startsWith("editor.tool")) ui.extensionTool.value = null;
    void internals.runCommand(command);
  };
  const onKeyUp = (raw: Event) => {
    const event = raw as KeyboardEvent;
    camera.key(event.code, false, event.shiftKey);
  };
  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  return () => {
    target.removeEventListener("keydown", onKeyDown);
    target.removeEventListener("keyup", onKeyUp);
  };
}
