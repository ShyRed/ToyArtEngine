/**
 * Working-document commands (M08 §5, §9, §13.2): the hierarchy's entry order and the Level
 * settings. They change no Entity; saving writes both.
 *
 * @module
 */

import type { LevelSettings } from "@toyart/world";
import type { EditorCommand } from "./command.ts";
import { commandLabels } from "./command_labels.ts";
import { copy } from "./entity_values.ts";
import { touchWorkingDocument, workingDocument } from "../session/working_document.ts";

/** Moves an entry within the working document's order (hierarchy reorder). */
export function reorderCommand(uid: string, index: number): EditorCommand {
  let previous: number | null = null;
  return {
    label: commandLabels.reorder(),
    do(world) {
      const order = workingDocument(world).order;
      const from = order.indexOf(uid);
      if (from === -1) throw new Error(`"${uid}" is not a root entry of the working document.`);
      previous = from;
      order.splice(from, 1);
      order.splice(Math.max(0, Math.min(index, order.length)), 0, uid);
      touchWorkingDocument(world);
    },
    undo(world) {
      if (previous === null) return;
      const order = workingDocument(world).order;
      const at = order.indexOf(uid);
      if (at !== -1) order.splice(at, 1);
      order.splice(previous, 0, uid);
      touchWorkingDocument(world);
    },
  };
}

/** Changes Level settings keys (`undefined` removes a key); undo restores the replaced values. */
export function setLevelSettingsCommand(patch: Partial<LevelSettings>): EditorCommand {
  const wanted = copy(patch) as Record<string, unknown>;
  let previous: Record<string, { readonly had: boolean; readonly value: unknown }> | null = null;
  return {
    label: commandLabels.levelSettings(),
    do(world) {
      const document = workingDocument(world);
      const current = document.settings as Record<string, unknown>;
      const before: Record<string, { had: boolean; value: unknown }> = {};
      const next: Record<string, unknown> = { ...current };
      for (const [key, value] of Object.entries(wanted)) {
        before[key] = { had: Object.hasOwn(current, key), value: copy(current[key]) };
        if (value === undefined) delete next[key];
        else next[key] = copy(value);
      }
      previous = before;
      document.settings = next as LevelSettings;
      touchWorkingDocument(world);
    },
    undo(world) {
      if (previous === null) return;
      const document = workingDocument(world);
      const next: Record<string, unknown> = { ...(document.settings as Record<string, unknown>) };
      for (const [key, entry] of Object.entries(previous)) {
        if (entry.had) next[key] = copy(entry.value);
        else delete next[key];
      }
      document.settings = next as LevelSettings;
      touchWorkingDocument(world);
    },
  };
}
