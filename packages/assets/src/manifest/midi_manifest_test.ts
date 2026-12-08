/**
 * MIDI Assets in the Asset Manifest v3 (AST-06, M15 §8.1): a `midi` entry loads, it takes neither
 * import settings, meta nor alternates, `midi` sidecars hold an ID and aliases only, and the v2
 * fixture migrates to v3 unchanged.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { checkNoDroppedLeaves, isToyArtError, type ToyArtError } from "@toyart/core";
import type { ValidationProblem } from "@toyart/core";
import { loadDocument } from "../documents/load_document.ts";
import { migrateDocument } from "../documents/migrate_document.ts";
import { readManifestDocument } from "./load_manifest.ts";
import {
  type AssetManifestEntry,
  assetManifestFormat,
  assetManifestV2ToV3,
} from "./manifest_format.ts";
import { assetSidecarFormat } from "./sidecar_format.ts";

const HASH = `sha256-${"ab".repeat(32)}`;

/** A complete, valid midi entry. */
const WALTZ: AssetManifestEntry = {
  type: "midi",
  file: "imported/midi.music-box-waltz.mid",
  hash: HASH,
  size: 412,
  deps: [],
  source: { file: "source/midi/music-box-waltz.mid", hash: HASH },
};

/** A v3 manifest document over `assets`. */
function manifest(assets: Record<string, unknown>) {
  return { type: "assetManifest", formatVersion: 3, importer: 3, assets };
}

/** The problem paths of loading `assets` (TAE7011 expected). */
function problemPaths(assets: Record<string, unknown>): string[] {
  const error = assertThrows(() => readManifestDocument(manifest(assets), "m.json")) as ToyArtError;
  assert(isToyArtError(error, "TAE7011"), error.message);
  return error.problems.map((problem) => problem.path);
}

Deno.test("a midi entry loads in a v3 manifest", () => {
  const loaded = readManifestDocument(manifest({ "midi.music-box-waltz": WALTZ }), "m.json");
  assertEquals(loaded.formatVersion, 5);
  assertEquals(loaded.assets["midi.music-box-waltz"].type, "midi");
});

Deno.test("a midi entry has no import settings, meta or alternates; its type matches the prefix", () => {
  assertEquals(
    problemPaths({
      "midi.a": { ...WALTZ, import: { audio: { bus: "music" } } },
      "midi.b": { ...WALTZ, meta: { mime: "audio/wav" } },
      "midi.c": {
        ...WALTZ,
        alternates: [{ file: "x.mid", hash: HASH, size: 1, mime: "audio/wav" }],
      },
      "audio.d": { ...WALTZ },
    }),
    [
      "assets.midi.a.import",
      "assets.midi.b.meta",
      "assets.midi.c.alternates",
      "assets.audio.d.type",
    ],
  );
});

Deno.test("a midi sidecar holds an ID and aliases; import settings and other types' aliases are problems", () => {
  const load = (body: Record<string, unknown>) =>
    loadDocument(assetSidecarFormat, { type: "assetSidecar", formatVersion: 1, ...body }, {
      registry: null,
      file: "source/midi/shop-tune.mid.asset.json",
    });
  const sidecar = load({ asset: "midi.shop-tune", aliases: ["midi.old-shop-tune"] });
  assertEquals(sidecar.asset, "midi.shop-tune");
  assertEquals(sidecar.aliases, ["midi.old-shop-tune"]);
  const error = assertThrows(() =>
    load({ asset: "midi.shop-tune", aliases: ["audio.shop-tune"], import: { audio: {} } })
  ) as ToyArtError;
  assert(isToyArtError(error, "TAE7201"), error.message);
  assertEquals(error.problems.map((problem) => problem.path), ["aliases[0]", "import"]);
});

Deno.test("the v2 fixture migrates to v4 with no dropped leaves and an unchanged body", async () => {
  const v2 = JSON.parse(
    await Deno.readTextFile(
      new URL("../../testdata/asset-manifest-v2.assets.manifest.json", import.meta.url),
    ),
  );
  assertEquals(v2.formatVersion, 2);
  const problems: ValidationProblem[] = [];
  const migrated = assetManifestV2ToV3.migrate(structuredClone(v2));
  checkNoDroppedLeaves(v2, migrated, assetManifestV2ToV3, "assetManifest 2 -> 3", problems);
  assertEquals(problems, []);
  const result = migrateDocument(assetManifestFormat, v2, { checkLeaves: true });
  assertEquals(result.fromVersion, 2);
  assertEquals(result.body, { ...v2, formatVersion: 5 });
  const loaded = readManifestDocument(v2, "v2.json");
  assertEquals(loaded.formatVersion, 5);
  assertEquals(loaded.assets["audio.garden-bed"].alternates?.length, 1);
});
