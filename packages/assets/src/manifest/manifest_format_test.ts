/**
 * The Asset Manifest format (AST-02, M04 §10.3): a valid manifest loads frozen; every rule core
 * `Fields` cannot express is reported at once as TAE7011 (ID keys and prefixes, the file pattern,
 * hashes, aliases, import settings and meta of the entry's type).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { readManifestDocument } from "./load_manifest.ts";
import type { AssetManifestEntry } from "./manifest_format.ts";
import { MANIFEST_FILE_PATTERN } from "./manifest_rules.ts";

const HASH = `sha256-${"ab".repeat(32)}`;

/** A complete, valid mesh entry. */
const MESH: AssetManifestEntry = {
  type: "mesh",
  file: "imported/mesh.char-windup-toy.glb",
  hash: HASH,
  size: 61204,
  deps: [],
  import: { compression: "meshopt", textures: "etc1s" },
  source: { file: "source/char-windup-toy.glb", hash: HASH },
  meta: {
    bounds: { min: { x: -0.32, y: 0, z: -0.3 }, max: { x: 0.32, y: 1, z: 0.34 } },
    triangles: 6144,
    skinned: true,
    bones: ["root", "hips"],
    clips: { idle: { durationS: 2 } },
    morphs: ["squash"],
    materials: [{ name: "vinyl_body", family: "vinyl", color: "hero-primary", map: false }],
  },
};

/** A manifest document over `assets`. */
function manifest(assets: Record<string, unknown>) {
  return { type: "assetManifest", formatVersion: 1, importer: 1, assets };
}

/** The problem paths of loading `assets` (TAE7011 expected). */
function problemPaths(assets: Record<string, unknown>): string[] {
  const error = assertThrows(() => readManifestDocument(manifest(assets), "m.json")) as ToyArtError;
  assert(isToyArtError(error, "TAE7011"), error.message);
  assertEquals(error.details.count, error.problems.length);
  return error.problems.map((problem) => problem.path);
}

Deno.test("a valid manifest (mesh, texture, documents with links and aliases) loads frozen", () => {
  const loaded = readManifestDocument(
    {
      $schema: "../../../schemas/asset-manifest.schema.json",
      ...manifest({
        "level.assets-demo": {
          type: "level",
          file: "levels/assets-demo.level.json",
          hash: HASH,
          size: 4012,
          deps: ["mesh.char-windup-toy", "prefab.toy-crate"],
          links: ["level.shelf-one"],
          aliases: ["level.demo"],
        },
        "mesh.char-windup-toy": MESH,
        "texture.felt-dots": {
          type: "texture",
          file: "imported/texture.felt-dots.ktx2",
          hash: HASH,
          size: 5051,
          deps: [],
          import: { usage: "color", mipmaps: true },
          meta: {
            width: 256,
            height: 256,
            colorSpace: "srgb",
            mipmaps: true,
            format: "ktx2-etc1s",
          },
        },
      }),
    },
    "assets.manifest.json",
  );
  assert(Object.isFrozen(loaded) && Object.isFrozen(loaded.assets["mesh.char-windup-toy"]));
  assertEquals(loaded.assets["level.assets-demo"].links, ["level.shelf-one"]);
});

Deno.test("the file pattern: relative lower-case paths only (no absolute path, no '..', no scheme)", () => {
  for (const file of ["imported/mesh.a.glb", "levels/a_b-c.level.json", "x.json"]) {
    assert(MANIFEST_FILE_PATTERN.test(file), file);
  }
  for (
    const file of [
      "/etc/passwd",
      "../secret.json",
      "a/../../b",
      "https://x/y",
      "C:/x",
      "Upper.glb",
      "a b",
    ]
  ) {
    assert(!MANIFEST_FILE_PATTERN.test(file), file);
  }
  assertEquals(problemPaths({ "mesh.a": { ...MESH, file: "../outside.glb" } }), [
    "assets.mesh.a.file",
  ]);
});

Deno.test("TAE7011 lists every problem: keys, prefixes, hashes, deps, import, meta and alias clashes", () => {
  const paths = problemPaths({
    "mesh.a": { ...MESH, type: "texture", hash: "sha256-0" },
    "mesh.b": { ...MESH, deps: ["mesh.b"], import: { usage: "color" } },
    "mesh.c": { ...MESH, meta: { triangles: 3 } },
    "level.l": { type: "level", file: "l.level.json", hash: HASH, size: 1, deps: [], meta: {} },
    "prefab.p": {
      type: "prefab",
      file: "p.prefab.json",
      hash: HASH,
      size: 1,
      deps: [],
      aliases: ["prefab.old", "mesh.a"],
    },
    "prefab.q": {
      type: "prefab",
      file: "q.prefab.json",
      hash: HASH,
      size: 1,
      deps: [],
      aliases: ["prefab.old"],
    },
  });
  for (
    const expected of [
      "assets.mesh.a.type",
      "assets.mesh.a.hash",
      "assets.mesh.b.deps[0]",
      "assets.mesh.b.import.usage",
      "assets.mesh.c.meta.bones",
      "assets.level.l.meta",
      "assets.prefab.p.aliases",
      "assets.prefab.q.aliases",
    ]
  ) {
    assert(paths.includes(expected), `${expected} missing from ${paths.join(", ")}`);
  }
});
