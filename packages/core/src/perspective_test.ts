import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "./errors/toyart_error.ts";
import { createSimulation } from "./loop/simulation.ts";
import { definePlugin } from "./schedule/plugin.ts";
import { defineSystem } from "./schedule/system.ts";
import {
  assertPerspective,
  createPerspectiveState,
  isPerspective,
  type Perspective,
  PERSPECTIVES,
} from "./perspective.ts";

Deno.test("PERSPECTIVES lists the three Perspectives", () => {
  assertEquals(PERSPECTIVES, ["full3d", "topDown", "sideScroller"]);
  assert(Object.isFrozen(PERSPECTIVES));
  assert(isPerspective("topDown"));
  assert(!isPerspective("isometric"));
  assert(!isPerspective(3));
});

Deno.test("perspective.set changes the value and increments the version", () => {
  const state = createPerspectiveState("full3d");
  assertEquals([state.current, state.version], ["full3d", 0]);
  state.set("sideScroller");
  assertEquals([state.current, state.version], ["sideScroller", 1]);
  state.set("topDown");
  assertEquals([state.current, state.version], ["topDown", 2]);
});

Deno.test("perspective.set with the current value keeps the version", () => {
  const state = createPerspectiveState("topDown");
  state.set("topDown");
  assertEquals([state.current, state.version], ["topDown", 0]);
});

Deno.test("perspective.set with an unknown value throws TAE1114 with did-you-mean", () => {
  const state = createPerspectiveState("full3d");
  const error = assertThrows(
    () => state.set("sidescroller" as Perspective),
  ) as ToyArtError;
  assert(isToyArtError(error, "TAE1114"));
  assert(error.why.includes('"sideScroller"'), error.why);
  assertEquals(error.details.candidates, ["sideScroller"]);
  assertEquals([state.current, state.version], ["full3d", 0], "nothing changed");
});

Deno.test("assertPerspective names the caller in TAE1114", () => {
  const error = assertThrows(() => assertPerspective("2.5d", "loadLevel()")) as ToyArtError;
  assert(isToyArtError(error, "TAE1114"));
  assert(error.what.includes("loadLevel()"), error.what);
});

Deno.test("corePlugin registers Resource perspective with SimulationOptions.perspective", () => {
  const simulation = createSimulation({ perspective: "sideScroller" });
  const state = simulation.world.resource("perspective");
  assertEquals([state.current, state.version], ["sideScroller", 0]);
  simulation.dispose();
});

Deno.test('the perspective Resource defaults to "full3d"', () => {
  const simulation = createSimulation();
  assertEquals(simulation.world.resource("perspective").current, "full3d");
  simulation.dispose();
});

Deno.test("an unknown SimulationOptions.perspective is a TAE1112 problem", () => {
  const error = assertThrows(() =>
    createSimulation({ perspective: "iso" as Perspective, tickRate: 0 })
  ) as ToyArtError;
  assert(isToyArtError(error, "TAE1112"));
  assertEquals(error.problems.map((problem) => problem.path).sort(), ["perspective", "tickRate"]);
});

Deno.test("perspective.set works inside a phase and takes effect at once", () => {
  const seen: string[] = [];
  const switcher = definePlugin({
    name: "switcher",
    systems: {
      change: defineSystem({
        run: (world) => world.resource("perspective").set("topDown"),
      }),
      read: defineSystem({
        after: ["switcher.change"],
        run: (world) => void seen.push(world.resource("perspective").current),
      }),
    },
  });
  const simulation = createSimulation({ plugins: [switcher] });
  simulation.step(1);
  assertEquals(seen, ["topDown"]);
  assertEquals(simulation.world.resource("perspective").version, 1);
  simulation.dispose();
});
