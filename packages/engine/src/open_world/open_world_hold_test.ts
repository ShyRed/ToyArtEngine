/**
 * `engine.openWorldHold` (M13 §8.5, WLD-17, WLD-18): an owned body walking into a Chunk without
 * colliders stays 0.05 m inside the border with its velocity toward the Chunk zeroed (never a
 * fall), the Chunk is re-requested `now`, the stall is counted, the loading hint state follows,
 * TAE9027 after 10 s, and owned Entities are clamped into the bounds' soft border (TAE7504).
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { HeadlessGame } from "../../mod.ts";
import { openWorldChunk, openWorldTestGame } from "./test_support.ts";
import { HOLD_BORDER_INSET_M, HOLD_GAP_TICKS } from "./open_world_hold.ts";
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
    push(game, crate, 90);
    const position = crate.transform.position;
    assert(position.x <= 64 - HOLD_BORDER_INSET_M + 1e-5, `held at the border (${position.x})`);
    assert(position.x > 63.5, "it walked up to the border");
    assert(position.y >= 0.49, "never a fall");
    assertEquals(game.openWorld.chunk({ x: 1, z: 0 })?.stalled, true);
    assertEquals(game.openWorld.stats().stalls, 1);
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

Deno.test("a jump past the neighbouring Chunks is a teleport, not a hold at the old border", async () => {
  const { game, crate } = await stallRig();
  try {
    push(game, crate, 90);
    assertEquals(game.openWorld.stats().holding, true);
    // Game code writes the body 1 km ahead (a respawn): it must not be pulled back to x = 64.
    crate.transform.position.x = 1_000;
    frames(game, 2);
    assertEquals(crate.transform.position.x, 1_000);
    assertEquals(game.openWorld.stats().holding, false);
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
