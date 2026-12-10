/**
 * `engine.levelPortals` (WLD-14, M04 §6.7) on real Rapier: a Player (atSpawnPoint) running into an
 * enabled portal requests its code Level by name with the portal's Spawn Point and a Tick-counted
 * fade; a disabled portal and an Entity without the marker request nothing; a portal with both
 * targets set logs TAE7302 once per Entity.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, defineLevel, type HeadlessGame, type SpawnData } from "../../mod.ts";
import { GROUND, topDownCharacter } from "../testing/test_levels.ts";

/** A 2 m sensor at x = 3 carrying `portal`. */
function portal(data: Record<string, unknown>): SpawnData {
  return {
    name: { value: "portal" },
    transform: { position: { x: 3, y: 1, z: 0 } },
    collider: {
      shape: { kind: "box", size: { x: 2, y: 2, z: 2 } },
      sensor: true,
      layer: "trigger",
    },
    levelPortal: data as never,
  };
}

const OTHER = defineLevel({
  name: "other",
  entities: [
    GROUND,
    topDownCharacter("player", 0, 0, { atSpawnPoint: {} }),
    {
      name: { value: "door" },
      transform: { position: { x: -5, y: 0.5, z: 2 } },
      spawnPoint: { name: "door" },
    },
  ],
});

/** A started Game whose Level has the given portal and a runner (atSpawnPoint unless `marker` false). */
async function portalGame(data: Record<string, unknown>, marker = true): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    levels: { other: OTHER },
    level: defineLevel({
      name: "portalTest",
      entities: [
        GROUND,
        topDownCharacter(
          "player",
          0,
          0,
          marker ? { atSpawnPoint: {}, playerInput: {} } : { playerInput: {} },
        ),
        portal(data),
      ],
    }),
  });
  await game.start();
  await game.loadAutomation();
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 }); // 6 m/s along +X into the portal
  return game;
}

/** Position of the Entity named `name`. */
function positionOf(game: HeadlessGame, name: string) {
  const [id] = game.automation!.find({ name });
  return game.world.get(id as never)?.transform?.position;
}

Deno.test("a Player entering a portal requests its code Level with a Tick-counted fade and Spawn Point", async () => {
  const game = await portalGame({ codeLevel: "other", spawnPoint: "door", fadeS: 0.1 });
  try {
    const level = game.world.resource("level");
    let requestedAt = -1;
    for (let tick = 0; tick < 60 && requestedAt < 0; tick++) {
      game.step(1);
      if (level.pending !== null) requestedAt = game.time.tick;
    }
    assertEquals(level.pending, "other");
    assertEquals(level.phase, "fadingOut");
    game.step(6); // ceil(0.1 s · 60) fade-out Ticks, then the switch
    assertEquals(level.current, "other");
    assertEquals(level.phase, "fadingIn");
    const player = positionOf(game, "player")!;
    assertEquals([player.x, player.z], [-5, 2], "placed at the portal's Spawn Point");
    game.step(6);
    assertEquals(level.phase, "idle");
    assertEquals(level.fade, 0);
  } finally {
    game.stop();
  }
});

Deno.test("a disabled portal and a runner without atSpawnPoint request nothing", async () => {
  for (
    const [data, marker] of [[{ codeLevel: "other", enabled: false }, true], [{
      codeLevel: "other",
    }, false]] as const
  ) {
    const game = await portalGame({ ...data }, marker);
    try {
      game.step(60);
      assertEquals(game.world.resource("level").current, "portalTest");
      assertEquals(game.world.resource("level").pending, null);
    } finally {
      game.stop();
    }
  }
});

Deno.test("a portal naming both targets logs TAE7302 once and requests nothing", async () => {
  const game = await portalGame({ codeLevel: "other", level: "level.other" });
  try {
    game.step(30);
    game.input.setAxis("move", { x: -1, y: 0 }, { ticks: 30 }); // leave and enter again
    game.step(30);
    game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 30 });
    game.step(30);
    const codes = game.automation!.errors().map((error) => error.code);
    assertEquals(codes.filter((code) => code === "TAE7302").length, 1);
    assertEquals(game.world.resource("level").pending, null);
  } finally {
    game.stop();
  }
});
