/**
 * The manifest view (AST-16, M04 §10.3, §10.5): alias resolution, did-you-mean, direct and
 * transitive dependencies (cycles tolerated, missing IDs kept) and usages with and without links.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { AssetManifestEntry } from "./manifest_format.ts";
import { createManifestView } from "./manifest_view.ts";

const HASH = `sha256-${"0".repeat(64)}`;

/** A document entry with `deps`, `links` and `aliases`. */
function entry(
  type: AssetManifestEntry["type"],
  deps: string[] = [],
  extra: Partial<AssetManifestEntry> = {},
): AssetManifestEntry {
  return { type, file: `${type}.json`, hash: HASH, size: 1, deps, ...extra };
}

const view = createManifestView({
  type: "assetManifest",
  formatVersion: 2,
  importer: 1,
  assets: {
    "level.demo": entry("level", ["prefab.crate", "prefab.windup"], { links: ["level.shelf"] }),
    "level.shelf": entry("level", ["prefab.crate"], { links: ["level.demo"] }),
    "prefab.crate": entry("prefab", ["mesh.crate", "prefab.loop"]),
    "prefab.loop": entry("prefab", ["prefab.crate"]), // a cycle
    "prefab.windup": entry("prefab", ["anim.old-windup", "mesh.missing"]),
    "anim.windup": entry("animationGraph", ["mesh.toy"], { aliases: ["anim.old-windup"] }),
    "mesh.crate": entry("mesh"),
    "mesh.toy": entry("mesh"),
  },
});

Deno.test("ids are sorted; aliases resolve to the current ID; unknown IDs get did-you-mean", () => {
  assertEquals(view.ids()[0], "anim.windup");
  assertEquals(view.resolve("anim.old-windup"), "anim.windup");
  assertEquals(view.entry("anim.old-windup")?.type, "animationGraph");
  assertEquals(view.resolve("mesh.nope"), undefined);
  assertEquals(view.similar("mesh.crat"), ["mesh.crate"]);
});

Deno.test("dependencies: direct and transitive, through aliases, cycles tolerated, missing IDs kept", () => {
  assertEquals(view.dependencies("level.demo"), ["prefab.crate", "prefab.windup"]);
  assertEquals(view.dependencies("level.demo", { transitive: true }), [
    "anim.windup",
    "mesh.crate",
    "mesh.missing",
    "mesh.toy",
    "prefab.crate",
    "prefab.loop",
    "prefab.windup",
  ]);
  assertEquals(view.dependencies("prefab.crate", { transitive: true }), [
    "mesh.crate",
    "prefab.loop",
  ]);
  assertEquals(view.dependencies("mesh.nope"), []);
});

Deno.test("usages: direct and transitive users, links included unless links: false", () => {
  assertEquals(view.usages("prefab.crate"), ["level.demo", "level.shelf", "prefab.loop"]);
  // level.shelf only links to level.demo (a portal target), so it counts unless links: false.
  assertEquals(view.usages("mesh.toy", { transitive: true }), [
    "anim.windup",
    "level.demo",
    "level.shelf",
    "prefab.windup",
  ]);
  assertEquals(view.usages("mesh.toy", { transitive: true, links: false }), [
    "anim.windup",
    "level.demo",
    "prefab.windup",
  ]);
  assertEquals(view.usages("anim.old-windup"), ["prefab.windup"]); // the alias counts for its owner
  assertEquals(view.usages("level.shelf"), ["level.demo"]);
  assertEquals(view.usages("level.shelf", { links: false }), []);
});
