/**
 * Level Script "assetsDemo" (M04 §6.4, §14.6): runs after `level.assets-demo` spawns and places the
 * drop pedestal, an Entity whose `model` draws `mesh.prop-new`. The sandbox does not ship that Asset
 * on purpose: the pedestal shows the checker toy block (TAE7004) until someone copies a GLB to
 * `content/source/prop-new.glb` and runs `deno task assets:import`, and then the model swaps in
 * without a reload (the milestone demo).
 *
 * The pedestal is spawned here rather than written into the Level file, because the importer's
 * cross-document check rejects committed content that names a missing Asset (TAE7108, §11.2 step 6).
 * Script spawns get no Stable ID, so saving the Level never writes the pedestal into the file.
 *
 * @module
 */

import type { LevelScript, SpawnData } from "@toyart/engine";

/** The Asset the pedestal waits for. */
export const PEDESTAL_ASSET = "mesh.prop-new";

/** `name` of the pedestal Entity. */
export const PEDESTAL_NAME = "drop-pedestal";

/** The hint the script logs (info, category "level") while {@link PEDESTAL_ASSET} is not in the manifest. */
export const PEDESTAL_HINT =
  `The pedestal shows the placeholder until ${PEDESTAL_ASSET} exists: copy a GLB to ` +
  "apps/sandbox/content/source/prop-new.glb and run `deno task assets:import`.";

/** The pedestal: on the floor in front of the crates, drawn at native size once the GLB exists. */
export const PEDESTAL: SpawnData = {
  name: { value: PEDESTAL_NAME },
  transform: { position: { x: 0, y: 0, z: -4 } },
  model: { asset: PEDESTAL_ASSET },
};

/** Spawns {@link PEDESTAL} and logs {@link PEDESTAL_HINT} while the pedestal's Asset is unknown. */
export const assetsDemoScript: LevelScript = (world, ctx) => {
  world.spawn(PEDESTAL);
  if (!world.resource("assets").has(PEDESTAL_ASSET)) ctx.log.info(PEDESTAL_HINT);
};
