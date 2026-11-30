/**
 * The uploads manifest at start (M08 §14.2, EDT-07): when the Game has a Game server and a
 * Project, the engine asks the server for the Asset Manifest of the Project's uploaded textures
 * and meshes and merges it into the registry after the base manifest, so uploads load after a
 * reload without `deno task assets:import`. Failures are logged (TAE8002) and the Game goes on.
 *
 * The route needs a signed-in Account (ProjectViewer), so the merge runs once the session restore
 * finished with an Account, and again whenever an Account signs in later.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type Logger } from "@toyart/core";
import type { AssetManifestDocument, AssetRegistry, AssetSource } from "@toyart/assets";
import type { NetClient } from "@toyart/net";

/** The part of `net.projectAssets(projectId)` (M08 §12.1) the merge uses. */
export interface UploadsClientLike {
  manifest(): Promise<AssetManifestDocument>;
  /** Where the uploaded bytes come from (with the Account's access token), when the client offers it. */
  readonly source?: AssetSource;
}

/** `game.net` with the M08 project clients (structural until every Game server client has them). */
interface NetWithProjectAssets {
  readonly serverUrl: string;
  projectAssets?(projectId: string): UploadsClientLike;
}

/** The registry with M08's `mergeManifest` (structural, same reason). */
interface MergeableRegistry {
  mergeManifest?(manifest: AssetManifestDocument, source: AssetSource): void;
}

const log = getLogger("engine");

/**
 * Plain `fetch(serverUrl + "/" + file)` for uploaded blobs, used when the client offers no source
 * of its own. `file` is the entry's server path (`api/projects/<id>/blobs/sha256-<hex>`).
 */
export function uploadsSource(serverUrl: string, fetchFn: typeof fetch = fetch): AssetSource {
  const base = serverUrl.endsWith("/") ? serverUrl : `${serverUrl}/`;
  return {
    description: `uploads ${base}`,
    async fetch(file: string): Promise<ArrayBuffer> {
      const response = await fetchFn(`${base}${file.replace(/^\/+/, "")}`);
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`GET ${file} answered ${response.status}`);
      }
      return await response.arrayBuffer();
    },
  };
}

/**
 * Fetches the uploads manifest of `projectId` and merges it into `assets`. Resolves true when it
 * merged; false when the client or the registry lacks the M08 seams or the request failed (logged).
 */
export async function mergeUploadsManifest(
  assets: AssetRegistry,
  net: NetClient,
  projectId: string,
  logger: Logger = log,
): Promise<boolean> {
  const client = (net as unknown as NetWithProjectAssets).projectAssets?.(projectId);
  const registry = assets as unknown as MergeableRegistry;
  if (client === undefined || typeof registry.mergeManifest !== "function") return false;
  try {
    const manifest = await client.manifest();
    registry.mergeManifest(manifest, client.source ?? uploadsSource(net.serverUrl));
    return true;
  } catch (error) {
    logger.warn(
      isToyArtError(error)
        ? error
        : `The uploads manifest of "${projectId}" could not be merged: ${
          error instanceof Error ? error.message : String(error)
        }`,
    );
    return false;
  }
}

/** The uploads manifest watcher of one Game. */
export interface UploadsManifestWatch {
  /** The latest merge (resolved false when none ran yet); never rejects. */
  latest(): Promise<boolean>;
  dispose(): void;
}

/**
 * Merges the uploads manifest now when an Account is signed in, and again after every sign-in
 * (the session restore included). The start Level waits for {@link UploadsManifestWatch.latest}.
 */
export function watchUploadsManifest(
  assets: AssetRegistry,
  net: NetClient,
  projectId: string,
): UploadsManifestWatch {
  let signedIn = net.auth.account !== null;
  let latest = signedIn ? mergeUploadsManifest(assets, net, projectId) : Promise.resolve(false);
  const unsubscribe = net.auth.onChange((account) => {
    const now = account !== null;
    if (now && !signedIn) latest = mergeUploadsManifest(assets, net, projectId);
    signedIn = now;
  });
  return { latest: () => latest, dispose: unsubscribe };
}
