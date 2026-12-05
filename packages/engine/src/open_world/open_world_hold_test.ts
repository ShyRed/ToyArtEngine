/**
 * `engine.openWorldHold` (M13 §8.5, WLD-17, WLD-18): an owned body walking into a Chunk without
 * colliders stays 0.05 m inside the border with its velocity toward the Chunk zeroed (never a
 * fall), the Chunk is re-requested `now`, the stall is counted, the loading hint state follows,
 * TAE9027 after 10 s, and owned Entities are clamped into the bounds' soft border (TAE7504). The
 * spawn hold keeps a character that never stood in a built Chunk (or jumped far) where it was put
 * until its Chunk has colliders, so a spawn 0.05 m above the ground lands on it, also when two
 * Players spawn on one point, and lifts one held below the terrain onto it on release.
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { teleport } from "@toyart/physics";
import type { HeadlessGame } from "../../mod.ts";
import { openWorldChunk, openWorldTestGame } from "./test_support.ts";
import {
  HOLD_BORDER_INSET_M,
  HOLD_GAP_TICKS,
  SPAWN_HOLD_FOLLOW_DISTANCE_M,
} from "./open_world_hold.ts";
import { openWorldRuntimeOf } from "./open_world_runtime.ts";

function frames(game: HeadlessGame, count: number): void {
  for (let i = 0; i < count; i++) game.step(1);
}

/** Frames in which the crate keeps pushing toward +x at 4 m/s (like a walking Player). */
function push(
  game: HeadlessGame,
  crate: { rigidBody: { velocity: { x: number } } },
  count: number,
) {
  for (let i = 0; i < count; i++) {
    crate.rigidBody.velocity.x = 4;
    game.step(1);
  }
}

/** Chunk (0, 0) simulates with colliders; its neighbour (1, 0) has no data. */
async function stallRig(openWorld: Record<string, unknown> = {}) {
  const rig = await openWorldTestGame({
    openWorld: { rings: { simulate: 1, render: 1, lowDetail: 1 }, ...openWorld },
  });
  const { game, store } = rig;
  const crate = game.world.spawn({
    transform: { position: { x: 60, y: 0.5, z: 32 } },
    rigidBody: { kind: "dynamic", velocity: { x: 4, y: 0, z: 0 }, gravityScale: 0 },
    collider: { shape: { kind: "box", size: { x: 0.5, y: 0.5, z: 0.5 } } },
  });
  game.openWorld.focus = crate.id;
  frames(game, 1);
  store.set(openWorldChunk(0, 0));
  frames(game, 2);
  return { ...rig, crate };
}

Deno.test("a body walking into a Chunk without colliders is held at the border", async () => {
  const { game, link, crate } = await stallRig();
  const logs = captureLogs();
  try {
    assertEquals(game.openWorld.chunk({ x: 0, z: 0 })?.colliders, true);
    link.requests.length = 0;
    const stalls = game.openWorld.stats().stalls; // the spawn hold's, before (0, 0) arrived
    push(game, crate, 90);
    const position = crate.transform.position;
    assert(position.x <= 64 - HOLD_BORDER_INSET_M + 1e-5, `held at the border (${position.x})`);
    assert(position.x > 63.5, "it walked up to the border");
    assert(position.y >= 0.49, "never a fall");
    assertEquals(game.openWorld.chunk({ x: 1, z: 0 })?.stalled, true);
    assertEquals(game.openWorld.stats().stalls, stalls + 1);
    assertEquals(game.openWorld.stats().holding, true);
    assert(link.requested().includes("1,0:full:now"), "the Chunk is re-requested now");
    assert(crate.rigidBody.velocity.x <= 0, "no velocity toward the missing Chunk");

    push(game, crate, 600);
    assertEquals(logs.records.filter((r) => r.code === "TAE9027").length, 1, "once per stall");
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("a jump past the neighbouring Chunks is held where it landed, not at the old border", async () => {
  const { game, link, crate } = await stallRig();
  try {
    push(game, crate, 90);
    assertEquals(game.openWorld.stats().holding, true);
    // Game code writes the body 1 km ahead (a respawn): it must not be pulled back to x = 64.
    crate.transform.position.x = 1_000;
    frames(game, 2);
    assertEquals(crate.transform.position.x, 1_000);
    assertEquals(crate.transform.position.y, 0.5, "held in place: no fall into the unbuilt Chunk");
    assertEquals(game.openWorld.stats().holding, true);
    assert(link.requested().includes("15,0:full:now"), "its Chunk is requested now");
  } finally {
    game.stop();
  }
});

/** Default Character Controller height and the feet's margin of a server spawn (M12 §10.3), m. */
const CHARACTER_HEIGHT_M = 1;
const SPAWN_LIFT_M = 0.05;

/**
 * Chunk (0, 0) has no data yet; a Player Character stands where the server spawns it, its feet
 * 0.05 m above the flat test terrain (height 0) at (10, 10).
 */
async function spawnRig() {
  const rig = await openWorldTestGame({
    openWorld: { rings: { simulate: 1, render: 1, lowDetail: 1 } },
  });
  const spawn = { x: 10, y: SPAWN_LIFT_M + CHARACTER_HEIGHT_M / 2, z: 10 };
  const character = rig.game.world.spawn({
    transform: { position: { ...spawn } },
    characterController: { movement: { mode: "thirdPerson" } },
  });
  rig.game.openWorld.focus = character.id;
  return { ...rig, character, spawn };
}

/**
 * Steps `count` Frames and returns where the character was held: the hold sees a new Entity
 * after the query flush, so it holds it after up to 2 Ticks of fall from rest (a few cm).
 */
function heldAfter(
  game: HeadlessGame,
  entity: { transform: { position: { x: number; y: number; z: number } } },
  count: number,
) {
  frames(game, 2);
  const held = { ...entity.transform.position };
  frames(game, count - 2);
  return held;
}

/** Steps until the character rests: grounded with y unchanged for 30 Ticks (or `limit` Ticks). */
function stepUntilRest(
  game: HeadlessGame,
  entity: { transform: { position: { y: number } }; characterState?: { grounded: boolean } },
  limit = 600,
): boolean {
  let still = 0;
  let last = entity.transform.position.y;
  for (let i = 0; i < limit && still < 30; i++) {
    game.step(1);
    const y = entity.transform.position.y;
    still = entity.characterState?.grounded === true && Math.abs(y - last) < 1e-4 ? still + 1 : 0;
    last = y;
  }
  return still >= 30;
}

Deno.test("a character spawned in a Chunk without colliders waits there, then lands on it", async () => {
  const { game, store, link, character, spawn } = await spawnRig();
  try {
    const held = heldAfter(game, character, 60); // 1 s without the Chunk: a free fall is 5 m
    const position = character.transform.position;
    assertEquals(position, held, "held in place");
    assert(spawn.y - held.y < 0.05, `held where it was spawned (y ${held.y})`);
    assertEquals(character.characterState!.velocity.y, 0);
    assertEquals(game.openWorld.stats().holding, true);
    assert(link.requested().includes("0,0:full:now"), "its Chunk is requested now");

    store.set(openWorldChunk(0, 0));
    assert(stepUntilRest(game, character), `rests (y ${position.y})`);
    const feet = position.y - CHARACTER_HEIGHT_M / 2;
    assert(feet > -0.01 && feet < SPAWN_LIFT_M, `stands on the terrain (feet at ${feet})`);
    assertEquals(game.openWorld.stats().holding, false);
  } finally {
    game.stop();
  }
});

Deno.test("the spawn hold follows the server's spawn arriving after the Level's position", async () => {
  const { game, store, character, spawn } = await spawnRig();
  try {
    teleport(game.world, character.id, { x: 32, y: 12, z: 32 }); // the Level's spawn point
    const level = heldAfter(game, character, 10);
    assert(12 - level.y < 0.05, `held at the Level's spawn point (y ${level.y})`);
    // RoomJoined.spawn: a direct write farther than the follow distance.
    assert(Math.hypot(22, 11.45, 22) > SPAWN_HOLD_FOLLOW_DISTANCE_M);
    teleport(game.world, character.id, spawn);
    frames(game, 10);
    const position = character.transform.position;
    assertEquals({ x: position.x, z: position.z }, { x: spawn.x, z: spawn.z });
    assert(Math.abs(position.y - spawn.y) < 0.05, `held at the server's spawn (y ${position.y})`);
    store.set(openWorldChunk(0, 0));
    assert(stepUntilRest(game, character), `rests (y ${character.transform.position.y})`);
    assert(character.transform.position.y > CHARACTER_HEIGHT_M / 2 - 0.01, "on the terrain");
  } finally {
    game.stop();
  }
});

Deno.test("a character held below its Chunk's terrain is lifted onto it on release", async () => {
  const { game, store, character, spawn } = await spawnRig();
  try {
    // A spawn 0.72 m under the ground (the server once took another Chunk's spawn point height).
    teleport(game.world, character.id, { ...spawn, y: spawn.y - 0.72 });
    frames(game, 10);
    store.set(openWorldChunk(0, 0));
    assert(stepUntilRest(game, character), `rests (y ${character.transform.position.y})`);
    const feet = character.transform.position.y - CHARACTER_HEIGHT_M / 2;
    assert(feet > -0.01 && feet < SPAWN_LIFT_M, `lifted onto the terrain (feet at ${feet})`);
  } finally {
    game.stop();
  }
});

Deno.test("two Players spawned on one point both end standing on the terrain", async () => {
  const { game, store, character, spawn } = await spawnRig();
  try {
    // The first Player's Remote Copy: a kinematic capsule of the character's size, at the spawn
    // (the hold never moves it: it has neither a dynamic body nor a Character Controller).
    const copy = game.world.spawn({
      transform: { position: { ...spawn } },
      rigidBody: { kind: "kinematicPosition" },
      collider: { shape: { kind: "capsule", height: CHARACTER_HEIGHT_M, radius: 0.3 } },
    });
    const held = heldAfter(game, character, 30);
    assertEquals(character.transform.position, held, "held inside the copy, not pushed away");
    store.set(openWorldChunk(0, 0));
    assert(
      stepUntilRest(game, character),
      `rests (${JSON.stringify(character.transform.position)})`,
    );
    const position = character.transform.position;
    const feet = position.y - CHARACTER_HEIGHT_M / 2;
    assert(feet > -0.01, `above the terrain (feet at ${feet})`);
    assertEquals(copy.transform.position, spawn, "the Remote Copy stays where its Owner puts it");
  } finally {
    game.stop();
  }
});

Deno.test("a hold with short gaps (a push in one Tick of each 5) is one hold for the hint", async () => {
  const { game, crate } = await stallRig();
  try {
    push(game, crate, 90); // at the border
    frames(game, HOLD_GAP_TICKS + 1); // the first hold is over
    const runtime = openWorldRuntimeOf(game.world);
    let since = -1;
    for (let frame = 0; frame < 8; frame++) {
      crate.rigidBody.velocity.x = 60; // one Tick moves it 1 m: into the neighbour, held
      frames(game, 1);
      crate.rigidBody.velocity.x = 0; // the Frame's other 4 Ticks hold nothing
      frames(game, 4);
      if (frame === 0) since = runtime.holdSince;
      assert(since >= 0, "the first write starts a hold");
      assertEquals(runtime.holdSince, since, `frame ${frame}: the 4 Ticks without a hold keep it`);
    }
    frames(game, HOLD_GAP_TICKS + 1);
    assertEquals(runtime.holdSince, -1, "a longer gap ends the hold");
  } finally {
    game.stop();
  }
});

Deno.test("the hold's re-request lifts a refusal of the stalled Chunk", async () => {
  const { game, link, crate } = await stallRig();
  try {
    link.refused.add("1,0"); // e.g. unavailable while the centre stays put
    link.requests.length = 0;
    push(game, crate, 90);
    assertEquals(game.openWorld.stats().holding, true);
    assert(link.retried.includes("1,0"), "re-requested through retry");
    assertEquals(link.refused.has("1,0"), false, "the refusal is lifted");
    assert(link.requested().includes("1,0:full:now"));
  } finally {
    game.stop();
  }
});

Deno.test("the hold ends once the Chunk has colliders", async () => {
  const { game, store, crate } = await stallRig();
  try {
    push(game, crate, 90);
    assertEquals(game.openWorld.stats().holding, true);
    store.set(openWorldChunk(1, 0));
    frames(game, 4);
    push(game, crate, 30);
    assert(crate.transform.position.x > 64.5, `it crossed (${crate.transform.position.x})`);
    assertEquals(game.openWorld.stats().holding, false);
    assertEquals(game.openWorld.chunk({ x: 1, z: 0 })?.stalled, false);
  } finally {
    game.stop();
  }
});

Deno.test("owned Entities are clamped into the bounds' soft border with TAE7504 once", async () => {
  const logs = captureLogs();
  const { game, crate } = await stallRig({ bounds: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 } });
  try {
    push(game, crate, 90);
    assert(crate.transform.position.x <= 63.5 + 1e-5, `clamped (${crate.transform.position.x})`);
    assertEquals(logs.records.filter((r) => r.code === "TAE7504").length, 1);
  } finally {
    logs.dispose();
    game.stop();
  }
});
