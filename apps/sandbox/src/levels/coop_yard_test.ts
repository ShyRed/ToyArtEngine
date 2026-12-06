/**
 * The M20 co-op yard headless (contract §13.1): `level.coop-yard` loads by Asset ID with a
 * three-quarter Group Camera (push) and two Spawn Points; the sandbox Project allows four Local
 * Players and Plugin "sandboxCoopYard" opens joins only in the yard; a joining Player 2 gets a
 * Character from the Player's Prefab; walking apart pulls the camera back until its limit;
 * `coopYard.requestKeepInFrame` switches the rule at the next Tick; the panel's readout text.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, GROUP_CAMERA_DEFAULTS, type HeadlessGame, setLogLevel } from "@toyart/engine";
import { sandboxProject } from "../../toyart.project.ts";
import { runInputScript } from "../../recordings/run_input_script.ts";
import { coopYardScript } from "../../recordings/coop_yard_script.ts";
import { COOP_YARD } from "./coop_yard.ts";
import { coopYardReadout } from "./coop_yard_panel.ts";

setLogLevel("physics", "error");

async function startYard(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, project: sandboxProject, level: "level.coop-yard" });
  await game.start();
  return game;
}

Deno.test("level.coop-yard: a push Group Camera on the three-quarter rig and two Spawn Points", async () => {
  const game = await startYard();
  try {
    assertEquals(game.world.resource("level").current, "coopYard");
    const cameras = game.world.query({ with: ["camera", "groupCamera"] }).entities;
    assertEquals(cameras.length, 1);
    assertEquals(cameras[0].camera.rig, "threeQuarter");
    assertEquals(cameras[0].groupCamera.keepInFrame, "push");
    const spawns = game.world.query({ with: ["spawnPoint"] }).entities.map((entity) =>
      entity.spawnPoint.name
    );
    assertEquals(spawns.sort(), ["default", "player2"]);
    const p1 = game.world.get(game.localPlayers.character(0)!)!.transform!.position;
    assertEquals([p1.x, p1.z], [COOP_YARD.spawn.x, COOP_YARD.spawn.z]);
  } finally {
    game.stop();
  }
});

Deno.test("the sandbox allows four Local Players and opens joins only in the co-op yard", async () => {
  const yard = await startYard();
  const other = createGame({ headless: true, project: sandboxProject, level: "level.music-box" });
  await other.start();
  try {
    assertEquals(yard.localPlayers.max, 4);
    yard.step(1);
    other.step(1);
    assertEquals(yard.localPlayers.joining, true, "open in the yard");
    assertEquals(other.localPlayers.joining, false, "closed in other Levels");
  } finally {
    yard.stop();
    other.stop();
  }
});

Deno.test("Player 2 joins with a Prefab Character; apart, the camera pulls back to its limit", async () => {
  const game = await startYard();
  try {
    const distances: number[] = [];
    runInputScript(game, coopYardScript, (g) => {
      const framing = g.world.resource("groupFraming");
      if (framing.tick !== null) distances.push(framing.distance);
    });
    const p2 = game.localPlayers.character(1);
    assert(p2 !== null, "Player 2 has a Character");
    assertEquals(game.world.get(p2)!.prefabInstance?.prefab, "prefab.windup-toy");
    assertEquals(game.world.get(p2)!.playerInput?.slot, 1);
    const base = Math.min(...distances);
    const limit = base * GROUP_CAMERA_DEFAULTS.maxDistanceScale;
    const farthest = Math.max(...distances);
    assert(farthest > base * 1.5, `the camera pulled back (${base} → ${farthest} m)`);
    assert(farthest <= limit + 1e-6, `and stopped at its limit ${limit} m (saw ${farthest} m)`);
    assertEquals(distances.at(-1), base, "back together, the camera returns to its base distance");
  } finally {
    game.stop();
  }
});

Deno.test("coopYard.requestKeepInFrame switches the yard camera's rule at the next Tick", async () => {
  const game = await startYard();
  try {
    game.world.resource("coopYard").requestKeepInFrame("catchUp");
    const camera = game.world.query({ with: ["groupCamera"] }).entities[0];
    assertEquals(camera.groupCamera.keepInFrame, "push", "not before the Tick");
    game.step(1);
    assertEquals(camera.groupCamera.keepInFrame, "catchUp");
  } finally {
    game.stop();
  }
});

Deno.test("coopYardReadout: Players, then distance, centre and the limit", () => {
  const framing = { tick: null, centre: { x: 1.25, y: 0, z: -3 }, distance: 12, atLimit: false };
  assertEquals(coopYardReadout(1, 4, framing), "Players 1/4\nno framing yet");
  assertEquals(
    coopYardReadout(2, 4, { ...framing, tick: 7, atLimit: true }),
    "Players 2/4\ndistance 12.0 m\ncentre 1.3, -3.0\nat limit yes",
  );
});
