/**
 * The uploads manifest at start (M08 §14.2): merged once an Account is signed in and after every
 * later sign-in; failures are logged and the Game goes on; the uploads source fetches blobs
 * through the uploads client (with the access token).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { AssetManifestDocument, AssetRegistry, AssetSource } from "@toyart/assets";
import type { AccountInfo, NetClient } from "@toyart/net";
import { mergeUploadsManifest, watchUploadsManifest } from "./uploads_manifest.ts";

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
        fetchFile(file: string) {
          return Promise.resolve(new TextEncoder().encode(file).buffer);
        },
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
  assertEquals(merged[0].source.description, "uploads of sandbox");
  const bytes = await merged[0].source.fetch("blobs/sha256-ab");
  assertEquals(new TextDecoder().decode(bytes), "blobs/sha256-ab");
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
