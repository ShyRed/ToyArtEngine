/**
 * Document formats (M04 §3.2): `defineDocumentFormat` checks the type rule and contiguous
 * migrations (TAE7203); the format registry rejects duplicates (TAE7203) and unknown types
 * (TAE7012 with did-you-mean); the engine formats are defined with their versions and suffixes.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { assetManifestFormat } from "../manifest/manifest_format.ts";
import { assetSidecarFormat, sidecarFileOf } from "../manifest/sidecar_format.ts";
import { defineDocumentFormat, type DocumentMigration } from "./document_format.ts";
import { createDocumentFormatRegistry } from "./format_registry.ts";

const step = (from: number): DocumentMigration => ({ from, doc: "Step.", migrate: (body) => body });

Deno.test("defineDocumentFormat: TAE7203 unless migrations cover 1..formatVersion-1", () => {
  const base = { type: "testDoc", doc: "A test document.", fileSuffix: ".test.json", fields: {} };
  const ok = defineDocumentFormat({ ...base, formatVersion: 3, migrations: [step(1), step(2)] });
  assertEquals(ok.formatVersion, 3);
  for (const migrations of [[], [step(2)], [step(1), step(1)], [step(1), step(2), step(3)]]) {
    const error = assertThrows(
      () => defineDocumentFormat({ ...base, formatVersion: 3, migrations }),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE7203"));
  }
  const badType = assertThrows(
    () => defineDocumentFormat({ ...base, type: "Bad Type", formatVersion: 1, migrations: [] }),
    ToyArtError,
  );
  assert(isToyArtError(badType, "TAE7203"));
});

Deno.test("the format registry: duplicates TAE7203, unknown types TAE7012, sorted list", () => {
  const formats = createDocumentFormatRegistry();
  formats.register(assetSidecarFormat);
  formats.register(assetManifestFormat);
  formats.register(assetManifestFormat); // the same object again is a no-op
  assertEquals(formats.list().map((format) => format.type), ["assetManifest", "assetSidecar"]);
  const duplicate = assertThrows(
    () => formats.register({ ...assetManifestFormat }),
    ToyArtError,
  );
  assert(isToyArtError(duplicate, "TAE7203"));
  const unknown = assertThrows(() => formats.get("assetManifets"), ToyArtError);
  assert(isToyArtError(unknown, "TAE7012"));
  assert(unknown.message.includes("assetManifest"));
});

Deno.test("the assets formats: versions, suffixes and the sidecar file name", () => {
  assertEquals(
    [assetManifestFormat.formatVersion, assetManifestFormat.fileSuffix],
    [1, "assets.manifest.json"],
  );
  assertEquals([assetSidecarFormat.formatVersion, assetSidecarFormat.fileSuffix], [
    1,
    ".asset.json",
  ]);
  assertEquals(
    sidecarFileOf("source/char-windup-toy.glb"),
    "source/char-windup-toy.glb.asset.json",
  );
});
