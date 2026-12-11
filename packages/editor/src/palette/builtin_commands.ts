/**
 * The built-in palette commands of stream B1 (M08 §16.3, §21.4): every toolbar action, the
 * editor Actions, the views, "Show <panel>", "Select by name…" and "Select with Component…".
 * Ids are `editor.<camelCase>`; toolbar buttons carry them as `data-editor-action`. Save, Level
 * management and Prefab commands come from B2's `CONTENT_COMMANDS`.
 *
 * @module
 */

import type { EditorContext, EditorPanel, PaletteCommand } from "../extensions/define_extension.ts";
import {
  despawnEntitiesCommand,
  renameCommand,
  spawnEntitiesCommand,
} from "../commands/entity_commands.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { commandLabels } from "../commands/command_labels.ts";
import { planDuplicate } from "../hierarchy/duplicate.ts";
import { matchesSearch } from "../hierarchy/hierarchy_model.ts";
import { EDITOR_ACTIONS, VIEW_SHORTCUTS } from "../shortcuts/editor_actions.ts";
import { sessionInternals, showPanel } from "../session/editor_state.ts";
import { levelBounds, playFromHerePoint, selectionBounds } from "../session/play_controls.ts";
import { workingDocument } from "../session/working_document.ts";
import type { GizmoTool } from "../gizmos/gizmo_drag.ts";

type Run = (context: EditorContext) => void | Promise<void>;

/** The default binding of an editor Action's command, for labels. */
function defaultShortcut(id: string): string | undefined {
  const action = EDITOR_ACTIONS.find((entry) => entry.command === id);
  if (action !== undefined) return action.defaults[0];
  return (VIEW_SHORTCUTS as Readonly<Record<string, string>>)[id];
}

function command(id: string, title: string, run: Run): PaletteCommand {
  const shortcut = defaultShortcut(id);
  return shortcut === undefined ? { id, title, run } : { id, title, shortcut, run };
}

const internalsOf = (context: EditorContext) => sessionInternals(context.session);

function setTool(tool: GizmoTool): Run {
  return (context) => {
    internalsOf(context).ui.tool.value = tool;
  };
}

/** "Show <title>" for each panel (`editor.show<Name>`). */
function showPanelCommands(panels: readonly EditorPanel[]): PaletteCommand[] {
  return panels.map((panel) =>
    command(
      `editor.show${panel.name[0].toUpperCase()}${panel.name.slice(1)}`,
      `Show ${panel.title}`,
      (context) => showPanel(internalsOf(context), panel.name, true),
    )
  );
}

/** The undo and redo labels the palette names its Edit entries after (M22 §11). */
export interface HistoryLabels {
  readonly undoLabel: { readonly value: string | null };
  readonly redoLabel: { readonly value: string | null };
}

/**
 * `commands` with the Undo and Redo entries titled after the step they act on ("Undo Move 3
 * Entities"), as the toolbar's tooltips are (M22 §11); without a step they keep "Undo"/"Redo".
 */
export function withHistoryTitles(
  commands: readonly PaletteCommand[],
  history: HistoryLabels,
): PaletteCommand[] {
  const titled = (verb: string, label: string | null) => label === null ? verb : `${verb} ${label}`;
  return commands.map((entry) =>
    entry.id === "editor.undo"
      ? { ...entry, title: titled("Undo", history.undoLabel.value) }
      : entry.id === "editor.redo"
      ? { ...entry, title: titled("Redo", history.redoLabel.value) }
      : entry
  );
}

/** Every built-in command of B1; `panels` get "Show …" entries. */
export function builtInCommands(panels: readonly EditorPanel[] = []): PaletteCommand[] {
  return [
    command("editor.undo", "Undo", ({ session }) => void session.commands.undo()),
    command("editor.redo", "Redo", ({ session }) => void session.commands.redo()),
    command("editor.delete", "Delete selection", ({ session }) => {
      const uids = session.selection.uids.value;
      if (uids.length > 0) session.commands.run(despawnEntitiesCommand(uids));
    }),
    command("editor.duplicate", "Duplicate selection", (context) => {
      const { session, host } = context;
      const uids = session.selection.uids.value;
      if (uids.length === 0) return;
      const working = workingDocument(host.world);
      const reserved = new Set([
        ...working.order,
        ...(session.base.value?.retiredIds ?? []),
      ]);
      const plan = planDuplicate(host.world, uids, internalsOf(context).perspective(), reserved);
      session.commands.run(
        spawnEntitiesCommand(
          plan.entries,
          commandLabels.duplicate(uids.length),
        ),
      );
      session.selection.set(plan.roots);
    }),
    command("editor.focus", "Frame selection", (context) => {
      const bounds = selectionBounds(context.host.world, context.session.selection.uids.value);
      if (bounds !== null) internalsOf(context).camera.frame(bounds.min, bounds.max);
    }),
    command("editor.frameLevel", "Frame Level", (context) => {
      const settings = workingDocument(context.host.world).settings as {
        bounds?: {
          min: { x: number; y: number; z: number };
          max: { x: number; y: number; z: number };
        };
      };
      const bounds = levelBounds(context.host.world, settings.bounds);
      if (bounds !== null) internalsOf(context).camera.frame(bounds.min, bounds.max);
    }),
    command("editor.openLevel", "Open Level…", (context) => {
      // Levels are listed, opened and created in the Levels panel (B2, §13).
      showPanel(internalsOf(context), "levels");
    }),
    command("editor.palette", "Command palette", (context) => {
      internalsOf(context).ui.paletteOpen.value = true;
    }),
    command("editor.selectAll", "Select all", ({ host, session }) => {
      session.selection.set(
        host.world.entities.map((entity) => entity.uid?.value).filter((uid) => uid !== undefined),
      );
    }),
    command("editor.deselect", "Deselect", ({ session }) => session.selection.clear()),
    command("editor.play", "Play", ({ session }) => session.testRun.start()),
    command("editor.playHere", "Play from here", (context) => {
      const internals = internalsOf(context);
      const canvas = context.host.renderer.canvas;
      const point = playFromHerePoint(
        context.host.renderer,
        { width: canvas?.clientWidth ?? 0, height: canvas?.clientHeight ?? 0 },
        internals.camera.view.value,
      );
      context.session.testRun.start({ fromHere: point });
    }),
    command("editor.stop", "Stop Test Run", ({ session }) => session.testRun.stop()),
    command("editor.pause", "Pause Test Run", ({ session }) => {
      if (session.testRun.paused.value) session.testRun.resume();
      else session.testRun.pause();
    }),
    command("editor.step", "Step one Tick", ({ session }) => session.testRun.step()),
    command("editor.toolSelect", "Select tool", setTool("select")),
    command("editor.toolMove", "Move tool", setTool("move")),
    command("editor.toolRotate", "Rotate tool", setTool("rotate")),
    command("editor.toolScale", "Scale tool", setTool("scale")),
    command("editor.toggleSpace", "Toggle world/local space", (context) => {
      const space = internalsOf(context).ui.space;
      space.value = space.value === "world" ? "local" : "world";
    }),
    command("editor.toggleSnap", "Toggle snapping", (context) => {
      const snap = internalsOf(context).ui.snap;
      snap.value = !snap.value;
    }),
    command("editor.rename", "Rename…", async (context) => {
      const uid = context.session.selection.primary.value;
      if (uid === null) return;
      const entity = entityByUid(context.host.world, uid);
      const name = await internalsOf(context).prompt("Rename", entity?.name?.value ?? uid);
      if (name !== null && name !== "") context.session.commands.run(renameCommand(uid, name));
    }),
    command("editor.selectByName", "Select by name…", async (context) => {
      const text = await internalsOf(context).prompt("Select by name or Stable ID");
      if (text === null) return;
      context.session.selection.set(matchingUids(context, text));
    }),
    command("editor.selectWithComponent", "Select with Component…", async (context) => {
      const text = await internalsOf(context).prompt("Select with Component");
      if (text === null) return;
      context.session.selection.set(matchingUids(context, `c:${text}`));
    }),
    command("editor.viewPerspective", "Perspective view", (context) => {
      internalsOf(context).camera.preset("perspective");
    }),
    command("editor.viewTop", "Top view", (context) => {
      const internals = internalsOf(context);
      internals.camera.preset("top", internals.selectionCenter() ?? undefined);
    }),
    command("editor.viewSide", "Side view", (context) => {
      const internals = internalsOf(context);
      internals.camera.preset("side", internals.selectionCenter() ?? undefined);
    }),
    command("editor.viewFront", "Front view", (context) => {
      const internals = internalsOf(context);
      internals.camera.preset("front", internals.selectionCenter() ?? undefined);
    }),
    command("editor.toggleProjection", "Toggle perspective/orthographic", (context) => {
      internalsOf(context).camera.toggleProjection();
    }),
    ...showPanelCommands(panels),
  ];
}

/** Stable IDs of the Entities matching a hierarchy search. */
function matchingUids(context: EditorContext, search: string): string[] {
  return context.host.world.entities
    .filter((entity) => entity.uid !== undefined && matchesSearch(entity, search))
    .map((entity) => entity.uid!.value);
}
