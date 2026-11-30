/** @jsxImportSource preact */
/**
 * The save dialogs (EDT-13, M08 §12.3, §12.4): the conflict dialog with both diffs and the merge,
 * overwrite and cancel choices, and the Draft offer. Rendered by the shell above the panels.
 *
 * @module
 */

import { useState } from "preact/hooks";
import type { VNode } from "preact";
import type { DocumentChange } from "./content_tools.ts";
import type { ChangeGroup, ConflictChoice, ConflictModel } from "./conflict.ts";
import { contentStateOf } from "./content_state.ts";
import { draftIsStale } from "./drafts.ts";
import type { ContentContext } from "./seams.ts";
import { openLevel } from "../levels/levels_panel.tsx";
import { NewLevelDialog } from "../levels/new_level_dialog.tsx";
import { CreatePrefabDialog } from "../prefab_editing/create_prefab_dialog.tsx";
import { ApplyOverridesDialog } from "../prefab_editing/prefab_actions.tsx";

/** Short JSON of a value for the diff view. */
function short(value: unknown): string {
  if (value === undefined) return "(none)";
  const text = JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

/** One change as a line of text. */
function describeChange(change: DocumentChange): string {
  switch (change.kind) {
    case "entryAdded":
      return "added";
    case "entryRemoved":
      return "removed";
    case "entryMoved":
      return `moved from ${change.from} to ${change.to}`;
    case "valueChanged":
      return `${change.path}: ${short(change.before)} -> ${short(change.after)}`;
  }
}

/** The diff of one side, grouped by entry. */
function DiffView(
  props: { readonly title: string; readonly groups: readonly ChangeGroup[] },
): VNode {
  return (
    <section class="toyart-editor-diff" aria-label={props.title}>
      <h3>{props.title}</h3>
      {props.groups.length === 0 ? <p>No changes.</p> : (
        <ul>
          {props.groups.map((group) => (
            <li key={group.id ?? "$document"}>
              <strong>{group.id ?? "Level settings"}</strong>
              <ul>
                {group.changes.map((change, index) => <li key={index}>{describeChange(change)}
                </li>)}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The conflict dialog: theirs and ours against the base, then merge, overwrite or cancel. */
export function ConflictDialog(
  props: { readonly context: ContentContext; readonly model: ConflictModel },
): VNode {
  const state = contentStateOf(props.context);
  const [choices, setChoices] = useState<ReadonlyMap<number, ConflictChoice>>(new Map());
  const conflicts = props.model.merge.conflicts;
  const choose = (index: number, choice: ConflictChoice) => {
    const next = new Map(choices);
    next.set(index, choice);
    setChoices(next);
  };
  const busy = state.save.busy.value;
  return (
    <div
      class="toyart-editor-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="toyart-editor-conflict-title"
      data-editor-dialog="conflict"
    >
      <h2 id="toyart-editor-conflict-title">
        {props.model.documentId} changed on the server
      </h2>
      <DiffView title="Their changes" groups={props.model.theirChanges} />
      <DiffView title="Your changes" groups={props.model.ourChanges} />
      {conflicts.length > 0 && (
        <fieldset>
          <legend>Both changed ({conflicts.length})</legend>
          {conflicts.map((conflict, index) => (
            <div
              key={index}
              role="radiogroup"
              aria-label={`${conflict.id ?? "settings"} ${conflict.path}`}
            >
              <span>{conflict.id ?? "settings"} {conflict.path}</span>
              <label>
                <input
                  type="radio"
                  name={`conflict-${index}`}
                  checked={choices.get(index) !== "theirs"}
                  onChange={() => choose(index, "mine")}
                />
                Keep mine ({short(conflict.ours)})
              </label>
              <label>
                <input
                  type="radio"
                  name={`conflict-${index}`}
                  checked={choices.get(index) === "theirs"}
                  onChange={() => choose(index, "theirs")}
                />
                Take theirs ({short(conflict.theirs)})
              </label>
            </div>
          ))}
        </fieldset>
      )}
      <div class="toyart-editor-dialog-actions">
        <button
          type="button"
          data-editor-action="editor.conflictMerge"
          disabled={busy}
          onClick={() => void state.save.merge(choices)}
        >
          Merge
        </button>
        <button
          type="button"
          data-editor-action="editor.conflictOverwrite"
          disabled={busy}
          onClick={() => void state.save.overwrite()}
        >
          Overwrite
        </button>
        <button
          type="button"
          data-editor-action="editor.conflictCancel"
          onClick={() => state.save.cancel()}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/** "Restore unsaved edits from <time>?" */
export function DraftDialog(props: { readonly context: ContentContext }): VNode | null {
  const state = contentStateOf(props.context);
  const draft = state.draft.value;
  if (draft === null) return null;
  return (
    <div class="toyart-editor-dialog" role="dialog" aria-modal="true" data-editor-dialog="draft">
      <p>Restore unsaved edits from {new Date(draft.savedAt).toLocaleString()}?</p>
      {draftIsStale(draft, state.save.target.value?.revision ?? null) && (
        <p role="note" data-editor-draft="stale">
          The Level changed on the server since these edits were made; saving them replaces those
          changes.
        </p>
      )}
      <div class="toyart-editor-dialog-actions">
        <button
          type="button"
          data-editor-action="editor.draftRestore"
          onClick={() =>
            state.restoreDraft()}
        >
          Restore
        </button>
        <button
          type="button"
          data-editor-action="editor.draftDiscard"
          onClick={() =>
            state.discardDraft()}
        >
          Discard
        </button>
      </div>
    </div>
  );
}

/** Every save dialog that is open; the shell mounts this once. */
export function SaveDialogs(props: { readonly context: ContentContext }): VNode {
  const state = contentStateOf(props.context);
  const conflict = state.save.conflict.value;
  return (
    <>
      {conflict !== null && <ConflictDialog context={props.context} model={conflict} />}
      <DraftDialog context={props.context} />
    </>
  );
}

/**
 * Every content dialog that is open: the save dialogs plus the New-Level, Create-Prefab and
 * Apply-overrides dialogs palette commands open. The shell mounts this once in the editor root.
 */
export function ContentDialogs(props: { readonly context: ContentContext }): VNode {
  const state = contentStateOf(props.context);
  const close = () => void (state.dialog.value = null);
  const dialog = state.dialog.value;
  return (
    <>
      <SaveDialogs context={props.context} />
      {dialog === "newLevel" && (
        <NewLevelDialog
          state={state}
          onDone={(outcome) => {
            close();
            if (outcome === null) return;
            state.save.toast(outcome.message);
            // A created Level opens at once, unless that would drop unsaved edits (§13.2).
            if (!outcome.ok) return;
            if (props.context.session.dirty.value) {
              state.save.toast(`Save this Level, then open ${outcome.id} in the Levels panel.`);
            } else {
              void openLevel(props.context, outcome.id);
            }
          }}
        />
      )}
      {dialog === "createPrefab" && <CreatePrefabDialog context={props.context} onDone={close} />}
      {dialog === "applyOverrides" && (
        <ApplyOverridesDialog context={props.context} onDone={close} />
      )}
    </>
  );
}
