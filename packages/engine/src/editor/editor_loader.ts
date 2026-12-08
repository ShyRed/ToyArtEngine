/**
 * Loading `@toyart/editor` (M08 §3.2, PERF-09) and the structural types of what the engine uses
 * from it. The engine never imports the editor statically (E1, the layering test): the one
 * dynamic `import()` sits behind a literal condition Vite folds away, so a production build
 * without `toyartVite({ editor: true })` emits no editor chunk (`check:bundle`).
 *
 * Internal module.
 *
 * @module
 */

import type { EngineEditorHost } from "./editor_host.ts";

/** The part of a `@preact/signals` ReadonlySignal the engine reads. */
export interface SignalLike<T> {
  readonly value: T;
  /** Calls `listener` with the current value now and after every change; returns the unsubscribe. */
  subscribe(listener: (value: T) => void): () => void;
}

/** The test state `__toyart.editor.state()` returns (M08 §21.4). */
export interface EditorTestState {
  readonly mode: "play" | "edit";
  readonly testRun: boolean;
  /** Level document id of the Edit State. */
  readonly level: string | null;
  readonly selection: readonly string[];
  readonly tool: "select" | "move" | "rotate" | "scale";
  readonly dirty: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly history: readonly string[];
  readonly problems: { readonly errors: number; readonly warnings: number };
}

/** A Kit Grid cell key (M11 §9.4). */
export interface KitBrushCellKey {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** What `__toyart.editor.kitBrush()` returns (M11 §13.1). */
export interface KitBrushTestState {
  /** The Kit Set painted with, or null before one is chosen. */
  readonly kit: string | null;
  readonly mode: "paint" | "erase" | "grass";
  /** Height layer of `xz` grids. */
  readonly layer: number;
  readonly plane: "xz" | "xy";
  /** The cells the last stroke painted or erased, sorted by (y, z, x). */
  readonly lastCells: readonly KitBrushCellKey[];
  /** The cell under the pointer, or null. */
  readonly hover: KitBrushCellKey | null;
}

/** The session's test hooks (M08 §21.4); the engine exposes them as `__toyart.editor`. */
export interface EditorSessionTestHooks {
  state(): EditorTestState;
  select(uids: readonly string[]): void;
  /** Runs a palette command by id; resolves when it finished. */
  run(commandId: string): Promise<void>;
  /** The Edit State's dump. */
  dump(): unknown;
  /** The Kit brush's state (M11 §13.1). */
  kitBrush(): KitBrushTestState;
}

/**
 * The part of the editor's `EditorSession` (M08 §4.1) the engine uses. `testHooks` is the
 * session's §21.4 hook object (dev and automation builds).
 */
export interface EditorSessionLike {
  readonly mode: SignalLike<"edit" | "testRun">;
  enter(): Promise<void>;
  leave(): void;
  dispose(): void;
  readonly testHooks?: EditorSessionTestHooks;
}

/** The part of the `@toyart/editor` module the engine calls: `startEditor(host)` (M08 §3.4). */
export interface EditorModuleLike<Host> {
  startEditor(host: Host): EditorSessionLike;
}

/**
 * Loads the editor module, or null in a build without the editor. The condition is the literal
 * form Vite replaces (same pattern as `loadDevPanels`): in a production build without the
 * automation or editor flag it is `false`, and the `import()` with its chunk is removed. The
 * returned `startEditor` passes the engine's host to the editor's, so `EngineEditorHost` is
 * type-checked against the editor's `EditorHost` here.
 */
export async function loadEditorModule(): Promise<EditorModuleLike<EngineEditorHost> | null> {
  if (
    // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
    import.meta.env?.DEV !== false ||
    // @ts-expect-error: as above.
    import.meta.env?.VITE_TOYART_AUTOMATION === "true" ||
    // @ts-expect-error: as above.
    import.meta.env?.VITE_TOYART_EDITOR === "true"
  ) {
    const editor = await import("@toyart/editor");
    return {
      startEditor(host: EngineEditorHost): EditorSessionLike {
        return editor.startEditor(host);
      },
    };
  }
  return null;
}
