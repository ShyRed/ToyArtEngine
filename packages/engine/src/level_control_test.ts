/**
 * Level loading and Level requests (M02 contract §10.3, §15.2): a request inside a System switches
 * right after that Tick, also inside `step(10)` and in `advance()` catch-up Ticks; a second request
 * logs TAE7309 and wins; `loadLevel` resets and settles physics and applies the Level's Perspective;
 * an invalid Perspective throws TAE1114 before anything is despawned; a request made while a Level
 * loads (from its setup) still switches; a request from Plugin setup throws TAE7310.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  captureLogs,
  createGame,
  defineLevel,
  definePlugin,
  defineSystem,
  type HeadlessGame,
  isToyArtError,
  type LevelDefinition,
} from "../mod.ts";
import { GROUND } from "./testing/test_levels.ts";

const levelA = defineLevel({ name: "levelA", entities: [{ name: { value: "a" } }] });
const levelB = defineLevel({
  name: "levelB",
  perspective: "sideScroller",
  entities: [GROUND, { name: { value: "b" } }],
});
const levelC = defineLevel({ name: "levelC", entities: [{ name: { value: "c" } }] });

/**
 * A Plugin whose tick System requests `levels[i]` at Tick `requests[i]` and records, per Tick, the
 * name of the current Level as seen at the start of that Tick.
 */
function switcher(requests: readonly number[], levels: readonly LevelDefinition[]) {
  const seen: (string | null)[] = [];
  const plugin = definePlugin({
    name: "engineTestSwitcher",
    systems: {
      switchLevels: defineSystem({
        run(world, { time }) {
          const control = world.resource("level");
          seen.push(control.current);
          requests.forEach((tick, index) => {
            if (tick === time.tick) control.request(levels[index]);
          });
        },
      }),
    },
  });
  return { plugin, seen };
}

async function started(plugin: ReturnType<typeof switcher>["plugin"]): Promise<HeadlessGame> {
  const game = createGame({ headless: true, plugins: [plugin], level: levelA });
  await game.start();
  await game.loadAutomation();
  return game;
}

Deno.test("a request inside a System switches right after that Tick, inside step(10)", async () => {
  const { plugin, seen } = switcher([3], [levelB]);
  const game = await started(plugin);
  try {
    const control = game.world.resource("level");
    assertEquals(control.current, "levelA");
    assertEquals(control.pending, null);
    game.step(10);
    assertEquals(seen, [
      ...Array(4).fill("levelA"),
      ...Array(6).fill("levelB"),
    ]);
    assertEquals(control.current, "levelB");
    assertEquals(control.pending, null);
    assertEquals(game.automation!.find({ name: "b" }).length, 1);
    assertEquals(game.automation!.find({ name: "a" }), []);
    assertEquals(game.world.resource("perspective").current, "sideScroller");
  } finally {
    game.stop();
  }
});

Deno.test("advance() switches in the same Tick as step(), also in catch-up Ticks", async () => {
  const stepped = switcher([1], [levelB]);
  const advanced = switcher([1], [levelB]);
  const a = await started(stepped.plugin);
  const b = await started(advanced.plugin);
  try {
    a.step(4);
    const report = b.advance(4 / 60 + 1e-6); // one Frame running 4 Ticks
    assertEquals(report.ticksRun, 4);
    assertEquals(advanced.seen, stepped.seen);
    assertEquals(stepped.seen, ["levelA", "levelA", "levelB", "levelB"]);
    assertEquals(b.stateHash(), a.stateHash());
  } finally {
    a.stop();
    b.stop();
  }
});

Deno.test("a second request before the switch logs TAE7309 and the last one wins", async () => {
  const { plugin, seen } = switcher([2, 2], [levelB, levelC]);
  const game = await started(plugin);
  const logs = captureLogs();
  try {
    game.step(4);
    const warnings = logs.records.filter((record) => record.code === "TAE7309");
    assertEquals(warnings.length, 1);
    assertEquals(warnings[0].level, "warn");
    assertEquals(seen, ["levelA", "levelA", "levelA", "levelC"]);
    assert(game.automation!.errors().some((entry) => entry.code === "TAE7309"));
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("a request outside phases runs after the next Tick; loadLevel cancels it", async () => {
  const game = createGame({ headless: true, level: levelA });
  await game.start();
  await game.loadAutomation();
  try {
    const control = game.world.resource("level");
    control.request(levelC);
    assertEquals(control.pending, "levelC");
    game.step(1);
    assertEquals(control.current, "levelC");

    control.request(levelA);
    await game.loadLevel(levelB);
    assertEquals(control.pending, null, "a direct load clears the pending request");
    game.step(1);
    assertEquals(control.current, "levelB", "the cancelled request does not run");
  } finally {
    game.stop();
  }
});

Deno.test("loadLevel resets physics, then settles it: queries hit the Level before Tick 0", async () => {
  const game = createGame({ headless: true });
  await game.start();
  await game.loadAutomation();
  try {
    await game.loadLevel(levelB);
    assertEquals(game.physics.stats.steps, 1, "a fresh Rapier World plus one settle step");
    const hit = game.physics.raycast({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 10);
    assert(hit !== null, "the ground is visible to queries without stepping");
    assertEquals(hit.entity, game.automation!.find({ name: "ground" })[0]);
    game.step(3);
    await game.loadLevel(levelB);
    assertEquals(game.physics.stats.steps, 1, "the second load starts from a fresh World again");
  } finally {
    game.stop();
  }
});

Deno.test("a Level's Perspective is set before its entities spawn; omitted keeps the current one", async () => {
  const seenAtSpawn: string[] = [];
  const probe = defineLevel({
    name: "probe",
    perspective: "topDown",
    entities: [],
    setup: (world) => void seenAtSpawn.push(world.resource("perspective").current),
  });
  const game = createGame({ headless: true, perspective: "sideScroller" });
  await game.start();
  await game.loadAutomation();
  try {
    assertEquals(game.world.resource("perspective").current, "sideScroller");
    await game.loadLevel(probe);
    assertEquals(seenAtSpawn, ["topDown"]);
    await game.loadLevel(levelA);
    assertEquals(game.world.resource("perspective").current, "topDown");
  } finally {
    game.stop();
  }
});

Deno.test("an invalid Level Perspective throws TAE1114 before anything is despawned", async () => {
  const game = createGame({ headless: true, level: levelA });
  await game.start();
  await game.loadAutomation();
  try {
    const broken = defineLevel({ name: "broken", perspective: "sideScroler" as never });
    const before = game.automation!.find();
    const error = await assertRejects(() => game.loadLevel(broken));
    assert(isToyArtError(error, "TAE1114"));
    assert(error.why.includes('"sideScroller"'), error.why);
    assertEquals(game.automation!.find(), before);

    const requested = assertThrows(() => game.world.resource("level").request(broken));
    assert(isToyArtError(requested, "TAE1114"), "request validates at once");
    assertEquals(game.world.resource("level").pending, null);
  } finally {
    game.stop();
  }
});

Deno.test("a request made by a Level's setup switches at the next Tick boundary", async () => {
  const first = defineLevel({
    name: "first",
    entities: [],
    setup: (world) => world.resource("level").request(levelC),
  });
  const game = createGame({ headless: true, level: first });
  await game.start();
  await game.loadAutomation();
  try {
    const control = game.world.resource("level");
    assertEquals(control.current, "first");
    assertEquals(control.pending, "levelC", "the request made during the load is kept");
    game.step(1);
    assertEquals(control.current, "levelC");
    assertEquals(control.pending, null);
  } finally {
    game.stop();
  }
});

Deno.test("level.request from Plugin setup throws TAE7310 and leaves nothing pending", () => {
  let pending: string | null | undefined;
  const early = definePlugin({
    name: "engineTestEarlyRequest",
    setup(world) {
      const control = world.resource("level");
      const error = assertThrows(() => control.request(levelA));
      assert(isToyArtError(error, "TAE7310"), String(error));
      pending = control.pending;
    },
  });
  createGame({ headless: true, plugins: [early] });
  assertEquals(pending, null);
});
