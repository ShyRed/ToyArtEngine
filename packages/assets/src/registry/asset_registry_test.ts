/**
 * The Asset registry (AST-01, AST-03/04 seam, AST-07, AST-13, M04 §10.5): acquire by Asset ID,
 * aliases, unknown IDs, headless entries, documents, loaders and manifest changes that reload
 * acquired Assets in place.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertStrictEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError, type ToyArtError } from "@toyart/core";
import { fileAssetSource } from "../sources/file_source.ts";
import { createAssetRegistry } from "./asset_registry.ts";
import { assetRegistrySeams } from "./registry_seams.ts";
import {
  bytesOf,
  entryFor,
  manifestOf,
  memorySource,
  noteFormat,
  noteText,
  recordingLoader,
} from "./test_support.ts";

/** Codes of the captured log records. */
function codes(records: readonly { readonly code?: string }[]): string[] {
  return records.map((record) => record.code ?? "").filter((code) => code !== "");
}

/** Wait for queued promise continuations. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("acquire of a mesh without a loader resolves to its manifest entry at once (headless)", async () => {
  const entry = await entryFor("mesh", "imported/mesh.toy-car.glb", "glb");
  const registry = createAssetRegistry({ manifest: manifestOf({ "mesh.toy-car": entry }) });
  assert(registry.has("mesh.toy-car"));
  assertEquals(registry.entry("mesh.toy-car"), entry);
  const handle = registry.acquire("mesh.toy-car");
  assertEquals([handle.id, handle.type, handle.status], ["mesh.toy-car", "mesh", "ready"]);
  assertEquals(handle.value, entry);
  assertEquals(await handle.ready, entry);
  handle.release();
});

Deno.test("an unknown ID gives a failed handle with TAE7001 (did-you-mean), logged once per ID", async () => {
  const entry = await entryFor("mesh", "imported/mesh.toy-car.glb", "glb");
  const registry = createAssetRegistry({ manifest: manifestOf({ "mesh.toy-car": entry }) });
  const logs = captureLogs();
  try {
    const first = registry.acquire("mesh.toy-cat");
    const second = registry.acquire("mesh.toy-cat");
    assertEquals(first.status, "failed");
    assert(isToyArtError(first.error, "TAE7001"));
    assertEquals(first.error.details.candidates, ["mesh.toy-car"]);
    await assertRejects(() => first.ready);
    assertEquals(codes(logs.records), ["TAE7001"]);
    first.release();
    second.release();
  } finally {
    logs.dispose();
  }
});

Deno.test("an alias resolves to the current ID with one TAE7013 warning per alias", async () => {
  const entry = await entryFor("mesh", "imported/mesh.toy-car.glb", "glb", {
    aliases: ["mesh.old-car"],
  });
  const registry = createAssetRegistry({ manifest: manifestOf({ "mesh.toy-car": entry }) });
  const logs = captureLogs();
  try {
    const a = registry.acquire("mesh.old-car");
    const b = registry.acquire("mesh.old-car");
    assertEquals([a.id, a.status], ["mesh.toy-car", "ready"]);
    assert(registry.has("mesh.old-car"));
    assertEquals(codes(logs.records), ["TAE7013"]);
    assertEquals(assetRegistrySeams(registry).assets()[0].refs, 2);
    a.release();
    b.release();
  } finally {
    logs.dispose();
  }
});

Deno.test("documents load through the built-in loader: fetched, validated, frozen; loadedDocument", async () => {
  const text = noteText("data.hello", "hi");
  const source = memorySource({ "notes/hello.note.json": text });
  const registry = createAssetRegistry({
    source,
    manifest: manifestOf({ "data.hello": await entryFor("data", "notes/hello.note.json", text) }),
  });
  registry.formats.register(noteFormat);
  assertEquals(registry.loadedDocument("data.hello"), undefined);
  const document = await registry.document<{ type: string; formatVersion: number; text: string }>(
    "data.hello",
  );
  assertEquals(document.text, "hi");
  assert(Object.isFrozen(document));
  assertStrictEquals(registry.loadedDocument("data.hello"), document); // until the end of the Frame
  assertEquals(registry.stats().bytes.data, bytesOf(text).byteLength);
  assertEquals(assetRegistrySeams(registry).endFrame(), 1);
  assertEquals(registry.loadedDocument("data.hello"), undefined);
  assertEquals(registry.stats().bytes.data, 0);
});

Deno.test("document() rejects a non-document Asset with TAE7005 and an unknown ID with TAE7001", async () => {
  const registry = createAssetRegistry({
    manifest: manifestOf({ "mesh.toy": await entryFor("mesh", "imported/mesh.toy.glb", "x") }),
  });
  const logs = captureLogs();
  try {
    const wrong = await assertRejects(() => registry.document("mesh.toy")) as ToyArtError;
    assert(isToyArtError(wrong, "TAE7005"));
    const unknown = await assertRejects(() => registry.document("level.nope")) as ToyArtError;
    assert(isToyArtError(unknown, "TAE7001"));
  } finally {
    logs.dispose();
  }
});

Deno.test("registerLoader: TAE7006 for a type that has a loader (documents included); stats lists loaders", () => {
  const registry = createAssetRegistry();
  registry.registerLoader(recordingLoader("mesh"));
  assert(
    isToyArtError(assertThrows(() => registry.registerLoader(recordingLoader("mesh"))), "TAE7006"),
  );
  assert(
    isToyArtError(assertThrows(() => registry.registerLoader(recordingLoader("level"))), "TAE7006"),
  );
  assertEquals(registry.stats().loaders, [
    "animationGraph",
    "data",
    "dataTable",
    "dialogue",
    "level",
    "mesh",
    "prefab",
    "recipe",
    "worldTransformation",
  ]);
});

Deno.test("a registered loader loads bytes from the source; it takes over entry-valued handles", async () => {
  const source = memorySource({ "imported/mesh.toy.glb": "mesh-bytes" });
  const registry = createAssetRegistry({
    source,
    manifest: manifestOf({
      "mesh.toy": await entryFor("mesh", "imported/mesh.toy.glb", "mesh-bytes"),
    }),
  });
  const early = registry.acquire<unknown>("mesh.toy"); // before render registers its loaders
  assertEquals([early.status, early.version], ["ready", 1]);
  const loader = recordingLoader("mesh", 4096);
  registry.registerLoader(loader);
  const value = await early.ready as { text: string };
  assertEquals(value.text, "mesh-bytes");
  assertEquals([early.status, early.version], ["ready", 2]);
  assertEquals(registry.stats().bytes.mesh, 4096);
  early.release();
});

Deno.test("a failed handle turns ready when a manifest change adds its Asset (version bump, onChange after load)", async () => {
  const registry = createAssetRegistry();
  const changes: string[] = [];
  registry.onChange((change) => changes.push(`${change.kind}:${change.id}:${handle.status}`));
  const logs = captureLogs();
  const handle = registry.acquire("mesh.prop-new");
  logs.dispose();
  assertEquals(handle.status, "failed");
  registry.registerEntry(
    "mesh.prop-new",
    await entryFor("mesh", "imported/mesh.prop-new.glb", "x"),
  );
  await flush();
  assertEquals([handle.status, handle.version], ["ready", 1]);
  assertEquals(changes, ["added:mesh.prop-new:ready"]);
  handle.release();
});

Deno.test("setManifest with a changed hash reloads an acquired Asset in place and disposes the old value", async () => {
  const source = memorySource({ "imported/mesh.toy.glb": "v1" });
  const loader = recordingLoader("mesh");
  const registry = createAssetRegistry({
    source,
    manifest: manifestOf({ "mesh.toy": await entryFor("mesh", "imported/mesh.toy.glb", "v1") }),
  });
  registry.registerLoader(loader);
  const handle = registry.acquire<{ text: string }>("mesh.toy");
  await handle.ready;
  const seen: string[] = [];
  registry.onChange((change) => seen.push(`${change.kind}:${handle.value?.text}`));
  source.files.set("imported/mesh.toy.glb", bytesOf("v2"));
  registry.setManifest(
    manifestOf({ "mesh.toy": await entryFor("mesh", "imported/mesh.toy.glb", "v2") }),
  );
  assertEquals(handle.value?.text, "v1"); // the old value stays until the new one is ready
  assertEquals((await handle.ready).text, "v2");
  assertEquals([handle.version, loader.disposed], [2, [1]]);
  assertEquals(seen, ["changed:v2"]);
  handle.release();
});

Deno.test("a configured manifest path is fetched through the source; ready resolves; TAE7011 for a bad manifest", async () => {
  const entry = await entryFor("mesh", "imported/mesh.toy.glb", "x");
  const good = memorySource({
    "assets.manifest.json": JSON.stringify(manifestOf({ "mesh.toy": entry })),
  });
  const registry = createAssetRegistry({ source: good, manifest: "assets.manifest.json" });
  const early = registry.acquire("mesh.toy"); // acquired before the manifest arrived
  await registry.ready;
  assert(registry.has("mesh.toy"));
  assertEquals(await early.ready, entry);
  const bad = memorySource({
    "assets.manifest.json": JSON.stringify(
      manifestOf({ "mesh.toy": { ...entry, file: "../x.glb" } }),
    ),
  });
  const error = await assertRejects(() =>
    createAssetRegistry({ source: bad, manifest: "assets.manifest.json" }).ready
  ) as ToyArtError;
  assert(isToyArtError(error, "TAE7011"));
  assertEquals(error.problems[0].path, "assets.mesh.toy.file");
});

Deno.test("dev hash verification: a stale file fails with TAE7003 naming TAE7007", async () => {
  const source = memorySource({ "imported/mesh.toy.glb": "new bytes" });
  const registry = createAssetRegistry({
    source,
    verifyHashes: true,
    manifest: manifestOf({
      "mesh.toy": await entryFor("mesh", "imported/mesh.toy.glb", "old bytes"),
    }),
  });
  registry.registerLoader(recordingLoader("mesh"));
  const logs = captureLogs();
  try {
    const handle = registry.acquire("mesh.toy");
    await assertRejects(() => handle.ready);
    assert(isToyArtError(handle.error, "TAE7003"));
    assert(String(handle.error.details.cause).includes("TAE7007"));
    assertEquals(codes(logs.records), ["TAE7003"]);
    handle.release();
  } finally {
    logs.dispose();
  }
});

Deno.test("a loader error fails the handle with TAE7003 { id, file, cause }; no source is TAE7003 too", async () => {
  const loader = recordingLoader("texture");
  loader.failNext = "decoder exploded";
  const entry = await entryFor("texture", "imported/texture.felt.ktx2", "k");
  const registry = createAssetRegistry({
    source: memorySource({ "imported/texture.felt.ktx2": "k" }),
    manifest: manifestOf({ "texture.felt": entry }),
  });
  registry.registerLoader(loader);
  const logs = captureLogs();
  try {
    const handle = registry.acquire("texture.felt");
    await assertRejects(() => handle.ready);
    assertEquals(handle.error?.details, {
      id: "texture.felt",
      file: "imported/texture.felt.ktx2",
      cause: "decoder exploded",
    });
    const sourceless = createAssetRegistry({ manifest: manifestOf({ "texture.felt": entry }) });
    sourceless.registerLoader(recordingLoader("texture"));
    const other = sourceless.acquire("texture.felt");
    await assertRejects(() => other.ready);
    assert(isToyArtError(other.error, "TAE7003"));
  } finally {
    logs.dispose();
  }
});

Deno.test("headless: a manifest path through fileAssetSource loads documents and mesh entries (hashes verified)", async () => {
  const dir = (await Deno.makeTempDir({ prefix: "toyart-registry-" })).replaceAll("\\", "/");
  try {
    const text = noteText("data.hello", "from disk");
    await Deno.mkdir(`${dir}/notes`);
    await Deno.writeTextFile(`${dir}/notes/hello.note.json`, text);
    const manifest = manifestOf({
      "data.hello": await entryFor("data", "notes/hello.note.json", text),
      "mesh.toy": await entryFor("mesh", "imported/mesh.toy.glb", "not fetched headless"),
    });
    await Deno.writeTextFile(`${dir}/assets.manifest.json`, JSON.stringify(manifest));
    const root = new URL(`file://${dir.startsWith("/") ? "" : "/"}${dir}/`);
    const registry = createAssetRegistry({
      source: fileAssetSource(root),
      manifest: "assets.manifest.json",
    });
    registry.formats.register(noteFormat);
    await registry.ready;
    const note = await registry.document<{ type: string; formatVersion: number; text: string }>(
      "data.hello",
    );
    assertEquals(note.text, "from disk");
    const mesh = registry.acquire("mesh.toy");
    assertEquals(mesh.status, "ready");
    mesh.release();
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
