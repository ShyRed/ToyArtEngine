/**
 * Plugin "assets" (M04 §10.5, §14.1): the Resource exists with the manifest and sidecar formats,
 * the Plugin's load awaits the configured manifest (and fails the load on a bad one), and documents
 * validate against the Game's Component registry.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createSimulation, definePlugin, isToyArtError, type RegistryView } from "@toyart/core";
import { createAssetsPlugin } from "./assets_plugin.ts";
import { defineDocumentFormat } from "./documents/document_format.ts";
import { entryFor, manifestOf, memorySource } from "./registry/test_support.ts";

Deno.test("the assets Plugin registers its formats and its load awaits the manifest", async () => {
  const entry = await entryFor("mesh", "imported/mesh.toy.glb", "x");
  const source = memorySource({
    "assets.manifest.json": JSON.stringify(manifestOf({ "mesh.toy": entry })),
  });
  source.delayMs = 5;
  const sim = createSimulation({
    plugins: [createAssetsPlugin({ source, manifest: "assets.manifest.json" })],
  });
  try {
    const assets = sim.world.resource("assets");
    assertEquals(assets.formats.list().map((format) => format.type), [
      "assetManifest",
      "assetSidecar",
    ]);
    assert(!assets.has("mesh.toy"));
    await sim.load();
    assert(assets.has("mesh.toy"));
  } finally {
    sim.dispose();
  }
});

Deno.test("a manifest that cannot be read fails the Plugin load (TAE7003)", async () => {
  const sim = createSimulation({
    plugins: [createAssetsPlugin({ source: memorySource(), manifest: "assets.manifest.json" })],
  });
  try {
    assert(isToyArtError(await assertRejects(() => sim.load()), "TAE7003"));
  } finally {
    sim.dispose();
  }
});

Deno.test("documents are validated with the Game's Component registry", async () => {
  let seen: RegistryView | null = null;
  const probe = defineDocumentFormat<{ readonly n: number }>({
    type: "test.probe",
    formatVersion: 1,
    doc: "Records the registry it was validated with.",
    assetType: "data",
    fileSuffix: ".probe.json",
    fields: {},
    migrations: [],
    validate(_body, ctx) {
      seen = ctx.registry;
    },
  });
  const text = JSON.stringify({ type: "test.probe", formatVersion: 1, id: "data.probe" });
  const plugin = definePlugin({
    name: "probe",
    setup(world) {
      world.resource("assets").formats.register(probe);
    },
  });
  const sim = createSimulation({
    plugins: [
      createAssetsPlugin({
        source: memorySource({ "p.probe.json": text }),
        manifest: manifestOf({ "data.probe": await entryFor("data", "p.probe.json", text) }),
      }),
      plugin,
    ],
  });
  try {
    await sim.load();
    await sim.world.resource("assets").document("data.probe");
    assert(seen === sim.registry);
  } finally {
    sim.dispose();
  }
});
