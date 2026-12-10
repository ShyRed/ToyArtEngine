/**
 * `createTestWorld` (M16 contract §19.1), method by method on small code Levels: stepping and
 * `stepSeconds`, `press` with Tick counts, `hold`/`release`, 2D and 1D Axes, per-slot injection
 * with Local Players joined at start, `player`/`entity` lookups and TAE9042, event capture with
 * payload copies and `clearEvents`, the seed and `onSystemError: "throw"`, a Level document read
 * from `contentRoot` through the file loader, and `dispose`.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals, assertRejects, assertThrows } from "@std/assert";
import {
  captureLogs,
  defineEvent,
  defineLevel,
  definePlugin,
  defineProject,
  defineResource,
  defineSystem,
  type EventData,
  field,
  isToyArtError,
  type ResourceData,
  setLogLevel,
} from "../../mod.ts";
import { memoryContent, testLevel } from "./memory_content.ts";
import { GROUND, topDownCharacter } from "./test_levels.ts";
import { createTestWorld } from "./create_test_world.ts";
import { ENGINE_TESTING_MARKER } from "./engine_testing_marker.ts";

setLogLevel("physics", "error");

/** Emitted every Tick with the Tick number (event capture tests). */
const TestWorldPing = defineEvent("testWorldPing", {
  doc: "Test World tests: emitted every Tick.",
  fields: { tick: field.integer(), label: field.string() },
});

/** What the probe System saw per slot. */
const TestWorldProbe = defineResource("testWorldProbe", {
  doc: "Test World tests: input seen by the probe System.",
  create: () => ({
    jumpPresses: [0, 0],
    jumpHeldTicks: [0, 0],
    move: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
    zoom: 0,
    fail: false,
    random: 0,
  }),
});

declare module "../../mod.ts" {
  interface EventTypes {
    testWorldPing: EventData<typeof TestWorldPing>;
  }
  interface ResourceTypes {
    testWorldProbe: ResourceData<typeof TestWorldProbe>;
  }
}

/** Records the input of slots 0 and 1 every Tick and emits `testWorldPing`. */
const probePlugin = definePlugin({
  name: "testWorldProbe",
  doc: "Test World tests: input probe and event source.",
  events: [TestWorldPing],
  resources: [TestWorldProbe],
  systems: {
    probe: defineSystem({
      doc: "Records slot 0 and slot 1 input; emits testWorldPing.",
      run(world, { events, time, random }) {
        const probe = world.resource("testWorldProbe");
        if (probe.fail) throw new Error("probe failure");
        for (const slot of [0, 1]) {
          const input = world.resource("localPlayers").input(slot);
          if (input === null) continue;
          if (input.pressed("jump")) probe.jumpPresses[slot]++;
          if (input.held("jump")) probe.jumpHeldTicks[slot]++;
          const move = input.axis("move");
          probe.move[slot] = { x: move.x, y: move.y };
        }
        probe.zoom = world.resource("input").axis("zoom");
        probe.random = random.float();
        events.emit("testWorldPing", { tick: time.tick, label: "ping" });
      },
    }),
  },
});

const level = defineLevel({
  name: "testWorldYard",
  entities: [
    GROUND,
    topDownCharacter("p1", -3, 0, { playerInput: { slot: 0 } }),
    topDownCharacter("p2", 3, 0, { playerInput: { slot: 1 } }),
  ],
});

Deno.test("M24 §2.3: a Test World carries ENGINE_TESTING_MARKER as its string tag", async () => {
  const test = await createTestWorld({ plugins: [probePlugin], level });
  try {
    assertEquals(String(test), `[object ${ENGINE_TESTING_MARKER}]`);
  } finally {
    await test.dispose();
  }
});

Deno.test("step, stepSeconds and press with Tick counts", async () => {
  const test = await createTestWorld({ plugins: [probePlugin], level });
  try {
    const probe = test.world.resource("testWorldProbe");
    test.press("jump", { ticks: 3 });
    test.step(5);
    assertEquals(test.game.time.tick, 5);
    assertEquals(probe.jumpPresses[0], 1, "one pressed edge");
    assertEquals(probe.jumpHeldTicks[0], 3, "held for 3 Ticks, then released");
    test.stepSeconds(0.5);
    assertEquals(test.game.time.tick, 35);
    test.step();
    assertEquals(test.game.time.tick, 36);
  } finally {
    await test.dispose();
  }
});

Deno.test("hold until release; 2D and 1D Axes until changed", async () => {
  const test = await createTestWorld({ plugins: [probePlugin], level });
  try {
    const probe = test.world.resource("testWorldProbe");
    test.hold("jump");
    test.step(10);
    assertEquals([probe.jumpPresses[0], probe.jumpHeldTicks[0]], [1, 10]);
    test.release("jump");
    test.step(3);
    assertEquals(probe.jumpHeldTicks[0], 10);
    test.axis("move", 0.6, -0.8);
    test.axis("zoom", -1, 0);
    test.step(4);
    assertEquals(probe.move[0], { x: 0.6, y: -0.8 });
    assertEquals(probe.zoom, -1);
    const p1 = test.world.get(test.player(0))!;
    assert(p1.transform!.position.x > -3, "the injected move Axis walks the Character");
  } finally {
    await test.dispose();
  }
});

Deno.test("localPlayers joins slots at start; injection and player() per slot", async () => {
  const test = await createTestWorld({ plugins: [probePlugin], level, localPlayers: 2 });
  try {
    const probe = test.world.resource("testWorldProbe");
    assertEquals(test.game.localPlayers.count, 2);
    assertEquals(test.game.localPlayers.player(1)!.device, { kind: "none" });
    test.press("jump", { slot: 1, ticks: 2 });
    test.axis("move", 1, 0, 1);
    test.step(3);
    assertEquals(probe.jumpPresses, [0, 1]);
    assertEquals(probe.move[1], { x: 1, y: 0 });
    assertEquals(probe.move[0], { x: 0, y: 0 });
    assertEquals(test.world.get(test.player(1))!.name!.value, "p2");
    const error = assertThrows(() => test.press("jump", { slot: 2 }));
    assert(isToyArtError(error, "TAE9042"), String(error));
  } finally {
    await test.dispose();
  }
});

Deno.test("player() and entity() fail with TAE9042 when nothing matches", async () => {
  const test = await createTestWorld({ plugins: [probePlugin], level });
  try {
    for (const lookup of [() => test.player(3), () => test.entity("nobody")]) {
      const error = assertThrows(lookup);
      assert(isToyArtError(error, "TAE9042"), String(error));
    }
    const unknown = assertThrows(() => test.press("noSuchAction"));
    assert(isToyArtError(unknown, "TAE3001"), String(unknown));
  } finally {
    await test.dispose();
  }
});

Deno.test("events: payload copies since start, clearEvents, TAE1204 for unknown names", async () => {
  const test = await createTestWorld({ plugins: [probePlugin], level });
  try {
    test.step(3);
    const pings = test.events("testWorldPing");
    assertEquals(pings.map((ping) => ping.tick), [0, 1, 2]);
    (pings[0] as { label: string }).label = "changed";
    assertEquals(test.events("testWorldPing")[0].label, "ping", "a copy each call");
    test.clearEvents();
    assertEquals(test.events("testWorldPing"), []);
    test.step(2);
    assertEquals(test.events("testWorldPing").map((ping) => ping.tick), [3, 4]);
    const error = assertThrows(() => test.events("noSuchEvent" as "testWorldPing"));
    assert(isToyArtError(error, "TAE1204"), String(error));
  } finally {
    await test.dispose();
  }
});

Deno.test("the seed defaults to 1; System errors throw; dispose is idempotent", async () => {
  const runs: number[] = [];
  for (const seed of [undefined, 1, 2]) {
    const test = await createTestWorld({ plugins: [probePlugin], level, seed });
    test.step(1);
    runs.push(test.world.resource("testWorldProbe").random);
    await test.dispose();
    await test.dispose();
    assertEquals(test.game.state, "stopped");
  }
  assertEquals(runs[0], runs[1]);
  assertNotEquals(runs[1], runs[2]);

  const failing = await createTestWorld({ plugins: [probePlugin], level });
  failing.world.resource("testWorldProbe").fail = true;
  assertThrows(() => failing.step(1), Error, "probe failure");
  await failing.dispose();
});

Deno.test("a Level document from contentRoot through the file loader; level by key of levels", async () => {
  const dir = await Deno.makeTempDir({ prefix: "toyart-test-world-" });
  try {
    const document = testLevel("tw", 2);
    const content = await memoryContent([document]);
    const entry = content.assets.manifest!;
    const file = (entry as { assets: Record<string, { file: string }> }).assets["level.tw"].file;
    await Deno.writeTextFile(`${dir}/${file}`, JSON.stringify(document));
    await Deno.writeTextFile(`${dir}/assets.manifest.json`, JSON.stringify(entry));
    const project = defineProject({
      name: "test-world",
      projectUrl: new URL(`file:///${dir.replaceAll("\\", "/")}/toyart.project.ts`).href,
      startLevel: "level.tw",
    });
    const test = await createTestWorld({ project, contentRoot: "./" });
    try {
      assertEquals(test.world.resource("level").currentId, "level.tw");
      assertEquals(test.world.get(test.entity("player"))!.transform!.position.x, 2);
      assertEquals(test.player(), test.entity("player"));
    } finally {
      await test.dispose();
    }

    const byKey = await createTestWorld({ levels: { yard: level }, level: "yard" });
    assertEquals(byKey.world.resource("level").current, "testWorldYard");
    await byKey.dispose();

    const logs = captureLogs(); // TAE7302
    try {
      await assertRejects(() => createTestWorld({ level: "level.missing" }));
    } finally {
      logs.dispose();
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
