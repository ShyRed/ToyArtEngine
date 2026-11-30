import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createNetClient } from "../net_client.ts";
import { createFakeServer } from "../testing/fake_server.ts";

/** A signed-in client of a fake server and its uploads client for Project "toygame". */
async function signedIn() {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await client.auth.guest();
  return { server, assets: client.projectAssets("toygame") };
}

const BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0x10]);

Deno.test("upload sends the lower-cased file name and lists the Asset", async () => {
  const { server, assets } = await signedIn();
  const uploaded = await assets.upload(new Blob([BYTES]), "Wood-Crate.PNG", "texture.crate");
  assertEquals(uploaded.id, "texture.crate");
  assertEquals(uploaded.kind, "texture");
  assertEquals(uploaded.size, BYTES.length);
  const request = server.requestsTo("/api/projects/toygame/assets")[0];
  assertEquals(request.headers["x-toyart-file-name"], "wood-crate.png");
  assertEquals(request.headers["x-toyart-asset-id"], "texture.crate");
  assertEquals(request.bytes, BYTES);
  assertEquals((await assets.list()).map((asset) => asset.id), ["texture.crate"]);
});

Deno.test("the uploads manifest names blob files fetchFile reads with the token", async () => {
  const { server, assets } = await signedIn();
  const uploaded = await assets.upload(new Blob([BYTES]), "crate.png");
  const manifest = await assets.manifest();
  assertEquals(manifest.type, "assetManifest");
  const entry = manifest.assets[uploaded.id];
  assertEquals(entry.file, `blobs/sha256-${uploaded.sha256}`);
  assertEquals(entry.hash, `sha256-${uploaded.sha256}`);
  assertEquals(entry.meta?.format, "png");
  assertEquals(new Uint8Array(await assets.fetchFile(entry.file)), BYTES);
  const blob = server.requests.at(-1)!;
  assert(blob.headers["authorization"]?.startsWith("Bearer "));
  const outside = await assertRejects(() => assets.fetchFile("../account"));
  assert(isToyArtError(outside, "TAE8001"));
});

Deno.test("delete removes an upload; problems throw TAE8002", async () => {
  const { assets } = await signedIn();
  await assets.upload(new Blob([BYTES]), "crate.png");
  await assets.delete("texture.crate");
  assertEquals(await assets.list(), []);
  const missing = await assertRejects(() => assets.delete("texture.crate"));
  assert(isToyArtError(missing, "TAE8002"));
  assertEquals(missing.details.code, "TAE8811");
  const rejected = await assertRejects(() => assets.upload(new Blob([BYTES]), "notes.txt"));
  assertEquals((rejected as { details: { code: string } }).details.code, "TAE8802");
});
