/**
 * The manifest writer (AST-02, M04 §10.3, §11.2 steps 3 and 7): entries sorted by Asset ID, lists
 * sorted, empty optional lists dropped, canonical idempotent text, and the skip-unchanged rule.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { AssetManifestEntry } from "@toyart/assets";
import { isToyArtError, ToyArtError } from "@toyart/core";
import {
  buildManifest,
  canonicalEntry,
  IMPORTER_VERSION,
  manifestText,
  parseManifest,
  reusableEntry,
} from "./manifest_writer.ts";

const OUT_HASH = "sha256-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SRC_HASH = "sha256-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

const entry = (overrides: Partial<AssetManifestEntry> = {}): AssetManifestEntry => ({
  type: "mesh",
  file: "imported/mesh.a.glb",
  hash: OUT_HASH,
  size: 10,
  deps: [],
  import: { compression: "meshopt", textures: "etc1s" },
  source: { file: "source/a.glb", hash: SRC_HASH },
  ...overrides,
});

Deno.test("entries are sorted by Asset ID and lists are sorted and deduplicated", () => {
  const manifest = buildManifest({
    "prefab.b": entry({ type: "prefab", deps: ["mesh.z", "mesh.a", "mesh.a"], links: [] }),
    "mesh.a": entry({ aliases: ["mesh.old-z", "mesh.old-a"] }),
  }, "../../../schemas/asset-manifest.schema.json");
  assertEquals(Object.keys(manifest.assets), ["mesh.a", "prefab.b"]);
  assertEquals(manifest.assets["prefab.b"].deps, ["mesh.a", "mesh.z"]);
  assertEquals(manifest.assets["mesh.a"].aliases, ["mesh.old-a", "mesh.old-z"]);
  assert(!("links" in manifest.assets["prefab.b"]));
  assertEquals(manifest.importer, IMPORTER_VERSION);
  assertEquals(manifest.$schema, "../../../schemas/asset-manifest.schema.json");
});

Deno.test("the manifest text is canonical and round-trips", () => {
  const text = manifestText(buildManifest({ "mesh.a": entry() }, null));
  assert(text.startsWith('{\n  "type": "assetManifest",\n  "formatVersion": 2,'), text);
  assert(text.endsWith("}\n"));
  assertEquals(manifestText(parseManifest("assets.manifest.json", text)), text);
  assertEquals(canonicalEntry(entry()), entry());
});

Deno.test("canonicalEntry keeps audio alternates and drops an empty list (M14 §4.2)", () => {
  const alternate = {
    file: "imported/audio.a.wav",
    hash: SRC_HASH,
    size: 4,
    mime: "audio/wav" as const,
  };
  const { import: _settings, ...rest } = entry({ type: "audio", file: "imported/audio.a.ogg" });
  assertEquals(canonicalEntry({ ...rest, alternates: [alternate] }).alternates, [alternate]);
  assert(!("alternates" in canonicalEntry({ ...rest, alternates: [] })));
});

Deno.test("an unreadable manifest is TAE7011", () => {
  const error = assertThrows(() => parseManifest("assets.manifest.json", "{"), ToyArtError);
  assert(isToyArtError(error, "TAE7011"));
});

Deno.test("skip-unchanged reuses an entry only when source, settings, importer and output match", () => {
  const previous = buildManifest({ "mesh.a": entry() }, null);
  const check = {
    previous,
    id: "mesh.a",
    sourceHash: SRC_HASH,
    importSettings: { textures: "etc1s", compression: "meshopt" },
    outputHash: OUT_HASH,
  };
  assertEquals(reusableEntry(check), previous.assets["mesh.a"]);
  assertEquals(reusableEntry({ ...check, sourceHash: "sha256-new" }), null);
  assertEquals(
    reusableEntry({ ...check, importSettings: { compression: "keep", textures: "etc1s" } }),
    null,
  );
  assertEquals(reusableEntry({ ...check, outputHash: null }), null);
  assertEquals(reusableEntry({ ...check, outputHash: "sha256-other" }), null);
  assertEquals(
    reusableEntry({ ...check, previous: { ...previous, importer: IMPORTER_VERSION + 1 } }),
    null,
  );
  assertEquals(reusableEntry({ ...check, previous: null }), null);
});
