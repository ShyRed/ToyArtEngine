/**
 * The spawn-time animator lint (ANI-04, M04 §14.5): an `animator` on an Entity without a `model`, or
 * whose `model` names a mesh the manifest records as not skinned, logs TAE5010 once per Entity; a
 * skinned mesh and an Asset the manifest does not know (render's TAE7004 covers it) log nothing.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, type HeadlessGame } from "../../mod.ts";

const HASH = `sha256-${"0".repeat(64)}`;

/** A mesh manifest entry with the given skinning. */
function meshEntry(skinned: boolean) {
  return {
    type: "mesh",
    file: `imported/${skinned ? "skinned" : "rigid"}.glb`,
    hash: HASH,
    size: 1,
    deps: [],
    meta: {
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
      triangles: 12,
      skinned,
      bones: skinned ? ["root"] : [],
      clips: {},
      morphs: [],
      materials: [],
    },
  };
}

/** A started Game whose manifest has `mesh.skinned` and `mesh.rigid`. */
async function lintGame(): Promise<HeadlessGame> {
  const manifest = {
    type: "assetManifest",
    formatVersion: 1,
    importer: 1,
    assets: { "mesh.rigid": meshEntry(false), "mesh.skinned": meshEntry(true) },
  };
  const game = createGame({ headless: true, assets: { manifest: manifest as never } });
  await game.start();
  await game.loadAutomation();
  return game;
}

/** TAE5010 records logged so far. */
function lintWarnings(game: HeadlessGame) {
  return game.automation!.errors().filter((error) => error.code === "TAE5010");
}

Deno.test("TAE5010 once per Entity for an animator without a skinned model", async () => {
  const game = await lintGame();
  try {
    const bare = game.world.spawn({ transform: {}, animator: {} });
    const rigid = game.world.spawn({ transform: {}, animator: {}, model: { asset: "mesh.rigid" } });
    game.world.spawn({ transform: {}, animator: {}, model: { asset: "mesh.skinned" } });
    game.world.spawn({ transform: {}, animator: {}, model: { asset: "mesh.unknown" } });
    game.step(2);
    const warnings = lintWarnings(game);
    assertEquals(warnings.length, 2, warnings.map((w) => w.message).join("\n"));
    assertEquals(
      warnings.map((warning) => warning.details.entity).sort(),
      [bare.id, rigid.id].sort(),
    );
  } finally {
    game.stop();
  }
});
