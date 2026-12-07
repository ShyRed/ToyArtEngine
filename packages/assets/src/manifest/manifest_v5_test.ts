/**
 * Asset Manifest v5 (M18 §11): the optional `bitrateKbps` on audio `meta` and `alternates`, and the
 * pass-through migration from v4.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { checkNoDroppedLeaves, type ValidationProblem } from "@toyart/core";
import { migrateDocument } from "../documents/migrate_document.ts";
import { readManifestDocument } from "./load_manifest.ts";
import { assetManifestFormat, assetManifestV4ToV5 } from "./manifest_format.ts";

// deno-lint-ignore no-explicit-any
async function v4Fixture(): Promise<any> {
  return JSON.parse(
    await Deno.readTextFile(
      new URL("../../testdata/asset-manifest-v4.assets.manifest.json", import.meta.url),
    ),
  );
}

Deno.test("the v4 fixture migrates to v5 with no dropped leaves and an unchanged body", async () => {
  const v4 = await v4Fixture();
  assertEquals(v4.formatVersion, 4);
  const problems: ValidationProblem[] = [];
  const migrated = assetManifestV4ToV5.migrate(structuredClone(v4));
  checkNoDroppedLeaves(v4, migrated, assetManifestV4ToV5, "assetManifest 4 -> 5", problems);
  assertEquals(problems, []);
  const result = migrateDocument(assetManifestFormat, v4, { checkLeaves: true });
  assertEquals(result.fromVersion, 4);
  assertEquals(result.body, { ...v4, formatVersion: 5 });
  const loaded = readManifestDocument(v4, "v4.json");
  assertEquals(loaded.formatVersion, 5);
  const squeak = loaded.assets["audio.squeak"];
  assertEquals(squeak.meta && "bitrateKbps" in squeak.meta, false, "absent bitrate = unknown");
});

Deno.test("v5 audio meta and alternates carry bitrateKbps", async () => {
  const v4 = await v4Fixture();
  const assets = structuredClone(v4.assets) as Record<string, Record<string, unknown>>;
  const squeak = assets["audio.squeak"];
  squeak.meta = { ...(squeak.meta as object), bitrateKbps: 83 };
  squeak.alternates = [{ ...(squeak.alternates as object[])[0], bitrateKbps: 102 }];
  const loaded = readManifestDocument({ ...v4, formatVersion: 5, assets }, "v5.json");
  const entry = loaded.assets["audio.squeak"];
  assertEquals((entry.meta as { bitrateKbps?: number }).bitrateKbps, 83);
  assertEquals(entry.alternates?.[0].bitrateKbps, 102);
});
