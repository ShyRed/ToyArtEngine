/**
 * Bench (report only, `deno task bench`, M04 §17.5): resolve + spawn of a 200-Entity Level with 40
 * Prefab instances, headless, every Asset already loaded (the cut switches synchronously).
 * Budget: <= 12 ms. Also hot apply of a one-Component change in the same Level (<= 3 ms).
 *
 * @module
 */

import { createGame, setLogLevel } from "@toyart/engine";
import { memoryAssets, prefabFixtures } from "../test_support.ts";
import { benchLevel } from "./level_benches.ts";
import { applyLevelDiff, diffResolvedLevels } from "./hot_apply.ts";
import type { ResolvedLevel } from "../seams.ts";

setLogLevel("physics", "error");
const edited = { ...benchLevel("ink"), id: "level.bench-edited", name: "benchEdited" };
const game = createGame({
  headless: true,
  assets: await memoryAssets([...(await prefabFixtures()), benchLevel(), edited]),
});
await game.start();
await game.loadLevel("level.bench");
const level = game.world.resource("level");
const resolvedOf = () => (level as unknown as { resolvedLevel: ResolvedLevel }).resolvedLevel;
const before = resolvedOf();
await game.loadLevel("level.bench-edited");
const after = { ...resolvedOf(), document: before.document };
await game.loadLevel("level.bench");

Deno.bench(
  "Level resolve + spawn: 200 entries, 40 Prefab instances (loaded)",
  { group: "level" },
  () => {
    level.request("level.bench");
  },
);

Deno.bench("hot apply: one-Component change in a 200-Entity Level", { group: "level" }, (b) => {
  b.start();
  applyLevelDiff(game.world, after, diffResolvedLevels(before, after));
  b.end();
  applyLevelDiff(game.world, before, diffResolvedLevels(after, before));
});
