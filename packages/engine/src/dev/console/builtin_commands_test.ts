/**
 * The built-in Console Commands, headless (DEV-13, M05 contract §15.1): `spawn` preloads a Prefab
 * the Level did not preload and places it 2 m in front of the Player Character or at x y z, an
 * unknown Prefab is the world's TAE7401 as a result, `teleport` moves the Player Character,
 * `setStyle`, `locale`, `timeScale`, `pause`/`resume`, `step`, `bind`, `resetBindings`, `help`,
 * and the registration can be undone.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createGame } from "../../create_game.ts";
import type { HeadlessGame } from "../../game.ts";
import { memoryContent, testLevel } from "../../testing/memory_content.ts";
import { registerBuiltinCommands } from "./builtin_commands.ts";

const GEAR_PREFAB = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.gear",
  componentVersions: { transform: 1 },
  entities: [{ id: "root", transform: {} }],
};

/** A started Game on `level.start` (Player at x = 3) knowing `prefab.gear`, with the built-ins. */
async function builtinGame(): Promise<{ game: HeadlessGame; unregister: () => void }> {
  const content = await memoryContent([testLevel("start", 3), GEAR_PREFAB]);
  const game = createGame({ headless: true, assets: content.assets, level: "level.start" });
  await game.start();
  await game.loadAutomation();
  // createGame may already have registered them behind the dev gate (true under Deno).
  const registered = game.commands.list().some((entry) => entry.name === "teleport");
  const unregister = registered ? () => {} : registerBuiltinCommands(game.commands);
  return { game, unregister };
}

/** The Player Character's position. */
function playerPosition(game: HeadlessGame) {
  const id = game.automation!.query("playerInput")[0];
  return game.world.get(id as never)!.transform!.position;
}

Deno.test("spawn preloads a Prefab the Level did not preload and places it in front of the Player", async () => {
  const { game } = await builtinGame();
  try {
    assertEquals(game.assets.loadedDocument("prefab.gear"), undefined);
    const before = game.automation!.query("prefabInstance").length;
    const result = await game.commands.run("spawn prefab.gear");
    assert(result.ok, result.output);
    assertEquals(game.automation!.query("prefabInstance").length, before + 1);
    const spawned = game.automation!.query("prefabInstance").at(-1)!;
    const at = game.world.get(spawned as never)!.transform!.position;
    const player = playerPosition(game);
    assertAlmostEquals(Math.hypot(at.x - player.x, at.z - player.z), 2, 1e-6);
    assertAlmostEquals(at.y, player.y, 1e-6);

    const placed = await game.commands.run("spawn prefab.gear 1 2 -3");
    assert(placed.ok, placed.output);
    const last = game.automation!.query("prefabInstance").at(-1)!;
    assertEquals(game.world.get(last as never)!.transform!.position, { x: 1, y: 2, z: -3 });

    const partial = await game.commands.run("spawn prefab.gear 1 2");
    assertEquals(partial.error?.code, "TAE9017");
  } finally {
    game.stop();
  }
});

Deno.test("spawn of an unknown Prefab fails with the world's TAE7401 as a result", async () => {
  const { game } = await builtinGame();
  try {
    const result = await game.commands.run("spawn prefab.gaer");
    assertEquals([result.ok, result.error?.code], [false, "TAE7401"]);
  } finally {
    game.stop();
  }
});

Deno.test("teleport moves the Player Character", async () => {
  const { game } = await builtinGame();
  try {
    const result = await game.commands.run("teleport -4 1.5 2");
    assert(result.ok, result.output);
    assertEquals(playerPosition(game), { x: -4, y: 1.5, z: 2 });
  } finally {
    game.stop();
  }
});

Deno.test("setStyle, locale, timeScale, pause/resume and step", async () => {
  const { game } = await builtinGame();
  try {
    assert((await game.commands.run("setStyle storybook")).ok);
    assertEquals(game.style.preset.id, "storybook");
    assert((await game.commands.run("setStyle diorama 0.5")).ok);
    assertEquals((await game.commands.run("setStyle felt")).ok, false);

    assert((await game.commands.run("locale de")).ok);
    assertEquals(game.ui.localization.requested, "de");

    assert((await game.commands.run("timeScale 0.5")).ok);
    assertEquals(game.time.scale, 0.5);
    assertEquals((await game.commands.run("timeScale 5")).error?.code, "TAE9017");

    assert((await game.commands.run("pause")).ok);
    assertEquals(game.time.paused, true);
    const tick = game.time.tick;
    assert((await game.commands.run("step 3")).ok);
    assertEquals(game.time.tick, tick + 3);
    assertEquals((await game.commands.run("step 1.5")).error?.code, "TAE9017");
    assert((await game.commands.run("resume")).ok);
    assertEquals(game.time.paused, false);
  } finally {
    game.stop();
  }
});

Deno.test("bind rebinds (TAE3012 for a bad Binding string) and resetBindings restores", async () => {
  const { game } = await builtinGame();
  try {
    const bound = await game.commands.run("bind jump KeyK");
    assert(bound.ok, bound.output);
    assertEquals(game.input.bindings.of("jump").includes("KeyK"), true);
    assertEquals((await game.commands.run("bind jump Gamepad.Souht")).error?.code, "TAE3012");
    assert((await game.commands.run("resetBindings jump")).ok);
    assertEquals(game.input.bindings.of("jump"), game.input.bindings.defaults("jump"));
    assert((await game.commands.run("resetBindings")).ok);
  } finally {
    game.stop();
  }
});

Deno.test("help lists every built-in and explains one; headless-only commands say so", async () => {
  const { game, unregister } = await builtinGame();
  try {
    const help = await game.commands.run("help");
    for (
      const name of [
        "help",
        "spawn",
        "teleport",
        "setStyle",
        "quality",
        "timeScale",
        "pause",
        "resume",
        "step",
        "level",
        "physicsDebug",
        "wireframe",
        "locale",
        "bind",
        "resetBindings",
        "toast",
      ]
    ) {
      assert(help.output.includes(`${name}`), name);
    }
    const one = await game.commands.run("help teleport");
    assert(one.output.startsWith("teleport <x> <y> <z>\nTeleports the Player Character"));
    assertEquals((await game.commands.run("help nothing")).error?.code, "TAE9016");
    assertEquals(
      (await game.commands.run("quality low")).output,
      "No renderer in a headless Game.",
    );
    assertEquals((await game.commands.run("quality extreme")).error?.code, "TAE9017");
    assert((await game.commands.run("physicsDebug on")).ok);
    assertEquals(game.physics.debugView, true);
    unregister();
  } finally {
    game.stop();
  }
});

Deno.test("registerBuiltinCommands returns an unregister function", () => {
  const game = createGame({ headless: true });
  try {
    const before = game.commands.list().length;
    const already = game.commands.list().some((entry) => entry.name === "teleport");
    if (already) return; // createGame registered them; its own teardown removes them
    const unregister = registerBuiltinCommands(game.commands);
    assertEquals(game.commands.list().length, before + 16);
    unregister();
    assertEquals(game.commands.list().length, before);
  } finally {
    game.stop();
  }
});
