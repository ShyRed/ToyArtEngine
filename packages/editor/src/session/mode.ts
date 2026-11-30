/**
 * Edit Mode entry (EDT-02, M08 §4.1): finding the current Level's authored document. With a Game
 * server and a Project id it comes from the documents API (with its revision, for saving);
 * without one from the Asset registry. A code-defined Level has no document: it is edited in
 * place and Save is disabled with TAE9606.
 *
 * @module
 */

import { loadDocument } from "@toyart/assets";
import { type LevelDocument, levelFormat } from "@toyart/world";
import type { EditorHost } from "../host.ts";

/** A loaded base document and its server revision (null without a server). */
export interface BaseDocument {
  readonly document: LevelDocument;
  readonly revision: string | null;
}

/** The structural part of `NetClient.projectDocuments` (M08 §12.1) the editor reads here. */
interface DocumentsReader {
  get(id: string): Promise<{ readonly revision: string; readonly text: string } | null>;
}

/** The documents client of the host's server, or null (no server, no Project id, older client). */
export function documentsClient(host: EditorHost): DocumentsReader | null {
  if (host.net === null || host.projectId === null) return null;
  const net = host.net as unknown as { projectDocuments?: (projectId: string) => DocumentsReader };
  return typeof net.projectDocuments === "function" ? net.projectDocuments(host.projectId) : null;
}

/** The Level document id of the running Level (`level.currentId`), or null. */
export function currentLevelId(host: EditorHost): string | null {
  const hasLevel = host.registry.resources().some((resource) => resource.name === "level");
  return hasLevel ? host.world.resource("level").currentId : null;
}

/** Loads `id`'s document: from the server when there is one, else from the Asset registry. */
export async function loadBaseDocument(
  host: EditorHost,
  id: string | null = currentLevelId(host),
): Promise<BaseDocument | null> {
  if (id === null) return null;
  const documents = documentsClient(host);
  if (documents !== null) {
    const fetched = await documents.get(id);
    if (fetched !== null) {
      const document = loadDocument(levelFormat, JSON.parse(fetched.text), {
        registry: host.registry,
      }) as LevelDocument;
      return { document, revision: fetched.revision };
    }
  }
  try {
    const document = await host.assets.document<LevelDocument>(id as never);
    return { document: structuredClone(document) as LevelDocument, revision: null };
  } catch (error) {
    host.log.warn(`The editor could not load "${id}"; editing the running Level in place.`, error);
    return null;
  }
}
