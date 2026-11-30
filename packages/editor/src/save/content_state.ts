/**
 * The content tools' state of one editor session: the save controller, Drafts, the layer tools,
 * the problems list, an open Prefab isolation and the Draft on offer. Created on first use per
 * session and shared by every content panel.
 *
 * @module
 */

import { effect, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { LevelDocument, LevelSettings } from "@toyart/world";
import { createLayerTools, type LayerTools } from "../layers/layer_tools.ts";
import { accountSignedIn } from "../session/mode.ts";
import { workingDocument } from "../session/working_document.ts";
import type { PrefabIsolation } from "../prefab_editing/prefab_isolation.ts";
import { collectProblems, type EditorProblem, PROBLEMS_DEBOUNCE_MS } from "../problems/problems.ts";
import { contentTools } from "./content_tools.ts";
import {
  browserDraftScheduler,
  browserDraftStorage,
  createDraftStore,
  type Draft,
  draftToOffer,
  startDraftAutosave,
} from "./drafts.ts";
import {
  createSaveController,
  loadDocumentCommand,
  type SaveController,
} from "./save_controller.ts";
import {
  type ContentContext,
  type ProjectAssetsClient,
  projectAssetsOf,
  type ProjectDocumentsClient,
  projectDocumentsOf,
} from "./seams.ts";

/** Everything the content panels share in one session. */
export interface ContentState {
  readonly context: ContentContext;
  readonly save: SaveController;
  readonly layers: LayerTools;
  /** Null without a Game server (E9). */
  readonly documents: ProjectDocumentsClient | null;
  readonly uploads: ProjectAssetsClient | null;
  readonly problems: ReadonlySignal<readonly EditorProblem[]>;
  /** The Prefab edited in isolation, or null. */
  readonly isolation: Signal<PrefabIsolation | null>;
  /** The content dialog asked for by a palette command, or null. */
  readonly dialog: Signal<"newLevel" | "createPrefab" | null>;
  /** The Draft offered on enter ("Restore unsaved edits from <time>?"), or null. */
  readonly draft: Signal<Draft | null>;
  /** The Level settings of the Edit State (the working document's, §13.2). */
  settings(): LevelSettings;
  /** Collects problems now (the panel also reruns it after commands, debounced). */
  refreshProblems(): void;
  restoreDraft(): void;
  discardDraft(): void;
}

const states = new WeakMap<object, ContentState>();

/** The content state of `context`'s session, created on first use. */
export function contentStateOf(context: ContentContext): ContentState {
  const existing = states.get(context.session);
  if (existing !== undefined) return existing;
  const state = createContentState(context);
  states.set(context.session, state);
  return state;
}

/**
 * Tells the content tools which document the Edit State came from (on enter and when a Level
 * opens) and offers a newer Draft. `fetchedAt` is when the document was fetched (ms).
 */
export function trackLevel(
  context: ContentContext,
  target: { readonly id: string; readonly revision: string | null; readonly fetchedAt: number },
): void {
  const state = contentStateOf(context);
  state.save.track({ id: target.id, revision: target.revision });
  const projectId = context.host.projectId;
  const drafts = createDraftStore(
    projectId ?? "",
    projectId === null ? null : browserDraftStorage(),
  );
  state.draft.value = draftToOffer(
    drafts,
    target.id,
    target.fetchedAt,
  );
}

function createContentState(context: ContentContext): ContentState {
  const { host, session } = context;
  // Created once (panels compare them); offered only while an Account is signed in (the routes
  // need ProjectViewer), so a signed-out editor makes no request.
  const documentsClient = projectDocumentsOf(host);
  const uploadsClient = projectAssetsOf(host);
  const documents = () => (accountSignedIn(host) ? documentsClient : null);
  const projectId = host.projectId;
  const drafts = createDraftStore(
    projectId ?? "",
    projectId === null ? null : browserDraftStorage(),
  );
  const save = createSaveController({
    host,
    session,
    tools: contentTools(),
    documents,
    drafts,
    entryOrder: () => workingDocument(host.world).order,
    settings: () => workingDocument(host.world).settings,
  });
  const problems = signal<readonly EditorProblem[]>([]);
  const draft = signal<Draft | null>(null);
  const settings = (): LevelSettings => workingDocument(host.world).settings;
  const refreshProblems = () => {
    problems.value = collectProblems(host.world, host.registry, host.assets, settings());
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    // Rerun after commands and loads: both change these signals.
    void session.dirty.value;
    void session.base.value;
    void (session.commands as { sinceSave?: ReadonlySignal<number> }).sinceSave?.value;
    clearTimeout(timer);
    timer = setTimeout(refreshProblems, PROBLEMS_DEBOUNCE_MS);
  });
  if (documentsClient !== null && projectId !== null) {
    startDraftAutosave(drafts, {
      isDirty: () => session.dirty.value,
      snapshot: () => {
        const target = save.target.value;
        const current = save.currentText();
        return target === null || current === null
          ? null
          : { id: target.id, baseRevision: target.revision, text: current.text };
      },
    }, browserDraftScheduler());
  }

  return {
    context,
    save,
    layers: createLayerTools(),
    get documents() {
      return documents();
    },
    get uploads() {
      return accountSignedIn(host) ? uploadsClient : null;
    },
    problems,
    isolation: signal<PrefabIsolation | null>(null),
    dialog: signal<"newLevel" | "createPrefab" | null>(null),
    draft,
    settings,
    refreshProblems,
    restoreDraft() {
      const offered = draft.value;
      draft.value = null;
      if (offered === null) return;
      // One command over the loaded base: the Level is dirty and undo returns to the saved state.
      const document = JSON.parse(offered.text) as LevelDocument;
      session.commands.run(loadDocumentCommand(host, document));
    },
    discardDraft() {
      const offered = draft.value;
      draft.value = null;
      if (offered !== null) drafts.delete(offered.id);
    },
  };
}
