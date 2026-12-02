/**
 * `procgen:bake` (PROC-17, M11 §14.2; exit criterion 7, tool half): the CLI bakes `house.cottage`
 * and `tree.round-oak`, `--verify` passes on the bakes and fails on a tampered one, and the baked
 * GLBs import into a temp Project with `assets:import` (the mesh rules pass).
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { MeshMeta } from "@toyart/assets";
import { readBakeMetadata, verifyBake } from "@toyart/procgen/generators";
import { importProject } from "../assets/import_project.ts";
import { REPOSITORY_ROOT } from "../assets/projects.ts";
import { createFixtureProject, removeFixture } from "../assets/test_fixtures.ts";
import { parseBakeArgs, runBake } from "./bake.ts";
import { bakeRecipe, parseOverrides } from "./bake_recipe.ts";
import { shippedProcgenContext } from "./procgen_context.ts";

/** `env-` names (naming table) carry no triangle budget; a cottage has about 9 000 triangles. */
const BAKED = [
  { recipe: "house.cottage", file: "source/env-house-cottage.glb", seed: 1234 },
  { recipe: "tree.round-oak", file: "source/env-tree-round-oak.glb", seed: 77 },
] as const;

/**
 * The only import warning a bake may raise: the encoder keeps TEXCOORD_0 unquantized because
 * generated UVs are in meters (tiling), outside [0, 1].
 */
const ALLOWED_WARNING = /^- gltf-transform: quantize: Skipping TEXCOORD_0; out of \[0,1\] range\.$/;

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

Deno.test("baked house.cottage and tree.round-oak verify and import into a temp Project", async () => {
  const fixture = await createFixtureProject({});
  try {
    for (const { recipe, file, seed } of BAKED) {
      const out = new URL(file, fixture.contentRoot);
      const path = decodeURIComponent(out.pathname).replace(/^\/([A-Za-z]:)/, "$1");
      assertEquals(await runBake([recipe, "--seed", String(seed), "--out", path]), 0, recipe);
      const metadata = readBakeMetadata(await Deno.readFile(out));
      assertEquals([metadata.recipe, metadata.seed, metadata.generatorVersion], [recipe, seed, 1]);
      assertEquals(await runBake(["--verify", path]), 0, `${recipe} regenerates identically`);
    }
    const report = await importProject(fixture.project, {
      check: false,
      migrate: false,
      schemasRoot: REPOSITORY_ROOT,
    });
    assertEquals(report.errors.map((error) => error.message), []);
    const problems = report.warnings.flatMap((warning) =>
      warning.message.split("\n").filter((line) => line.startsWith("- "))
    );
    assertEquals(problems.filter((line) => !ALLOWED_WARNING.test(line)), []);
    assertEquals(Object.keys(report.manifest.assets).sort(), [
      "mesh.env-house-cottage",
      "mesh.env-tree-round-oak",
    ]);
    const meta = report.manifest.assets["mesh.env-house-cottage"].meta as MeshMeta;
    assert(meta.materials.length > 1, "one material per (family, Palette Slot)");
    assert(meta.materials.every((material) => !material.color.startsWith("#")), "slots, not hex");
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("--verify fails with exit 1 when the recorded mesh hash does not match", async () => {
  const folder = await Deno.makeTempDir({ prefix: "toyart-procgen-bake-" });
  try {
    const { glb, metadata } = bakeRecipe(shippedProcgenContext(), "rock.boulder", 5);
    // Overwrite the recorded hash in place (same length, so the JSON chunk keeps its size).
    const tampered = glb.slice();
    const at = indexOfBytes(tampered, new TextEncoder().encode(`"${metadata.meshHash}"`));
    assert(at > 0, "the hash is in the JSON chunk");
    tampered.fill("0".charCodeAt(0), at + 1, at + 1 + metadata.meshHash.length);
    await Deno.writeFile(`${folder}/rock.glb`, tampered);
    assertEquals(await runBake(["--verify", `${folder}/rock.glb`]), 1);
    await Deno.writeFile(`${folder}/broken.glb`, new Uint8Array([1, 2, 3]));
    assertEquals(await runBake(["--verify", `${folder}/broken.glb`]), 1, "TAE7914");
  } finally {
    await Deno.remove(folder, { recursive: true });
  }
});

Deno.test("--override values reach the resolved params", () => {
  const context = shippedProcgenContext();
  const tall = bakeRecipe(context, "tree.round-oak", 9, { height: 3.5 });
  const short = bakeRecipe(context, "tree.round-oak", 9, { height: 2.9 });
  assertEquals(tall.metadata.params.height, 3.5);
  assert(tall.metadata.meshHash !== short.metadata.meshHash, "the override changes the mesh");
  assert(verifyBake(tall.glb, context.generators).ok, "an overridden bake regenerates");
  assertEquals(tall.metadata.recipes.map((recipe) => recipe.name), ["tree.round-oak"]);
});

Deno.test("only single mesh Recipes bake (TAE7904 for points)", () => {
  assertThrows(() => bakeRecipe(shippedProcgenContext(), "scatter.meadow", 1), Error, "TAE7904");
  assertThrows(() => bakeRecipe(shippedProcgenContext(), "tree.nope", 1), Error, "TAE7905");
});

Deno.test("parseOverrides reads JSON values and falls back to strings", () => {
  assertEquals(parseOverrides(["height=3.2", "canopyShape=cone", "flag=true", "r=[1,2]"]), {
    height: 3.2,
    canopyShape: "cone",
    flag: true,
    r: [1, 2],
  });
  assertThrows(() => parseOverrides(["height"]), Error, "key=value");
});

Deno.test("parseBakeArgs reads both forms of §14.2 and refuses the rest", () => {
  assertEquals(
    parseBakeArgs([
      "house.cottage",
      "--seed",
      "7",
      "--override",
      "floors=2",
      "--override=kit=kit.cottage",
      "--out",
      "a.glb",
      "--project",
      "apps/demo",
    ]),
    {
      kind: "bake",
      recipe: "house.cottage",
      seed: 7,
      overrides: { floors: 2, kit: "kit.cottage" },
      out: "a.glb",
      project: "apps/demo",
    },
  );
  assertEquals(parseBakeArgs(["--verify", "a.glb"]), {
    kind: "verify",
    file: "a.glb",
    project: undefined,
  });
  assertThrows(() => parseBakeArgs(["house.cottage", "--out", "a.glb"]), Error, "--seed");
  assertThrows(() => parseBakeArgs(["house.cottage", "--seed", "1"]), Error, "--out");
  assertThrows(() => parseBakeArgs(["house.cottage", "--seed", "1", "--out", "a.png"]), Error);
  assertThrows(() => parseBakeArgs(["--verify", "a.glb", "--seed", "1"]), Error, "--verify");
  assertThrows(() => parseBakeArgs([]), Error, "Recipe");
});

Deno.test("a usage error exits 2", async () => {
  assertEquals(await runBake(["--nope"]), 2);
});

Deno.test("an empty, blank or non-decimal --seed is a usage error, not seed 0", async () => {
  for (const seed of [["--seed="], ["--seed", " "], ["--seed", "0x10"], ["--seed", "1e3"]]) {
    const args = ["tree.round-oak", ...seed, "--out", "x.glb"];
    assertThrows(() => parseBakeArgs(args), Error, "--seed");
    assertEquals(await runBake(args), 2);
  }
});

Deno.test("--verify refuses --out instead of dropping it", async () => {
  const args = ["--verify", "a.glb", "--out", "x.glb"];
  assertThrows(() => parseBakeArgs(args), Error, "--verify takes only the GLB path");
  assertEquals(await runBake(args), 2);
});

Deno.test("a missing GLB or Project folder exits 1 instead of rejecting", async () => {
  const folder = await Deno.makeTempDir({ prefix: "toyart-procgen-bake-missing-" });
  try {
    assertEquals(await runBake(["--verify", `${folder}/missing.glb`]), 1);
    const project = `${folder}/no-such-project`;
    assertEquals(
      await runBake([
        "tree.round-oak",
        "--seed",
        "1",
        "--out",
        `${folder}/x.glb`,
        "--project",
        project,
      ]),
      1,
    );
    assertEquals(await runBake(["--verify", `${folder}/missing.glb`, "--project", project]), 1);
  } finally {
    await Deno.remove(folder, { recursive: true });
  }
});
