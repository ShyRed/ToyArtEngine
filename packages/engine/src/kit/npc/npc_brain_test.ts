/**
 * NPC brains (M16 contract §9): the first state and home, transitions in order with
 * `npcStateChanged`, steering that moves an NPC without a controller, `pathTo` around a wall over
 * the `navMap` Resource with the `arrived` transition, Flag transitions, TAE9034, and determinism.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { createWalkableGrid } from "@toyart/world";
import { createGame } from "../../create_game.ts";
import type { HeadlessGame } from "../../game.ts";
import { createFlagsPlugin } from "../flags/flags_plugin.ts";
import { resolveKitOptions } from "../kit_options.ts";
import { createNavPlugin } from "../nav/nav_plugin.ts";
import { createNpcPlugin } from "./npc_plugin.ts";
import { goOnline, kitGame } from "../combat/kit_test_support.ts";

function npcGame(): HeadlessGame {
  const options = resolveKitOptions();
  return createGame({
    headless: true,
    plugins: [createFlagsPlugin(), createNavPlugin(options), createNpcPlugin(options)],
  });
}

/** A state with defaults filled in. */
function state(name: string, extra: Record<string, unknown> = {}) {
  return { name, steer: "idle", target: "none", speed: 1, transitions: [], ...extra };
}

Deno.test("an NPC seeks the nearest Player and switches state when it is close", () => {
  const game = npcGame();
  try {
    game.world.spawn({ transform: { position: { x: 5, y: 0, z: 0 } }, playerInput: {} });
    const npc = game.world.spawn({
      transform: { position: { x: 0, y: 0, z: 0 } },
      npcBrain: {
        initial: "chase",
        states: [
          state("chase", {
            steer: "seek",
            target: "nearestPlayer",
            transitions: [{ to: "rest", when: "playerWithin", value: 1 }],
          }),
          state("rest"),
        ],
      },
    } as never);
    game.world.flush();
    const reader = game.events.reader("npcStateChanged");
    game.step(1);
    const brain = game.world.get(npc.id)!.npcBrain!;
    assertEquals([brain.state, brain.home], ["chase", { x: 0, y: 0, z: 0 }]);
    game.step(120);
    assertEquals(brain.state, "rest");
    const position = game.world.get(npc.id)!.transform!.position;
    assert(position.x > 3.9 && position.x < 4.2, String(position.x));
    assertEquals(reader.read().map((event) => [event.from, event.to]), [["chase", "rest"]]);
  } finally {
    game.stop();
  }
});

Deno.test("online, playerWithin sees a stripped Remote Copy of another Player's Character", () => {
  const options = resolveKitOptions();
  const game = kitGame([createFlagsPlugin(), createNavPlugin(options), createNpcPlugin(options)]);
  try {
    goOnline(game, 1);
    // A default Remote Copy: no playerInput or characterController, a capsule collider instead.
    game.world.spawn({
      transform: { position: { x: 0.5, y: 0, z: 0 } },
      characterState: {},
      collider: { shape: { kind: "capsule" }, layer: "player" },
      networked: {},
      netEntity: { netId: 9, owner: 2 },
      netRemote: {},
    } as never);
    const npc = game.world.spawn({
      transform: {},
      npcBrain: {
        initial: "idle",
        states: [
          state("idle", { transitions: [{ to: "alert", when: "playerWithin", value: 1 }] }),
          state("alert"),
        ],
      },
    } as never);
    game.step(2);
    assertEquals(game.world.get(npc.id)!.npcBrain!.state, "alert");
  } finally {
    game.stop();
  }
});

Deno.test("pathTo walks around a wall over the navMap and fires arrived; flags switch states", () => {
  const game = npcGame();
  try {
    const grid = createWalkableGrid({ originX: 0, originZ: 0, cellSize: 1, width: 10, depth: 10 });
    for (let row = 0; row < 8; row++) grid.cells[row * 10 + 5] = 0; // a wall at x 5..6, z 0..8
    game.world.resource("navMap").add("yard", grid);
    const npc = game.world.spawn({
      transform: { position: { x: 1.5, y: 0, z: 1.5 } },
      npcBrain: {
        initial: "walk",
        states: [
          state("walk", {
            steer: "pathTo",
            target: "point",
            point: { x: 8.5, y: 0, z: 1.5 },
            transitions: [{ to: "wait", when: "arrived" }],
          }),
          state("wait", { transitions: [{ to: "home", when: "flag", name: "goHome", value: 1 }] }),
          state("home", { steer: "arrive", target: "home" }),
        ],
      },
    } as never);
    game.world.flush();
    let maxZ = 0;
    for (let i = 0; i < 600 && game.world.get(npc.id)!.npcBrain!.state !== "wait"; i++) {
      game.step(1);
      maxZ = Math.max(maxZ, game.world.get(npc.id)!.transform!.position.z);
    }
    const position = game.world.get(npc.id)!.transform!.position;
    assertEquals(game.world.get(npc.id)!.npcBrain!.state, "wait");
    assert(Math.hypot(position.x - 8.5, position.z - 1.5) <= 0.41, JSON.stringify(position));
    assert(maxZ > 8, `went around the wall (max z ${maxZ})`);
    game.world.resource("flags").set("goHome", 1);
    game.step(2);
    assertEquals(game.world.get(npc.id)!.npcBrain!.state, "home");
  } finally {
    game.stop();
  }
});

Deno.test("a brain naming an unknown state logs TAE9034 once and does not run", () => {
  const game = npcGame();
  const logs = captureLogs();
  try {
    const npc = game.world.spawn({
      transform: {},
      npcBrain: { initial: "missing", states: [state("idle")] },
    } as never);
    game.world.flush();
    game.step(3);
    assertEquals(logs.records.filter((record) => record.code === "TAE9034").length, 1);
    assertEquals(game.world.get(npc.id)!.npcBrain!.state, "");
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("wandering NPCs move the same way in two runs (seeded per Entity)", () => {
  const run = () => {
    const game = npcGame();
    try {
      const npc = game.world.spawn({
        name: { value: "sheep" },
        transform: {},
        npcBrain: { initial: "roam", states: [state("roam", { steer: "wander", speed: 0.5 })] },
      } as never);
      game.world.flush();
      game.step(90);
      return { ...game.world.get(npc.id)!.transform!.position };
    } finally {
      game.stop();
    }
  };
  const first = run();
  assertEquals(run(), first);
  assert(Math.hypot(first.x, first.z) > 0.1);
});
