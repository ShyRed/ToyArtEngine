/**
 * The History panel's rows (M22 §11): a first row "Opened <Level>" at position 0, then one row
 * per history entry. The row at the stack's position is current; rows after it are the redo
 * branch, shown dimmed.
 *
 * @module
 */

import type { HistoryEntry } from "../commands/command.ts";

/** One row of the History panel. */
export interface HistoryRow {
  readonly label: string;
  /** The position `jumpTo` moves to when the row is chosen. */
  readonly position: number;
  readonly current: boolean;
  /** True for undone entries (the redo branch). */
  readonly redo: boolean;
}

/** The rows for `entries` at `position`; `level` names the opened Level (null: "Level"). */
export function historyRows(
  entries: readonly HistoryEntry[],
  position: number,
  level: string | null,
): HistoryRow[] {
  return [
    { label: `Opened ${level ?? "Level"}`, position: 0, current: position === 0, redo: false },
    ...entries.map((entry) => ({
      label: entry.label,
      position: entry.position,
      current: entry.position === position,
      redo: entry.position > position,
    })),
  ];
}
