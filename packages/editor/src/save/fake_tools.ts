/**
 * Test support: small stand-ins for the editor session and the document functions, so the
 * content flows can be tested headless and without the other streams' modules.
 *
 * - `simpleDocumentTools`: a diff and three-way merge by entry id and top-level Component key
 *   (the real ones in `@toyart/world` go down to field paths; the flows only need the contract).
 * - `fakeSession`: signals for `base`/`dirty`, a command stack that runs commands on the World and
 *   counts `markSaved`, a Selection.
 *
 * @module
 */

import { type ReadonlySignal, signal } from "@preact/signals";
import type { DocumentEnvelope } from "@toyart/assets";
import { getLogger, type World } from "@toyart/core";
import type { EntityDocument, LevelDocument } from "@toyart/world";
import type { DocumentChange, DocumentTools, MergeConflict } from "./content_tools.ts";
import type { EditorCommandLike, EditorHostLike, EditorSessionLike } from "./seams.ts";

type Entries = readonly EntityDocument[];

/** Entries of a document by id. */
function entriesOf(document: DocumentEnvelope): Map<string, Record<string, unknown>> {
  const entities = (document as { entities?: Entries }).entities ?? [];
  return new Map(entities.map((entry) => [entry.id, entry as Record<string, unknown>]));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Diff and merge by entry id and top-level key. */
export const simpleDocumentTools: DocumentTools = {
  diffDocuments(before, after) {
    const changes: DocumentChange[] = [];
    const a = entriesOf(before);
    const b = entriesOf(after);
    for (const [id, entry] of b) {
      const old = a.get(id);
      if (old === undefined) {
        changes.push({ kind: "entryAdded", id });
        continue;
      }
      for (const key of new Set([...Object.keys(old), ...Object.keys(entry)])) {
        if (!same(old[key], entry[key])) {
          changes.push({
            kind: "valueChanged",
            id,
            path: key,
            before: old[key],
            after: entry[key],
          });
        }
      }
    }
    for (const id of a.keys()) if (!b.has(id)) changes.push({ kind: "entryRemoved", id });
    return changes;
  },
  mergeDocuments<D extends DocumentEnvelope>(base: D, ours: D, theirs: D) {
    const conflicts: MergeConflict[] = [];
    const b = entriesOf(base);
    const o = entriesOf(ours);
    const t = entriesOf(theirs);
    const merged: EntityDocument[] = [];
    const take = (id: string) => {
      const be = b.get(id) ?? {};
      const oe = o.get(id);
      const te = t.get(id);
      if (oe === undefined || te === undefined) return oe ?? te;
      const out: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(oe), ...Object.keys(te)])) {
        const oursChanged = !same(be[key], oe[key]);
        const theirsChanged = !same(be[key], te[key]);
        if (oursChanged && theirsChanged && !same(oe[key], te[key])) {
          conflicts.push({ id, path: key, ours: oe[key], theirs: te[key] });
        }
        const value = oursChanged ? oe[key] : te[key];
        if (value !== undefined) out[key] = value;
      }
      return out;
    };
    for (const id of t.keys()) {
      const entry = take(id);
      if (entry !== undefined && (o.has(id) || !b.has(id))) merged.push(entry as EntityDocument);
    }
    for (const id of o.keys()) {
      if (!t.has(id) && !b.has(id)) merged.push(o.get(id) as EntityDocument);
    }
    return { merged: { ...ours, entities: merged } as D, conflicts };
  },
};

/** A session stand-in whose command stack runs commands directly on `world`. */
export interface FakeSession extends EditorSessionLike {
  readonly baseSignal: { value: LevelDocument | null };
  readonly history: EditorCommandLike[];
  readonly saves: number;
  undo(): void;
  setBase(document: LevelDocument): void;
}

/** A fake session over `world`, starting from `base`. */
export function fakeSession(world: World, base: LevelDocument | null): FakeSession {
  const baseSignal = signal(base);
  const dirty = signal(false);
  const uids = signal<readonly string[]>([]);
  const history: EditorCommandLike[] = [];
  let saves = 0;
  return {
    base: baseSignal as ReadonlySignal<LevelDocument | null>,
    baseSignal,
    dirty,
    history,
    get saves() {
      return saves;
    },
    commands: {
      run(command) {
        command.do(world);
        world.flush();
        history.push(command);
        dirty.value = true;
      },
      beginGesture: () => ({ end() {}, cancel() {} }),
      markSaved() {
        saves++;
        dirty.value = false;
      },
    },
    selection: {
      uids,
      primary: signal<string | null>(null),
      set(next) {
        uids.value = next;
      },
    },
    undo() {
      history.pop()?.undo(world);
      world.flush();
    },
    setBase(document) {
      baseSignal.value = document;
    },
  };
}

/** A host stand-in over `world`; `loaded` records loadEditState calls. */
export function fakeHost(
  world: World,
  options: { readonly net?: unknown; readonly loadEditState?: (document: LevelDocument) => void } =
    {},
): EditorHostLike & { readonly loaded: LevelDocument[] } {
  const loaded: LevelDocument[] = [];
  return {
    world,
    registry: world.registry,
    assets: undefined as never,
    net: options.net ?? null,
    log: getLogger("editor"),
    projectId: "test-project",
    container: undefined as never,
    renderer: {},
    style: { set() {} },
    physics: null,
    loaded,
    loadEditState(document) {
      loaded.push(document);
      options.loadEditState?.(document);
    },
  };
}
