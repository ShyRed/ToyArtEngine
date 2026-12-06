/**
 * Audio Assets in the Asset Manifest v2 (AST-05, M14 §4.2): an `audio` entry with alternates, meta
 * and `import.audio` loads; the rules of alternates, audio meta and import settings; audio sidecars;
 * the v1 fixture migrates (through v2) to v3 unchanged.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { checkNoDroppedLeaves, isToyArtError, type ToyArtError } from "@toyart/core";
import type { ValidationProblem } from "@toyart/core";
import { loadDocument } from "../documents/load_document.ts";
import { migrateDocument } from "../documents/migrate_document.ts";
import { audioImportSettingsProblems } from "./audio_settings.ts";
import { readManifestDocument } from "./load_manifest.ts";
import {
  type AssetManifestEntry,
  assetManifestFormat,
  assetManifestV1ToV2,
} from "./manifest_format.ts";
import { assetSidecarFormat } from "./sidecar_format.ts";

const HASH = `sha256-${"ab".repeat(32)}`;
const OTHER_HASH = `sha256-${"cd".repeat(32)}`;

/** A complete, valid audio entry with one alternate. */
const SQUEAK: AssetManifestEntry = {
  type: "audio",
  file: "imported/audio.squeak.ogg",
  hash: HASH,
  size: 4096,
  deps: [],
  alternates: [{
    file: "imported/audio.squeak.wav",
    hash: OTHER_HASH,
    size: 9000,
    mime: "audio/wav",
  }],
  import: { audio: { bus: "sfx", pitchJitter: 0.1, caption: "caption.squeak" } },
  source: { file: "source/squeak.ogg", hash: HASH },
  meta: { mime: "audio/ogg", durationS: 0.5, sampleRate: 48000, channels: 1 },
};

/** A v2 manifest document over `assets`. */
function manifest(assets: Record<string, unknown>) {
  return { type: "assetManifest", formatVersion: 2, importer: 3, assets };
}

/** The problem paths of loading `assets` (TAE7011 expected). */
function problemPaths(assets: Record<string, unknown>): string[] {
  const error = assertThrows(() => readManifestDocument(manifest(assets), "m.json")) as ToyArtError;
  assert(isToyArtError(error, "TAE7011"), error.message);
  return error.problems.map((problem) => problem.path);
}

Deno.test("an audio entry with alternates, meta and import.audio loads", () => {
  const loaded = readManifestDocument(manifest({ "audio.squeak": SQUEAK }), "m.json");
  assertEquals(loaded.formatVersion, 4);
  assertEquals(loaded.assets["audio.squeak"].alternates?.[0].mime, "audio/wav");
  assertEquals(loaded.assets["audio.squeak"].meta, SQUEAK.meta);
});

Deno.test("audio rules: alternates on audio only, distinct files, meta keys, import.audio values", () => {
  const paths = problemPaths({
    "audio.a": { ...SQUEAK, alternates: [{ ...SQUEAK.alternates![0], file: SQUEAK.file }] },
    "audio.b": { ...SQUEAK, meta: { mime: "audio/ogg", durationS: 1 } },
    "audio.c": { ...SQUEAK, import: { audio: { loopStartS: 2, loopEndS: 1 } } },
    "audio.d": { ...SQUEAK, import: { usage: "color" } },
    "texture.t": {
      type: "texture",
      file: "imported/texture.t.png",
      hash: HASH,
      size: 1,
      deps: [],
      alternates: SQUEAK.alternates,
    },
  });
  for (
    const expected of [
      "assets.audio.a.alternates[0].file",
      "assets.audio.b.meta.sampleRate",
      "assets.audio.c.import.audio.loopEndS",
      "assets.audio.d.import.usage",
      "assets.texture.t.alternates",
    ]
  ) {
    assert(paths.includes(expected), `${expected} missing from ${paths.join(", ")}`);
  }
});

Deno.test("audioImportSettingsProblems: types, ranges, unknown keys and rules between keys", () => {
  assertEquals(audioImportSettingsProblems({ bus: "music", loop: true, bpm: 96 }, "a"), []);
  const paths = (value: unknown) =>
    audioImportSettingsProblems(value, "a").map((problem) => problem.path);
  assertEquals(paths("x"), ["a"]);
  assertEquals(paths({ bus: "radio", maxVoices: 0, volumeDb: 20, typo: 1 }), [
    "a.bus",
    "a.maxVoices",
    "a.volumeDb",
    "a.typo",
  ]);
  assertEquals(paths({ priority: 1.5, caption: "" }), ["a.priority", "a.caption"]);
  assertEquals(paths({ loopStartBar: 2, loopEndBar: 1 }), [
    "a.loopEndBar",
    "a.loopStartBar",
    "a.loopEndBar",
  ]);
});

Deno.test("an audio sidecar with import.audio loads; invalid settings are problems", () => {
  const load = (body: Record<string, unknown>) =>
    loadDocument(assetSidecarFormat, { type: "assetSidecar", formatVersion: 1, ...body }, {
      registry: null,
      file: "source/squeak.asset.json",
    });
  const sidecar = load({ asset: "audio.squeak", import: { audio: { bus: "voice" } } });
  assertEquals(sidecar.import, { audio: { bus: "voice" } });
  const error = assertThrows(() =>
    load({ asset: "audio.squeak", import: { audio: { pitchJitter: 2 } } })
  ) as ToyArtError;
  assert(isToyArtError(error, "TAE7201"), error.message);
  assert(error.problems.some((problem) => problem.path === "import.audio.pitchJitter"));
});

Deno.test("the v1 fixture migrates to v4 with no dropped leaves and an unchanged body", async () => {
  const v1 = JSON.parse(
    await Deno.readTextFile(
      new URL("../../testdata/asset-manifest-v1.assets.manifest.json", import.meta.url),
    ),
  );
  assertEquals(v1.formatVersion, 1);
  const problems: ValidationProblem[] = [];
  const migrated = assetManifestV1ToV2.migrate(structuredClone(v1));
  checkNoDroppedLeaves(v1, migrated, assetManifestV1ToV2, "assetManifest 1 -> 2", problems);
  assertEquals(problems, []);
  const result = migrateDocument(assetManifestFormat, v1, { checkLeaves: true });
  assertEquals(result.fromVersion, 1);
  assertEquals(result.body, { ...v1, formatVersion: 4 });
  assertEquals(readManifestDocument(v1, "v1.json").formatVersion, 4);
});
