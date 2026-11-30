/**
 * Edit Mode and Test Runs (M08 §4, §21.1): entering holds Ticks (the tick counter stays frozen
 * even when the Game advances), a Test Run runs Ticks and changes the World, stopping restores a
 * World equal to the start (E4) and holds again; pause/step/scale; "play from here"; commands
 * sync physics; the test hooks report the state.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineSystem } from "@toyart/core";
import { dumpWorld } from "@toyart/world";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { createEditorSession } from "./editor_session.ts";
import { createTestHooks } from "./test_hooks.ts";
import { equalWorldDumps } from "./world_seams.ts";

/** Moves every `atSpawnPoint` Entity 1 m along +X per Tick (so Test Runs change the World). */
const walker = definePlugin({
  name: "editorTestWalker",
  systems: {
    walk: defineSystem({
      phase: "tick",
      queries: { walkers: { with: ["atSpawnPoint", "transform"] } },
      run(_world, ctx) {
        for (const entity of ctx.queries.walkers) entity.transform.position.x += 1;
      },
    }),
  },
});

Deno.test("Edit Mode holds Ticks; a Test Run runs them; stop restores the Edit State exactly", async () => {
  const game = await headlessGame([walker]);
  try {
    const world = game.world;
    world.spawn({ uid: { value: "hero" }, transform: {}, atSpawnPoint: {} });
    const host = testHost(game);
    const session = createEditorSession(host);
    await session.enter();
    assertEquals(session.mode.value, "edit");
    assertEquals(game.time.holds.includes("editor"), true);
    const tick = game.time.tick;
    game.advance(0.5);
    assertEquals(game.time.tick, tick, "no Tick runs in Edit Mode");
    const before = dumpWorld(world);

    session.leave();
    assertEquals(session.mode.value, "testRun");
    assertEquals(session.testRun.active.value, true);
    game.advance(0.05);
    assert(game.time.tick > tick, "the Test Run runs Ticks");
    assert(world.entities[0].transform!.position.x > 0, "and changes the World");

    await session.enter(); // F1 during a Test Run stops it
    assertEquals(session.mode.value, "edit");
    assertEquals(session.testRun.active.value, false);
    assert(equalWorldDumps(before, dumpWorld(world)));
    const frozen = game.time.tick;
    game.advance(0.5);
    assertEquals(game.time.tick, frozen);
    session.dispose();
    assertEquals(game.time.holds.includes("editor"), false);
  } finally {
    game.stop();
  }
});

Deno.test("pause, step and time scale during a Test Run; scale restored on stop", async () => {
  const game = await headlessGame([walker]);
  try {
    const hero = game.world.spawn({ uid: { value: "hero" }, transform: {}, atSpawnPoint: {} });
    const session = createEditorSession(testHost(game));
    await session.enter();
    session.testRun.setScale(2);
    session.testRun.start();
    assertEquals(game.time.scale, 2);
    session.testRun.pause();
    const x = hero.transform.position.x;
    game.advance(0.5);
    assertEquals(game.world.entities[0].transform!.position.x, x, "paused");
    session.testRun.step();
    assertEquals(game.world.entities[0].transform!.position.x, x + 1, "one Tick");
    session.testRun.stop();
    assertEquals(game.time.scale, 1);
    assertEquals(game.time.paused, false);
    assertEquals(session.testRun.paused.value, false);
  } finally {
    game.stop();
  }
});

Deno.test("play from here places atSpawnPoint Entities; the restore puts them back", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "hero" }, transform: {}, atSpawnPoint: {} });
    const session = createEditorSession(testHost(game));
    await session.enter();
    session.testRun.start({ fromHere: { x: 4, y: 1, z: -2 } });
    assertEquals(game.world.entities[0].transform!.position, { x: 4, y: 1, z: -2 });
    session.testRun.stop();
    assertEquals(game.world.entities[0].transform!.position, { x: 0, y: 0, z: 0 });
  } finally {
    game.stop();
  }
});

Deno.test("commands sync physics and mark the session dirty; hooks report the state", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "crate" }, transform: {} });
    const host = testHost(game);
    const session = createEditorSession(host);
    await session.enter();
    const hooks = createTestHooks(session);
    assertEquals(hooks.state().dirty, false);
    session.commands.run(setFieldCommand("crate", "transform", "position.y", 2));
    assert(host.syncs.count > 0);
    hooks.select(["crate"]);
    const state = hooks.state();
    assertEquals(state.mode, "edit");
    assertEquals(state.dirty, true);
    assertEquals(state.canUndo, true);
    assertEquals(state.selection, ["crate"]);
    assertEquals(state.tool, "move");
    assertEquals(state.history, ["Set transform.position.y"]);
    await hooks.run("editor.undo");
    assertEquals(hooks.state().dirty, false);
    await hooks.run("editor.toolRotate");
    assertEquals(hooks.state().tool, "rotate");
    await hooks.run("editor.delete");
    assertEquals(hooks.state().selection, []);
    await hooks.run("editor.undo");
    assertEquals(hooks.state().selection, ["crate"], "undo brings the selection back");
    assertEquals(hooks.dump().entities.some((entry) => entry.id === "crate"), true);
  } finally {
    game.stop();
  }
});
