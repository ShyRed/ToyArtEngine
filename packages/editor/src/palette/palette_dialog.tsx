/** @jsxImportSource preact */
/**
 * The command palette (EDT-18, M08 §16.3): a modal list of every palette command with fuzzy
 * search, shortcut labels and recent commands first. Enter runs, Esc closes, arrows move.
 *
 * @module
 */

import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { SessionInternals } from "../session/editor_state.ts";
import { shortcutLabel } from "@toyart/input";
import { withHistoryTitles } from "./builtin_commands.ts";
import { rankCommands, rememberCommand } from "./palette_ranking.ts";

/** The palette (rendered while `ui.paletteOpen`). */
export function PaletteDialog({ internals }: { readonly internals: SessionInternals }): VNode {
  const { ui } = internals;
  const query = useSignal("");
  const active = useSignal(0);
  const input = useRef<HTMLInputElement>(null);
  // On commit, not after paint: keys typed right after the shortcut must reach the search field.
  useLayoutEffect(() => input.current?.focus(), []);
  const commands = withHistoryTitles(internals.commands(), internals.session.commands);
  const ranked = rankCommands(commands, query.value, ui.recentCommands.value);
  const close = () => {
    ui.paletteOpen.value = false;
  };
  const run = (id: string) => {
    close();
    ui.recentCommands.value = rememberCommand(ui.recentCommands.value, id);
    void internals.runCommand(id);
  };
  const highlighted = (title: string, positions: readonly number[]) =>
    [...title].map((char, index) =>
      positions.includes(index) ? <span key={index} class="tae-mark">{char}</span> : char
    );
  return (
    <div
      class="tae-modal"
      onClick={(event) => event.target === event.currentTarget && close()}
    >
      <div
        class="tae-dialog"
        role="dialog"
        aria-label="Command palette"
        data-editor-dialog="palette"
      >
        <input
          ref={input}
          type="search"
          aria-label="Search commands"
          aria-controls="tae-palette-list"
          value={query.value}
          onInput={(event) => {
            query.value = (event.currentTarget as HTMLInputElement).value;
            active.value = 0;
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              close();
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              active.value = Math.min(ranked.length - 1, active.value + 1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              active.value = Math.max(0, active.value - 1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const chosen = ranked[active.value];
              if (chosen !== undefined) run(chosen.command.id);
            }
            event.stopPropagation();
          }}
        />
        <ul id="tae-palette-list" class="tae-palette-list" role="listbox">
          {ranked.map(({ command, match }, index) => (
            <li
              key={command.id}
              class="tae-palette-item"
              role="option"
              aria-selected={index === active.value}
              data-editor-action={command.id}
              onClick={() => run(command.id)}
            >
              <span>{highlighted(command.title, match.positions)}</span>
              {command.shortcut === undefined
                ? null
                : <span class="tae-shortcut">{shortcutLabel(command.shortcut)}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
