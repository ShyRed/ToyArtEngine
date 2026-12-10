/**
 * Palette ranking (M08 §16.3): subsequence matching, earlier and tighter matches first, recent
 * commands first on ties and for the empty query; the built-in command ids follow
 * `editor.<camelCase>` and include every editor Action's command.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { EDITOR_ACTIONS } from "../shortcuts/editor_actions.ts";
import { builtInCommands, withHistoryTitles } from "./builtin_commands.ts";
import { workspaceCommands } from "./workspace_commands.ts";
import { BUILT_IN_WORKSPACE_LAYOUTS } from "../workspace/built_in_layouts.ts";
import { fuzzyMatch, rankCommands, RECENT_COMMANDS, rememberCommand } from "./palette_ranking.ts";

Deno.test("the palette's Undo and Redo entries name the step they act on", () => {
  const titles = (undo: string | null, redo: string | null) =>
    withHistoryTitles(builtInCommands(), {
      undoLabel: { value: undo },
      redoLabel: { value: redo },
    }).filter((command) => command.id === "editor.undo" || command.id === "editor.redo")
      .map((command) => command.title);
  assertEquals(titles("Move 3 Entities", "Add light"), ["Undo Move 3 Entities", "Redo Add light"]);
  assertEquals(titles(null, null), ["Undo", "Redo"]);
  assert(fuzzyMatch("undo", titles("Move 3 Entities", null)[0]) !== null);
});

Deno.test("fuzzyMatch finds subsequences and scores start plus gaps", () => {
  assertEquals(fuzzyMatch("sv", "Save"), { positions: [0, 2], score: 1 });
  assertEquals(fuzzyMatch("xyz", "Save"), null);
  assertEquals(fuzzyMatch("", "Anything")?.score, 0);
  // Equal scores keep the earliest start (start 0 + gap 7 = start 7 + no gap).
  assertEquals(fuzzyMatch("top", "To the top")?.positions, [0, 1, 9]);
  assertEquals(fuzzyMatch("ab", "a_b ab")?.score, 1);
});

Deno.test("rankCommands orders by score, then recency, then title", () => {
  const commands = [
    { id: "a", title: "Toggle snapping" },
    { id: "b", title: "Top view" },
    { id: "c", title: "Stop Test Run" },
  ];
  assertEquals(rankCommands(commands, "top").map((r) => r.command.id), ["b", "c", "a"]);
  assertEquals(rankCommands(commands, "", ["c"]).map((r) => r.command.id), ["c", "a", "b"]);
  assertEquals(rankCommands(commands, "zzz"), []);
});

Deno.test("rememberCommand keeps the most recent first, bounded", () => {
  let recent: string[] = [];
  for (let i = 0; i < 12; i++) recent = rememberCommand(recent, `c${i % 10}`);
  assertEquals(recent.length, RECENT_COMMANDS);
  assertEquals(recent[0], "c1");
  assertEquals(new Set(recent).size, recent.length);
});

Deno.test("built-in commands: editor.<camelCase> ids, unique, cover every editor Action", () => {
  const commands = builtInCommands([{
    name: "hierarchy",
    title: "Hierarchy",
    dock: "left",
    render: () => null as never,
  }]);
  const ids = commands.map((command) => command.id);
  assertEquals(new Set(ids).size, ids.length);
  for (const id of ids) assert(/^editor\.[a-z][a-zA-Z0-9]*$/.test(id), id);
  // M22 §7.2: the layout switches keep the contract's `editorWorkspace.<name>` ids.
  const workspaceIds = workspaceCommands(BUILT_IN_WORKSPACE_LAYOUTS).map((command) => command.id);
  for (const action of EDITOR_ACTIONS) {
    if (action.command === "editor.save") continue; // B2's CONTENT_COMMANDS
    if (action.command.startsWith("editorWorkspace.")) {
      assert(workspaceIds.includes(action.command), action.command);
      continue;
    }
    assert(ids.includes(action.command), action.command);
  }
  for (
    const id of [
      "editor.viewTop",
      "editor.frameLevel",
      "editor.selectByName",
      "editor.showHierarchy",
    ]
  ) {
    assert(ids.includes(id), id);
  }
  assertEquals(commands.find((command) => command.id === "editor.undo")?.shortcut, "Control+KeyZ");
  assertEquals(commands.find((command) => command.id === "editor.viewTop")?.shortcut, "Numpad7");
});
