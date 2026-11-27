/** CORE-11: Resources are typed World singletons created once per World (§3.6). */

import {
  assert,
  assertEquals,
  assertNotStrictEquals,
  assertStrictEquals,
  assertThrows,
} from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineResource, type ResourceData } from "./resource.ts";
import { createTestWorld } from "./test_world.ts";

const created: string[] = [];

const Board = defineResource("ecsTestBoard", {
  doc: "Test-only board.",
  create: () => {
    created.push("board");
    return { cells: [0, 0, 0], moves: 0 };
  },
});

const Score = defineResource("ecsTestScore", {
  doc: "Test-only score that reads the board.",
  create: (world) => {
    created.push("score");
    return { cellsAtStart: world.resource("ecsTestBoard").cells.length };
  },
});

declare module "../../mod.ts" {
  interface ResourceTypes {
    ecsTestBoard: ResourceData<typeof Board>;
    ecsTestScore: ResourceData<typeof Score>;
  }
}

Deno.test("defineResource builds a plain definition", () => {
  assertEquals(Board.kind, "resource");
  assertEquals(Board.name, "ecsTestBoard");
  assertEquals(Board.doc, "Test-only board.");
});

Deno.test("Resources are created once, in order, with the World, and stay the same object", () => {
  created.length = 0;
  const world = createTestWorld({ resources: [Board, Score] });
  assertEquals(created, ["board", "score"]);
  const board = world.resource("ecsTestBoard");
  board.moves++;
  assertStrictEquals(world.resource("ecsTestBoard"), board);
  assertEquals(world.resource("ecsTestBoard").moves, 1);
  assertEquals(world.resource("ecsTestScore").cellsAtStart, 3);
  assertEquals(created, ["board", "score"]);
});

Deno.test("every World gets its own Resource values", () => {
  const plugin = definePlugin({ name: "boardGame", resources: [Board] });
  const first = createSimulation({ plugins: [plugin] });
  const second = createSimulation({ plugins: [plugin] });
  assertNotStrictEquals(
    first.world.resource("ecsTestBoard"),
    second.world.resource("ecsTestBoard"),
  );
  first.dispose();
  second.dispose();
});

Deno.test("an unknown Resource name throws TAE1202 with did-you-mean", () => {
  const world = createTestWorld({ resources: [Board] });
  const error = assertThrows(() => world.resource("ecsTestBord" as never));
  assert(isToyArtError(error, "TAE1202"), String(error));
  assertEquals(error.details, { name: "ecsTestBord", candidates: ["ecsTestBoard"] });
  assert(error.why.endsWith('Did you mean "ecsTestBoard"?'));
});

Deno.test("core Resources exist in every Simulation; floatingOrigin is zero in M01", () => {
  const simulation = createSimulation();
  assertEquals(simulation.world.resource("floatingOrigin"), {
    position: { x: 0, y: 0, z: 0 },
    version: 0,
  });
  assertStrictEquals(simulation.world.resource("time"), simulation.time);
  assert(typeof simulation.world.resource("debugDraw").line === "function");
  simulation.dispose();
});
