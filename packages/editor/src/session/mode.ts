/**
 * Edit Mode entry (EDT-02, M08 §4.1): finding the current Level's authored document. With a Game
 * server and a Project id it comes from the documents API (with its revision, for saving);
 * without one from the Asset registry. A code-defined Level has no document: it is edited in
 * place and Save is disabled with TAE9606.
 *
 * @module
 */

import { loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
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

/**
 * True when an Account is signed in on the host's Game server. The documents and uploads routes
 * need one (ProjectViewer), so the editor makes no request without it (Vite alone has none).
 */
export function accountSignedIn(host: { readonly net: unknown }): boolean {
  const net = host.net as { readonly auth?: { readonly account: unknown } } | null;
  return net?.auth?.account !== null && net?.auth?.account !== undefined;
}

/** The documents client of the host's server, or null (no server or Account, no Project id). */
export function documentsClient(host: EditorHost): DocumentsReader | null {
  if (host.net === null || host.projectId === null || !accountSignedIn(host)) return null;
  const net = host.net as unknown as { projectDocuments?: (projectId: string) => DocumentsReader };
  return typeof net.projectDocuments === "function" ? net.projectDocuments(host.projectId) : null;
}

/** The Level document id of the running Level (`level.currentId`), or null. */
export function currentLevelId(host: EditorHost): string | null {
  const hasLevel = host.registry.resources().some((resource) => resource.name === "level");
  return hasLevel ? host.world.resource("level").currentId : null;
}

/** Hosts whose Game server did not answer the documents API (Vite alone): saving is disabled. */
const offline = new WeakSet<object>();

/**
 * True when loading found no Game server behind the host's net client (`/api` unanswered,
 * TAE8001): the editor then edits the Asset registry's document and Save reports TAE9606 (E9).
 */
export function gameServerUnavailable(host: object): boolean {
  return offline.has(host);
}

/** Loads `id`'s document: from the server when there is one, else from the Asset registry. */
export async function loadBaseDocument(
  host: EditorHost,
  id: string | null = currentLevelId(host),
): Promise<BaseDocument | null> {
  if (id === null) return null;
  const documents = gameServerUnavailable(host) ? null : documentsClient(host);
  if (documents !== null) {
    const fetched = await fetchOrOffline(host, documents, id);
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

/** `documents.get(id)`; null (and the host marked offline) when no Game server answers. */
async function fetchOrOffline(
  host: EditorHost,
  documents: DocumentsReader,
  id: string,
): Promise<{ readonly revision: string; readonly text: string } | null> {
  try {
    return await documents.get(id);
  } catch (error) {
    if (!isToyArtError(error, "TAE8001")) throw error;
    offline.add(host);
    host.log.info(
      `No Game server answers the documents API: editing "${id}" from the Asset registry; Save is disabled (TAE9606).`,
    );
    return null;
  }
}
