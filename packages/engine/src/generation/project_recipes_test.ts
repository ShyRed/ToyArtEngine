/**
 * Project Recipes (M11 contract §12.2): `start()` registers every `recipe` entry of the manifest
 * with origin "project" before the first Level loads; a document that fails validation logs its
 * TAE code and is skipped; content changes register a changed Recipe again, and a removed one is
 * unregistered.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  type AssetManifestDocument,
  type AssetOptions,
  assetRegistrySeams,
  type ContentChange,
} from "@toyart/assets";
import { createGame, type HeadlessGame } from "../../mod.ts";

/** A Recipe document that extends a shipped Generator Preset, with no code. */
function tallPine(height: number | readonly [number, number]): Record<string, unknown> {
  return {
    type: "recipe",
    formatVersion: 1,
    id: "recipe.tree-tall-pine",
    name: "tree.tall-pine",
    doc: "A taller fir.",
    tags: ["tree"],
    generator: "plant",
    generatorVersion: 2,
    extends: "tree.cone-fir",
    seed: null,
    params: { height },
    steps: [],
  };
}

/** A broken Recipe: no `steps`, an unknown key. */
const BROKEN = {
  type: "recipe",
  formatVersion: 1,
  id: "recipe.rock-broken",
  name: "rock.broken",
  doc: "",
  tags: [],
  generator: "rock",
  generatorVersion: 2,
  extends: null,
  seed: null,
  params: {},
  surprise: true,
};

/** SHA-256 of a text as the manifest writes it. */
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256-${hex}`;
}

/** Content root over Recipe files `recipes/<name>.recipe.json` (a Recipe's name equals its file name). */
async function recipeContent(documents: readonly Record<string, unknown>[]) {
  const files = new Map<string, string>();
  const fileOf = (document: Record<string, unknown>) => `recipes/${document.name}.recipe.json`;
  const assets: Record<string, AssetManifestDocument["assets"][string]> = {};
  for (const document of documents) {
    const text = JSON.stringify(document);
    files.set(fileOf(document), text);
    assets[String(document.id)] = {
      type: "recipe",
      file: fileOf(document),
      hash: await sha256(text),
      size: text.length,
      deps: [],
    };
  }
  const options: AssetOptions = {
    manifest: { type: "assetManifest", formatVersion: 3, importer: 1, assets },
    source: {
      description: "memory",
      fetch(file: string): Promise<ArrayBuffer> {
        const text = files.get(file);
        if (text === undefined) return Promise.reject(new Error(`no file ${file}`));
        return Promise.resolve(new TextEncoder().encode(text).buffer as ArrayBuffer);
      },
    },
  };
  return {
    assets: options,
    /** The content change the dev channel would send for a rewritten document. */
    async rewrite(document: Record<string, unknown>): Promise<ContentChange> {
      const text = JSON.stringify(document);
      files.set(fileOf(document), text);
      return { id: String(document.id), file: fileOf(document), hash: await sha256(text), text };
    },
  };
}

async function waitFor(game: HeadlessGame, condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    game.step(0);
  }
}

Deno.test("start() registers the Project's Recipes with origin project and skips broken ones", async () => {
  const content = await recipeContent([tallPine([5, 6.5]), BROKEN]);
  const game = createGame({ headless: true, assets: content.assets });
  await game.start();
  await game.loadAutomation();
  try {
    const recipes = game.generation.recipes;
    assert(recipes.has("tree.tall-pine"));
    assertEquals(recipes.originOf("tree.tall-pine"), "project");
    assertEquals(recipes.originOf("tree.cone-fir"), "engine");
    assertEquals(recipes.has("rock.broken"), false);
    const codes = game.automation!.errors().map((entry) => entry.code);
    assert(codes.includes("TAE7201"), `codes: ${codes.join(", ")}`);
    // No code: it runs like any Generator Preset.
    const output = await game.generation.run("tree.tall-pine", { seed: 3 });
    assertEquals(output.meshes.length, 1);
  } finally {
    game.stop();
  }
});

Deno.test("a changed Recipe is registered again and a removed one unregistered", async () => {
  const content = await recipeContent([tallPine([5, 6.5])]);
  const game = createGame({ headless: true, assets: content.assets });
  await game.start();
  await game.loadAutomation();
  try {
    const recipes = game.generation.recipes;
    const seams = assetRegistrySeams(game.assets);
    const before = recipes.revision;
    await seams.applyContentChange(await content.rewrite(tallPine(7)));
    await waitFor(game, () => recipes.get("tree.tall-pine").params.height === 7);
    assertEquals(recipes.get("tree.tall-pine").params.height, 7);
    assert(recipes.revision > before);

    // The same document again changes nothing.
    const unchanged = recipes.revision;
    await seams.applyContentChange(await content.rewrite(tallPine(7)));
    await waitFor(game, () => false);
    assertEquals(recipes.revision, unchanged);

    const file = game.assets.manifest.entry("recipe.tree-tall-pine")!.file;
    await seams.applyContentChange({ id: "recipe.tree-tall-pine", file, hash: "", removed: true });
    await waitFor(game, () => !recipes.has("tree.tall-pine"));
    assertEquals(recipes.has("tree.tall-pine"), false);
  } finally {
    game.stop();
  }
});
