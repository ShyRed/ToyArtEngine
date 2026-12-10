/**
 * `engine.cameraZones` (REN-06; M02 contract §10.2, §15.0) on real Rapier: a Player entering a
 * Camera Zone activates its camera, leaving deactivates it, NPCs do not count, and a Player
 * despawned inside a zone deactivates its camera through the synthesized exit.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, defineLevel, type HeadlessGame, type SpawnData } from "../../mod.ts";
import { GROUND, topDownCharacter } from "../testing/test_levels.ts";

/** A 3 m trigger box around x = 0 activating the camera named "zoneCamera". */
function zone(cameraId: number | null): SpawnData {
  return {
    name: { value: "zone" },
    transform: { position: { x: 0, y: 1, z: 0 } },
    collider: {
      shape: { kind: "box", size: { x: 3, y: 2, z: 3 } },
      sensor: true,
      layer: "trigger",
    },
    cameraZone: { camera: cameraId as never },
  };
}

/** A Level with a zone camera, a zone, and the given characters; the zone points at the camera. */
async function zoneGame(characters: readonly SpawnData[]): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    level: defineLevel({
      name: "cameraZonesTest",
      entities: [
        GROUND,
        { name: { value: "mainCamera" }, transform: {}, camera: { rig: "follow" } },
        {
          name: { value: "zoneCamera" },
          transform: {},
          camera: { rig: "follow", active: false, priority: 1 },
        },
        zone(null),
        ...characters,
      ],
      setup(world) {
        const [zoneCamera] = [...world.entities].filter((e) => e.name?.value === "zoneCamera");
        const [zoneEntity] = [...world.entities].filter((e) => e.name?.value === "zone");
        zoneEntity.cameraZone!.camera = zoneCamera.id;
      },
    }),
  });
  await game.start();
  await game.loadAutomation();
  return game;
}

function named(game: HeadlessGame, name: string) {
  const [id] = game.automation!.find({ name });
  return id === undefined ? undefined : game.world.get(id as never);
}

Deno.test("a Player despawned inside a zone deactivates its camera", async () => {
  const game = await zoneGame([topDownCharacter("player", 0, 0, { playerInput: {} })]);
  try {
    game.step(1);
    assertEquals(named(game, "zone")!.cameraZone!.occupants, 1);
    assertEquals(named(game, "zoneCamera")!.camera!.active, true);

    game.world.despawn(named(game, "player")!);
    game.step(1); // the synthesized exit (reason "despawned") arrives with this Tick's step
    assertEquals(named(game, "zone")!.cameraZone!.occupants, 0);
    assertEquals(named(game, "zoneCamera")!.camera!.active, false);
  } finally {
    game.stop();
  }
});

Deno.test("walking out of the zone deactivates the camera; NPCs are not counted", async () => {
  const game = await zoneGame([
    topDownCharacter("player", 0, 0, { playerInput: {} }),
    topDownCharacter("npc", 0, 0.9),
  ]);
  try {
    game.step(1);
    assertEquals(named(game, "zone")!.cameraZone!.occupants, 1, "only the Player counts");
    assertEquals(named(game, "zoneCamera")!.camera!.active, true);

    game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 }); // 6 m/s top-down run along +X
    game.step(60);
    assertEquals(named(game, "zone")!.cameraZone!.occupants, 0);
    assertEquals(named(game, "zoneCamera")!.camera!.active, false);
    assertEquals(named(game, "mainCamera")!.camera!.active, true, "other cameras untouched");
  } finally {
    game.stop();
  }
});
