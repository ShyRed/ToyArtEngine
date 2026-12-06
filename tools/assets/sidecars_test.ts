/**
 * Sidecar rules (AST-01, M04 §10.2a): create on first import, use the sidecar's ID, a rename with
 * the sidecar keeps the ID even with a content edit, a rename without it re-pairs by hash, an orphan
 * is TAE7107, two claims of one ID are TAE7103, a wrong prefix is TAE7005, aliases reach the manifest.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { AssetManifestDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { importProject } from "./import_project.ts";
import { REPOSITORY_ROOT } from "./projects.ts";
import {
  type BinarySource,
  newSidecarText,
  planSidecars,
  type SidecarPlanInput,
} from "./sidecars.ts";
import { createFixtureProject, removeFixture } from "./test_fixtures.ts";
import { toyGlb } from "./toys/generate_toys.ts";
import { toyCrateModel } from "./toys/prop_models.ts";

const crate: BinarySource = { file: "source/crate.glb", hash: "sha256-aaa", type: "mesh" };
const sidecar = (file: string, asset: string, extra = "") => ({
  file: `${file}.asset.json`,
  text: `{ "type": "assetSidecar", "formatVersion": 1, "asset": "${asset}"${extra} }`,
});
const manifestWith = (id: string, sourceHash: string): AssetManifestDocument => ({
  type: "assetManifest",
  formatVersion: 3,
  importer: 1,
  assets: {
    [id]: {
      type: "mesh",
      file: `imported/${id}.glb`,
      hash: "sha256-out",
      size: 1,
      deps: [],
      source: { file: "source/old.glb", hash: sourceHash },
    },
  },
});
const plan = (input: Partial<SidecarPlanInput>) =>
  planSidecars({
    sources: [],
    sidecars: [],
    previousManifest: null,
    schemaPath: () => null,
    ...input,
  });

Deno.test("a source without a sidecar gets one with the derived ID (canonical text)", () => {
  const result = plan({
    sources: [crate],
    schemaPath: () => "../schemas/asset-sidecar.schema.json",
  });
  assertEquals(result.errors, []);
  assertEquals(result.creates, [{
    file: "source/crate.glb.asset.json",
    text: newSidecarText("mesh.crate", "../schemas/asset-sidecar.schema.json"),
  }]);
  assertEquals(result.assignments[0].sidecar.asset, "mesh.crate");
  assert(result.creates[0].text.endsWith("}\n"));
});

Deno.test("an existing sidecar's ID wins over the file name", () => {
  const result = plan({
    sources: [crate],
    sidecars: [sidecar("source/crate.glb", "mesh.toy-box")],
  });
  assertEquals(result.creates, []);
  assertEquals(result.assignments[0].sidecar.asset, "mesh.toy-box");
});

Deno.test("renamed together with its sidecar and edited: the ID is kept", () => {
  const renamed: BinarySource = { file: "source/box.glb", hash: "sha256-edited", type: "mesh" };
  const result = plan({
    sources: [renamed],
    sidecars: [sidecar("source/box.glb", "mesh.crate")],
    previousManifest: manifestWith("mesh.crate", "sha256-aaa"),
  });
  assertEquals(result.errors, []);
  assertEquals(result.assignments[0].sidecar.asset, "mesh.crate");
});

Deno.test("renamed without its sidecar: re-paired by unchanged SHA-256, the sidecar follows", () => {
  const renamed: BinarySource = { file: "source/box.glb", hash: "sha256-aaa", type: "mesh" };
  const old = sidecar("source/old.glb", "mesh.crate");
  const result = plan({
    sources: [renamed],
    sidecars: [old],
    previousManifest: manifestWith("mesh.crate", "sha256-aaa"),
  });
  assertEquals(result.errors, []);
  assertEquals(result.creates, []);
  assertEquals(result.renames, [{
    from: old.file,
    to: "source/box.glb.asset.json",
    text: newSidecarText("mesh.crate", null),
  }]);
  assertEquals(result.assignments[0].sidecar.asset, "mesh.crate");
});

Deno.test("a re-paired sidecar moved to another folder depth gets the $schema of its new folder", () => {
  const moved: BinarySource = {
    file: "source/props/crate-b.glb",
    hash: "sha256-aaa",
    type: "mesh",
  };
  const old = {
    file: "source/old.glb.asset.json",
    text: newSidecarText("mesh.crate", "../../../../schemas/asset-sidecar.schema.json"),
  };
  const result = plan({
    sources: [moved],
    sidecars: [old],
    previousManifest: manifestWith("mesh.crate", "sha256-aaa"),
    schemaPath: (file) =>
      `${"../".repeat(file.split("/").length + 2)}schemas/asset-sidecar.schema.json`,
  });
  assertEquals(result.renames.map((rename) => rename.text), [
    newSidecarText("mesh.crate", "../../../../../schemas/asset-sidecar.schema.json"),
  ]);
});

Deno.test("a sidecar whose text is not canonical is rewritten (and reported by --check)", () => {
  const loose = sidecar("source/crate.glb", "mesh.crate");
  const result = plan({ sources: [crate], sidecars: [loose] });
  assertEquals(result.errors, []);
  assertEquals(result.rewrites, [{ file: loose.file, text: newSidecarText("mesh.crate", null) }]);
  const canonical = { file: loose.file, text: newSidecarText("mesh.crate", null) };
  assertEquals(plan({ sources: [crate], sidecars: [canonical] }).rewrites, []);
});

/** A previous manifest with audio.squeak imported from squeak.ogg with a WAV alternate. */
const squeakManifest = (): AssetManifestDocument => ({
  type: "assetManifest",
  formatVersion: 3,
  importer: 1,
  assets: {
    "audio.squeak": {
      type: "audio",
      file: "imported/audio.squeak.ogg",
      hash: "sha256-ogg",
      size: 1,
      deps: [],
      alternates: [{
        file: "imported/audio.squeak.wav",
        hash: "sha256-wav",
        size: 1,
        mime: "audio/wav",
      }],
      source: { file: "source/squeak.ogg", hash: "sha256-ogg" },
      meta: { mime: "audio/ogg", durationS: 0.2, sampleRate: 48000, channels: 1 },
    },
  },
});

Deno.test("an audio Asset whose main file was deleted keeps its ID: the sidecar follows the alternate", () => {
  const wav: BinarySource = {
    file: "source/squeak.wav",
    hash: "sha256-wav",
    type: "audio",
    sidecarCandidates: ["source/squeak.wav.asset.json", "source/squeak.asset.json"],
  };
  const old = sidecar("source/squeak.ogg", "audio.squeak");
  const result = plan({ sources: [wav], sidecars: [old], previousManifest: squeakManifest() });
  assertEquals(result.errors, []);
  assertEquals(result.creates, []);
  assertEquals(result.renames, [{
    from: old.file,
    to: "source/squeak.wav.asset.json",
    text: newSidecarText("audio.squeak", null),
  }]);
  assertEquals(result.assignments[0].sidecar.asset, "audio.squeak");
});

Deno.test("an audio Asset whose main file was deleted and alternate edited re-pairs by stem", () => {
  const wav: BinarySource = {
    file: "source/squeak.wav",
    hash: "sha256-edited",
    type: "audio",
    sidecarCandidates: ["source/squeak.wav.asset.json", "source/squeak.asset.json"],
  };
  const old = sidecar("source/squeak.ogg", "audio.squeak");
  const result = plan({ sources: [wav], sidecars: [old], previousManifest: squeakManifest() });
  assertEquals(result.errors, []);
  assertEquals(result.renames.map((rename) => rename.to), ["source/squeak.wav.asset.json"]);
});

Deno.test("an orphan sidecar without a matching source is TAE7107", () => {
  const renamed: BinarySource = { file: "source/box.glb", hash: "sha256-edited", type: "mesh" };
  const result = plan({
    sources: [renamed],
    sidecars: [sidecar("source/old.glb", "mesh.crate")],
    previousManifest: manifestWith("mesh.crate", "sha256-aaa"),
  });
  assert(result.errors.some((e) => isToyArtError(e, "TAE7107")));
  assert(result.errors[0].fix.includes("mesh.crate"), result.errors[0].fix);
});

Deno.test("two sidecars claiming one ID are TAE7103; a wrong prefix is TAE7005", () => {
  const other: BinarySource = { file: "source/other.glb", hash: "sha256-b", type: "mesh" };
  const duplicate = plan({
    sources: [crate, other],
    sidecars: [
      sidecar("source/crate.glb", "mesh.crate"),
      sidecar("source/other.glb", "mesh.crate"),
    ],
  });
  assert(duplicate.errors.some((e) => isToyArtError(e, "TAE7103")));
  const wrongPrefix = plan({
    sources: [crate],
    sidecars: [sidecar("source/crate.glb", "texture.crate")],
  });
  assert(wrongPrefix.errors.some((e) => isToyArtError(e, "TAE7005")));
  const foreignKey = plan({
    sources: [crate],
    sidecars: [sidecar("source/crate.glb", "mesh.crate", ', "import": { "usage": "normal" }')],
  });
  assert(foreignKey.errors.some((e) => isToyArtError(e, "TAE7201")));
});

Deno.test("sidecar aliases and import settings reach the manifest entry", async () => {
  const fixture = await createFixtureProject({
    "source/crate.glb": await toyGlb(toyCrateModel("crate")),
    "source/crate.glb.asset.json":
      '{\n  "type": "assetSidecar",\n  "formatVersion": 1,\n  "asset": "mesh.toy-box",\n  "aliases": ["mesh.old-crate"],\n  "import": { "compression": "keep" }\n}\n',
  });
  try {
    const report = await importProject(fixture.project, {
      check: false,
      migrate: false,
      schemasRoot: REPOSITORY_ROOT,
    });
    assertEquals(report.errors, []);
    const entry = report.manifest.assets["mesh.toy-box"];
    assertEquals(entry.aliases, ["mesh.old-crate"]);
    assertEquals(entry.import, { compression: "keep", textures: "etc1s" });
    assertEquals(entry.source?.file, "source/crate.glb");
  } finally {
    await removeFixture(fixture);
  }
});
