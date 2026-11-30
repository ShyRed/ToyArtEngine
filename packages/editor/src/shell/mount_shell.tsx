/** @jsxImportSource preact */
/**
 * Mounts the shell (M08 §19): one root element with `data-toyart-editor` in the Overlay's
 * `editor` layer (the container when the layer is missing), holding the editor's `<style>` and
 * the Preact tree. Installs the viewport and keyboard input, the selection outline and the
 * camera's fly loop. Returns the unmount.
 *
 * @module
 */

import { effect } from "@preact/signals";
import { render } from "preact";
import { entityByUid } from "../commands/entity_values.ts";
import { EDITOR_CSS } from "../css/editor_css.ts";
import type { SessionInternals } from "../session/editor_state.ts";
import { connectContent } from "../content_wiring.ts";
import { EditorShell } from "./editor_shell.tsx";
import { installKeyboardInput } from "./keyboard_input.ts";
import { installViewportInput } from "./viewport_input.ts";

/** Mounts the shell for a session; null-safe without a document (headless Games). */
export function mountShell(internals: SessionInternals): () => void {
  const { host, session } = internals;
  const layer = host.ui.layer("editor");
  const parent = (layer ?? host.container) as HTMLElement | null;
  const document = parent?.ownerDocument;
  if (parent === null || document === undefined || document === null) return () => {};
  const root = document.createElement("div");
  root.setAttribute("data-toyart-editor", "");
  const style = document.createElement("style");
  style.textContent = EDITOR_CSS;
  const app = document.createElement("div");
  root.append(style, app);
  parent.append(root);
  render(<EditorShell internals={internals} />, app);

  const cleanups: (() => void)[] = [connectContent(internals)];
  const canvas = host.renderer.canvas;
  const viewport = canvas === null ? null : installViewportInput(internals, canvas);
  if (viewport !== null) cleanups.push(() => viewport.dispose());
  cleanups.push(
    installKeyboardInput(internals, document, root, () => viewport?.cancelDrag() ?? false),
  );
  cleanups.push(effect(() => {
    void internals.changes.value;
    const uids = session.mode.value === "edit" ? session.selection.uids.value : [];
    const entities = uids
      .map((uid) => entityByUid(host.world, uid))
      .filter((entity) => entity !== undefined);
    host.renderer.setSelectionOutline?.(entities);
  }));
  const view = document.defaultView;
  if (view !== null) {
    let last = view.performance.now();
    let frame = 0;
    const loop = (now: number) => {
      internals.camera.update(Math.min(0.1, (now - last) / 1000));
      last = now;
      frame = view.requestAnimationFrame(loop);
    };
    frame = view.requestAnimationFrame(loop);
    cleanups.push(() => view.cancelAnimationFrame(frame));
  }
  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    host.renderer.setSelectionOutline?.([]);
    render(null, app);
    root.remove();
  };
}
