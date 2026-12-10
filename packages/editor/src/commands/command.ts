/**
 * Editor Commands (EDT-12, M08 §5): every change the editor makes is a command with `do` and
 * `undo` on Entities addressed by Stable ID. A command captures the state it replaces when `do`
 * runs (not when it is created), so redo after unrelated undos stays exact (E5).
 *
 * @module
 */

import type { ReadonlySignal } from "@preact/signals";
import type { World } from "@toyart/core";

/** One undoable change made by the editor. */
export interface EditorCommand {
  /** Shown in the history and the Edit menu ("Move 2 Entities"). */
  readonly label: string;
  do(world: World): void;
  undo(world: World): void;
}

/** One row of the labelled history (M22 §11). */
export interface HistoryEntry {
  readonly label: string;
  /** 1-based position after this entry ran. */
  readonly position: number;
}

/** The undo history of one Edit State. */
export interface CommandStack {
  /** Runs `command` and pushes it (clears redo). Inside a gesture it joins the gesture's step. */
  run(command: EditorCommand): void;
  undo(): boolean;
  redo(): boolean;
  /** Starts a gesture: every run() until end() is one undo step labelled `label`. */
  beginGesture(label: string): { end(): void; cancel(): void };
  readonly canUndo: ReadonlySignal<boolean>;
  readonly canRedo: ReadonlySignal<boolean>;
  /** Labels, oldest first. */
  history(): readonly string[];
  /** Number of commands since the last save (the session's `dirty`). */
  readonly sinceSave: ReadonlySignal<number>;
  markSaved(): void;
  clear(): void;
  /**
   * Sets the history aside (an open gesture ends first): the stack is empty and saved until the
   * returned function is called, which drops what ran meanwhile and brings back the undo and redo
   * history and the saved point. A Prefab edited in isolation uses it (M08 §11).
   */
  stash(): () => void;
  /** Since M22 (§11): every entry, oldest first; entries after `position` are the redo branch. */
  readonly entries: ReadonlySignal<readonly HistoryEntry[]>;
  /** Since M22: number of applied entries (0: nothing applied). */
  readonly position: ReadonlySignal<number>;
  /** Since M22: the label the next undo reverts, or null. */
  readonly undoLabel: ReadonlySignal<string | null>;
  /** Since M22: the label the next redo applies, or null. */
  readonly redoLabel: ReadonlySignal<string | null>;
  /** Since M22: undoes or redoes until `position` (clamped); one call is one history move. */
  jumpTo(position: number): void;
}

/**
 * Internal: a command that can absorb a later command of the same kind (consecutive writes of one
 * field inside a gesture become one entry that keeps the first capture).
 */
export interface MergeableCommand extends EditorCommand {
  /** Same key = writes of the same field of the same Entity. */
  readonly mergeKey: string;
  /** Takes over `next`'s target value; `next` already ran. */
  absorb(next: MergeableCommand): void;
}

/** True for a {@link MergeableCommand}. */
export function isMergeable(command: EditorCommand): command is MergeableCommand {
  return typeof (command as Partial<MergeableCommand>).mergeKey === "string" &&
    typeof (command as Partial<MergeableCommand>).absorb === "function";
}

/**
 * Several commands as one; undo runs them in reverse. When a part throws, the parts that already
 * ran are undone before the error propagates, so the composite is all-or-nothing.
 */
export function compositeCommand(label: string, commands: readonly EditorCommand[]): EditorCommand {
  const parts = [...commands];
  return {
    label,
    do(world) {
      runAll(world, parts, "do");
    },
    undo(world) {
      runAll(world, [...parts].reverse(), "undo");
    },
  };
}

/** Runs `step` of each command in order; on a throw, the opposite step of the finished ones. */
function runAll(world: World, commands: readonly EditorCommand[], step: "do" | "undo"): void {
  let done = 0;
  try {
    for (; done < commands.length; done++) commands[done][step](world);
  } catch (error) {
    const back = step === "do" ? "undo" : "do";
    for (let i = done - 1; i >= 0; i--) {
      try {
        commands[i][back](world);
      } catch {
        // Best effort: the original error is the one to report.
      }
    }
    throw error;
  }
}
