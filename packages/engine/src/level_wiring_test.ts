/**
 * Content changes reaching the running Level (AST-09, M04 §6.9, §10.9, §14.5), headless: a dev
 * `toyart:content-changed` event for the current Level's document, delivered through the content
 * channel on a stand-in for Vite's `import.meta.hot`, re-resolves the Level and applies the diff by
 * Stable ID at the next Tick boundary:
 * the moved crate moves, the Player (atSpawnPoint) keeps its runtime transform, Entities without a
 * `uid` are untouched, and `lastHotReload()` records the apply. A change that does not load logs
 * TAE7307 and keeps the running Level. A changed Animation Graph resets the animators that play it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { CONTENT_CHANGED_EVENT, type ContentChange } from "@toyart/assets";
import { connectContentChannel } from "./glue/content_channel.ts";
import { levelWiringOf } from "./level_wiring.ts";
import { createGame, fireAnimatorTrigger, type HeadlessGame } from "../mod.ts";
import { memoryContent, testLevel } from "./testing/memory_content.ts";

const CRATE = {
  id: "crate",
  transform: { position: { x: 2, y: 0.5, z: 3 } },
  collider: { shape: { kind: "box", size: { x: 1, y: 1, z: 1 } } },
};

/** A stand-in for `import.meta.hot` connected to the Game; `send` delivers one event. */
function fakeHot(game: HeadlessGame) {
  const listeners: ((change: ContentChange) => void)[] = [];
  const hot = {
    on(event: string, listener: (change: ContentChange) => void) {
      if (event === CONTENT_CHANGED_EVENT) listeners.push(listener);
    },
  };
  const disconnect = connectContentChannel(game.world, hot, levelWiringOf(game.world)!);
  return { send: (change: ContentChange) => listeners.forEach((l) => l(change)), disconnect };
}

/** Step Tick by Tick (awaiting between Ticks) until `done()` or 50 Ticks. */
async function stepUntil(game: HeadlessGame, done: () => boolean): Promise<void> {
  for (let tick = 0; tick < 50 && !done(); tick++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    game.step(1);
  }
}

/** Position x of the Entity with Stable ID `uid`. */
function xOf(game: HeadlessGame, uid: string): number | undefined {
  const id = game.world.resource("stableIds").get(uid);
  return id === undefined ? undefined : game.world.get(id)?.transform?.position.x;
}

Deno.test("hot reload: an edited Level document is applied by Stable ID at a Tick boundary", async () => {
  const content = await memoryContent([testLevel("start", 0, [CRATE])]);
  const game = createGame({ headless: true, assets: content.assets, level: "level.start" });
  await game.start();
  await game.loadAutomation();
  try {
    const scripted = game.world.spawn({ transform: { position: { x: 9, y: 0, z: 0 } } });
    game.step(1);
    const player = game.world.get(game.world.resource("stableIds").get("player")!)!;
    player.transform!.position.x = 1.25; // runtime movement the reload must keep
    assertEquals(game.automation!.lastHotReload(), null);

    const edited = testLevel("start", -4, [{
      ...CRATE,
      transform: { position: { x: 4, y: 0.5, z: 3 } },
    }]);
    const change = await content.rewrite(edited);
    fakeHot(game).send(change);
    await stepUntil(game, () => game.automation!.lastHotReload() !== null);

    const record = game.automation!.lastHotReload();
    assert(record !== null, "the reload was applied");
    assertEquals(record.assetId, "level.start");
    assertEquals(record.changed, 2, "crate and player changed in the document");
    assertEquals([record.spawned, record.despawned], [0, 0]);
    assert(record.appliedAt >= record.receivedAt);
    assertEquals(xOf(game, "crate"), 4, "the crate moved");
    assertEquals(xOf(game, "player"), 1.25, "atSpawnPoint keeps its runtime transform");
    assertEquals(game.world.get(scripted.id)?.transform?.position.x, 9, "no uid: untouched");
  } finally {
    game.stop();
  }
});

Deno.test("hot reload: a document that does not load logs TAE7307 and keeps the Level", async () => {
  const content = await memoryContent([testLevel("start", 0, [CRATE])]);
  const game = createGame({ headless: true, assets: content.assets, level: "level.start" });
  await game.start();
  await game.loadAutomation();
  try {
    const broken = { ...testLevel("start", 0, [CRATE]), unknownKey: true };
    const change = await content.rewrite(broken);
    fakeHot(game).send(change);
    const codes = () => game.automation!.errors().map((error) => error.code);
    await stepUntil(game, () => codes().includes("TAE7307"));
    assert(codes().includes("TAE7307"), codes().join(", "));
    assertEquals(game.automation!.lastHotReload(), null);
    assertEquals(xOf(game, "crate"), 2);
    assertEquals(game.world.resource("level").current, "start");
  } finally {
    game.stop();
  }
});

/** A skinned mesh entry (metadata only headless: no mesh loader without a renderer). */
const TOY_MESH = {
  type: "mesh" as const,
  file: "imported/mesh.toy.glb",
  hash: `sha256-${"0".repeat(64)}`,
  size: 1,
  deps: [],
  meta: {
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    triangles: 12,
    skinned: true,
    bones: ["root"],
    clips: { idle: { durationS: 2 }, walk: { durationS: 1 } },
    morphs: [],
    materials: [],
  },
};

/** A two-state graph: `a` (entry) goes to `b` on the trigger `go`; `doc` varies between saves. */
function testGraph(doc: string): Record<string, unknown> {
  return {
    type: "animationGraph",
    formatVersion: 1,
    id: "anim.test",
    doc,
    model: "mesh.toy",
    params: { go: { kind: "trigger" } },
    layers: [{
      name: "base",
      entry: "a",
      states: { a: { clip: "idle" }, b: { clip: "walk" } },
      transitions: [{ from: "a", to: "b", when: [["go", "==", true]], fadeS: 0 }],
    }],
  };
}

Deno.test("a changed Animation Graph resets the animators that play it", async () => {
  const content = await memoryContent([testGraph("first")], { "mesh.toy": TOY_MESH });
  const game = createGame({ headless: true, assets: content.assets });
  await game.start();
  await game.loadAutomation();
  try {
    const toy = game.world.spawn({
      transform: {},
      animator: { graph: "anim.test" },
      model: { asset: "mesh.toy" },
    });
    const state = () => game.world.get(toy.id)!.animatorPose!.layers[0].state;
    await stepUntil(game, () => state() === "a");
    assertEquals(state(), "a", "the graph compiled and entered its entry state");
    fireAnimatorTrigger(game.world, toy.id, "go");
    game.step(1);
    assertEquals(state(), "b");

    fakeHot(game).send(await content.rewrite(testGraph("second")));
    await stepUntil(game, () => state() === "a");
    assertEquals(state(), "a", "the reload reset the animator to the entry state");
  } finally {
    game.stop();
  }
});

Deno.test("hot reload: a Level the editor skips is not applied; removing the filter applies again", async () => {
  const content = await memoryContent([testLevel("start", 0, [CRATE])]);
  const game = createGame({ headless: true, assets: content.assets, level: "level.start" });
  await game.start();
  await game.loadAutomation();
  try {
    const wiring = levelWiringOf(game.world)!;
    wiring.skipLevelChanges((id) => id === "level.start");
    const moved = (x: number) =>
      testLevel("start", 0, [{ ...CRATE, transform: { position: { x, y: 0.5, z: 3 } } }]);
    const hot = fakeHot(game);
    hot.send(await content.rewrite(moved(4)));
    await stepUntil(game, () => false);
    assertEquals(game.automation!.lastHotReload(), null, "skipped while edited");
    assertEquals(xOf(game, "crate"), 2);

    wiring.skipLevelChanges(null);
    hot.send(await content.rewrite(moved(5)));
    await stepUntil(game, () => game.automation!.lastHotReload() !== null);
    assertEquals(xOf(game, "crate"), 5);
  } finally {
    game.stop();
  }
});
