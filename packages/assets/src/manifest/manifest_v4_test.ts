/**
 * The Asset Manifest v4 (M16 §13.1, §15.1): `dialogue` and `worldTransformation` entries load as
 * Data Documents, and the v3 fixture migrates to v4 unchanged (a no-op migration).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { checkNoDroppedLeaves, type ValidationProblem } from "@toyart/core";
import { migrateDocument } from "../documents/migrate_document.ts";
import { isDocumentAssetType } from "../registry/document_loader.ts";
import { readManifestDocument } from "./load_manifest.ts";
import { assetManifestFormat, assetManifestV3ToV4 } from "./manifest_format.ts";

const HASH = `sha256-${"cd".repeat(32)}`;

Deno.test("dialogue and worldTransformation entries load in a v4 manifest as documents", () => {
  const loaded = readManifestDocument({
    type: "assetManifest",
    formatVersion: 4,
    importer: 3,
    assets: {
      "dialogue.gardener": {
        type: "dialogue",
        file: "dialogues/gardener.dialogue.json",
        hash: HASH,
        size: 120,
        deps: [],
      },
      "transformation.spring": {
        type: "worldTransformation",
        file: "transformations/spring.transformation.json",
        hash: HASH,
        size: 300,
        deps: [],
      },
    },
  }, "m.json");
  assertEquals(assetManifestFormat.formatVersion, 5);
  assertEquals(loaded.assets["dialogue.gardener"].type, "dialogue");
  assertEquals(loaded.assets["transformation.spring"].type, "worldTransformation");
  assertEquals(isDocumentAssetType("dialogue"), true);
  assertEquals(isDocumentAssetType("worldTransformation"), true);
});

Deno.test("the v3 fixture migrates to v4 (and on to v5) with no dropped leaves and an unchanged body", async () => {
  const v3 = JSON.parse(
    await Deno.readTextFile(
      new URL("../../testdata/asset-manifest-v3.assets.manifest.json", import.meta.url),
    ),
  );
  assertEquals(v3.formatVersion, 3);
  const problems: ValidationProblem[] = [];
  const migrated = assetManifestV3ToV4.migrate(structuredClone(v3));
  checkNoDroppedLeaves(v3, migrated, assetManifestV3ToV4, "assetManifest 3 -> 4", problems);
  assertEquals(problems, []);
  const result = migrateDocument(assetManifestFormat, v3, { checkLeaves: true });
  assertEquals(result.fromVersion, 3);
  assertEquals(result.body, { ...v3, formatVersion: 5 });
  const loaded = readManifestDocument(v3, "v3.json");
  assertEquals(loaded.formatVersion, 5);
  assertEquals(loaded.assets["midi.music-box-waltz"].aliases, ["midi.waltz"]);
});
