/**
 * Level management through the project documents API (EDT-24, M08 §13.2): list, create,
 * duplicate, rename and delete Level documents. Opening a Level is the panel's job (it asks to
 * save first and loads the fetched document as the Edit State).
 *
 * Every operation returns an outcome instead of throwing; codes follow the editor catalog.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import type { LevelDocument } from "@toyart/world";
import type { ProjectDocumentInfo, ProjectDocumentsClient } from "../save/seams.ts";
import {
  camelNameOf,
  LEVEL_ID_PREFIX,
  levelIdOf,
  levelNameOf,
  levelNameProblem,
} from "./new_level.ts";

/** How a Level operation ended. */
export type LevelOperationOutcome =
  | { readonly ok: true; readonly id: string; readonly revision: string; readonly message: string }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** The Level documents of the Project, sorted by id. */
export async function listLevels(
  documents: ProjectDocumentsClient,
): Promise<readonly ProjectDocumentInfo[]> {
  const infos = await documents.list(LEVEL_ID_PREFIX);
  return infos.filter((info) => info.id.startsWith(LEVEL_ID_PREFIX)).sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  );
}

/** `document` renamed to the Level `name` (id and camelCase name). */
export function renamedLevel(document: LevelDocument, name: string): LevelDocument {
  return { ...document, id: levelIdOf(name), name: camelNameOf(name) };
}

/** Creates `document` (revision null: fails when its id exists). */
export async function createLevel(
  documents: ProjectDocumentsClient,
  document: LevelDocument,
): Promise<LevelOperationOutcome> {
  return await guarded(async () => {
    const result = await documents.put(document.id, formatDocument(document), null);
    if (!result.ok) return failure("TAE9603", `${document.id} already exists.`);
    return success(document.id, result.revision, `Created ${document.id}`);
  });
}

/** The first free `<name>-copy`, `<name>-copy-2`, ... among `taken` ids. */
export function copyNameOf(name: string, taken: ReadonlySet<string>): string {
  for (let n = 1;; n++) {
    const candidate = n === 1 ? `${name}-copy` : `${name}-copy-${n}`;
    if (!taken.has(levelIdOf(candidate))) return candidate;
  }
}

/** Copies Level `id` as `level.<name>-copy` (the first free copy name). */
export async function duplicateLevel(
  documents: ProjectDocumentsClient,
  id: string,
): Promise<LevelOperationOutcome> {
  return await guarded(async () => {
    const source = await documents.get(id);
    if (source === null) return failure("TAE9603", `${id} does not exist.`);
    const taken = new Set((await listLevels(documents)).map((info) => info.id));
    const copy = renamedLevel(
      JSON.parse(source.text) as LevelDocument,
      copyNameOf(levelNameOf(id), taken),
    );
    return await createLevel(documents, copy);
  });
}

/**
 * Renames Level `id` to `newName`: creates the new id from `text` (the current document text, with
 * unsaved edits when it is the open Level), then deletes the old id at `revision`. Level Portals
 * that name the old id are not rewritten; the message says so.
 */
export async function renameLevel(
  documents: ProjectDocumentsClient,
  options: {
    readonly id: string;
    readonly revision: string;
    readonly text: string;
    readonly newName: string;
  },
): Promise<LevelOperationOutcome> {
  const problem = levelNameProblem(options.newName);
  if (problem !== null) return failure("TAE9603", problem);
  return await guarded(async () => {
    const renamed = renamedLevel(JSON.parse(options.text) as LevelDocument, options.newName);
    const created = await createLevel(documents, renamed);
    if (!created.ok) return created;
    const removed = await documents.delete(options.id, options.revision);
    if (!removed.ok) {
      return failure(
        "TAE9602",
        `Created ${renamed.id}, but ${options.id} changed on the server and was not deleted.`,
      );
    }
    return success(
      renamed.id,
      created.revision,
      `Renamed ${options.id} to ${renamed.id}. Level Portals that name ${options.id} are not rewritten.`,
    );
  });
}

/** Deletes Level `id` at `revision` (a stale revision is a conflict). */
export async function deleteLevel(
  documents: ProjectDocumentsClient,
  id: string,
  revision: string,
): Promise<LevelOperationOutcome> {
  return await guarded(async () => {
    const result = await documents.delete(id, revision);
    if (!result.ok) return failure("TAE9602", `${id} changed on the server; reload the list.`);
    return success(id, result.revision, `Deleted ${id}`);
  });
}

function success(id: string, revision: string, message: string): LevelOperationOutcome {
  return { ok: true, id, revision, message };
}

function failure(code: string, reason: string): LevelOperationOutcome {
  return { ok: false, code, message: `${code} ${reason}` };
}

/** Runs `operation`; a thrown error becomes a TAE9603 outcome with its message. */
async function guarded(
  operation: () => Promise<LevelOperationOutcome>,
): Promise<LevelOperationOutcome> {
  try {
    return await operation();
  } catch (cause) {
    return failure("TAE9603", cause instanceof Error ? cause.message : String(cause));
  }
}
