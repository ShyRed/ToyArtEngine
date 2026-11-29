/** @jsxImportSource preact */
/**
 * The dev console (M05 §15.2, DEV-13): a `.toy-panel` with an output log (`role="log"`, the last
 * {@link CONSOLE_MAX_LINES} lines) and a text input (`aria-label` from `engine.console.input`).
 * Enter runs the line through `game.commands`; ArrowUp/ArrowDown walk the in-memory history (the
 * last {@link CONSOLE_HISTORY} lines); Tab completes a command name; Escape closes (Backquote too,
 * through the dev key in `glue/ui_wiring.ts`). The marker attribute `data-toyart-dev-console` is a
 * forbidden string of `check:bundle`, so a production build that kept this module fails.
 *
 * Mounted by `mount_dev_panels.tsx`; the output and the history live in a {@link ConsoleState}
 * that survives closing and reopening.
 *
 * @module
 */

import { useBound, useUi } from "@toyart/ui/preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { BrowserGame } from "../../game.ts";

/** Lines the output log keeps. */
export const CONSOLE_MAX_LINES = 200;
/** Lines the input history keeps. */
export const CONSOLE_HISTORY = 50;

/** Output and history of one Game's console (kept while the panel is closed). */
export interface ConsoleState {
  readonly lines: string[];
  readonly history: string[];
}

/** An empty console state. */
export function createConsoleState(): ConsoleState {
  return { lines: [], history: [] };
}

/** Appends output lines, keeping the last {@link CONSOLE_MAX_LINES}. */
export function appendConsoleLines(state: ConsoleState, text: string): void {
  for (const line of text.split("\n")) state.lines.push(line);
  if (state.lines.length > CONSOLE_MAX_LINES) {
    state.lines.splice(0, state.lines.length - CONSOLE_MAX_LINES);
  }
}

/** Records a run line, keeping the last {@link CONSOLE_HISTORY}; repeats of the last line are kept once. */
export function rememberConsoleLine(state: ConsoleState, line: string): void {
  if (state.history[state.history.length - 1] !== line) state.history.push(line);
  if (state.history.length > CONSOLE_HISTORY) state.history.shift();
}

/**
 * Completes the first word of `line` to the longest prefix every matching command name shares;
 * `line` unchanged when nothing matches or the command word is already complete.
 */
export function completeConsoleLine(line: string, names: readonly string[]): string {
  if (/\s/.test(line.trimStart())) return line;
  const word = line.trimStart();
  const matches = names.filter((name) => name.startsWith(word));
  if (matches.length === 0) return line;
  let prefix = matches[0];
  for (const name of matches) {
    while (!name.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  return matches.length === 1 ? `${prefix} ` : prefix;
}

/** Inline layout of the panel (the dev layer has no stylesheet of its own). */
const PANEL_STYLE = { width: "min(32rem, 90vw)", display: "grid", gap: "8px" };
const LOG_STYLE = {
  maxHeight: "12rem",
  overflowY: "auto",
  font: "13px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  whiteSpace: "pre-wrap",
};

/** Props of {@link ConsolePanel}. */
export interface ConsolePanelProps {
  readonly game: BrowserGame;
  readonly state: ConsoleState;
  readonly onClose: () => void;
}

/** The console panel component. */
export function ConsolePanel({ game, state, onClose }: ConsolePanelProps) {
  const ui = useUi();
  useBound(() => ui.localization.version); // re-render the labels on a locale switch
  const [, setVersion] = useState(0);
  const [draft, setDraft] = useState("");
  const historyIndex = useRef(state.history.length);
  const log = useRef<HTMLDivElement>(null);
  const refresh = () => setVersion((version) => version + 1);

  useLayoutEffect(() => {
    const element = log.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  });

  const run = async (line: string) => {
    if (line.trim() === "") return;
    rememberConsoleLine(state, line);
    historyIndex.current = state.history.length;
    appendConsoleLines(state, `> ${line}`);
    setDraft("");
    refresh();
    const result = await game.commands.run(line);
    if (result.output !== "") appendConsoleLines(state, result.output);
    else if (!result.ok && result.error !== undefined) {
      appendConsoleLines(state, `${result.error.code}: ${result.error.message}`);
    }
    refresh();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const input = event.currentTarget as HTMLInputElement;
    switch (event.key) {
      case "Enter":
        event.preventDefault();
        void run(input.value);
        return;
      case "Escape":
        event.preventDefault();
        onClose();
        return;
      case "Tab": {
        event.preventDefault();
        const names = game.commands.list().map((command) => command.name);
        setDraft(completeConsoleLine(input.value, names));
        return;
      }
      case "ArrowUp":
      case "ArrowDown": {
        event.preventDefault();
        const step = event.key === "ArrowUp" ? -1 : 1;
        const next = Math.min(Math.max(historyIndex.current + step, 0), state.history.length);
        historyIndex.current = next;
        setDraft(state.history[next] ?? "");
        return;
      }
    }
  };

  return (
    <section class="toy-panel toy-dev-console" data-toyart-dev-console="" style={PANEL_STYLE}>
      <div class="toy-dev-console__log" role="log" ref={log} style={LOG_STYLE}>
        {state.lines.map((line, index) => <div key={index}>{line}</div>)}
      </div>
      <input
        class="toy-dev-console__input"
        type="text"
        autocomplete="off"
        spellcheck={false}
        aria-label={ui.localization.t("engine.console.input")}
        value={draft}
        onInput={(event) => setDraft((event.currentTarget as HTMLInputElement).value)}
        onKeyDown={onKeyDown}
      />
    </section>
  );
}
