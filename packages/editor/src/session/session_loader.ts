/**
 * Loading Edit States (M08 §4.1, §5, §12.2): the first `enter()` fetches the current Level's
 * document, later `enter()`s stop a Test Run, and B2 (Levels panel, merge, Drafts) loads other
 * documents. Loading clears the undo history and the Selection; saving only moves `base`.
 *
 * @module
 */

import { type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { LevelDocument } from "@toyart/world";
import type { EditorHost } from "../host.ts";
import type { BaseDocument } from "./mode.ts";
import type { TestRunControl } from "./test_run.ts";

/** What the loader needs from the session. */
export interface SessionLoaderDeps {
  readonly host: EditorHost;
  readonly base: Signal<LevelDocument | null>;
  isEditing(): boolean;
  readonly testRun: TestRunControl;
  load(host: EditorHost): Promise<BaseDocument | null>;
  /** Loads `document` as the Edit State (null: edit the running code Level in place). */
  begin(document: LevelDocument | null): void;
}

/** The session's loading entry points. */
export interface SessionLoader {
  /** `session.enter()`: first enter, end of a Test Run, or the in-flight enter. */
  enter(): Promise<void>;
  /** The server revision `base` was fetched or saved at (null without a server). */
  readonly baseRevision: ReadonlySignal<string | null>;
  /** Loads another document as the Edit State (clears history and Selection). */
  loadEditState(document: LevelDocument, revision: string | null): void;
  /** After a save: `base` and its revision move; the Edit State and history stay. */
  setBase(document: LevelDocument, revision: string | null): void;
  /** Calls `listener` after every load (first enter included). */
  onLoaded(listener: (document: LevelDocument | null) => void): () => void;
}

/** Creates the loader for one session. */
export function createSessionLoader(deps: SessionLoaderDeps): SessionLoader {
  const revision = signal<string | null>(null);
  const listeners = new Set<(document: LevelDocument | null) => void>();
  let entering: Promise<void> | null = null;
  let entered = false;

  const begin = (document: LevelDocument | null, rev: string | null) => {
    deps.base.value = document;
    revision.value = rev;
    deps.begin(document);
    for (const listener of listeners) listener(document);
  };

  const loader: SessionLoader = {
    enter() {
      if (deps.testRun.active.value) {
        deps.testRun.stop();
        return Promise.resolve();
      }
      if (entering !== null) return entering;
      if (entered && deps.isEditing()) return Promise.resolve();
      entering = (async () => {
        const loaded = await deps.load(deps.host);
        begin(loaded?.document ?? null, loaded?.revision ?? null);
        entered = true;
      })().finally(() => {
        entering = null;
      });
      return entering;
    },
    baseRevision: revision,
    loadEditState(document, rev) {
      if (deps.testRun.active.value) deps.testRun.stop();
      begin(document, rev);
      entered = true;
    },
    setBase(document, rev) {
      deps.base.value = document;
      revision.value = rev;
    },
    onLoaded(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return loader;
}
