/**
 * Automation additions of M08 (contract §3.3, §21.4; `ToyArtAutomation` stays `version: 1`): the
 * editor's state in `state().editor` and `__toyart.editor`, the editor's test hooks for e2e tests
 * and AI agents. Everything that crosses it is JSON.
 *
 * @module
 */

import type { AutomationHost } from "./automation.ts";
import type { EditorControlInternal, EditorMode } from "./editor/editor_control.ts";
import type { EditorTestState, KitBrushTestState } from "./editor/editor_loader.ts";
import { engineErrors } from "./engine_errors.ts";

/** `automation.state().editor`. */
export interface EditorAutomationState {
  readonly available: boolean;
  readonly mode: EditorMode;
  readonly loaded: boolean;
}

/**
 * `__toyart.editor` (M08 §21.4): open, close and toggle always; the session's hooks once the
 * editor loaded (before that, `state()` reports Play Mode, `run()` opens the editor first).
 */
export interface EditorAutomation {
  /** game.editor.open(). */
  open(): Promise<void>;
  /** game.editor.close(). */
  close(): void;
  /** game.editor.toggle() (what F1 does). */
  toggle(): Promise<void>;
  /** The editor's state: mode, Test Run, Level, Selection, tool, dirty, undo, history, problems. */
  state(): EditorTestState;
  /** Replaces the Selection with these Stable IDs (the editor must be open). */
  select(uids: readonly string[]): void;
  /** Runs a palette command by id (`editor.save`, `editor.undo`, ...); resolves when it finished. */
  run(commandId: string): Promise<void>;
  /** The Edit State's World dump (`worldDump` document). */
  dump(): unknown;
  /** The Kit brush: Kit Set, mode, layer, plane, the last stroke's cells, the hovered cell (M11 §13.1). */
  kitBrush(): KitBrushTestState;
}

/** The M08 automation member (merged into ToyArtAutomation). */
export interface EditorAutomationMember {
  readonly editor: EditorAutomation;
}

/** The editor part of `state()` for a Game without an editor control (headless). */
const NO_EDITOR: EditorAutomationState = { available: false, mode: "play", loaded: false };

/** `state().editor` of the Game behind `host`. */
export function editorAutomationState(host: AutomationHost): EditorAutomationState {
  const control = host.editor?.() ?? null;
  if (control === null) return NO_EDITOR;
  return { available: control.available, mode: control.mode, loaded: control.loaded };
}

/** Builds `__toyart.editor` for the Game behind `host`. */
export function createEditorAutomation(host: AutomationHost): EditorAutomationMember {
  const controlFor = (method: string): EditorControlInternal => {
    host.assertUsable(`__toyart.editor.${method}()`);
    const control = host.editor?.() ?? null;
    if (control === null) {
      throw engineErrors.editorDisabled({ method: `__toyart.editor.${method}()` });
    }
    return control;
  };
  const hooksFor = (method: string) => {
    const hooks = controlFor(method).session?.testHooks;
    if (hooks === undefined) {
      throw engineErrors.editorDisabled({
        method: `__toyart.editor.${method}() before the editor is open`,
      });
    }
    return hooks;
  };
  return {
    editor: {
      open: async () => await controlFor("open").open(),
      close: () => controlFor("close").close(),
      toggle: async () => await controlFor("toggle").toggle(),
      state() {
        host.assertUsable("__toyart.editor.state()");
        const control = host.editor?.() ?? null;
        const state = control?.testState() ?? null;
        if (state === null) return { ...emptyState() };
        return JSON.parse(JSON.stringify(state)) as EditorTestState;
      },
      select: (uids) => hooksFor("select").select([...uids]),
      async run(commandId) {
        const control = controlFor("run");
        if (control.session?.testHooks === undefined) await control.open();
        await hooksFor("run").run(commandId);
      },
      dump: () => JSON.parse(JSON.stringify(hooksFor("dump").dump())),
      kitBrush: () => JSON.parse(JSON.stringify(hooksFor("kitBrush").kitBrush())),
    },
  };
}

/** The state of a Game without an editor. */
function emptyState(): EditorTestState {
  return {
    mode: "play",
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
