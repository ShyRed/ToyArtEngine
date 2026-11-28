/**
 * The dev content plugin warns once per (document, ID) when a `deps` or `links` entry names an
 * Asset the live manifest lacks (TAE7001 with did-you-mean candidates, M04 §10.3); the entry stays.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { AssetManifestDocument } from "../src/manifest/manifest_format.ts";
import { absentReferences } from "./absent_references.ts";
import { toPosixPath } from "./content_paths.ts";
import { createLiveContent } from "./live_content.ts";

Deno.test("absentReferences: deps and links naming neither an entry nor an alias", () => {
  const manifest = {
    type: "assetManifest",
    formatVersion: 1,
    importer: 1,
    assets: {
      "level.a": {
        type: "level",
        file: "levels/a.level.json",
        hash: "sha256-0",
        size: 1,
        deps: ["prefab.gaer", "prefab.old-crate"],
        links: ["level.b", "level.nowhere"],
      },
      "level.b": {
        type: "level",
        file: "levels/b.level.json",
        hash: "sha256-1",
        size: 1,
        deps: [],
      },
      "prefab.gear": {
        type: "prefab",
        file: "prefabs/gear.prefab.json",
        hash: "sha256-2",
        size: 1,
        deps: [],
        aliases: ["prefab.old-crate"],
      },
    },
  } as unknown as AssetManifestDocument;
  const absent = absentReferences(manifest);
  assertEquals(absent.map((reference) => reference.id), ["prefab.gaer", "level.nowhere"]);
  assert(absent[0].message.startsWith('TAE7001 in "levels/a.level.json"'), absent[0].message);
  assert(absent[0].message.includes("prefab.gear"), "did-you-mean names the close ID");
});

Deno.test("live content warns once per absent reference and keeps the entry", async () => {
  const root = toPosixPath(await Deno.makeTempDir({ prefix: "toyart-absent-" }));
  try {
    await Deno.mkdir(`${root}/levels`);
    const level = {
      type: "level",
      formatVersion: 2,
      id: "level.a",
      entities: [{ id: "crate", $prefab: "prefab.crat" }],
    };
    await Deno.writeTextFile(`${root}/levels/a.level.json`, JSON.stringify(level));
    const live = createLiveContent(root);
    const warnings: string[] = [];
    live.onWarning = (message) => warnings.push(message);
    await live.refresh();
    await live.refresh();
    assertEquals(warnings.length, 1, warnings.join("\n"));
    assert(warnings[0].includes('"prefab.crat"'), warnings[0]);
    assertEquals(live.manifest().assets["level.a"].deps, ["prefab.crat"]);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
