/**
 * `procgen:preview` (DEV-24, M11 §14.1; exit criterion 2, second half): deterministic contact
 * sheets, the `.json` sidecar, every flag, `--all`, Generator names, step Recipes, `--glb` and
 * `--project`.
 */

import { assert, assertEquals, assertNotEquals, assertRejects, assertThrows } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { createRecipeLibrary, objectSeed, type RecipeDocument } from "@toyart/procgen";
import { readBakeMetadata, SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { decodePng } from "../visual/png_decode.ts";
import { createFixtureProject, removeFixture } from "../assets/test_fixtures.ts";
import { projectProcgenContext, shippedProcgenContext } from "./procgen_context.ts";
import {
  parsePreviewArgs,
  PREVIEW_DEFAULTS,
  type PreviewOptions,
  previewSheet,
  runPreview,
} from "./preview.ts";
import { KIT_PREVIEW_SIDES, previewScene } from "./preview_scene.ts";
import { SHEET_GUTTER } from "./contact_sheet.ts";

const SMALL: PreviewOptions = { ...PREVIEW_DEFAULTS, count: 4, size: 48 };

Deno.test("the same input gives the same PNG bytes (tree.round-oak, house.cottage)", async () => {
  for (const name of ["tree.round-oak", "house.cottage"]) {
    const a = await previewSheet(shippedProcgenContext(), name, SMALL);
    const b = await previewSheet(shippedProcgenContext(), name, SMALL);
    assertEquals(a.png, b.png, name);
    assertEquals(a.sidecar, b.sidecar, name);
  }
});

Deno.test("a sheet has count cells of size px, one seed per cell, and a sidecar", async () => {
  const sheet = await previewSheet(shippedProcgenContext(), "tree.round-oak", SMALL);
  const image = await decodePng(sheet.png);
  assertEquals(image.width, 2 * 48 + 3 * SHEET_GUTTER);
  assertEquals(image.height, 2 * 48 + 3 * SHEET_GUTTER);
  assertEquals(sheet.sidecar.name, "tree.round-oak");
  assertEquals(sheet.sidecar.generator, "plant");
  assertEquals(sheet.sidecar.generatorVersion, 2);
  assertEquals(sheet.sidecar.seeds, [0, 1, 2, 3].map((i) => objectSeed(42, i)));
  assertEquals(sheet.sidecar.triangles.length, 4);
  assert(sheet.sidecar.triangles.every((count) => count > 0));
  assertEquals(sheet.sidecar.hashes.length, 4);
  assert(new Set(sheet.sidecar.hashes).size > 1, "different seeds give different trees");
  assertEquals(sheet.glbs.size, 0);
});

Deno.test("seed and style change the sheet", async () => {
  const base = await previewSheet(shippedProcgenContext(), "rock.boulder", SMALL);
  const seeded = await previewSheet(shippedProcgenContext(), "rock.boulder", { ...SMALL, seed: 7 });
  const storybook = await previewSheet(shippedProcgenContext(), "rock.boulder", {
    ...SMALL,
    style: "storybook",
  });
  assertNotEquals(base.sidecar.hashes, seeded.sidecar.hashes);
  assertEquals(base.sidecar.hashes, storybook.sidecar.hashes, "the style recolors only");
  assertNotEquals(base.png, storybook.png);
});

Deno.test("a Generator name previews with default params", async () => {
  const sheet = await previewSheet(shippedProcgenContext(), "toyPrimitive", SMALL);
  assertEquals(sheet.name, "toyPrimitive");
  assertEquals(sheet.sidecar.generator, "toyPrimitive");
  assert(sheet.sidecar.triangles[0] > 0);
});

Deno.test("an unknown name is TAE7905 and a data-only Generator is TAE7904", async () => {
  await assertRejects(() => previewSheet(shippedProcgenContext(), "tree.nope", SMALL), "TAE7905");
  await assertRejects(
    () => previewSheet(shippedProcgenContext(), "cutoutOutline", SMALL),
    "TAE7904",
  );
});

Deno.test("Kit Set cells show the auto-tiled shapes", () => {
  const context = shippedProcgenContext();
  const hashes = KIT_PREVIEW_SIDES.map((_, cell) =>
    previewScene(context, "kit.hedge", objectSeed(42, cell), cell).hash
  );
  assertEquals(new Set(hashes).size, KIT_PREVIEW_SIDES.length);
});

Deno.test("points and step Recipes are previewed as a top view", async () => {
  const meadow = previewScene(shippedProcgenContext(), "scatter.meadow", 1);
  assertEquals(meadow.view, "top");
  assertEquals(meadow.triangles, 0);
  const village: RecipeDocument = {
    type: "recipe",
    formatVersion: 1,
    name: "village.preview-test",
    doc: "Test: trees and rocks on scatter points.",
    tags: ["test"],
    generator: null,
    generatorVersion: null,
    extends: null,
    seed: null,
    params: {},
    steps: [{
      id: "trees",
      side: "cosmetic",
      generator: "decorScatter",
      generatorVersion: 1,
      params: { minDistance: 6, margin: 1 },
      input: { points: null, avoid: [] },
      place: [
        { recipe: "tree.lollipop", weight: 2, variants: 2, variation: {} },
        { recipe: "rock.boulder", weight: 1, variants: 1, variation: {} },
      ],
    }],
  };
  const context = {
    ...shippedProcgenContext(),
    library: createRecipeLibrary([...SHIPPED_RECIPES, village]),
  };
  const scene = previewScene(context, "village.preview-test", 3);
  assertEquals(scene.view, "top");
  assertEquals(scene.items.length, 3, "two tree variants and one rock");
  assert(scene.triangles > 1000, String(scene.triangles));
  const sheet = await previewSheet(context, "village.preview-test", { ...SMALL, count: 1 });
  assertEquals(sheet.sidecar.generator, null);
  assertEquals(sheet.sidecar.generatorVersion, null);
});

Deno.test("--glb bakes one GLB per cell seed with Bake Metadata", async () => {
  const sheet = await previewSheet(shippedProcgenContext(), "rock.pebble-cluster", {
    ...SMALL,
    count: 2,
    glb: true,
  });
  assertEquals(
    [...sheet.glbs.keys()],
    sheet.sidecar.seeds.map((s) => `rock.pebble-cluster.${s}.glb`),
  );
  sheet.sidecar.seeds.forEach((seed, cell) => {
    const metadata = readBakeMetadata(sheet.glbs.get(`rock.pebble-cluster.${seed}.glb`)!);
    assertEquals(metadata.seed, seed);
    assertEquals(metadata.meshHash, sheet.sidecar.hashes[cell]);
  });
});

Deno.test("--project previews the Project's own Recipes", async () => {
  const tallPine = {
    $schema: "../schemas/recipe.schema.json",
    id: "recipe.tree-tall-pine",
    ...SHIPPED_RECIPES.find((recipe) => recipe.name === "tree.cone-fir")!,
    name: "tree.tall-pine",
    doc: "A tall, narrow fir.",
    extends: "tree.cone-fir",
    params: { height: [5, 6] },
  };
  const fixture = await createFixtureProject({
    "recipes/tree.tall-pine.recipe.json": formatDocument(tallPine as never),
  });
  const context = await projectProcgenContext(fixture.project);
  try {
    assertEquals(context.projectRecipes.map((recipe) => recipe.name), ["tree.tall-pine"]);
    const sheet = await previewSheet(context, "tree.tall-pine", SMALL);
    assertEquals(sheet.sidecar.generator, "plant");
  } finally {
    context.dispose();
    await removeFixture(fixture);
  }
});

Deno.test("parsePreviewArgs reads every flag of §14.1 and refuses the rest", () => {
  assertEquals(parsePreviewArgs(["tree.round-oak"]), {
    target: "tree.round-oak",
    all: false,
    out: PREVIEW_DEFAULTS.out,
    project: undefined,
    options: { seed: 42, count: 9, size: 256, style: "diorama", glb: false },
  });
  const full = parsePreviewArgs([
    "rock",
    "--seed",
    "7",
    "--count=4",
    "--style",
    "storybook",
    "--size",
    "128",
    "--out",
    "x",
    "--glb",
    "--project",
    "apps/demo",
  ]);
  assertEquals(full.options, { seed: 7, count: 4, size: 128, style: "storybook", glb: true });
  assertEquals([full.out, full.project], ["x", "apps/demo"]);
  assertEquals(parsePreviewArgs(["--all", "--out", "o"]).all, true);
  assertThrows(() => parsePreviewArgs([]), Error, "--all");
  assertThrows(() => parsePreviewArgs(["--all", "tree.round-oak"]), Error, "--all");
  assertThrows(() => parsePreviewArgs(["a", "--style", "neon"]), Error, "--style");
  assertThrows(() => parsePreviewArgs(["a", "--count", "0"]), Error, "--count");
  assertThrows(() => parsePreviewArgs(["a", "--seed"]), Error, "needs a value");
  assertThrows(() => parsePreviewArgs(["a", "--fast"]), Error, "unknown option");
});

Deno.test("--all writes one PNG and one .json per shipped Recipe", async () => {
  const out = await Deno.makeTempDir({ prefix: "toyart-procgen-preview-" });
  try {
    const code = await runPreview(["--all", "--out", out, "--count", "1", "--size", "32"]);
    assertEquals(code, 0);
    const files = [...Deno.readDirSync(out)].map((entry) => entry.name).sort();
    const expected = SHIPPED_RECIPES.flatMap((recipe) => [
      `${recipe.name}.json`,
      `${recipe.name}.png`,
    ]).sort();
    assertEquals(files, expected);
    const sidecar = JSON.parse(await Deno.readTextFile(`${out}/house.cottage.json`));
    assertEquals(Object.keys(sidecar), [
      "name",
      "generator",
      "generatorVersion",
      "seeds",
      "triangles",
      "hashes",
    ]);
    assertEquals(await runPreview([]), 2, "usage error");
    assertEquals(await runPreview(["tree.nope", "--out", out]), 1, "unknown Recipe");
  } finally {
    await Deno.remove(out, { recursive: true });
  }
});

Deno.test("an empty, blank or non-decimal integer option is a usage error", async () => {
  for (const option of [["--seed="], ["--seed", " "], ["--count=0x4"], ["--size", "1e2"]]) {
    const args = ["tree.round-oak", ...option];
    assertThrows(() => parsePreviewArgs(args), Error, "must be an integer");
    assertEquals(await runPreview(args), 2);
  }
});

Deno.test("a missing --project folder exits 1 instead of rejecting", async () => {
  const folder = await Deno.makeTempDir({ prefix: "toyart-procgen-preview-missing-" });
  try {
    const args = ["tree.round-oak", "--out", folder, "--project", `${folder}/no-such-project`];
    assertEquals(await runPreview(args), 1);
  } finally {
    await Deno.remove(folder, { recursive: true });
  }
});
