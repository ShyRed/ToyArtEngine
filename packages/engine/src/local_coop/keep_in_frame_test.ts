/**
 * The Group Camera's Keep-in-Frame Rules (M20 contract §8.5, §15.1) on a threeQuarter camera with
 * `groupCamera`: the Tick framing is published in `groupFraming` every Tick; at the limit, push
 * removes the outward part of a Player's move intent and keeps the inward part, and catchUp
 * respawns a Player outside the frame beside the group after `catchUpSeconds`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel, type SpawnData } from "../../mod.ts";
import {
  coopLevel,
  type FakePad,
  fakePad,
  slotCharacter,
  SOUTH,
  tap,
} from "./local_coop_test_kit.ts";

setLogLevel("physics", "error");

/** A threeQuarter camera with a Group Camera whose limit is the one-Player distance. */
function groupCamera(keepInFrame: "push" | "catchUp", catchUpSeconds?: number): SpawnData {
  return {
    name: { value: "camera" },
    transform: {},
    camera: { rig: "threeQuarter" },
    groupCamera: catchUpSeconds === undefined
      ? { maxDistance: 1, keepInFrame } // catchUpSeconds keeps its default
      : { maxDistance: 1, keepInFrame, catchUpSeconds },
  };
}

/** Two joined Players standing 34 m apart, far beyond the limit frame. */
async function farApart(keepInFrame: "push" | "catchUp", catchUpSeconds: number) {
  const level = coopLevel(`keep-${keepInFrame}`, [
    slotCharacter(0, -17),
    slotCharacter(1, 17),
    groupCamera(keepInFrame, catchUpSeconds),
  ]);
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level,
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await game.loadAutomation();
  pads[0].stick(0.9, 0);
  game.step(1);
  pads[0].stick(0, 0);
  tap(game, pads[1], SOUTH);
  game.step(2);
  assertEquals(game.localPlayers.count, 2);
  const p2 = game.automation!.find({ name: "p2" })[0] as never;
  const p1 = game.automation!.find({ name: "p1" })[0] as never;
  return { game, pads, p1, p2 };
}

Deno.test("push: outward intent is removed at the limit, inward intent is kept", async () => {
  const { game, pads, p2 } = await farApart("push", 10);
  try {
    const framing = game.world.resource("groupFraming");
    assert(framing.tick !== null, "the Tick framing is published");
    assert(framing.atLimit, "34 m apart needs more than the limit");

    pads[1].stick(1, 0); // +X is out of the frame on p2's side
    game.step(1);
    const intent = game.world.get(p2)!.characterIntent!;
    // Only a slide along the frame's slanted side edge is left (it narrows toward the camera).
    assert(Math.abs(intent.move.x) < 0.05, `outward x removed (${intent.move.x})`);
    const before = game.world.get(p2)!.transform!.position.x;
    game.step(20);
    const after = game.world.get(p2)!.transform!.position.x;
    assert(after <= before + 0.1, `p2 does not walk outward (${before} -> ${after})`);

    pads[1].stick(-1, 0); // back toward the group
    game.step(1);
    assertEquals(game.world.get(p2)!.characterIntent!.move.x, -1);
  } finally {
    game.stop();
  }
});

Deno.test("push never teleports: a Player stays outside while catchUpSeconds has not passed", async () => {
  const { game, p2 } = await farApart("push", 10);
  try {
    const before = game.world.get(p2)!.transform!.position.x;
    game.step(30);
    assert(Math.abs(game.world.get(p2)!.transform!.position.x - before) < 1e-3);
  } finally {
    game.stop();
  }
});

/** Two joined Players standing 4 m apart, well inside the limit frame. */
async function close(keepInFrame: "push" | "catchUp", catchUpSeconds?: number) {
  const level = coopLevel(`close-${keepInFrame}`, [
    slotCharacter(0, -2),
    slotCharacter(1, 2),
    groupCamera(keepInFrame, catchUpSeconds),
  ]);
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level,
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await game.loadAutomation();
  pads[0].stick(0.9, 0);
  game.step(1);
  pads[0].stick(0, 0);
  tap(game, pads[1], SOUTH);
  game.step(2);
  assertEquals(game.localPlayers.count, 2);
  assert(!game.world.resource("groupFraming").atLimit, "4 m apart fits");
  const p1 = game.automation!.find({ name: "p1" })[0] as never;
  const p2 = game.automation!.find({ name: "p2" })[0] as never;
  return { game, pads, p1, p2 };
}

/**
 * Steps `ticks` Ticks and checks after each one that every target is in frame and that no
 * Character moved more than a walking step (no respawn).
 */
function stepKeepingInFrame(
  game: Awaited<ReturnType<typeof close>>["game"],
  ids: readonly never[],
  ticks: number,
): void {
  const framing = game.world.resource("groupFraming");
  for (let tick = 0; tick < ticks; tick++) {
    const before = ids.map((id) => ({ ...game.world.get(id)!.transform!.position }));
    game.step(1);
    if (Deno.env.get("DBG")) {
      console.log(
        tick,
        JSON.stringify(before),
        JSON.stringify(framing),
        JSON.stringify(ids.map((id) => game.world.get(id)!.characterIntent!.move)),
      );
    }
    assert(framing.tick !== null, "the Tick framing is published");
    // Not at the limit: one frame at or inside maxDistance holds every target.
    assert(!framing.atLimit, `tick ${tick}: everyone in frame (distance ${framing.distance})`);
    ids.forEach((id, index) => {
      const after = game.world.get(id)!.transform!.position;
      const moved = Math.hypot(after.x - before[index].x, after.z - before[index].z);
      assert(moved < 0.5, `tick ${tick}: no teleport (${moved.toFixed(2)} m)`);
    });
  }
}

Deno.test("push: Player 1 walking away stops at the limit and Player 2 is never respawned", async () => {
  const { game, pads, p1, p2 } = await close("push", 0.5);
  try {
    const p2Start = { ...game.world.get(p2)!.transform!.position };
    pads[0].stick(-1, 0); // p1 walks out of the frame on its side
    stepKeepingInFrame(game, [p1, p2], 4 * game.world.resource("time").tickRate);
    const a = game.world.get(p1)!.transform!.position;
    const b = game.world.get(p2)!.transform!.position;
    assert(a.x < -4, `p1 walked outward first (${a.x.toFixed(2)})`);
    assert(Math.abs(b.x - p2Start.x) < 1e-3, `p2 stayed where it was (${b.x.toFixed(2)})`);
    const intent = game.world.get(p1)!.characterIntent!;
    assert(Math.abs(intent.move.x) < 0.05, `p1's outward intent is removed (${intent.move.x})`);
  } finally {
    game.stop();
  }
});

Deno.test("push: both Players walking apart stay in frame (exit criterion 3)", async () => {
  const { game, pads, p1, p2 } = await close("push");
  try {
    pads[0].stick(-1, 0);
    pads[1].stick(1, 0);
    stepKeepingInFrame(game, [p1, p2], 5 * game.world.resource("time").tickRate);
    const a = game.world.get(p1)!.transform!.position;
    const b = game.world.get(p2)!.transform!.position;
    assert(b.x - a.x > 8, `they walked apart first (${(b.x - a.x).toFixed(2)} m)`);
  } finally {
    game.stop();
  }
});

Deno.test("catchUp: a Player outside the frame for catchUpSeconds respawns beside the group", async () => {
  const { game, p1, p2 } = await farApart("catchUp", 0.5);
  try {
    const ticks = Math.round(0.5 * game.world.resource("time").tickRate);
    game.step(ticks + 2);
    const a = game.world.get(p1)!.transform!.position;
    const b = game.world.get(p2)!.transform!.position;
    const apart = Math.hypot(a.x - b.x, a.z - b.z);
    assert(apart < 3, `a Player was brought beside the other (${apart.toFixed(2)} m apart)`);
  } finally {
    game.stop();
  }
});

Deno.test("without groupCamera nothing is published and intent is untouched", async () => {
  const level = coopLevel("noGroupCamera", [slotCharacter(0, -17), slotCharacter(1, 17)]);
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level,
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await game.loadAutomation();
  try {
    pads[0].stick(0.9, 0);
    game.step(1);
    pads[0].stick(0, 0);
    tap(game, pads[1], SOUTH);
    assertEquals(game.localPlayers.count, 2);
    pads[1].stick(1, 0);
    game.step(2);
    assertEquals(game.world.resource("groupFraming").tick, null);
    const p2 = game.automation!.find({ name: "p2" })[0] as never;
    assertEquals(game.world.get(p2)!.characterIntent!.move.x, 1);
  } finally {
    game.stop();
  }
});
