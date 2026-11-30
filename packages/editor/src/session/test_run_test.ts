/**
 * Edit Mode and Test Runs (M08 §4, §21.1): entering holds Ticks (the tick counter stays frozen
 * even when the Game advances), a Test Run runs Ticks and changes the World, stopping restores a
 * World equal to the start (E4) and holds again; pause/step/scale; "play from here"; commands
 * sync physics; the test hooks report the state.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { definePlugin, defineSystem } from "@toyart/core";
import { defineLevel, dumpWorld } from "@toyart/world";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { createEditorSession } from "./editor_session.ts";
import { createTestHooks } from "./test_hooks.ts";
import { equalWorldDumps } from "@toyart/world";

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

/** Live Entities with Stable ID `uid`. */
const countUid = (
  game: { world: { entities: readonly { uid?: { value: string } }[] } },
  uid: string,
) => game.world.entities.filter((entity) => entity.uid?.value === uid).length;

Deno.test("a code Level edited in place runs its setup once per Test Run", async () => {
  const game = await headlessGame();
  try {
    const course = defineLevel({
      name: "course",
      entities: [{ uid: { value: "floor" }, transform: {} }],
      setup: (world) => void world.spawn({ uid: { value: "player" }, transform: {} }),
    });
    await game.loadLevel(course);
    assertEquals(countUid(game, "player"), 1, "Play Mode ran setup");
    const session = createEditorSession(testHost(game));
    await session.enter();
    assertEquals(countUid(game, "player"), 0, "the Edit State is the Level without its script");
    assertEquals(countUid(game, "floor"), 1);
    session.leave();
    assertEquals(countUid(game, "player"), 1, "setup ran once, not on top of its own Entities");
    session.testRun.stop();
    assertEquals(countUid(game, "player"), 0);
  } finally {
    game.stop();
  }
});

Deno.test("stopping a Test Run that switched Levels puts the Edit State's Level back", async () => {
  const game = await headlessGame();
  try {
    const yard = defineLevel({
      name: "yard",
      entities: [{ uid: { value: "crate" }, transform: {} }],
    });
    const shelf = defineLevel({
      name: "shelf",
      entities: [{ uid: { value: "book" }, transform: {} }],
    });
    await game.loadLevel(yard);
    const session = createEditorSession(testHost(game));
    await session.enter();
    const before = dumpWorld(game.world);
    session.leave();
    await game.loadLevel(shelf); // a Level Portal during the Test Run
    assertEquals(game.world.resource("level").current, "shelf");
    session.testRun.stop();
    assertEquals(game.world.resource("level").current, "yard");
    assert(equalWorldDumps(before, dumpWorld(game.world)));
  } finally {
    game.stop();
  }
});

Deno.test("a Level Script that throws leaves no Test Run behind and keeps later edits", async () => {
  const game = await headlessGame();
  try {
    let broken = true;
    const yard = defineLevel({
      name: "yard",
      entities: [{ uid: { value: "crate" }, transform: {} }],
      setup: () => {
        if (broken) throw new Error("TAE7303 unknown Level Script");
      },
    });
    broken = false;
    await game.loadLevel(yard);
    broken = true;
    const session = createEditorSession(testHost(game));
    await session.enter();
    assertThrows(() => session.leave(), Error, "TAE7303");
    assertEquals(session.testRun.active.value, false);
    assertEquals(session.mode.value, "edit");
    assertEquals(game.time.scale, 1);
    session.commands.run(setFieldCommand("crate", "transform", "position.x", 3));
    broken = false;
    await session.enter(); // F1 again: nothing to stop, the edit stays
    assertEquals(game.world.entities[0].transform!.position.x, 3);
    session.leave();
    assertEquals(session.testRun.active.value, true);
    session.testRun.stop();
    assertEquals(game.world.entities[0].transform!.position.x, 3);
  } finally {
    game.stop();
  }
});

Deno.test("editorOnly Entities are left out of a Test Run and come back on stop", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "note" }, transform: {}, persistence: { editorOnly: true } });
    const session = createEditorSession(testHost(game));
    await session.enter();
    session.leave();
    assertEquals(countUid(game, "note"), 0);
    session.testRun.stop();
    assertEquals(countUid(game, "note"), 1);
  } finally {
    game.stop();
  }
});
