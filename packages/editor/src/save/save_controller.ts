/**
 * The editor's save state for one Edit State (EDT-13, M08 §12.2-§12.4): which document and
 * revision it saves to, the open conflict dialog, Drafts and the toast messages.
 *
 * Save writes the Edit State with a revision check. A conflict fetches the server's document and
 * opens the conflict dialog model; Merge loads the merged document as one undoable command and
 * saves it at the current revision; Overwrite writes ours at the current revision; Cancel leaves
 * everything dirty. A successful save marks the command stack saved and deletes the Draft.
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import { type ReadonlySignal, signal } from "@preact/signals";
import { formatDocument } from "@toyart/assets";
import type { World } from "@toyart/core";
import { dumpWorld, type LevelDocument, type LevelSettings } from "@toyart/world";
import { editorErrors } from "../editor_errors.ts";
import {
  resetWorkingDocument,
  touchWorkingDocument,
  workingDocument,
} from "../session/working_document.ts";
import type { DocumentTools } from "./content_tools.ts";
import {
  type ConflictChoice,
  type ConflictModel,
  createConflictModel,
  resolveMerge,
} from "./conflict.ts";
import type { DraftStore } from "./drafts.ts";
import { restoreDump } from "./restore_dump.ts";
import {
  levelSaveText,
  NO_SERVER_CODE,
  SAVE_FAILED_CODE,
  type SaveOutcome,
  writeDocument,
} from "./save_flow.ts";
import type {
  EditorCommandLike,
  EditorHostLike,
  EditorSessionLike,
  ProjectDocumentsClient,
} from "./seams.ts";

/** The document an Edit State saves to. */
export interface SaveTarget {
  /** "level.<name>". */
  readonly id: string;
  /** The revision the Edit State is based on; null for a Level not saved yet. */
  readonly revision: string | null;
}

/** How a save request ended, including the cases where nothing could be written. */
export type SaveResult =
  | SaveOutcome
  | {
    readonly kind: "unavailable";
    readonly code: typeof NO_SERVER_CODE;
    readonly message: string;
  };

/** The save state of the editor. */
export interface SaveController {
  readonly target: ReadonlySignal<SaveTarget | null>;
  /** The open conflict dialog, or null. */
  readonly conflict: ReadonlySignal<ConflictModel | null>;
  /** Toast messages, newest last (the shell shows and expires them). */
  readonly toasts: ReadonlySignal<readonly string[]>;
  /** True while a write is in flight. */
  readonly busy: ReadonlySignal<boolean>;
  /** Sets the document the Edit State saves to (on enter and when a Level opens). */
  track(target: SaveTarget | null): void;
  /** The base document saves merge onto: the last saved document, else the session's base. */
  base(): LevelDocument | null;
  /** The text a save would write now, or null without a base. */
  currentText(): { readonly document: LevelDocument; readonly text: string } | null;
  save(): Promise<SaveResult>;
  /** Conflict dialog: merge with per-conflict choices, then save at the current revision. */
  merge(choices?: ReadonlyMap<number, ConflictChoice>): Promise<SaveResult>;
  /** Conflict dialog: write ours at the current revision. */
  overwrite(): Promise<SaveResult>;
  /** Conflict dialog: close it; the Level stays dirty. */
  cancel(): void;
  /** Adds a toast message. */
  toast(message: string): void;
  /**
   * The open document was written under another id with the Edit State's text (a rename, §13.2):
   * `document` (new id and name) becomes the base saves merge onto, the target moves to its id at
   * `revision`, the command stack is marked saved and the old id's Draft is deleted.
   */
  moved(document: LevelDocument, revision: string): void;
}

/** What the controller works with. */
export interface SaveControllerOptions {
  readonly host: EditorHostLike;
  readonly session: EditorSessionLike & { setBase?(document: LevelDocument): void };
  readonly tools: DocumentTools;
  /** Null without a Game server (E9): saving reports TAE9606. */
  readonly documents: ProjectDocumentsClient | null | (() => ProjectDocumentsClient | null);
  readonly drafts: DraftStore;
  /** The working entry order (§9), when the hierarchy reordered entries. */
  readonly entryOrder?: () => readonly string[] | undefined;
  /** The working Level settings (§13.2), when settings commands changed them. */
  readonly settings?: () => LevelSettings;
  /**
   * True while a Prefab is edited in isolation (§11): the World holds the Prefab, so a Level save
   * is refused (TAE9603) instead of writing the Prefab's Entities over the Level.
   */
  readonly isolated?: () => boolean;
}

/** Creates the save state of one editor session. */
export function createSaveController(options: SaveControllerOptions): SaveController {
  const { host, session, drafts, tools } = options;
  /** The documents client now (null while signed out or without a server). */
  const documentsNow = () =>
    typeof options.documents === "function" ? options.documents() : options.documents;
  const target = signal<SaveTarget | null>(null);
  const conflict = signal<ConflictModel | null>(null);
  const toasts = signal<readonly string[]>([]);
  const busy = signal(false);
  let savedBase: { readonly from: LevelDocument | null; readonly document: LevelDocument } | null =
    null;

  const toast = (message: string) => {
    toasts.value = [...toasts.value, message];
  };
  const base = (): LevelDocument | null => {
    const current = session.base.value;
    // A save replaces the base until the session loads another document.
    if (savedBase !== null && savedBase.from === current) return savedBase.document;
    return current;
  };
  const currentText = () => {
    const document = base();
    return document === null
      ? null
      : levelSaveText(host.world, document, options.entryOrder?.(), options.settings?.());
  };
  const unavailable = (reason: string, kind: "noServer" | "noDocument"): SaveResult => {
    const message = `${NO_SERVER_CODE} No Game server or document: ${reason}`;
    toast(message);
    // Logged too, so the Game's error list (automation `errors()`) shows TAE9606 (E9).
    host.log.warn(editorErrors.noServerOrDocument({ action: "Save", reason: kind }));
    return { kind: "unavailable", code: NO_SERVER_CODE, message };
  };
  const succeeded = (id: string, revision: string, document: LevelDocument) => {
    session.setBase?.(document);
    savedBase = { from: session.base.value, document };
    target.value = { id, revision };
    session.commands.markSaved();
    drafts.delete(id);
    conflict.value = null;
    toast(`Saved ${id}`);
  };
  const write = async (
    id: string,
    document: LevelDocument,
    text: string,
    revision: string | null,
  ): Promise<SaveResult> => {
    busy.value = true;
    try {
      const outcome = await writeDocument({ documents: documentsNow()!, id, text, revision });
      if (outcome.kind === "saved") succeeded(id, outcome.revision, document);
      return outcome;
    } finally {
      busy.value = false;
    }
  };
  const openConflict = async (
    id: string,
    document: LevelDocument,
    text: string,
    from: LevelDocument,
  ): Promise<SaveResult> => {
    const theirs = await documentsNow()!.get(id);
    if (theirs === null) {
      // Deleted on the server: saving again creates it.
      return await write(id, document, text, null);
    }
    conflict.value = createConflictModel(tools, {
      documentId: id,
      base: from,
      ours: document,
      oursText: text,
      theirs: JSON.parse(theirs.text) as LevelDocument,
      theirsRevision: theirs.revision,
    });
    toast(`TAE9602 Save conflict: ${id} changed on the server.`);
    return {
      kind: "conflict",
      code: "TAE9602",
      currentRevision: theirs.revision,
      message: `TAE9602 Save conflict: ${id}`,
    };
  };

  return {
    target,
    conflict,
    toasts,
    busy,
    track(next) {
      target.value = next;
      savedBase = null;
      conflict.value = null;
    },
    base,
    currentText,
    toast,
    async save() {
      const current = target.value;
      const from = base();
      if (options.isolated?.() === true) {
        const message =
          `${SAVE_FAILED_CODE} Save failed: a Prefab is open in isolation; save it from its bar or close it first.`;
        toast(message);
        return { kind: "failed", code: SAVE_FAILED_CODE, message, cause: null };
      }
      if (documentsNow() === null) {
        return unavailable("saving needs a Game server and a signed-in Account.", "noServer");
      }
      if (current === null || from === null) {
        return unavailable("this Level has no document (it is defined in code).", "noDocument");
      }
      const { document, text } = levelSaveText(
        host.world,
        from,
        options.entryOrder?.(),
        options.settings?.(),
      );
      const outcome = await write(current.id, document, text, current.revision);
      if (outcome.kind === "conflict") return await openConflict(current.id, document, text, from);
      if (outcome.kind === "failed") {
        host.log.error(outcome.message);
        toast(outcome.message);
      }
      return outcome;
    },
    async merge(choices = new Map()) {
      const model = conflict.value;
      if (model === null || documentsNow() === null) return failed("no conflict is open");
      const merged = resolveMerge(model, choices);
      session.commands.run(loadDocumentCommand(host, merged));
      return await write(model.documentId, merged, formatDocument(merged), model.theirsRevision);
    },
    async overwrite() {
      const model = conflict.value;
      if (model === null || documentsNow() === null) return failed("no conflict is open");
      return await write(model.documentId, model.ours, model.oursText, model.theirsRevision);
    },
    cancel() {
      conflict.value = null;
    },
    moved(document, revision) {
      const previous = target.value?.id;
      session.setBase?.(document);
      savedBase = { from: session.base.value, document };
      target.value = { id: document.id, revision };
      conflict.value = null;
      session.commands.markSaved();
      if (previous !== undefined && previous !== document.id) drafts.delete(previous);
    },
  };
}

/** A "failed" outcome for a dialog action without an open conflict. */
function failed(reason: string): SaveResult {
  return {
    kind: "failed",
    code: SAVE_FAILED_CODE,
    message: `${SAVE_FAILED_CODE} Save failed: ${reason}`,
    cause: null,
  };
}

/**
 * One command that loads `document` as the Edit State; undo restores the World captured at `do`
 * time (every Entity despawned, then the dump loaded). The working document (entry order and Level
 * settings, §9, §13.2) follows `document` too, so later saves keep its settings and order; undo
 * puts the previous ones back.
 */
export function loadDocumentCommand(
  host: Pick<EditorHostLike, "loadEditState">,
  document: LevelDocument,
): EditorCommandLike {
  let before: ReturnType<typeof dumpWorld> | null = null;
  let working: { readonly order: string[]; readonly settings: LevelSettings } | null = null;
  return {
    label: commandLabels.mergeLevel(document.id),
    do(world: World) {
      before = dumpWorld(world, { purpose: "dump" });
      const current = workingDocument(world);
      working = { order: [...current.order], settings: current.settings };
      host.loadEditState(document);
      resetWorkingDocument(world, document);
    },
    undo(world: World) {
      if (before !== null) restoreDump(world, before);
      if (working !== null) {
        const current = workingDocument(world);
        current.order.splice(0, current.order.length, ...working.order);
        current.settings = working.settings;
        touchWorkingDocument(world);
      }
    },
  };
}
