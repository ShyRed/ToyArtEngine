/**
 * The uploads manifest at start (M08 §14.2, EDT-07): when the Game has a Game server and a
 * Project, the engine asks the server for the Asset Manifest of the Project's uploaded textures
 * and meshes and merges it into the registry after the base manifest, so uploads load after a
 * reload without `deno task assets:import`. Failures are logged (TAE8002) and the Game goes on.
 *
 * The route needs a signed-in Account (ProjectViewer), so the merge runs once the session restore
 * finished with an Account, and again whenever an Account signs in later. The blob route needs the
 * access token too, so the bytes come from the uploads client's `fetchFile`.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type Logger } from "@toyart/core";
import type { AssetManifestDocument, AssetRegistry, AssetSource } from "@toyart/assets";
import type { NetClient, ProjectAssetsClient } from "@toyart/net";

const log = getLogger("engine");

/** The Asset source of a Project's uploads: manifest files fetched with the access token. */
export function uploadsSource(
  client: Pick<ProjectAssetsClient, "fetchFile">,
  projectId: string,
): AssetSource {
  return {
    description: `uploads of ${projectId}`,
    fetch: (file) => client.fetchFile(file),
  };
}

/**
 * Fetches the uploads manifest of `projectId` and merges it into `assets`. Resolves true when it
 * merged; false when the request failed (logged).
 */
export async function mergeUploadsManifest(
  assets: AssetRegistry,
  net: NetClient,
  projectId: string,
  logger: Logger = log,
): Promise<boolean> {
  const client = net.projectAssets(projectId);
  try {
    // The uploads manifest has the AssetManifestDocument shape (net imports only core); the server
    // writes format 1, which the registry migrates to 2 (identity, M14 §4.2).
    const manifest = await client.manifest() as unknown as AssetManifestDocument;
    assets.mergeManifest(manifest, uploadsSource(client, projectId));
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
