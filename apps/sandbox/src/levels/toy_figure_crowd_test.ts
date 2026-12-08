/**
 * Level "toyFigureCrowd" (M21 §15): registered by name, loads headless without warnings, and its
 * 25 figures (both archetypes, distinct seeds) get their model, animator, face and a generated
 * figure each.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/engine";
import { startSandboxGame } from "../../recordings/make_recordings.ts";
import { sandboxLevels, sandboxLevelSource } from "./levels_by_name.ts";
import { CROWD_SIDE, crowdFigures } from "./toy_figure_crowd.ts";

Deno.test("toyFigureCrowd is a sandbox Level with 25 seeds over both archetypes", () => {
  assertEquals(sandboxLevelSource("toyFigureCrowd"), sandboxLevels.toyFigureCrowd);
  const figures = crowdFigures();
  assertEquals(figures.length, CROWD_SIDE * CROWD_SIDE);
  assertEquals(new Set(figures.map((figure) => figure.seed)).size, 25);
  assertEquals(figures.filter((figure) => figure.archetype === "critter").length, 12);
});

Deno.test("toyFigureCrowd loads and generates every figure", async () => {
  const logs = captureLogs();
  try {
    const game = await startSandboxGame("toyFigureCrowd");
    const world = game.world;
    const figures = world.query({ with: ["toyFigure"] }).entities;
    assertEquals(figures.length, 25);
    const models = world.resource("toyFigureModels");
    for (let attempt = 0; attempt < 100; attempt++) {
      game.step(1);
      if (figures.every((figure) => models.model(figure.id) !== undefined)) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    for (const figure of figures) {
      assert(models.model(figure.id) !== undefined, `${figure.name?.value} was generated`);
      assertEquals(figure.model?.asset, "mesh.toy-figure");
      assertEquals(figure.animator?.graph, "anim.toy-figure");
      assertEquals(figure.toyFigureFace?.blinkSeed, figure.toyFigure.seed);
    }
    game.stop();
    assertEquals(logs.records.filter((r) => r.level === "warn" || r.level === "error"), []);
  } finally {
    logs.dispose();
  }
});
