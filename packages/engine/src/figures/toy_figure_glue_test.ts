/**
 * Toy Figure glue (M21 §15.2, §15.3) in a headless Game: a `toyFigure` gets its model, animator
 * and face, its figure is generated at the current detail with the retargeted clip set and a face
 * atlas, a detail change regenerates it, a newer request supersedes an older one, and the
 * Character params reach the built-in graph.
 *
 * @module
 */

import { assert, assertEquals, assertExists } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { FIGURE_TRIANGLE_BUDGETS } from "@toyart/procgen/generators";
import { createGame } from "../create_game.ts";
import { toyFigureModelsOf } from "./toy_figure_models.ts";
import { HEADLESS_FIGURE_DETAIL, requestToyFigure } from "./toy_figure_system.ts";

async function startedGame() {
  const game = createGame({ headless: true });
  await game.start();
  return game;
}

Deno.test("a toyFigure gets its model, animator and face, then a generated figure", async () => {
  const game = await startedGame();
  try {
    const world = game.world;
    const figure = world.spawn({ transform: {}, toyFigure: { archetype: "critter", seed: 5 } });
    assertEquals(figure.model?.asset, "mesh.toy-figure");
    assertEquals(figure.animator?.graph, "anim.toy-figure");
    assertEquals(figure.toyFigureFace?.blinkSeed, 5);
    game.step(1);
    const models = toyFigureModelsOf(world);
    await models.whenIdle();
    const model = models.model(figure.id);
    assertExists(model);
    assert(model.figure.triangles <= FIGURE_TRIANGLE_BUDGETS[HEADLESS_FIGURE_DETAIL]);
    assertEquals(model.clips.length, 11);
    assertEquals(model.clips.map((clip) => clip.name).includes("talk"), true);
    assertEquals([model.faceAtlas.width, model.faceAtlas.height], [512, 256]);
    assertEquals(model.faceAtlas.pixels.length, 512 * 256 * 4);
    assert(/^#[0-9A-Fa-f]{6}$/.test(model.faceColor), "the ink Palette Slot is resolved");
    game.step(1);
    assertEquals(world.resource("animationGraphs").status("anim.toy-figure"), "ready");
    assert(figure.animatorPose!.poses.some((row) => row.clip === "idle" && row.weight > 0));
  } finally {
    game.stop();
  }
});

Deno.test("a detail change regenerates the figure; the newest request wins", async () => {
  const game = await startedGame();
  try {
    const world = game.world;
    const figure = world.spawn({ transform: {}, toyFigure: { seed: 9 } });
    game.step(1);
    const models = toyFigureModelsOf(world);
    await models.whenIdle();
    const first = models.model(figure.id)!;

    // A Quality switch: the figure was requested at another detail, so the System asks again.
    models.requested.set(figure.id, { ...models.requested.get(figure.id)!, detail: 0 });
    game.step(1);
    await models.whenIdle();
    const second = models.model(figure.id)!;
    assert(second.version > first.version);
    assertEquals(models.requested.get(figure.id)?.detail, HEADLESS_FIGURE_DETAIL);

    const low = requestToyFigure(world, figure.id, 0);
    const high = requestToyFigure(world, figure.id, 3);
    await Promise.all([low, high]);
    const latest = models.model(figure.id)!;
    assertEquals(latest.faceAtlas.width, 256 * 4, "detail 3 (the newest request) is stored");
    assert(latest.figure.triangles <= FIGURE_TRIANGLE_BUDGETS[3]);

    world.despawn(figure);
    game.step(1);
    assertEquals(models.model(figure.id), undefined, "a despawned figure is forgotten");
  } finally {
    game.stop();
  }
});

Deno.test("an in-place edit of seed, spec or graph regenerates the figure (data-first)", async () => {
  const game = await startedGame();
  try {
    const world = game.world;
    const figure = world.spawn({ transform: {}, toyFigure: { archetype: "humanoid", seed: 1 } });
    const models = toyFigureModelsOf(world);
    game.step(1);
    await models.whenIdle();
    const first = models.model(figure.id)!;

    // The inspector's SetFieldCommand writes in place: the Entity never leaves the query.
    figure.toyFigure.seed = 7;
    game.step(1);
    await models.whenIdle();
    const reseeded = models.model(figure.id)!;
    assert(reseeded.version > first.version, "a seed edit regenerates");
    assertEquals(models.requested.get(figure.id)?.seed, 7);

    game.step(1);
    await models.whenIdle();
    assertEquals(models.model(figure.id)!.version, reseeded.version, "unchanged data: no request");

    figure.toyFigure.spec = {
      archetype: "critter",
      height: 0.6,
      headScale: 0.5,
      limbThickness: 0.5,
      bodyRoundness: 0.5,
      legLength: 0.5,
      parts: {},
      colors: { body: "hero-primary", accent: "hero-accent", skin: "cream", face: "ink" },
      face: { eyes: "dot", mouth: "smile" },
      detail: 2,
    };
    game.step(1);
    await models.whenIdle();
    const specced = models.model(figure.id)!;
    assert(specced.version > reseeded.version, "a new spec regenerates");
    figure.toyFigure.spec!.face.eyes = "button";
    game.step(1);
    await models.whenIdle();
    assert(models.model(figure.id)!.version > specced.version, "a nested spec edit regenerates");

    const logs = captureLogs(); // the custom graph is not in the manifest (TAE5006)
    try {
      figure.toyFigure.graph = "anim.custom-figure";
      game.step(1);
      assertEquals(figure.animator?.graph, "anim.custom-figure", "the animator follows the graph");
      await models.whenIdle();
    } finally {
      logs.dispose();
    }
  } finally {
    game.stop();
  }
});

Deno.test("the Toy Figure code loads lazily without changing the schedule (M21 §2.3)", async () => {
  const game = await startedGame();
  try {
    const world = game.world;
    const names = () => world.registry.systems().map((system) => system.name);
    const before = names();
    const at = (name: string) => before.indexOf(name);
    for (
      const name of ["engine.toyFigures", "engine.toyFigureMotion", "animation.faceExpression"]
    ) {
      assert(at(name) >= 0, `${name} is registered before any toyFigure exists`);
    }
    assert(at("engine.toyFigureMotion") < at("animation.animator"));
    assert(at("animation.animator") < at("animation.faceExpression"));
    const graphs = world.resource("animationGraphs");
    const figure = world.spawn({ transform: {}, toyFigure: { seed: 4 } });
    game.step(1);
    assertEquals(graphs.status("anim.toy-figure"), "loading", "reserved, not failed");
    assertEquals(graphs.error("anim.toy-figure"), undefined);
    await toyFigureModelsOf(world).whenIdle();
    game.step(1);
    assertEquals(graphs.status("anim.toy-figure"), "ready");
    assertEquals(names(), before, "the schedule is the one resolved at start");
    assertExists(figure.toyFigureFace);
  } finally {
    game.stop();
  }
});

Deno.test("a toyFigure on a Character stands on the capsule bottom and faces forward", async () => {
  const game = await startedGame();
  try {
    const hero = game.world.spawn({
      transform: { position: { y: 0.6 } },
      characterController: { height: 1.2, movement: { mode: "thirdPerson" } },
      toyFigure: { archetype: "humanoid", seed: 3 },
    });
    assertEquals(hero.model?.asset, "mesh.toy-figure");
    assertEquals(hero.model?.offset.position, { x: 0, y: -0.6, z: 0 });
    assertEquals(hero.model?.offset.rotationDeg, { x: 0, y: 180, z: 0 });
    const prop = game.world.spawn({ transform: {}, toyFigure: { seed: 4 } });
    assertEquals(prop.model?.offset.position, { x: 0, y: 0, z: 0 }, "no Character, no offset");
  } finally {
    game.stop();
  }
});

Deno.test("characterState feeds speed, grounded and verticalSpeed of the built-in graph", async () => {
  const game = await startedGame();
  try {
    const figure = game.world.spawn({
      transform: {},
      toyFigure: { seed: 2 },
      characterState: { velocity: { x: 3, y: 1.5, z: 4 }, grounded: false },
    });
    // The graph registers with the lazy glue on the first request (M21 §2.3).
    game.step(1);
    await toyFigureModelsOf(game.world).whenIdle();
    game.step(2);
    const params = figure.animatorPose!.params;
    assertEquals(params.speed, 5);
    assertEquals(params.grounded, 0);
    assertEquals(params.verticalSpeed, 1.5);
  } finally {
    game.stop();
  }
});
