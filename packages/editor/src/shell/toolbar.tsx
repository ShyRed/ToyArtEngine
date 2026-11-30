/** @jsxImportSource preact */
/**
 * The toolbar (M08 §19) and the Test Run play bar (§4.2, §4.3). Every button is a real `<button>`
 * carrying `data-editor-action` with its palette command id, and runs that command.
 *
 * @module
 */

import type { VNode } from "preact";
import type { SessionInternals } from "../session/editor_state.ts";
import { TEST_RUN_SCALES } from "../session/test_run.ts";
import { shortcutLabel } from "../shortcuts/shortcut_match.ts";

/** One command button. */
function ActionButton(
  props: {
    readonly internals: SessionInternals;
    readonly id: string;
    readonly label: string;
    readonly pressed?: boolean;
    readonly disabled?: boolean;
    readonly class?: string;
  },
): VNode | null {
  const command = props.internals.commands().find((candidate) => candidate.id === props.id);
  if (command === undefined) return null;
  const title = command.shortcut === undefined
    ? command.title
    : `${command.title} (${shortcutLabel(command.shortcut)})`;
  return (
    <button
      type="button"
      class={props.class}
      data-editor-action={props.id}
      title={title}
      aria-label={command.title}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={() => void props.internals.runCommand(props.id)}
    >
      {props.label}
    </button>
  );
}

/** The Edit Mode toolbar. */
export function Toolbar({ internals }: { readonly internals: SessionInternals }): VNode {
  const { ui, session } = internals;
  const tool = ui.extensionTool.value === null ? ui.tool.value : null;
  const counts = ui.problemCounts.value;
  return (
    <div class="tae-toolbar" role="toolbar" aria-label="Editor toolbar">
      <div class="tae-toolbar-group">
        <ActionButton
          internals={internals}
          id="editor.toolSelect"
          label="Select"
          pressed={tool === "select"}
        />
        <ActionButton
          internals={internals}
          id="editor.toolMove"
          label="Move"
          pressed={tool === "move"}
        />
        <ActionButton
          internals={internals}
          id="editor.toolRotate"
          label="Rotate"
          pressed={tool === "rotate"}
        />
        <ActionButton
          internals={internals}
          id="editor.toolScale"
          label="Scale"
          pressed={tool === "scale"}
        />
        {internals.extensions.tools.map((extension) => (
          <button
            key={extension.name}
            type="button"
            data-editor-action={`tool.${extension.name}`}
            aria-pressed={ui.extensionTool.value === extension.name}
            onClick={() => {
              ui.extensionTool.value = ui.extensionTool.value === extension.name
                ? null
                : extension.name;
            }}
          >
            {extension.title}
          </button>
        ))}
      </div>
      <div class="tae-toolbar-group">
        <ActionButton
          internals={internals}
          id="editor.toggleSpace"
          label={ui.space.value === "world" ? "World" : "Local"}
        />
        <ActionButton
          internals={internals}
          id="editor.toggleSnap"
          label="Snap"
          pressed={ui.snap.value}
        />
      </div>
      <div class="tae-toolbar-group">
        <ActionButton internals={internals} id="editor.viewPerspective" label="Persp" />
        <ActionButton internals={internals} id="editor.viewTop" label="Top" />
        <ActionButton internals={internals} id="editor.viewSide" label="Side" />
        <ActionButton internals={internals} id="editor.viewFront" label="Front" />
      </div>
      <div class="tae-toolbar-group">
        <ActionButton internals={internals} id="editor.play" label="▶ Play" />
        <ActionButton internals={internals} id="editor.playHere" label="▶ Here" />
      </div>
      <div class="tae-toolbar-group">
        <ActionButton
          internals={internals}
          id="editor.undo"
          label="Undo"
          disabled={!session.commands.canUndo.value}
        />
        <ActionButton
          internals={internals}
          id="editor.redo"
          label="Redo"
          disabled={!session.commands.canRedo.value}
        />
        <ActionButton internals={internals} id="editor.openLevel" label="Level ▾" />
        <ActionButton
          internals={internals}
          id="editor.save"
          label="Save"
          class={session.dirty.value ? "tae-dirty" : undefined}
        />
      </div>
      <span role="status" aria-label="Problems" title="Errors and warnings">
        ⛔ {counts.errors} ⚠ {counts.warnings}
      </span>
      <ActionButton internals={internals} id="editor.palette" label="⌘ Commands" />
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
        label={testRun.paused.value ? "Resume" : "Pause"}
      />
      <ActionButton
        internals={internals}
        id="editor.step"
        label="Step"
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
      <ActionButton internals={internals} id="editor.stop" label="■ Stop" />
    </div>
  );
}
