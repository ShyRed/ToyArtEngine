/**
 * The uploads manifest at start (M08 §14.2): merged once an Account is signed in and after every
 * later sign-in; failures are logged and the Game goes on; the fallback source fetches blobs from
 * the Game server.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { AssetManifestDocument, AssetRegistry, AssetSource } from "@toyart/assets";
import type { AccountInfo, NetClient } from "@toyart/net";
import { mergeUploadsManifest, uploadsSource, watchUploadsManifest } from "./uploads_manifest.ts";

const manifest = {
  type: "assetManifest",
  formatVersion: 1,
  importer: 1,
  assets: {},
} as unknown as AssetManifestDocument;

const account = { id: "a1", roles: ["player"] } as unknown as AccountInfo;

/** A net client fake with the M08 projectAssets client and a settable Account. */
function fakeNet(fail = false) {
  const requested: string[] = [];
  const listeners = new Set<(account: AccountInfo | null) => void>();
  let current: AccountInfo | null = null;
  const net = {
    serverUrl: "http://server.test",
    auth: {
      get account() {
        return current;
      },
      onChange(listener: (account: AccountInfo | null) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    projectAssets(projectId: string) {
      return {
        manifest() {
          requested.push(projectId);
          return fail ? Promise.reject(new Error("401")) : Promise.resolve(manifest);
        },
      };
    },
  };
  return {
    net: net as unknown as NetClient,
    requested,
    signIn(next: AccountInfo | null) {
      current = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

/** A registry fake with mergeManifest. */
function fakeAssets() {
  const merged: { manifest: AssetManifestDocument; source: AssetSource }[] = [];
  const assets = {
    mergeManifest(manifest: AssetManifestDocument, source: AssetSource) {
      merged.push({ manifest, source });
    },
  };
  return { assets: assets as unknown as AssetRegistry, merged };
}

Deno.test("nobody signed in: no request; a sign-in merges; sign-out and in again merges again", async () => {
  const { net, requested, signIn } = fakeNet();
  const { assets, merged } = fakeAssets();
  const watch = watchUploadsManifest(assets, net, "sandbox");
  assertEquals(await watch.latest(), false);
  assertEquals(requested, []);
  signIn(account);
  assertEquals(await watch.latest(), true);
  signIn({ ...account } as AccountInfo); // same session, another Account object: no new merge
  signIn(null);
  signIn(account);
  await watch.latest();
  assertEquals(requested, ["sandbox", "sandbox"]);
  assertEquals(merged.length, 2);
  assertEquals(merged[0].source.description, "uploads http://server.test/");
  watch.dispose();
});

Deno.test("a failed request is logged as a warning and the Game goes on", async () => {
  const { net } = fakeNet(true);
  const { assets, merged } = fakeAssets();
  const logs = captureLogs();
  try {
    assertEquals(await mergeUploadsManifest(assets, net, "sandbox"), false);
    assertEquals(logs.records.map((record) => record.level), ["warn"]);
  } finally {
    logs.dispose();
  }
  assertEquals(merged, []);
});

Deno.test("without the M08 seams nothing is requested", async () => {
  const { net, requested } = fakeNet();
  assertEquals(await mergeUploadsManifest({} as AssetRegistry, net, "sandbox"), false);
  assertEquals(requested, []);
});

Deno.test("the fallback source fetches the blob path from the Game server", async () => {
  const urls: string[] = [];
  const source = uploadsSource("http://server.test", (input) => {
    urls.push(String(input));
    return Promise.resolve(new Response(new Uint8Array([1, 2, 3])));
  });
  const bytes = await source.fetch("/api/projects/sandbox/blobs/sha256-ab");
  assertEquals(new Uint8Array(bytes), new Uint8Array([1, 2, 3]));
  assertEquals(urls, ["http://server.test/api/projects/sandbox/blobs/sha256-ab"]);
});
