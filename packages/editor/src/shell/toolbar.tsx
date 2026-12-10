/** @jsxImportSource preact */
/**
 * The top toolbar (M08 §19, M22 §8.1) and the Test Run play bar (§4.2, §4.3). The toolbar keeps
 * the file-level actions as icon buttons: Level ▾, Save, Play, Play from here, undo and redo (their
 * tooltips name the step: "Undo Move 3 Entities (Ctrl+Z)"), the layout switcher and the command
 * palette. Viewport tools live in the viewport toolbar. Every button carries `data-editor-action`.
 *
 * @module
 */

import type { VNode } from "preact";
import type { SessionInternals } from "../session/editor_state.ts";
import { TEST_RUN_SCALES } from "../session/test_run.ts";
import { Icon } from "../ui/icon.tsx";
import { ActionButton } from "./action_button.tsx";
import { LayoutSwitcher } from "./layout_switcher.tsx";

/** The Edit Mode toolbar. */
export function Toolbar({ internals }: { readonly internals: SessionInternals }): VNode {
  const { ui, session } = internals;
  const counts = ui.problemCounts.value;
  const { undoLabel, redoLabel } = session.commands;
  return (
    <div class="tae-toolbar" role="toolbar" aria-label="Editor toolbar">
      <div class="tae-toolbar-group">
        <ActionButton internals={internals} id="editor.openLevel" icon="level" />
        <ActionButton
          internals={internals}
          id="editor.save"
          icon="save"
          class={session.dirty.value ? "tae-dirty" : undefined}
        />
      </div>
      <div class="tae-toolbar-group">
        <ActionButton internals={internals} id="editor.play" icon="play" />
        <ActionButton internals={internals} id="editor.playHere" icon="focus" />
      </div>
      <div class="tae-toolbar-group">
        <ActionButton
          internals={internals}
          id="editor.undo"
          icon="undo"
          disabled={!session.commands.canUndo.value}
          tooltip={undoLabel.value === null ? "Undo" : `Undo ${undoLabel.value}`}
        />
        <ActionButton
          internals={internals}
          id="editor.redo"
          icon="redo"
          disabled={!session.commands.canRedo.value}
          tooltip={redoLabel.value === null ? "Redo" : `Redo ${redoLabel.value}`}
        />
      </div>
      <span class="tae-toolbar-spacer" />
      <span role="status" class="tae-problem-counts" aria-label="Problems">
        <Icon name="x-circle" /> {counts.errors} <Icon name="alert-triangle" /> {counts.warnings}
      </span>
      <LayoutSwitcher internals={internals} />
      <ActionButton internals={internals} id="editorToggleTheme" icon="moon" />
      <ActionButton internals={internals} id="editor.palette" icon="search" />
    </div>
  );
}

/** The play bar shown during a Test Run (in place of the toolbar). */
export function PlayBar({ internals }: { readonly internals: SessionInternals }): VNode {
  const { testRun } = internals.session;
  return (
    <div class="tae-playbar" role="toolbar" aria-label="Test Run">
      <ActionButton
        internals={internals}
        id="editor.pause"
        icon={testRun.paused.value ? "play" : "pause"}
        pressed={testRun.paused.value}
      />
      <ActionButton
        internals={internals}
        id="editor.step"
        icon="step"
        disabled={!testRun.paused.value}
      />
      <label>
        Speed{" "}
        <select
          aria-label="Time scale"
          value={String(testRun.scale.value)}
          onChange={(event) =>
            testRun.setScale(Number((event.currentTarget as HTMLSelectElement).value))}
        >
          {TEST_RUN_SCALES.map((scale) => (
            <option key={scale} value={String(scale)}>{scale}×</option>
          ))}
        </select>
      </label>
      <ActionButton internals={internals} id="editor.stop" icon="stop" />
    </div>
  );
}
