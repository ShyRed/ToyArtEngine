/**
 * Build Mode (M16 contract §14): snapping, TAE9043 for a bad palette, offline place and remove of
 * Prefabs and Kit Pieces, the range hint with its toast, and online `BuildPlace`/`BuildRemove` in
 * millimetres and millidegrees.
 *
 * @module
 */

import { assert, assertEquals, assertInstanceOf, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { GameActionError } from "@toyart/net";
import { createGame } from "../../create_game.ts";
import type { HeadlessGame } from "../../game.ts";
import { memoryContent } from "../../testing/memory_content.ts";
import { installFakeOnlineGame } from "../flags/fake_game_link.ts";
import { resolveKitOptions } from "../kit_options.ts";
import { BUILD_MODE_ACTIONS, type BuildModeImpl, createBuildMode } from "./build_mode.ts";
import { createBuildingPlugin } from "./building_plugin.ts";
import {
  chunkKitCellOf,
  DEFAULT_KIT_FRAME,
  kitCellCenter,
  kitCellOf,
  quarterTurnsToMillidegrees,
  snapToGrid,
} from "./build_snapping.ts";

const CRATE_PREFAB = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.crate",
  componentVersions: { transform: 1 },
  entities: [{ id: "root", transform: {} }],
};

const CRATE = { kind: "prefab", prefab: "prefab.crate", labelKey: "build.crate" } as const;

async function buildGame(): Promise<HeadlessGame> {
  const content = await memoryContent([CRATE_PREFAB]);
  const game = createGame({ headless: true, assets: content.assets });
  await game.start();
  await game.assets.preload(["prefab.crate"]);
  return game;
}

/** Built roots: Entities whose Stable ID starts with "build-". */
function built(game: HeadlessGame) {
  return game.world.entities.filter((entity) =>
    (entity as { uid?: { value: string } }).uid?.value.startsWith("build-")
  );
}

Deno.test("snapping: gridM on x and z, Kit Piece cells, Chunk cells and millidegrees", () => {
  assertEquals(snapToGrid({ x: 1.2, y: 0.3, z: 2.76 }, 0.5), { x: 1, y: 0.3, z: 3 });
  const cell = kitCellOf({ x: 2.4, y: 0.6, z: -0.2 }, DEFAULT_KIT_FRAME);
  assertEquals(cell, { x: 2, y: 1, z: -1 });
  assertEquals(kitCellCenter(cell, DEFAULT_KIT_FRAME), { x: 2.5, y: 0.5, z: -0.5 });
  assertEquals(chunkKitCellOf({ x: 65.5, y: 0, z: -1 }, DEFAULT_KIT_FRAME), {
    chunk: { x: 1, z: -1 },
    x: 1,
    y: 0,
    z: 63,
  });
  assertEquals([quarterTurnsToMillidegrees(1), quarterTurnsToMillidegrees(-1)], [90000, 270000]);
});

Deno.test("createBuildMode throws TAE9043 without a palette or for unknown entries", async () => {
  const game = await buildGame();
  try {
    for (
      const palette of [
        [],
        [{ kind: "prefab", prefab: "prefab.nothing", labelKey: "x" }],
        [{ kind: "kitPiece", kit: "kit.nothing", piece: "auto", labelKey: "x" }],
        [{ kind: "kitPiece", kit: "kit.hedge", piece: "spire", labelKey: "x" }],
      ]
    ) {
      const error = assertThrows(() => createBuildMode(game, { palette: palette as never }));
      assert(isToyArtError(error, "TAE9043"), JSON.stringify(palette));
    }
  } finally {
    game.stop();
  }
});

Deno.test("offline: Prefabs are placed snapped and turned, and removed near the aim", async () => {
  const game = await buildGame();
  try {
    const mode = createBuildMode(game, { palette: [CRATE] });
    mode.enter();
    mode.rotate(5);
    mode.aimAt({ x: 1.2, y: 0, z: 2.7 });
    assertEquals(mode.target, { position: { x: 1, y: 0, z: 2.5 }, inRange: true });
    await mode.place();
    game.world.flush();
    const [crate] = built(game);
    assertEquals(crate.transform!.position, { x: 1, y: 0, z: 2.5 });
    assert(Math.abs(Math.abs(crate.transform!.rotation.y) - Math.SQRT1_2) < 1e-9, "a quarter turn");
    mode.aimAt({ x: 1.4, y: 0, z: 2.4 });
    await mode.remove();
    game.world.flush();
    assertEquals(built(game).length, 0);
    const error = await assertRejects(() => mode.remove());
    assertInstanceOf(error, GameActionError);
    assertEquals(error.gameError.code, "TAE8973");
  } finally {
    game.stop();
  }
});

Deno.test("offline: Kit Pieces go into the Kit Set's Kit Grid", async () => {
  const game = await buildGame();
  try {
    const mode = createBuildMode(game, {
      palette: [{ kind: "kitPiece", kit: "kit.hedge", piece: "auto", labelKey: "build.hedge" }],
    });
    mode.aimAt({ x: 3.3, y: 0, z: 1.8 });
    assertEquals(mode.target?.position, { x: 3.5, y: 0, z: 1.5 });
    await mode.place();
    game.world.flush();
    mode.aimAt({ x: 4.1, y: 0, z: 1.2 });
    await mode.place();
    const grid = game.world.entities.find((entity) => entity.kitGrid?.kit === "kit.hedge")!;
    assertEquals(grid.kitGrid!.cells.map((c) => [c.x, c.y, c.z]), [[3, 0, 1], [4, 0, 1]]);
    await mode.remove();
    assertEquals(grid.kitGrid!.cells.map((c) => [c.x, c.z]), [[3, 1]]);
  } finally {
    game.stop();
  }
});

Deno.test("out of range: place refuses with engine.kit.tooFar as a toast", async () => {
  const game = await buildGame();
  try {
    game.world.spawn({ transform: {}, playerInput: { slot: 0 } } as never);
    game.world.flush();
    const mode = createBuildMode(game, { palette: [CRATE], rangeM: 4 });
    mode.aimAt({ x: 10, y: 0, z: 0 });
    assertEquals(mode.target?.inRange, false);
    const toasts = game.ui.toasts.count;
    const error = await assertRejects(() => mode.place());
    assertInstanceOf(error, GameActionError);
    assertEquals(error.gameError.key, "engine.kit.tooFar");
    assertEquals(game.ui.toasts.count, toasts + 1);
    assertEquals(built(game).length, 0);
  } finally {
    game.stop();
  }
});

Deno.test("online: BuildPlace carries millimetres and millidegrees; BuildRemove the Stable ID", async () => {
  const game = await buildGame();
  try {
    const fake = installFakeOnlineGame(game.world, game);
    fake.setOnline(true);
    fake.answer("BuildPlace", () => ({ stableId: "built-7" }));
    fake.answer("BuildRemove", () => ({}));
    game.world.spawn(
      { transform: { position: { x: 2, y: 0, z: 0 } }, uid: { value: "built-7" } } as never,
    );
    game.world.flush();
    const mode = createBuildMode(game, { palette: [CRATE] });
    mode.rotate(1);
    mode.aimAt({ x: 2.1, y: 0.25, z: 0.2 });
    await mode.place();
    await mode.remove();
    assertEquals(fake.calls, [
      {
        action: "BuildPlace",
        request: { prefab: "prefab.crate", xMm: 2000, yMm: 250, zMm: 0, yawMdeg: 90000 },
        player: 0,
      },
      { action: "BuildRemove", request: { stableId: "built-7" }, player: 0 },
    ]);
    assertEquals(built(game).length, 0, "online nothing is spawned locally");
  } finally {
    game.stop();
  }
});

Deno.test("online: a Build Mode of slot 1 calls for its seat; its terrain edits are refused", async () => {
  const game = await buildGame();
  try {
    const fake = installFakeOnlineGame(game.world, game);
    fake.setOnline(true);
    fake.answer("BuildPlace", () => ({ stableId: "built-9" }));
    fake.answer("BuildRemove", () => ({}));
    const mode = createBuildMode(game, { slot: 1, palette: [CRATE] });
    mode.aimAt({ x: 1, y: 0, z: 1 });
    await mode.place();
    game.world.spawn({ transform: { position: { x: 1, y: 0, z: 1 } }, uid: { value: "built-9" } });
    game.world.flush();
    await mode.remove();
    assertEquals(fake.calls.map((call) => [call.action, call.player]), [
      ["BuildPlace", 1],
      ["BuildRemove", 1],
    ]);
    const terrain = createBuildMode(game, {
      slot: 1,
      palette: [{ kind: "terrain", mode: "raise", labelKey: "build.raise" }],
    });
    terrain.aimAt({ x: 1, y: 0, z: 1 });
    const error = await assertRejects(() => terrain.place());
    assertInstanceOf(error, GameActionError);
    assertEquals(error.gameError.code, "TAE8972");
    assertEquals(fake.calls.length, 2, "nothing sent for another seat");
  } finally {
    game.stop();
  }
});

Deno.test("online: remove targets the nearest build, not a nearer Level Entity or child", async () => {
  const game = await buildGame();
  try {
    const fake = installFakeOnlineGame(game.world, game);
    fake.setOnline(true);
    fake.answer("BuildRemove", () => ({}));
    const world = game.world;
    world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } }, uid: { value: "level-rock" } });
    const build = world.spawn({
      transform: { position: { x: 0.6, y: 0, z: 0 } },
      uid: { value: "build-3" },
      editPlaced: {},
    });
    world.spawn({
      transform: { position: { x: 0.1, y: 0, z: 0 } },
      uid: { value: "build-3/lid" },
      parent: { entity: build.id },
      editPlaced: {},
    } as never);
    world.flush();
    const mode = createBuildMode(game, { palette: [CRATE] });
    mode.aimAt({ x: 0, y: 0, z: 0 });
    await mode.remove();
    assertEquals(fake.calls.map((call) => call.request), [{ stableId: "build-3" }]);
  } finally {
    game.stop();
  }
});

Deno.test("kitBuilding aims 2 m in front of the Character and keeps a ghost while active", async () => {
  const content = await memoryContent([CRATE_PREFAB]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: [createBuildingPlugin(resolveKitOptions())],
  });
  await game.start();
  try {
    game.world.spawn({
      transform: { position: { x: 4, y: 0, z: 4 } },
      playerInput: { slot: 0 },
    } as never);
    game.world.flush();
    const mode = createBuildMode(game, { palette: [CRATE] });
    mode.enter();
    game.step();
    assertEquals(mode.target, { position: { x: 4, y: 0, z: 2 }, inRange: true }, "forward is -Z");
    const hasMesh = game.registry.components().some((component) => component.name === "mesh");
    const ghosts = () => game.world.entities.filter((entity) => "mesh" in entity).length;
    if (hasMesh) assertEquals(ghosts(), 1);
    mode.exit();
    game.step();
    assertEquals(ghosts(), 0);
  } finally {
    game.stop();
  }
});

Deno.test("disposing an active Build Mode despawns its ghost and unmounts its strip", async () => {
  const content = await memoryContent([CRATE_PREFAB]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: [createBuildingPlugin(resolveKitOptions())],
  });
  await game.start();
  try {
    game.world.spawn({ transform: {}, playerInput: { slot: 0 } } as never);
    game.world.flush();
    const mode = createBuildMode(game, { palette: [CRATE] }) as BuildModeImpl;
    mode.enter();
    game.step();
    // Headless there is no mesh or UI document: stand in for what the Plugin would keep.
    mode.ghost ??= game.world.spawn({ transform: {} }).id;
    game.world.flush();
    const ghost = mode.ghost;
    let unmounted = 0;
    const mounted = mode.unmountStrip;
    mode.unmountStrip = () => {
      unmounted++;
      mounted?.();
    };
    mode.dispose();
    game.step();
    assertEquals(game.world.get(ghost), undefined, "ghost despawned");
    assertEquals(unmounted, 1, "strip unmounted");
    assertEquals(mode.ghost, null);
  } finally {
    game.stop();
  }
});

Deno.test("kitBuilding reads the mode's chosen Actions over the defaults", async () => {
  const content = await memoryContent([CRATE_PREFAB]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: [createBuildingPlugin(resolveKitOptions())],
  });
  await game.start();
  try {
    const mode = createBuildMode(game, {
      palette: [CRATE, { kind: "terrain", mode: "raise", labelKey: "build.raise" }],
      actions: { next: "jump" },
    }) as BuildModeImpl;
    assertEquals(mode.actions, { ...BUILD_MODE_ACTIONS, next: "jump" });
    mode.enter();
    game.input.press("menuRight", { ticks: 1 });
    game.step(2);
    assertEquals(mode.selected, 0, "menuRight is not this mode's next");
    game.input.press("jump", { ticks: 1 });
    game.step(2);
    assertEquals(mode.selected, 1);
  } finally {
    game.stop();
  }
});
