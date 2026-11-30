/**
 * The save flow (EDT-13, M08 §12.2): the Edit State written onto its base document with the
 * working entry order, then a revision-checked `put`.
 *
 * Saving does not leave Edit Mode and does not clear undo history; the caller marks the command
 * stack saved on success.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import type { World } from "@toyart/core";
import { type LevelDocument, levelDocumentFromWorld, type LevelSettings } from "@toyart/world";
import type { ProjectDocumentsClient } from "./seams.ts";

/** The save error codes the flow reports (catalog: `src/editor_errors.ts`). */
export const SAVE_CONFLICT_CODE = "TAE9602";
/** Any save error other than a conflict. */
export const SAVE_FAILED_CODE = "TAE9603";
/** Save without a Game server or for a code-defined Level. */
export const NO_SERVER_CODE = "TAE9606";

/**
 * `document` with its entries in `order` (the working document's order, §9): ids listed in
 * `order` come first in that order, every other entry keeps its relative place after them.
 * Unknown ids in `order` are ignored. Returns `document` itself when nothing moves.
 */
export function applyEntryOrder(
  document: LevelDocument,
  order: readonly string[] | undefined,
): LevelDocument {
  if (order === undefined || order.length === 0) return document;
  const byId = new Map(document.entities.map((entry) => [entry.id, entry]));
  const placed = new Set<string>();
  const entities = [];
  for (const id of order) {
    const entry = byId.get(id);
    if (entry === undefined || placed.has(id)) continue;
    placed.add(id);
    entities.push(entry);
  }
  for (const entry of document.entities) {
    if (!placed.has(entry.id)) entities.push(entry);
  }
  const unchanged = entities.every((entry, index) => entry === document.entities[index]);
  return unchanged ? document : { ...document, entities };
}

/** The document and canonical text a save writes. */
export interface LevelSaveText {
  readonly document: LevelDocument;
  readonly text: string;
}

/**
 * `formatDocument(levelDocumentFromWorld(world, { base, removeMissing: true }))` with the working
 * entry order and Level settings applied (§12.2, §13.2). Entities deleted in the editor retire
 * their ids.
 */
export function levelSaveText(
  world: World,
  base: LevelDocument,
  entryOrder?: readonly string[],
  settings?: LevelSettings,
): LevelSaveText {
  const saved = levelDocumentFromWorld(world, { base, removeMissing: true });
  const ordered = applyEntryOrder(saved, entryOrder);
  const document = settings === undefined ? ordered : withSettings(ordered, settings);
  return { document, text: formatDocument(document) };
}

/** `document` with `settings` (none when empty). */
function withSettings(document: LevelDocument, settings: LevelSettings): LevelDocument {
  const { settings: _old, ...rest } = document;
  return Object.keys(settings).length === 0 ? rest as LevelDocument : { ...rest, settings };
}

/** What a save asks for. */
export interface SaveRequest {
  readonly documents: ProjectDocumentsClient;
  /** The document id ("level.<name>"). */
  readonly id: string;
  readonly text: string;
  /** The revision the edits are based on; null creates the document (new Levels, §13). */
  readonly revision: string | null;
}

/** How a save ended. */
export type SaveOutcome =
  | { readonly kind: "saved"; readonly revision: string; readonly message: string }
  | {
    readonly kind: "conflict";
    readonly code: typeof SAVE_CONFLICT_CODE;
    readonly currentRevision: string;
    readonly message: string;
  }
  | {
    readonly kind: "failed";
    readonly code: typeof SAVE_FAILED_CODE;
    readonly message: string;
    readonly cause: unknown;
  };

/** Writes `text` with a revision check; never throws (errors become a "failed" outcome). */
export async function writeDocument(request: SaveRequest): Promise<SaveOutcome> {
  try {
    const result = await request.documents.put(request.id, request.text, request.revision);
    if (result.ok) {
      return { kind: "saved", revision: result.revision, message: `Saved ${request.id}` };
    }
    return {
      kind: "conflict",
      code: SAVE_CONFLICT_CODE,
      currentRevision: result.currentRevision,
      message:
        `${SAVE_CONFLICT_CODE} Save conflict: ${request.id} changed on the server (revision ${result.currentRevision}).`,
    };
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return {
      kind: "failed",
      code: SAVE_FAILED_CODE,
      message: `${SAVE_FAILED_CODE} Save failed: ${request.id}: ${reason}`,
      cause,
    };
  }
}
