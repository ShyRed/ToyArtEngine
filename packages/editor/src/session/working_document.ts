/**
 * The working document of an Edit State (M08 §9, §12.2, §13.2): the entry order the hierarchy
 * shows and saving writes, and the Level settings the editor changed. Kept per World, so commands
 * (which only receive the World) can change it and undo it exactly.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { LevelDocument, LevelSettings } from "@toyart/world";

/** The Edit State's document-level state. */
export interface WorkingDocument {
  /** Root entry ids in working-document order (despawned ones stay, so undo restores the place). */
  readonly order: string[];
  /** The Level settings of the Edit State (base settings plus `setLevelSettingsCommand`s). */
  settings: LevelSettings;
  /** Increments on every change (signals and panels compare it). */
  version: number;
}

const documents = new WeakMap<World, WorkingDocument>();
const listeners = new WeakMap<World, Set<(document: WorkingDocument) => void>>();

/** The working document of `world` (an empty one until {@link resetWorkingDocument}). */
export function workingDocument(world: World): WorkingDocument {
  let document = documents.get(world);
  if (document === undefined) {
    document = { order: [], settings: {}, version: 0 };
    documents.set(world, document);
  }
  return document;
}

/** Starts the working document from `base` (its entry order and settings), or empty. */
export function resetWorkingDocument(world: World, base: LevelDocument | null): void {
  const document = workingDocument(world);
  document.order.length = 0;
  for (const entry of base?.entities ?? []) document.order.push(entry.id);
  document.settings = { ...(base?.settings ?? {}) };
  touchWorkingDocument(world);
}

/** Marks a change: bumps `version` and calls the listeners. */
export function touchWorkingDocument(world: World): void {
  const document = workingDocument(world);
  document.version++;
  for (const listener of listeners.get(world) ?? []) listener(document);
}

/** Calls `listener` after every change of `world`'s working document. */
export function onWorkingDocumentChange(
  world: World,
  listener: (document: WorkingDocument) => void,
): () => void {
  let set = listeners.get(world);
  if (set === undefined) {
    set = new Set();
    listeners.set(world, set);
  }
  set.add(listener);
  return () => set.delete(listener);
}

/** Appends root ids that are not in the order yet (new Entities go last, §9). */
export function appendToOrder(world: World, ids: readonly string[]): void {
  const order = workingDocument(world).order;
  for (const id of ids) if (!order.includes(id)) order.push(id);
}
