import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  createSimulation,
  definePlugin,
  defineSystem,
  isToyArtError,
  type Plugin,
  type Simulation,
} from "@toyart/core";
import type { InputOptions } from "./default_bindings.ts";
import { createInputPlugin } from "./input_plugin.ts";
import { getGameInput } from "./input_state.ts";

/** A Simulation with the input Plugin and a tick System that records what it reads each Tick. */
function simulate(options: InputOptions = {}, extra: readonly Plugin[] = []) {
  const ticks: { jumpPressed: boolean; jumpHeld: boolean; jumpReleased: boolean; moveX: number }[] =
    [];
  const recorder = definePlugin({
    name: "recorder",
    systems: {
      record: defineSystem({
        phase: "tick",
        run(world) {
          const input = world.resource("input");
          ticks.push({
            jumpPressed: input.pressed("jump"),
            jumpHeld: input.held("jump"),
            jumpReleased: input.released("jump"),
            moveX: input.axis("move").x,
          });
        },
      }),
    },
  });
  const simulation: Simulation = createSimulation({
    plugins: [createInputPlugin({ ...options, devices: "none" }), recorder, ...extra],
  });
  return { simulation, input: getGameInput(simulation.world), ticks };
}

Deno.test("input Plugin: Resource input, input.poll in phase input, input.latch first in preTick", () => {
  const { simulation } = simulate();
  const systems = simulation.registry.systems();
  const poll = systems.find((s) => s.name === "input.poll");
  const latch = systems.find((s) => s.name === "input.latch");
  assertEquals(poll?.phase, "input");
  assertEquals(latch?.phase, "preTick");
  assertEquals(systems.filter((s) => s.phase === "preTick")[0].name, "input.latch");
  assertEquals(simulation.registry.resources().find((r) => r.name === "input")?.plugin, "input");
  assert(simulation.describeSchedule().includes("input.poll"));
  simulation.dispose();
});

Deno.test("input Plugin: setAxis(move, { ticks: 60 }) then step(60) moves exactly those 60 Ticks", () => {
  const { simulation, input, ticks } = simulate();
  input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  simulation.step(60);
  simulation.step(1);
  assertEquals(ticks.length, 61);
  assert(ticks.slice(0, 60).every((t) => t.moveX === 1));
  assertEquals(ticks[60].moveX, 0);
  simulation.dispose();
});

Deno.test("input Plugin: press(jump, { ticks: 1 }) through step()", () => {
  const { simulation, input, ticks } = simulate();
  input.press("jump", { ticks: 1 });
  simulation.step(1);
  simulation.step(1);
  assertEquals(ticks, [
    { jumpPressed: true, jumpHeld: true, jumpReleased: false, moveX: 0 },
    { jumpPressed: false, jumpHeld: false, jumpReleased: true, moveX: 0 },
  ]);
  simulation.dispose();
});

Deno.test("input Plugin: a device tap between Frames reaches the next Tick of advance()", () => {
  const { simulation, ticks } = simulate();
  const runtime = simulation.world.resource("input") as unknown as {
    setButton(id: string, down: boolean): void;
  };
  simulation.advance(1 / 120); // a Frame without a Tick
  runtime.setButton("Space", true);
  runtime.setButton("Space", false);
  simulation.advance(1 / 120); // accumulates to one Tick
  assertEquals(ticks.length, 1);
  assertEquals(ticks[0], { jumpPressed: true, jumpHeld: false, jumpReleased: true, moveX: 0 });
  simulation.dispose();
});

Deno.test("input Plugin: frame-phase Systems read Frame edges", () => {
  const seen: boolean[] = [];
  const ui = definePlugin({
    name: "ui",
    systems: {
      show: defineSystem({
        phase: "postRender",
        run(world) {
          seen.push(world.resource("input").pressed("interact"));
        },
      }),
    },
  });
  const { simulation, input } = simulate({}, [ui]);
  input.press("interact", { ticks: 2 });
  simulation.step(0);
  simulation.step(0);
  assertEquals(seen, [true, false]);
  simulation.dispose();
});

Deno.test("createInputPlugin: invalid options throw before anything runs", () => {
  const error = assertThrows(() =>
    createInputPlugin({ actions: { jump: ["Spaec"] } as never, devices: "none" })
  );
  assert(isToyArtError(error, "TAE3002"));
  const devices = assertThrows(() => createInputPlugin({ devices: "dom" as never }));
  assert(isToyArtError(devices, "TAE3005"));
});

Deno.test("getGameInput without the input Plugin throws TAE1202", () => {
  const simulation = createSimulation({});
  const error = assertThrows(() => getGameInput(simulation.world));
  assert(isToyArtError(error, "TAE1202"));
  simulation.dispose();
});
