/**
 * Plugin "assets" (M04 §10.5): the Resource `assets` (the Asset registry) and its async load (the
 * manifest fetch, awaited by start()).
 *
 * @module
 */

import { definePlugin, defineResource, type Plugin } from "@toyart/core";
import {
  type AssetOptions,
  type AssetRegistry,
  createAssetRegistry,
} from "./registry/asset_registry.ts";
import { assetRegistrySeams } from "./registry/registry_seams.ts";
import { assetManifestFormat } from "./manifest/manifest_format.ts";
import { assetSidecarFormat } from "./manifest/sidecar_format.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    assets: AssetRegistry;
  }
}

/**
 * Plugin "assets": Resource "assets" (documents validate against the Game's Component registry);
 * its async load awaits the configured manifest (TAE7003/TAE7011 reject start()).
 */
export function createAssetsPlugin(options: AssetOptions = {}): Plugin {
  return definePlugin({
    name: "assets",
    doc:
      "The Asset registry: Asset IDs, the Asset Manifest, ref-counted handles, documents and loaders.",
    resources: [
      defineResource("assets", {
        doc:
          "The Asset registry: acquire/preload Assets by Asset ID, read documents, dependencies and usages, register loaders.",
        create: (world): AssetRegistry => {
          const registry = createAssetRegistry(options);
          assetRegistrySeams(registry).useComponentRegistry(world.registry);
          return registry;
        },
      }),
    ],
    setup(world) {
      const formats = world.resource("assets").formats;
      formats.register(assetManifestFormat);
      formats.register(assetSidecarFormat);
      // M24 §3.4: loads in flight are the `asset-loads` Work Queue.
      const loads = assetRegistrySeams(world.resource("assets")).loads;
      return world.resource("workQueues").register(loads);
    },
    load: async (world) => {
      await world.resource("assets").ready;
    },
  });
}
