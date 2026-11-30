/**
 * F1 for the in-game editor (M08 §3.3): a DOM `keydown` listener, because Ticks may be held in Edit
 * Mode, so F1 cannot be an Action read in a Tick. F1 is ignored while focus is in a Game text
 * field outside the editor; inside the editor it works everywhere except the command palette's
 * text field.
 *
 * Internal module.
 *
 * @module
 */

import { isTextEntryTarget } from "@toyart/input";
import type { EditorControl } from "./editor_control.ts";

/** Event listener registration, as on `window`. */
export interface KeyListenerTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

/** The part of an element the focus rules read. */
interface ContainsNode {
  contains(node: never): boolean;
}

/** The command palette's dialog (M08 §21.4); F1 typed in its text field is left alone. */
const PALETTE_SELECTOR = '[data-editor-dialog="palette"]';

/** What {@link installEditorKey} needs. */
export interface EditorKeyOptions {
  /** Where F1 is heard: the container's window. */
  readonly keyboard: KeyListenerTarget;
  /** The Overlay's `editor` layer (null before the Overlay is attached). */
  readonly editorLayer: () => ContainsNode | null;
  /** Called when a toggle fails (open() already logged it). */
  readonly onError?: (error: unknown) => void;
}

/** True when F1 on `target` must not toggle the editor (a text field outside it, the palette). */
export function ignoresEditorKey(target: unknown, editorLayer: ContainsNode | null): boolean {
  if (!isTextEntryTarget(target)) return false;
  const insideEditor = editorLayer !== null && editorLayer.contains(target as never);
  if (!insideEditor) return true;
  const closest = (target as { closest?: (selector: string) => unknown }).closest;
  return typeof closest === "function" &&
    closest.call(target, PALETTE_SELECTOR) !== null;
}

/** Installs F1 → `control.toggle()`; returns the uninstall. */
export function installEditorKey(control: EditorControl, options: EditorKeyOptions): () => void {
  const onKeyDown = (event: Event) => {
    const key = event as KeyboardEvent;
    if (key.code !== "F1" || key.ctrlKey || key.altKey || key.metaKey || key.shiftKey) return;
    if (ignoresEditorKey(key.target, options.editorLayer())) return;
    key.preventDefault(); // no browser help page
    if (key.repeat) return;
    control.toggle().catch((error) => options.onError?.(error));
  };
  options.keyboard.addEventListener("keydown", onKeyDown);
  return () => options.keyboard.removeEventListener("keydown", onKeyDown);
}
