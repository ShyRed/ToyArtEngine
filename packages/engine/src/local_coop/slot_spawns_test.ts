/**
 * Slot spawns and `respawnNearGroup` (M20 contract §9.2, §9.3, §15.1): a joining Local Player
 * without a Player Character gets one from the configured Prefab, beside the group, with its
 * `playerInput.slot`; it is despawned when that Player leaves. Without a Prefab, TAE9029 is logged
 * once for the join and no Character appears. `respawnNearGroup` teleports a Character beside the
 * nearest other Player Character and resets its velocity.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  captureLogs,
  createGame,
  type EntityId,
  type HeadlessGame,
  respawnNearGroup,
  setLogLevel,
} from "../../mod.ts";
import { memoryAssets } from "../../../world/src/test_support.ts";
import { memoryContent } from "../testing/memory_content.ts";
import {
  coopLevel,
  type FakePad,
  fakePad,
  slotCharacter,
  SOUTH,
  tap,
} from "./local_coop_test_kit.ts";

setLogLevel("physics", "error");

const HERO = "prefab.coop-hero";

/** A top-down Player Character Prefab document with complete Component versions. */
function heroPrefab(): Record<string, unknown> {
  const registry = createGame({ headless: true }).world.registry;
  const used = ["characterController", "playerInput", "transform"];
  const componentVersions = Object.fromEntries(
    used.map((name) => [name, registry.component(name)?.version ?? 1]),
  );
  return {
    type: "prefab",
    formatVersion: 1,
    id: HERO,
    componentVersions,
    doc: "Local co-op test hero.",
    entities: [{
      id: "root",
      characterController: { movement: { mode: "topDown" } },
      playerInput: {},
      transform: {},
    }],
  };
}

/** Lets pad 0 claim slot 0 and joins slot 1 with pad 1's South. */
function joinSecond(game: HeadlessGame, pads: FakePad[]): void {
  pads[0].stick(0.9, 0);
  game.step(1);
  pads[0].stick(0, 0);
  tap(game, pads[1], SOUTH);
  assertEquals(game.localPlayers.count, 2);
}

/** Horizontal distance between two Entities. */
function apart(game: HeadlessGame, a: EntityId, b: EntityId): number {
  const pa = game.world.get(a)!.transform!.position;
  const pb = game.world.get(b)!.transform!.position;
  return Math.hypot(pa.x - pb.x, pa.z - pb.z);
}

Deno.test("a join spawns the configured Prefab beside the group and despawns it on leave", async () => {
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level: coopLevel("spawnJoin", [slotCharacter(0, 3, 2)]),
    assets: await memoryAssets([heroPrefab()]),
    localPlayers: { max: 2, prefab: HERO },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  try {
    await game.assets.preload([HERO]);
    joinSecond(game, pads);
    game.step(2);
    const hero = game.localPlayers.character(1);
    assert(hero !== null, "Player 2 got a Character");
    const entity = game.world.get(hero)!;
    assertEquals(entity.playerInput?.slot, 1);
    assertEquals(entity.prefabInstance?.prefab, HERO);
    const p1 = game.localPlayers.character(0)!;
    const distance = apart(game, p1, hero);
    assert(distance > 0.5 && distance < 2, `spawned beside Player 1 (${distance.toFixed(2)} m)`);

    game.localPlayers.leave(1);
    game.step(2);
    assertEquals(game.world.get(hero), undefined, "despawned when its Player left");
    assertEquals(game.localPlayers.character(1), null);
  } finally {
    game.stop();
  }
});

Deno.test("a join without a Prefab logs TAE9029 once and spawns nothing", async () => {
  const logs = captureLogs();
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level: coopLevel("spawnNone", [slotCharacter(0, 0)]),
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  try {
    joinSecond(game, pads);
    game.step(10);
    assertEquals(game.localPlayers.character(1), null);
    const reports = logs.records.filter((record) => record.code === "TAE9029");
    assertEquals(reports.length, 1);
    assertEquals(reports[0].level, "error");
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("respawnNearGroup teleports beside the other Player Character and resets velocity", async () => {
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level: coopLevel("respawn", [slotCharacter(0, -4, 3), slotCharacter(1, 12, -10)]),
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  try {
    joinSecond(game, pads);
    const p1 = game.localPlayers.character(0)!;
    const p2 = game.localPlayers.character(1)!;
    pads[1].stick(1, 0);
    game.step(10);
    pads[1].stick(0, 0);
    assert(respawnNearGroup(game.world, p2), "an anchor exists");
    const distance = apart(game, p1, p2);
    assert(distance > 0.5 && distance < 2, `beside Player 1 (${distance.toFixed(2)} m)`);
    const velocity = game.world.get(p2)!.characterState?.velocity;
    if (velocity !== undefined) assertEquals(Math.hypot(velocity.x, velocity.z), 0);
    game.step(5);
    assert(apart(game, p1, p2) < 2, "stays beside the group after Ticks run");
  } finally {
    game.stop();
  }
});

Deno.test("respawnNearGroup is false without another Player Character", async () => {
  const game = createGame({
    headless: true,
    level: coopLevel("respawnAlone", [slotCharacter(0, 0)]),
    localPlayers: { max: 2 },
  });
  await game.start();
  try {
    assertEquals(respawnNearGroup(game.world, game.localPlayers.character(0)!), false);
  } finally {
    game.stop();
  }
});

Deno.test("a joining slot spawned from slot 0's Prefab gets slot 0's Level patch", async () => {
  const registry = createGame({ headless: true }).world.registry;
  const version = (name: string) => registry.component(name)?.version ?? 1;
  const prefab = heroPrefab();
  // The Prefab is a platformer; the Level turns slot 0's instance into a slow top-down hero.
  (prefab.entities as Record<string, unknown>[])[0].characterController = {
    movement: { mode: "platformer" },
  };
  const level = {
    type: "level",
    formatVersion: 4,
    id: "level.coop-patch",
    name: "coopPatch",
    settings: { perspective: "full3d" },
    componentVersions: Object.fromEntries(
      ["atSpawnPoint", "characterController", "collider", "playerInput", "spawnPoint", "transform"]
        .map((name) => [name, version(name)]),
    ),
    entities: [
      {
        id: "ground",
        transform: { position: { x: 0, y: -0.5, z: 0 } },
        collider: { shape: { kind: "box", size: { x: 40, y: 1, z: 40 } } },
      },
      { id: "spawn", transform: { position: { x: 0, y: 1, z: 0 } }, spawnPoint: {} },
      {
        id: "hero",
        $prefab: HERO,
        characterController: { movement: { mode: "topDown", ground: { maxSpeed: 3 } } },
        transform: { position: { x: 0, y: 0.5, z: 0 } },
        atSpawnPoint: {},
      },
    ],
  };
  const content = await memoryContent([prefab, level]);
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    assets: content.assets,
    level: "level.coop-patch",
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  try {
    joinSecond(game, pads);
    game.step(2);
    const hero = game.localPlayers.character(1);
    assert(hero !== null, "Player 2 got a Character from slot 0's Prefab");
    const entity = game.world.get(hero)!;
    assertEquals(entity.prefabInstance?.prefab, HERO);
    assertEquals(entity.playerInput?.slot, 1);
    assertEquals(entity.characterController?.movement.mode, "topDown");
    assertEquals(entity.characterController?.movement.ground.maxSpeed, 3);
    const p1 = game.localPlayers.character(0)!;
    assertEquals(
      entity.characterController,
      game.world.get(p1)!.characterController,
      "the same controller as Player 1's Level entry",
    );
    assertEquals(entity.atSpawnPoint, undefined, "spawn points keep moving slot 0 only");
    assertEquals(entity.uid, undefined, "the Stable ID is not copied");
    const distance = apart(game, p1, hero);
    assert(distance > 0.5 && distance < 2, `placed beside Player 1 (${distance.toFixed(2)} m)`);
  } finally {
    game.stop();
  }
});
