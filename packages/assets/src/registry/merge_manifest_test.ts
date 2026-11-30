/**
 * `AssetRegistry.mergeManifest` (M08 §14.2): uploads load from their own source, base IDs win
 * (one warning per ID), merged entries survive a replaced base manifest, and the server's uploads
 * manifest shape validates.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError, ToyArtError } from "@toyart/core";
import { createAssetRegistry } from "./asset_registry.ts";
import { entryFor, manifestOf, memorySource, recordingLoader } from "./test_support.ts";

/** Wait for queued promise continuations. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const BLOB = "blobs/sha256-" + "ab".repeat(32);

async function setup() {
  const base = memorySource({ "imported/texture.wood.png": "wood" });
  const uploads = memorySource({ [BLOB]: "upload" });
  const registry = createAssetRegistry({
    source: base,
    manifest: manifestOf({
      "texture.wood": await entryFor("texture", "imported/texture.wood.png", "wood"),
    }),
  });
  registry.registerLoader(recordingLoader("texture"));
  return { base, uploads, registry };
}

Deno.test("merged entries load from their own source; the base keeps its own", async () => {
  const { base, uploads, registry } = await setup();
  registry.mergeManifest(
    manifestOf({ "texture.crate": await entryFor("texture", BLOB, "upload") }),
    uploads,
  );
  await flush();
  assert(registry.has("texture.crate"));
  assert(registry.has("texture.wood"));
  const crate = registry.acquire<{ text: string }>("texture.crate");
  const wood = registry.acquire<{ text: string }>("texture.wood");
  assertEquals((await crate.ready).text, "upload");
  assertEquals((await wood.ready).text, "wood");
  assertEquals(uploads.fetched, [BLOB]);
  assertEquals(base.fetched, ["imported/texture.wood.png"]);
  crate.release();
  wood.release();
});

Deno.test("an ID of the base manifest is skipped with one warning", async () => {
  const { uploads, registry } = await setup();
  const clash = manifestOf({ "texture.wood": await entryFor("texture", BLOB, "upload") });
  const logs = captureLogs();
  try {
    registry.mergeManifest(clash, uploads);
    registry.mergeManifest(clash, uploads);
  } finally {
    logs.dispose();
  }
  const warnings = logs.records.filter((record) => record.level === "warn");
  assertEquals(warnings.length, 1);
  assert(String(warnings[0].message).includes("texture.wood"));
  assertEquals(registry.entry("texture.wood")?.file, "imported/texture.wood.png");
});

Deno.test("merged entries survive a replaced base manifest and can be replaced", async () => {
  const { uploads, registry } = await setup();
  registry.mergeManifest(
    manifestOf({ "texture.crate": await entryFor("texture", BLOB, "upload") }),
    uploads,
  );
  registry.setManifest(manifestOf({
    "texture.wood": await entryFor("texture", "imported/texture.wood.png", "wood"),
  }));
  await flush();
  assert(registry.has("texture.crate"));

  const other = "blobs/sha256-" + "cd".repeat(32);
  uploads.files.set(other, new TextEncoder().encode("again"));
  registry.mergeManifest(
    manifestOf({ "texture.crate": await entryFor("texture", other, "again") }),
    uploads,
  );
  await flush();
  const crate = registry.acquire<{ text: string }>("texture.crate");
  assertEquals((await crate.ready).text, "again");
  crate.release();
});

Deno.test("the server's uploads manifest validates; an invalid one is TAE7011", () => {
  const registry = createAssetRegistry();
  const aa = "aa".repeat(32);
  const bb = "bb".repeat(32);
  registry.mergeManifest({
    type: "assetManifest",
    formatVersion: 1,
    importer: 0,
    assets: {
      "mesh.a": {
        deps: [],
        file: `blobs/sha256-${aa}`,
        hash: `sha256-${aa}`,
        size: 1,
        type: "mesh",
      },
      "texture.b": {
        deps: [],
        file: `blobs/sha256-${bb}`,
        hash: `sha256-${bb}`,
        meta: { colorSpace: "srgb", format: "jpg", height: 3, mipmaps: true, width: 4 },
        size: 2,
        type: "texture",
      },
    },
  }, memorySource());
  assertEquals(registry.entry("texture.b")?.file, `blobs/sha256-${bb}`);
  const error = assertThrows(
    () =>
      registry.mergeManifest(
        manifestOf({
          "texture.x": { type: "texture", file: "/abs", hash: "x", size: 1, deps: [] },
        }),
        memorySource(),
      ),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7011"), error.code);
});
