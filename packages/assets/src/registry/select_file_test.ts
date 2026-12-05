/**
 * `AssetLoader.selectFile` (M14 §4.4): the registry fetches the file the loader picks, verifies that
 * file's own hash (an alternate's `hash`), and fails with TAE7003 when the pick is not listed.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, isToyArtError, type ToyArtError } from "@toyart/core";
import { contentHash } from "../content_hash.ts";
import type { AssetManifestEntry } from "../manifest/manifest_format.ts";
import { createAssetRegistry } from "./asset_registry.ts";
import { selectAssetFile } from "./fetch_asset.ts";
import { bytesOf, entryFor, manifestOf, memorySource, recordingLoader } from "./test_support.ts";

/** An audio entry over `ogg` with one WAV alternate over `wav` (real hashes). */
async function squeakEntry(ogg: string, wav: string): Promise<AssetManifestEntry> {
  return await entryFor("audio", "imported/audio.squeak.ogg", ogg, {
    alternates: [{
      file: "imported/audio.squeak.wav",
      hash: await contentHash(bytesOf(wav)),
      size: bytesOf(wav).byteLength,
      mime: "audio/wav",
    }],
  });
}

Deno.test("selectAssetFile: no hook is the entry's file; an alternate brings its own hash", async () => {
  const entry = await squeakEntry("ogg", "wav");
  assertEquals(selectAssetFile("audio.squeak", entry, undefined), {
    file: entry.file,
    hash: entry.hash,
  });
  assertEquals(
    selectAssetFile("audio.squeak", entry, (e) => e.alternates![0].file),
    { file: "imported/audio.squeak.wav", hash: entry.alternates![0].hash },
  );
});

Deno.test("the registry fetches the selected alternate and verifies its hash", async () => {
  const source = memorySource({
    "imported/audio.squeak.ogg": "ogg",
    "imported/audio.squeak.wav": "wav",
  });
  const registry = createAssetRegistry({
    source,
    verifyHashes: true,
    manifest: manifestOf({ "audio.squeak": await squeakEntry("ogg", "wav") }),
  });
  const loader = recordingLoader("audio", 0);
  registry.registerLoader({
    ...loader,
    selectFile: (entry) => entry.alternates?.[0].file ?? entry.file,
  });
  const handle = registry.acquire<{ text: string }>("audio.squeak");
  assertEquals((await handle.ready).text, "wav");
  assertEquals(source.fetched, ["imported/audio.squeak.wav"]);
  handle.release();
});

Deno.test("a selected alternate whose bytes differ from its hash fails with TAE7003 (TAE7007)", async () => {
  const source = memorySource({ "imported/audio.squeak.wav": "tampered" });
  const registry = createAssetRegistry({
    source,
    verifyHashes: true,
    manifest: manifestOf({ "audio.squeak": await squeakEntry("ogg", "wav") }),
  });
  registry.registerLoader({
    ...recordingLoader("audio", 0),
    selectFile: (entry) => entry.alternates![0].file,
  });
  const logs = captureLogs();
  try {
    const handle = registry.acquire("audio.squeak");
    const error = await assertRejects(() => handle.ready) as ToyArtError;
    assert(isToyArtError(error, "TAE7003"));
    assertEquals(error.details.file, "imported/audio.squeak.wav");
    assert(String(error.details.cause).includes("TAE7007"));
    handle.release();
  } finally {
    logs.dispose();
  }
});

Deno.test("selectFile naming a file the entry does not list fails with TAE7003", async () => {
  const registry = createAssetRegistry({
    source: memorySource({ "imported/audio.squeak.ogg": "ogg" }),
    manifest: manifestOf({ "audio.squeak": await squeakEntry("ogg", "wav") }),
  });
  registry.registerLoader({ ...recordingLoader("audio", 0), selectFile: () => "imported/x.mp3" });
  const logs = captureLogs();
  try {
    const handle = registry.acquire("audio.squeak");
    const error = await assertRejects(() => handle.ready) as ToyArtError;
    assert(isToyArtError(error, "TAE7003"));
    assertEquals(error.details.file, "imported/x.mp3");
    handle.release();
  } finally {
    logs.dispose();
  }
});
