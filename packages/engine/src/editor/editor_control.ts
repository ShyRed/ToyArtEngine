/**
 * `game.editor` (M08 §3.3, EDT-01): opens and closes the in-game editor, loading its chunk on the
 * first open, and follows the session's mode. Everything it needs is injected (the gate, the
 * roles, the loader, the host factory), so `editor_control_test.ts` drives it with a fake editor
 * module and no browser.
 *
 * @module
 */

import { isToyArtError, type Logger, ToyArtError } from "@toyart/core";
import type { EditorModuleLike, EditorSessionLike, EditorTestState } from "./editor_loader.ts";
import { assertEditorMayOpen, type EditorGate } from "./editor_policy.ts";

/** "edit" while Edit Mode is active; "play" otherwise (a Test Run counts as "play"). */
export type EditorMode = "play" | "edit";

/** The in-game editor of a browser Game (`game.editor`). */
export interface EditorControl {
  /** Policy allows it and the build contains the editor (does not check roles). */
  readonly available: boolean;
  /** "edit" while Edit Mode is active (a Test Run counts as "play"). */
  readonly mode: EditorMode;
  /** True once the editor module is loaded. */
  readonly loaded: boolean;
  /**
   * Enters Edit Mode, loading the editor chunk on first use. Fails with TAE9002 when not
   * available, TAE9601 when the policy is "ship" in a production build and the Account lacks the
   * `editor`/`admin` role. Resolves when the Edit State is loaded and the shell is mounted.
   */
  open(): Promise<void>;
  /** Leaves Edit Mode by starting a Test Run (§4.2). No-op in Play Mode. */
  close(): void;
  /** F1: open() in Play Mode before the first open; close()/re-enter otherwise (§4.1). */
  toggle(): Promise<void>;
  /** Called after every mode change. */
  onChange(listener: (mode: EditorMode) => void): () => void;
}

/** What {@link createEditorControl} needs. */
export interface EditorControlDeps<Host> {
  /** What the policy allows in this build (`editorGate`). */
  readonly gate: EditorGate;
  /** The signed-in Account's roles, or null when nobody is signed in (or there is no server). */
  roles(): readonly string[] | null;
  /** Loads the editor module (`loadEditorModule`); null in a build without the editor. */
  load(): Promise<EditorModuleLike<Host> | null>;
  /** Builds the Editor Host for the first open (extensions loaded). */
  createHost(): Promise<Host>;
  readonly log: Logger;
}

/** The control plus what the engine needs internally (automation hooks, teardown). */
export interface EditorControlInternal extends EditorControl {
  /** The session once the editor started, else null. */
  readonly session: EditorSessionLike | null;
  /** `__toyart.editor.state()`: the session's test state, or a Play Mode default before load. */
  testState(): EditorTestState;
  /** Disposes the session (game.stop()); later opens fail with TAE9002. */
  dispose(): void;
}

/** The test state before the editor loaded (or without test hooks). */
function defaultTestState(mode: EditorMode): EditorTestState {
  return {
    mode,
    testRun: false,
    level: null,
    selection: [],
    tool: "select",
    dirty: false,
    canUndo: false,
    canRedo: false,
    history: [],
    problems: { errors: 0, warnings: 0 },
  };
}

const METHOD = "game.editor.open()";

/** Creates `game.editor` for one browser Game. */
export function createEditorControl<Host>(deps: EditorControlDeps<Host>): EditorControlInternal {
  const listeners = new Set<(mode: EditorMode) => void>();
  let session: EditorSessionLike | null = null;
  let loaded = false;
  let mode: EditorMode = "play";
  let starting: Promise<EditorSessionLike> | null = null;
  let entering: Promise<void> | null = null;
  let unsubscribe: (() => void) | null = null;
  let disposed = false;

  const setMode = (next: EditorMode) => {
    if (next === mode) return;
    mode = next;
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch (error) {
        deps.log.error(`An editor mode listener failed: ${messageOf(error)}`);
      }
    }
  };

  /** Loads the module once, builds the host and starts the session (shared by concurrent opens). */
  const startSession = (): Promise<EditorSessionLike> => {
    starting ??= (async () => {
      const module = await deps.load();
      if (module === null) {
        // The literal gate folded the import away although the policy allowed it (a mismatch of
        // the build flags): treat it like a build without the editor.
        assertEditorMayOpen({ available: false, blocked: "notInBuild" }, null, METHOD);
      }
      loaded = true;
      const host = await deps.createHost();
      if (disposed) throw new Error("the Game stopped while the editor was loading");
      const started = module!.startEditor(host);
      session = started;
      unsubscribe = started.mode.subscribe((value) => setMode(value === "edit" ? "edit" : "play"));
      return started;
    })();
    starting.catch(() => {
      starting = null; // a failed load may be retried by the next open()
    });
    return starting;
  };

  /** Enters Edit Mode once for every open() made while entering. */
  const enter = (): Promise<void> => {
    entering ??= (async () => {
      try {
        const current = session ?? await startSession();
        await current.enter();
      } finally {
        entering = null;
      }
    })();
    return entering;
  };

  const open = async (): Promise<void> => {
    try {
      if (disposed) assertEditorMayOpen({ available: false, blocked: "disabled" }, null, METHOD);
      assertEditorMayOpen(deps.gate, deps.roles(), METHOD);
      if (mode === "edit") return;
      await enter();
    } catch (error) {
      // Logged once here; the Game stays in Play Mode (§3.3).
      deps.log.error(
        isToyArtError(error) ? error : `The editor failed to open: ${messageOf(error)}`,
      );
      throw error;
    }
  };

  return {
    get available() {
      return deps.gate.available && !disposed;
    },
    get mode() {
      return mode;
    },
    get loaded() {
      return loaded;
    },
    get session() {
      return session;
    },
    open,
    close() {
      if (mode !== "edit" || session === null) return;
      session.leave();
    },
    toggle() {
      if (mode === "edit" && session !== null) {
        session.leave();
        return Promise.resolve();
      }
      return open();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    testState() {
      return session?.testHooks?.state() ?? defaultTestState(mode);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe?.();
      unsubscribe = null;
      try {
        session?.dispose();
      } finally {
        session = null;
        setMode("play");
        listeners.clear();
      }
    },
  };
}

/** The message of an unknown thrown value. */
function messageOf(error: unknown): string {
  if (error instanceof ToyArtError) return error.message;
  return error instanceof Error ? error.message : String(error);
}
