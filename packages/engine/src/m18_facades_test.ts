/**
 * The M18 Game facades before their streams fill them (contract §5.2, §6, §7, §12.6, §13.6): the
 * headless Capability Report, the profiler switch, Target Assist options (TAE9048), the frame rate
 * cap check (TAE9047), physics assists, the new Component and events, and the `__toyart` perf,
 * platform and loseDevice members.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { createGame, defineLevel, type HeadlessGame, isToyArtError } from "../mod.ts";
import type { BrowserGameOptions } from "./game_options.ts";
import { HEADLESS_CAPABILITIES } from "./platform/platform_service.ts";

const level = defineLevel({
  name: "m18FacadesTest",
  entities: [{ name: { value: "target" }, transform: {}, assistTarget: {} }],
});

async function withGame(fn: (game: HeadlessGame) => void | Promise<void>): Promise<void> {
  const game = createGame({ headless: true, level });
  try {
    await game.start();
    await fn(game);
  } finally {
    if (game.state !== "stopped") game.stop();
  }
}

Deno.test("headless platform, profiler, physics assists and time.assistScale defaults", async () => {
  await withGame(async (game) => {
    assertEquals(game.platform.capabilities, HEADLESS_CAPABILITIES);
    assertEquals([game.platform.displayHz, game.platform.autoPause], [60, true]);
    assertEquals(await game.platform.fullscreen.request(), false);
    assertEquals(game.physics.assists, { coyoteTimeScale: 1, jumpBufferScale: 1 });
    assertEquals(game.time.assistScale, 1);
    assertEquals(game.profiler.enabled, false);
    await game.profiler.enable();
    assertEquals(game.profiler.enabled, true);
    assertEquals(game.profiler.report().frames, 0);
    game.profiler.disable();
    assertEquals(game.profiler.enabled, false);
  });
});

Deno.test("assistTarget fills its default weight; touchTapped and pageVisibilityChanged are registered", async () => {
  await withGame((game) => {
    const [target] = game.world.query({ with: ["assistTarget"] });
    assert(target !== undefined, "the Level's assist target");
    assertEquals(target.assistTarget!.weight, 1);
    const taps = game.events.reader("touchTapped");
    game.events.emit("touchTapped", { x: 10, y: 20, entity: null });
    game.events.emit("pageVisibilityChanged", { visible: false });
    assertEquals(taps.read(), [{ x: 10, y: 20, entity: null }]);
    taps.dispose();
  });
});

Deno.test("targetAssist: inactive off touch, alwaysOn, configure checks TAE9048", async () => {
  await withGame((game) => {
    assertEquals(game.targetAssist.active, false);
    game.targetAssist.alwaysOn = true;
    assertEquals(game.targetAssist.active, true);
    game.targetAssist.configure({ stickyAim: { radiusPx: 32 } });
    const error = assertThrows(() =>
      game.targetAssist.configure({ stickyAim: { slowdown: 2 }, autoFace: { rangeM: 0 } })
    );
    assert(isToyArtError(error, "TAE9048"));
    assert(
      error.message.includes("stickyAim.slowdown") && error.message.includes("autoFace.rangeM"),
    );
  });
  assert(isToyArtError(
    assertThrows(() =>
      createGame({ headless: true, level, targetAssist: { stickyAim: { radiusPx: -1 } } })
    ),
    "TAE9048",
  ));
});

Deno.test("createGame checks frameRateCap (TAE9047) before creating anything", () => {
  const options = { frameRateCap: "120" } as unknown as BrowserGameOptions;
  assert(isToyArtError(assertThrows(() => createGame(options)), "TAE9047"));
});

Deno.test("__toyart perf, platform, loseDevice and state().firstPlayableMs", async () => {
  await withGame(async (game) => {
    const t = await game.loadAutomation();
    assertEquals(t.state().firstPlayableMs, null);
    assertEquals(t.platform(), HEADLESS_CAPABILITIES);
    const perf = t.perf();
    assertEquals(game.profiler.enabled, true, "perf() enables profiling");
    assertEquals([perf.report.frames, perf.stats.drawCalls, perf.dynamicScale], [0, 0, 1]);
    assertEquals(perf.frameRate, { cap: "auto", targetFps: 60, reason: "display" });
    assertEquals([perf.deviceLosses, perf.flash.requested, perf.textureMb], [0, 0, 0]);
    assertEquals(await t.loseDevice(), { restored: false, ms: 0 });
  });
});
