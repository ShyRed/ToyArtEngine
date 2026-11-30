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

/** The session's test hooks (M08 §21.4); the engine exposes them as `__toyart.editor`. */
export interface EditorSessionTestHooks {
  state(): EditorTestState;
  select(uids: readonly string[]): void;
  /** Runs a palette command by id; resolves when it finished. */
  run(commandId: string): Promise<void>;
  /** The Edit State's dump. */
  dump(): unknown;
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
 * automation or editor flag it is `false`, and the `import()` with its chunk is removed.
 */
export async function loadEditorModule<Host>(): Promise<EditorModuleLike<Host> | null> {
  if (
    // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
    import.meta.env?.DEV !== false ||
    // @ts-expect-error: as above.
    import.meta.env?.VITE_TOYART_AUTOMATION === "true" ||
    // @ts-expect-error: as above.
    import.meta.env?.VITE_TOYART_EDITOR === "true"
  ) {
    const editor: unknown = await import("@toyart/editor");
    return editor as EditorModuleLike<Host>;
  }
  return null;
}
