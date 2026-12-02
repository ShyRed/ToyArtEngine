/**
 * The session's test hooks (M08 §21.4): what `__toyart.editor` exposes after the editor loaded,
 * in dev and automation builds. The engine wires them; `open`/`close`/`toggle` default to the
 * session's enter/leave and the engine may replace them with `game.editor`'s.
 *
 * @module
 */

import { dumpWorld, type WorldDumpDocument } from "@toyart/world";
import type { EditorSession } from "./editor_session.ts";
import { sessionInternals } from "./editor_state.ts";
import {
  kitBrushState,
  type KitBrushTestState,
  kitBrushTestState,
} from "../kit_brush/kit_brush_state.ts";
import { kitBrushPlane } from "../kit_brush/kit_brush_tool.ts";

/** `__toyart.editor` after the editor loaded. */
export interface EditorTestHooks {
  open(): Promise<void>;
  close(): void;
  toggle(): Promise<void>;
  state(): {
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
  };
  select(uids: readonly string[]): void;
  /** Runs a palette command by id; resolves when it finished. */
  run(commandId: string): Promise<void>;
  /** The Edit State's dump (for equalWorldDumps checks in e2e). */
  dump(): WorldDumpDocument;
  /** The Kit brush: Kit Set, mode, layer, plane, the last stroke's cells and the hovered cell (M11 §13.1). */
  kitBrush(): KitBrushTestState;
}

/** The test hooks of `session`. */
export function createTestHooks(session: EditorSession): EditorTestHooks {
  const internals = sessionInternals(session);
  return {
    open: () => session.enter(),
    close: () => session.leave(),
    toggle() {
      if (session.mode.value !== "edit") return session.enter();
      session.leave();
      return Promise.resolve();
    },
    state: () => ({
      mode: session.mode.value === "edit" ? "edit" : "play",
      testRun: session.testRun.active.value,
      level: session.base.value?.id ?? null,
      selection: [...session.selection.uids.value],
      tool: internals.ui.tool.value,
      dirty: session.dirty.value,
      canUndo: session.commands.canUndo.value,
      canRedo: session.commands.canRedo.value,
      history: [...session.commands.history()],
      problems: { ...internals.ui.problemCounts.value },
    }),
    select: (uids) => session.selection.set(uids),
    run: (commandId) => internals.runCommand(commandId),
    dump: () => dumpWorld(internals.host.world),
    kitBrush: () => kitBrushTestState(kitBrushState(session), kitBrushPlane(internals.context)),
  };
}
