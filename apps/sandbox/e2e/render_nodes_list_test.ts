/**
 * `M21_RENDER_NODES` stays complete (M21 contract §20.1): its labels are exactly the nodes the
 * contract names for `render_nodes.e2e.ts`, ids are unique, entries of one Level are consecutive
 * (the e2e reuses one page per Level), and every Level exists or is a Look Target Level / the Toy
 * Figure crowd that `look_levels.ts` reports as missing until it is added.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { levelSourceFile } from "./look_levels.ts";
import { M21_RENDER_NODES, needsOwnCapture } from "./render_nodes_list.ts";

const REPO_ROOT = new URL("../../../", import.meta.url);

/** The node names of the contract's §20.1 render_nodes row. */
async function contractNodes(): Promise<string[]> {
  const contract = await Deno.readTextFile(
    new URL("docs/architecture/m21-runtime-api.md", REPO_ROOT),
  );
  const match =
    /`render_nodes\.e2e\.ts` in the `webgl2` shard \(([^:]+): each named in `M21_RENDER_NODES`/
      .exec(contract);
  assert(match !== null, "the §20.1 row of render_nodes.e2e.ts is in the contract");
  return match[1].split(",").map((name) => name.trim());
}

Deno.test("M21_RENDER_NODES names exactly the contract's nodes, once each", async () => {
  // Grouped by Level here, so compare as sets.
  assertEquals(
    M21_RENDER_NODES.map((node) => node.label).sort(),
    (await contractNodes()).sort(),
  );
  const ids = M21_RENDER_NODES.map((node) => node.id);
  assertEquals(new Set(ids).size, ids.length, "unique ids");
});

Deno.test("entries of one Level are consecutive, so the e2e opens each Level once", () => {
  const seen = new Set<string>();
  let previous = "";
  for (const node of M21_RENDER_NODES) {
    if (node.level !== previous) {
      assert(!seen.has(node.level), `${node.level} appears in two groups`);
      seen.add(node.level);
      previous = node.level;
    }
  }
});

Deno.test("every Level exists, or is a Look Target / crowd Level the e2e skips until added", async () => {
  const registry = await Deno.readTextFile(
    new URL("apps/sandbox/src/levels/levels_by_name.ts", REPO_ROOT),
  );
  for (const node of M21_RENDER_NODES) {
    if (levelSourceFile(node.level) !== null) continue; // look_levels.ts checks it at run time
    if (node.level.startsWith("level.")) {
      const file = `apps/sandbox/content/levels/${node.level.slice("level.".length)}.level.json`;
      assert((await Deno.stat(new URL(file, REPO_ROOT))).isFile, `${node.id}: ${file}`);
    } else {
      assert(registry.includes(`  ${node.level}:`), `${node.id}: ${node.level} is a sandbox Level`);
    }
  }
});

Deno.test("only an entry with a style needs a capture of its own on a Look Target page", () => {
  const byId = (id: string) => M21_RENDER_NODES.find((node) => node.id === id)!;
  assertEquals(needsOwnCapture(byId("godRays")), true);
  assertEquals(needsOwnCapture(byId("grass")), false);
  assertEquals(needsOwnCapture(byId("impostors")), false);
});
