/**
 * The command stack (M08 §5): runs Editor Commands, keeps unlimited undo and redo, groups a
 * gesture (one gizmo drag, one slider drag, one focused text field) into one undo step, and
 * counts the steps since the last save.
 *
 * Commands are all-or-nothing: a built-in command validates before it changes the World, and a
 * composite undoes its finished parts when one throws. A throwing `do`/`undo` leaves the history
 * unchanged and is reported as TAE9605.
 *
 * @module
 */

import { batch, computed, signal } from "@preact/signals";
import type { World } from "@toyart/core";
import { editorErrors } from "../editor_errors.ts";
import { type CommandStack, compositeCommand, type EditorCommand, isMergeable } from "./command.ts";

/** Options of {@link createCommandStack}. */
export interface CommandStackOptions {
  /** Runs after every successful do or undo (the session syncs the hierarchy and physics). */
  readonly afterChange?: () => void;
}

/** An open gesture: its label and the commands run so far. */
interface Gesture {
  readonly label: string;
  readonly commands: EditorCommand[];
}

/** The command stack of one Edit State. */
export function createCommandStack(world: World, options: CommandStackOptions = {}): CommandStack {
  const done: EditorCommand[] = [];
  const undone: EditorCommand[] = [];
  /** `done.length` at the last save; null when that state is no longer reachable. */
  let savedAt: number | null = 0;
  let gesture: Gesture | null = null;
  let gestureDepth = 0;
  const version = signal(0);
  const changed = () => {
    version.value++;
    options.afterChange?.();
  };

  const attempt = (command: EditorCommand, step: "do" | "undo" | "redo") => {
    try {
      if (step === "undo") command.undo(world);
      else command.do(world);
    } catch (cause) {
      options.afterChange?.();
      throw editorErrors.commandFailed({ label: command.label, step, cause });
    }
  };

  const push = (command: EditorCommand) => {
    if (savedAt !== null && savedAt > done.length) savedAt = null;
    done.push(command);
    if (undone.length > 0) {
      undone.length = 0;
      if (savedAt !== null && savedAt > done.length - 1) savedAt = null;
    }
  };

  const finishGesture = (keep: boolean) => {
    const open = gesture;
    gesture = null;
    gestureDepth = 0;
    if (open === null || open.commands.length === 0) return;
    if (!keep) {
      for (let i = open.commands.length - 1; i >= 0; i--) attempt(open.commands[i], "undo");
      changed();
      return;
    }
    const step = open.commands.length === 1 && open.commands[0].label === open.label
      ? open.commands[0]
      : compositeCommand(open.label, open.commands);
    push(step);
    version.value++;
  };

  const stack: CommandStack = {
    run(command) {
      attempt(command, "do");
      if (gesture !== null) {
        const last = gesture.commands[gesture.commands.length - 1];
        if (
          last !== undefined && isMergeable(last) && isMergeable(command) &&
          last.mergeKey === command.mergeKey
        ) {
          last.absorb(command);
        } else {
          gesture.commands.push(command);
        }
        changed();
        return;
      }
      push(command);
      changed();
    },
    undo() {
      if (gesture !== null) finishGesture(true);
      const command = done[done.length - 1];
      if (command === undefined) return false;
      attempt(command, "undo");
      done.pop();
      undone.push(command);
      changed();
      return true;
    },
    redo() {
      if (gesture !== null) finishGesture(true);
      const command = undone[undone.length - 1];
      if (command === undefined) return false;
      attempt(command, "redo");
      undone.pop();
      done.push(command);
      changed();
      return true;
    },
    beginGesture(label) {
      if (gesture === null) gesture = { label, commands: [] };
      gestureDepth++;
      const owner = gesture;
      let open = true;
      return {
        end() {
          if (!open || gesture !== owner) return;
          open = false;
          gestureDepth--;
          if (gestureDepth === 0) finishGesture(true);
        },
        cancel() {
          if (!open || gesture !== owner) return;
          open = false;
          finishGesture(false);
        },
      };
    },
    entries: computed(() => {
      void version.value;
      return [...done, ...[...undone].reverse()].map((command, index) => ({
        label: command.label,
        position: index + 1,
      }));
    }),
    position: computed(() => version.value >= 0 ? done.length : 0),
    undoLabel: computed(() => version.value >= 0 ? done.at(-1)?.label ?? null : null),
    redoLabel: computed(() => version.value >= 0 ? undone.at(-1)?.label ?? null : null),
    jumpTo(position) {
      if (gesture !== null) finishGesture(true);
      const total = done.length + undone.length;
      const target = Math.max(0, Math.min(total, Math.round(position)));
      batch(() => {
        while (done.length > target) {
          if (!stack.undo()) break;
        }
        while (done.length < target) {
          if (!stack.redo()) break;
        }
      });
    },
    canUndo: computed(() => version.value >= 0 && done.length > 0),
    canRedo: computed(() => version.value >= 0 && undone.length > 0),
    history: () => done.map((command) => command.label),
    sinceSave: computed(() => {
      void version.value;
      const pending = gesture?.commands.length ? 1 : 0;
      if (savedAt === null) return Math.max(1, done.length) + pending;
      return Math.abs(done.length - savedAt) + pending;
    }),
    markSaved() {
      if (gesture !== null) finishGesture(true);
      savedAt = done.length;
      version.value++;
    },
    stash() {
      if (gesture !== null) finishGesture(true);
      const kept = { done: [...done], undone: [...undone], savedAt };
      stack.clear();
      return () => {
        gesture = null;
        gestureDepth = 0;
        done.splice(0, done.length, ...kept.done);
        undone.splice(0, undone.length, ...kept.undone);
        savedAt = kept.savedAt;
        version.value++;
      };
    },
    clear() {
      gesture = null;
      gestureDepth = 0;
      done.length = 0;
      undone.length = 0;
      savedAt = 0;
      version.value++;
    },
  };
  return stack;
}
