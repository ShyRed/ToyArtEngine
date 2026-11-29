/**
 * Document paths (M04 §5.3, §5.5): record keys holding `.`, `[`, `]` or `"` are written as quoted
 * steps, so the `negativeZero` and `nonFinite` lists of a dump name exactly one value and a dump
 * with such keys reproduces the live World's State Hash.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { defineComponent, definePlugin, field, joinDocumentPath } from "@toyart/core";
import { createGame, hashWorld } from "@toyart/engine";
import { parseDocumentPath } from "./document_paths.ts";
import { dumpWorld, loadWorldDump } from "./world_dump.ts";

const Scores = defineComponent("pathTestScores", {
  doc: "Test Component: named scores.",
  fields: { scores: field.record(field.number()) },
});

/** `pathTestScores.scores` of an Entity (registered at runtime only, so not in ComponentTypes). */
function scoresOf(entity: unknown): Record<string, number> {
  return (entity as { pathTestScores: { scores: Record<string, number> } }).pathTestScores.scores;
}

Deno.test("keys with path characters are quoted steps and parse back to the same key", () => {
  for (const key of ["a.b", "c[0]", 'say "hi"', "", "]"]) {
    const path = joinDocumentPath("entities[0].pathTestScores.scores", key);
    assertEquals(parseDocumentPath(path), ["entities", 0, "pathTestScores", "scores", key]);
  }
  assertEquals(joinDocumentPath("a", "plain-key"), "a.plain-key");
  assertEquals(parseDocumentPath('x["a.b"].c'), ["x", "a.b", "c"]);
  assertEquals(parseDocumentPath('x.["a.b"]'), null);
});

Deno.test("-0 and non-finite values under such keys survive a dump round trip", async () => {
  const plugins = [definePlugin({ name: "pathTestScores", components: [Scores] })];
  const source = createGame({ headless: true, plugins });
  const target = createGame({ headless: true, plugins });
  await source.start();
  await target.start();
  try {
    const scored = source.world.spawn({
      uid: { value: "scored" },
      pathTestScores: { scores: { "a.b": -0, "c[0]": -0, 'q"': 0, plain: -0 } },
    } as never);
    // Validation rejects non-finite numbers: a bug is captured by writing one in place.
    scoresOf(scored)['q"'] = Infinity;
    const dump = JSON.parse(JSON.stringify(dumpWorld(source.world)));
    loadWorldDump(target.world, dump);
    const loaded = target.world.get(target.world.resource("stableIds").get("scored")!)!;
    const scores = scoresOf(loaded);
    assertEquals(Object.is(scores["a.b"], -0), true);
    assertEquals(Object.is(scores["c[0]"], -0), true);
    assertEquals(scores['q"'], Infinity);
    assertEquals(hashWorld(target.world), hashWorld(source.world));
  } finally {
    source.stop();
    target.stop();
  }
});
