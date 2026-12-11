/**
 * createGame (CORE-15, CORE-16; §8 of the M01 contract): defaults, wiring order, lifecycle,
 * `onSystemError` policies, `loadLevel` validation, and a browser Game created without a DOM.
 *
 * @module
 */

import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertRejects,
  assertStrictEquals,
  assertThrows,
} from "@std/assert";
import {
  captureLogs,
  createGame,
  defineLevel,
  definePlugin,
  defineSystem,
  isToyArtError,
  setLogLevel,
  ToyArtError,
} from "../mod.ts";
import { engineTestPlugin } from "./testing/engine_test_plugin.ts";

/** The headless default changes the process-wide "*" level; tests put it back. */
function restoreLogLevels(): void {
  setLogLevel("*", "info");
}

const testLevel = defineLevel({
  name: "engineTestLevel",
  entities: [
    { name: { value: "a" }, transform: {}, engineTestMover: { speed: 2 } },
    { name: { value: "b" }, transform: { position: { x: 5 } } },
  ],
  setup(world, { random }) {
    world.spawn({ name: { value: `seeded-${random.int(0, 1_000_000)}` } });
  },
});

Deno.test("a headless Game has the documented defaults", async () => {
  try {
    const game = createGame({ headless: true });
    assertEquals(game.kind, "headless");
    assertEquals(game.state, "created");
    assertEquals(game.world.seed, 1);
    assertEquals(game.time.tickRate, 60);
    assertEquals(game.style.preset.id, "diorama");
    assert(!("renderer" in game), "a headless Game has no renderer property");
    // @ts-expect-error: HeadlessGame has no renderer, so capture() fails at compile time.
    game.renderer?.capture();
    // M24 §5.1: the automation object loads on the first loadAutomation(), once.
    assertEquals(game.automation, null);
    const automation = await game.loadAutomation();
    assertStrictEquals(game.automation, automation);
    assertStrictEquals(await game.loadAutomation(), automation);
    assertEquals(automation.state().backend, "none");
    assertEquals(game.log.category, "game");
    const systems = game.printSystems();
    assert(!systems.includes("render."), systems);
    assert(!systems.includes("engine.overlay"), systems);
    game.stop();
  } finally {
    restoreLogLevels();
  }
});

Deno.test("engine Plugins register first, in order, then the Game's Plugins", () => {
  try {
    const game = createGame({ headless: true, plugins: [engineTestPlugin], seed: 42 });
    assertEquals(game.registry.plugins().map((p) => p.name), [
      "core",
      "style",
      "procgen",
      "input",
      "assets",
      "animation",
      "physics",
      "audio",
      "render",
      "world",
      "netSchema",
      "ui",
      "engine",
      "engineTest",
    ]);
    assertEquals(game.world.seed, 42);
    // Render's Components exist headless, so Level data validates.
    assert(game.registry.component("mesh") !== undefined);
    assertEquals(game.world.resource("engineTestCounter").setups, 1);
    game.stop();
  } finally {
    restoreLogLevels();
  }
});

Deno.test("start loads the Level; a second start and calls after stop throw", async () => {
  try {
    const game = createGame({ headless: true, plugins: [engineTestPlugin], level: testLevel });
    const automation = await game.loadAutomation(); // usable before start()
    assertEquals(automation.state().ready, false);
    await game.start();
    assertEquals(game.state, "running");
    assertEquals(automation.state().ready, true);
    // loadLevel despawned the Entity spawned by the Plugin setup.
    assertEquals(automation.find({ name: "fromSetup" }), []);
    assertEquals(game.world.size, 3);

    const again = await assertRejects(() => game.start(), ToyArtError);
    assert(isToyArtError(again, "TAE9006"));

    game.step(60);
    const [a] = automation.find({ name: "a" });
    const moved = automation.get(a, "transform") as { position: { x: number } };
    assertAlmostEquals(moved.position.x, 2, 1e-9); // 2 m/s for 60 Ticks of 1/60 s

    game.stop();
    assertEquals(game.state, "stopped");
    for (const call of [() => game.step(1), () => game.stop(), () => game.printSystems()]) {
      assert(isToyArtError(assertThrows(call), "TAE9003"));
    }
    assert(isToyArtError(await assertRejects(() => game.start()), "TAE9003"));
    assert(isToyArtError(await assertRejects(() => game.loadLevel(testLevel)), "TAE9003"));
    assert(isToyArtError(assertThrows(() => automation.state()), "TAE9003"));
  } finally {
    restoreLogLevels();
  }
});

Deno.test("loadLevel validates every entry before changing anything (TAE1003, TAE1001)", async () => {
  try {
    const game = createGame({ headless: true, plugins: [engineTestPlugin], level: testLevel });
    await game.start();
    await game.loadAutomation();
    const before = game.automation!.find();

    const invalid = defineLevel({
      name: "broken",
      entities: [
        { transform: {} },
        { transform: { position: { x: "far" } } },
        { engineTestMover: { speed: -1 } },
      ] as never,
    });
    const error = await assertRejects(() => game.loadLevel(invalid), ToyArtError);
    assert(isToyArtError(error, "TAE1003"));
    assertEquals(error.details.level, "broken");
    assertEquals(error.problems.map((p) => p.path), [
      "entities[1].transform.position.x",
      "entities[2].engineTestMover.speed",
    ]);
    assertEquals(game.automation!.find(), before, "nothing was despawned or spawned");

    const unknown = defineLevel({ name: "typo", entities: [{ engineTestMovr: {} }] as never });
    const unknownError = await assertRejects(() => game.loadLevel(unknown), ToyArtError);
    assert(isToyArtError(unknownError, "TAE1001"));
    assert(unknownError.why.includes('"engineTestMover"'), unknownError.why);
    game.stop();
  } finally {
    restoreLogLevels();
  }
});

Deno.test("loadLevel replaces every Entity and seeds the Level setup from the Game Seed", async () => {
  try {
    const seededName = async (seed: number) => {
      const game = createGame({ headless: true, plugins: [engineTestPlugin], seed });
      await game.loadLevel(testLevel);
      await game.loadLevel(testLevel); // the second load replaces the first one's Entities
      assertEquals(game.world.size, 3);
      const automation = await game.loadAutomation();
      const names = automation.find({ with: ["name"] })
        .map((id) => (automation.get(id, "name") as { value: string }).value);
      game.stop();
      return names.find((name) => name.startsWith("seeded-"));
    };
    assertEquals(await seededName(7), await seededName(7));
    assert((await seededName(7)) !== (await seededName(8)));
  } finally {
    restoreLogLevels();
  }
});

Deno.test("loadLevel inside a phase rejects with TAE1110", async () => {
  try {
    let attempt: Promise<void> | undefined;
    const game = createGame({
      headless: true,
      plugins: [definePlugin({
        name: "engineTestReentry",
        systems: {
          reload: defineSystem({
            run: () => {
              attempt ??= game.loadLevel(testLevel);
            },
          }),
        },
      })],
    });
    game.step(1);
    assert(attempt !== undefined);
    assert(isToyArtError(await assertRejects(() => attempt!), "TAE1110"));
    game.stop();
  } finally {
    restoreLogLevels();
  }
});

Deno.test("onSystemError: headless throws by default; 'log' keeps running", async () => {
  const failing = definePlugin({
    name: "engineTestFailing",
    systems: {
      fail: () => {
        throw new Error("boom");
      },
    },
  });
  try {
    const throwing = createGame({ headless: true, plugins: [failing] });
    assert(isToyArtError(assertThrows(() => throwing.step(1)), "TAE1107"));
    throwing.stop();

    const logs = captureLogs();
    try {
      const logging = createGame({ headless: true, plugins: [failing], onSystemError: "log" });
      logging.step(3);
      assertEquals(logging.time.tick, 3);
      assert(logs.records.some((record) => record.code === "TAE1107"));
      const automation = await logging.loadAutomation();
      assert(automation.errors().some((entry) => entry.code === "TAE1107"));
      logging.stop();
    } finally {
      logs.dispose();
    }
  } finally {
    restoreLogLevels();
  }
});

Deno.test("headless log defaults to warn; the log option sets levels", () => {
  try {
    createGame({ headless: true }).stop();
    const logs = captureLogs();
    try {
      createGame({ headless: true, log: { "*": "warn", engineTestCategory: "debug" } }).stop();
      // Only the configured category logs at debug.
      const game = createGame({ headless: true });
      game.log.info("hidden at warn");
      game.stop();
      assertEquals(logs.records.filter((r) => r.message === "hidden at warn"), []);
    } finally {
      logs.dispose();
    }
  } finally {
    restoreLogLevels();
    setLogLevel("engineTestCategory", "info");
  }
});

Deno.test("a browser Game is created without touching the DOM; start needs a container", async () => {
  const game = createGame({ container: "#game", plugins: [engineTestPlugin] });
  try {
    assertEquals(game.kind, "browser");
    assertEquals(game.state, "created");
    assertEquals(game.renderer.backend, "none");
    assertEquals(game.renderer.canvas, null);
    // Outside Vite counts as a dev build: debug and automation default on. Since M22 the
    // profiler panel (game.debug.overlay) starts closed; a stored Tool Dock reopens it.
    assertEquals(game.debug.overlay, false);
    assertEquals(game.debug.draw.enabled, true);
    game.debug.overlay = true;
    assertEquals(game.debug.overlay, true);

    const systems = game.printSystems();
    for (
      const line of [
        "postTick    21  render.snapshot            render      after core.hierarchy",
        "preRender   1   render.quality             render",
        "preRender   2   render.style               render      after render.quality",
        "preRender   4   render.skinning            render      after render.sync, before render.particles",
        "preRender   8   render.cull",
        // M14 §16.3: the Listener pose after the camera, the cue yaws after the audio Systems.
        "preRender   9   engine.audioListener       engine      after render.camera, before audio",
        "preRender   12  engine.audioCues           engine      after audio",
        "preRender   13  style.debugDraw            style",
        "render      1   render.draw",
        "postRender  1   input.haptics",
        "postRender  2   engine.overlay",
      ]
    ) {
      assert(systems.includes(line), `${line}\n${systems}`);
    }

    const automation = await game.loadAutomation();
    const capture = await assertRejects(() => automation.capture(), ToyArtError);
    assert(isToyArtError(capture, "TAE2002"));
    assert(automation.errors().some((entry) => entry.code === "TAE2002"));

    // No document in Deno: the container cannot be found. A failed start may be retried.
    assert(isToyArtError(await assertRejects(() => game.start()), "TAE9001"));
    assert(isToyArtError(await assertRejects(() => game.start()), "TAE9001"));
    // M08 §3.1: the default policy "dev" allows the editor in dev builds (Deno counts as one).
    assertEquals([game.editor.available, game.editor.mode, game.editor.loaded], [
      true,
      "play",
      false,
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("browser Games default to the pause policy", () => {
  const game = createGame({
    container: "#game",
    plugins: [definePlugin({
      name: "engineTestBrowserFailing",
      systems: {
        fail: () => {
          throw new Error("boom");
        },
      },
    })],
  });
  const logs = captureLogs();
  try {
    game.step(2);
    assertEquals(game.time.tick, 2);
    assert(logs.records.some((record) => record.code === "TAE1107"));
    assertEquals(
      game.registry.systems().find((s) => s.name === "engineTestBrowserFailing.fail")?.enabled,
      false,
    );
  } finally {
    logs.dispose();
    game.stop();
  }
});

/** A Plugin whose tick System calls `stop()` on the Game in `ref` at Tick `atTick`. */
function quitAt(atTick: number, ref: { game?: { stop(): void } }, disposed: string[]) {
  return definePlugin({
    name: "engineTestQuit",
    setup: () => () => void disposed.push("engineTestQuit"),
    systems: {
      quit: defineSystem({
        run: (_world, ctx) => {
          if (ctx.time.tick === atTick) ref.game?.stop();
        },
      }),
    },
  });
}

Deno.test("stop() from a System finishes when step() returns: disposers run, state is stopped", () => {
  try {
    const disposed: string[] = [];
    const ref: { game?: { stop(): void } } = {};
    const game = createGame({ headless: true, plugins: [quitAt(2, ref, disposed)] });
    ref.game = game;
    game.step(1);
    assertEquals(game.state, "created");
    game.step(5); // the stop is requested in the second Tick of this call
    assertEquals(game.state, "stopped");
    assertEquals(disposed, ["engineTestQuit"]);
    assert(isToyArtError(assertThrows(() => game.step(1)), "TAE9003"));
    assert(isToyArtError(assertThrows(() => game.stop()), "TAE9003"));
  } finally {
    restoreLogLevels();
  }
});

Deno.test("stop() from a System during advance() ends the catch-up and stops the Game", () => {
  const disposed: string[] = [];
  const ref: { game?: { stop(): void } } = {};
  const game = createGame({ container: "#game", plugins: [quitAt(0, ref, disposed)] });
  ref.game = game;
  const logs = captureLogs();
  try {
    const report = game.advance(5 / 60);
    assertEquals(report.ticksRun, 1, "no catch-up Ticks after the stop request");
    assertEquals(game.state, "stopped");
    assertEquals(disposed, ["engineTestQuit"]);
    assertEquals(logs.records.filter((record) => record.level === "error"), []);
  } finally {
    logs.dispose();
    restoreLogLevels();
  }
});

Deno.test("start() awaits every Plugin's load: physics is ready before the first Level loads", async () => {
  try {
    let readyAtLevelSetup: boolean | undefined;
    const level = defineLevel({
      name: "engineTestReady",
      setup: (world) => void (readyAtLevelSetup = world.resource("physics").ready),
    });
    const game = createGame({ headless: true, level });
    assertEquals(game.physics.ready, false);
    await game.start();
    await game.loadAutomation();
    assertEquals(game.physics.ready, true);
    assertEquals(readyAtLevelSetup, true);
    assertEquals(game.world.resource("level").current, "engineTestReady");
    game.stop();
  } finally {
    restoreLogLevels();
  }
});

Deno.test("a Game Plugin whose load rejects rolls start() back and rethrows its error", async () => {
  try {
    const failure = new Error("asset table missing");
    const loads: string[] = [];
    const game = createGame({
      headless: true,
      level: testLevel,
      plugins: [
        engineTestPlugin,
        definePlugin({
          name: "engineTestFailingLoad",
          load: () => {
            loads.push("engineTestFailingLoad");
            return Promise.reject(failure);
          },
        }),
      ],
    });
    const error = await assertRejects(() => game.start());
    assertEquals(error, failure, "the Plugin's error, unchanged");
    assertEquals(game.state, "created");
    const automation = await game.loadAutomation();
    assertEquals(automation.state().ready, false);
    assertEquals(automation.find({ name: "a" }), [], "the Level was not loaded");
    // A retry runs the failed load again (Simulation.load() forgets a rejected promise).
    assertEquals(await assertRejects(() => game.start()), failure);
    assertEquals(loads, ["engineTestFailingLoad", "engineTestFailingLoad"]);
    game.stop();
  } finally {
    restoreLogLevels();
  }
});

Deno.test("an unknown perspective option throws TAE1112", () => {
  try {
    const error = assertThrows(
      () => createGame({ headless: true, perspective: "isometric" as never }),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE1112"));
    assert(JSON.stringify(error.problems).includes("perspective"), JSON.stringify(error.problems));
    const game = createGame({ headless: true, perspective: "topDown" });
    assertEquals(game.world.resource("perspective").current, "topDown");
    game.stop();
  } finally {
    restoreLogLevels();
  }
});
