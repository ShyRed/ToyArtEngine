/** @jsxImportSource preact */
/**
 * The Levels panel (EDT-24, M08 §13.2): the Project's Levels with Open, New, Duplicate, Rename and
 * Delete. Open asks to save a dirty Level first; Delete and Rename ask for confirmation and a name.
 * Without a Game server everything is disabled with TAE9606 (E9).
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { LevelDocument } from "@toyart/world";
import { type ContentState, contentStateOf, trackLevel } from "../save/content_state.ts";
import type { ContentContext, ContentPanel, ProjectDocumentInfo } from "../save/seams.ts";
import {
  deleteLevel,
  duplicateLevel,
  type LevelOperationOutcome,
  listLevels,
  renamedLevel,
  renameLevel,
} from "./level_management.ts";
import { levelNameOf } from "./new_level.ts";
import { NewLevelDialog } from "./new_level_dialog.tsx";

/** The session's optional "open this Level" seam (sets base, clears history). */
type LevelLoader = { loadLevel?(document: LevelDocument, revision: string | null): void };

/** Fetches Level `id` and makes it the Edit State. */
export async function openLevel(context: ContentContext, id: string): Promise<boolean> {
  const state = contentStateOf(context);
  if (state.documents === null) return false;
  const fetched = await state.documents.get(id);
  if (fetched === null) return false;
  const document = JSON.parse(fetched.text) as LevelDocument;
  const session = context.session as typeof context.session & LevelLoader;
  if (session.loadLevel !== undefined) session.loadLevel(document, fetched.revision);
  else context.host.loadEditState(document);
  trackLevel(context, { id, revision: fetched.revision });
  return true;
}

/** A pending question: confirm a delete, name a rename, or save before opening. */
type Question =
  | { readonly kind: "delete"; readonly info: ProjectDocumentInfo }
  | { readonly kind: "rename"; readonly info: ProjectDocumentInfo; readonly name: string }
  | { readonly kind: "saveFirst"; readonly id: string }
  | { readonly kind: "new" };

function LevelsPanelView(props: { readonly context: ContentContext }): VNode {
  const state = contentStateOf(props.context);
  const [levels, setLevels] = useState<readonly ProjectDocumentInfo[]>([]);
  const [question, setQuestion] = useState<Question | null>(null);
  const documents = state.documents;
  const refresh = async () => {
    if (documents !== null) setLevels(await listLevels(documents));
  };
  useEffect(() => void refresh(), [documents]);
  if (documents === null) {
    return (
      <section aria-label="Levels">
        <p role="status">
          TAE9606 Level management needs a Game server (run the Game with its server).
        </p>
      </section>
    );
  }
  const report = async (outcome: LevelOperationOutcome | null) => {
    setQuestion(null);
    if (outcome === null) return;
    state.save.toast(outcome.message);
    await refresh();
  };
  const open = async (id: string) => {
    if (props.context.session.dirty.value) {
      setQuestion({ kind: "saveFirst", id });
      return;
    }
    await openLevel(props.context, id);
  };
  const current = state.save.target.value?.id ?? null;
  return (
    <section aria-label="Levels">
      <div class="toyart-editor-toolbar-row">
        <button
          type="button"
          data-editor-action="editor.newLevel"
          onClick={() => setQuestion({ kind: "new" })}
        >
          New
        </button>
        <button
          type="button"
          data-editor-action="editor.refreshLevels"
          onClick={() => void refresh()}
        >
          Refresh
        </button>
      </div>
      <ul class="toyart-editor-list">
        {levels.map((info) => (
          <li key={info.id} aria-current={info.id === current ? "true" : undefined}>
            <span>{levelNameOf(info.id)}</span>
            <button
              type="button"
              data-editor-action="editor.openLevel"
              onClick={() =>
                void open(info.id)}
            >
              Open
            </button>
            <button
              type="button"
              data-editor-action="editor.duplicateLevel"
              onClick={async () =>
                void report(await duplicateLevel(documents, info.id))}
            >
              Duplicate
            </button>
            <button
              type="button"
              data-editor-action="editor.renameLevel"
              onClick={() => setQuestion({ kind: "rename", info, name: levelNameOf(info.id) })}
            >
              Rename
            </button>
            <button
              type="button"
              data-editor-action="editor.deleteLevel"
              onClick={() => setQuestion({ kind: "delete", info })}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      {question !== null && (
        <LevelQuestion state={state} question={question} onAnswer={report} onOpen={open} />
      )}
    </section>
  );
}

/** The dialog of a pending question. */
function LevelQuestion(props: {
  readonly state: ContentState;
  readonly question: Question;
  readonly onAnswer: (outcome: LevelOperationOutcome | null) => Promise<void>;
  readonly onOpen: (id: string) => Promise<void>;
}): VNode {
  const { state, question } = props;
  const documents = state.documents!;
  const [name, setName] = useState(question.kind === "rename" ? question.name : "");
  if (question.kind === "new") return <NewLevelDialog state={state} onDone={props.onAnswer} />;
  if (question.kind === "saveFirst") {
    const proceed = async (saveFirst: boolean) => {
      if (saveFirst && (await state.save.save()).kind !== "saved") return;
      await props.onAnswer(null);
      await openLevel(state.context, question.id);
    };
    return (
      <div
        class="toyart-editor-dialog"
        role="dialog"
        aria-modal="true"
        data-editor-dialog="confirm"
      >
        <p>The current Level has unsaved edits. Save them before opening {question.id}?</p>
        <button type="button" onClick={() => void proceed(true)}>Save</button>
        <button type="button" onClick={() => void proceed(false)}>Discard edits</button>
        <button type="button" onClick={() => void props.onAnswer(null)}>Cancel</button>
      </div>
    );
  }
  if (question.kind === "delete") {
    return (
      <div
        class="toyart-editor-dialog"
        role="dialog"
        aria-modal="true"
        data-editor-dialog="confirm"
      >
        <p>Delete {question.info.id}? Other Levels' Portals to it stop working.</p>
        <button
          type="button"
          onClick={async () =>
            void props.onAnswer(
              await deleteLevel(documents, question.info.id, question.info.revision),
            )}
        >
          Delete
        </button>
        <button type="button" onClick={() => void props.onAnswer(null)}>Cancel</button>
      </div>
    );
  }
  const rename = async () => {
    const isOpen = state.save.target.value?.id === question.info.id;
    const openSave = isOpen ? state.save.currentText() : null;
    const text = isOpen ? openSave?.text : (await documents.get(question.info.id))?.text;
    if (text === undefined) return;
    const outcome = await renameLevel(documents, {
      id: question.info.id,
      revision: question.info.revision,
      text,
      newName: name,
    });
    if (outcome.ok && openSave !== null) {
      // Later saves write the new id and name (the server checks the id against the route).
      state.save.moved(renamedLevel(openSave.document, name), outcome.revision);
    }
    await props.onAnswer(outcome);
  };
  return (
    <div class="toyart-editor-dialog" role="dialog" aria-modal="true" data-editor-dialog="prompt">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void rename();
        }}
      >
        <label>
          New name
          <input
            type="text"
            value={name}
            onInput={(event) =>
              setName(event.currentTarget.value.trim())}
          />
        </label>
        <button type="submit">Rename</button>
        <button
          type="button"
          onClick={() =>
            void props.onAnswer(null)}
        >
          Cancel
        </button>
      </form>
    </div>
  );
}

/** The Levels panel (left dock). */
export const LEVELS_PANEL: ContentPanel = {
  name: "levels",
  title: "Levels",
  dock: "left",
  render: (context) => <LevelsPanelView context={context} />,
};
