/** @jsxImportSource preact */
/**
 * The History panel (EDT-32, M22 §11): every labelled history entry after an "Opened <Level>"
 * row. The current position is marked (`aria-current`); undone rows are dimmed; clicking a row
 * or pressing Enter on it calls `jumpTo`, so one choice is one history move.
 *
 * @module
 */

import type { VNode } from "preact";
import type { EditorContext, EditorPanel } from "../extensions/define_extension.ts";
import { historyRows } from "./history_rows.ts";

/** The panel body. */
function HistoryView({ context }: { readonly context: EditorContext }): VNode {
  const { commands, base } = context.session;
  const rows = historyRows(commands.entries.value, commands.position.value, base.value?.id ?? null);
  return (
    <ol class="tae-history" aria-label="Undo history">
      {rows.map((row) => (
        <li
          key={row.position}
          class="tae-history-row"
          tabIndex={0}
          role="button"
          aria-current={row.current ? "step" : undefined}
          data-redo={row.redo ? "true" : undefined}
          data-history-position={row.position}
          onClick={() => commands.jumpTo(row.position)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            commands.jumpTo(row.position);
          }}
        >
          {row.label}
        </li>
      ))}
    </ol>
  );
}

/** The `history` panel (right dock, icon `history`). */
export const HISTORY_PANEL: EditorPanel = {
  name: "history",
  title: "History",
  dock: "right",
  icon: "history",
  render: (context) => <HistoryView context={context} />,
};
