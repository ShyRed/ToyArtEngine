/**
 * Level "platformerStorybook" (M03 contract §13.2, §16.2): exactly `platformerCourse`'s Entities
 * plus the parallax backdrop, with style storybook; `platformerCourse` itself is unchanged.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, type LevelDefinition } from "@toyart/engine";
import { sandboxPlugins } from "../sandbox_plugins.ts";
import { BACKDROP_LAYERS, parallaxBackdrop } from "./parallax_backdrop.ts";
import { COURSE, platformerCourse } from "./platformer_course.ts";
import { platformerStorybook } from "./platformer_storybook.ts";

Deno.test("platformerStorybook = platformerCourse's entities plus the backdrop, style storybook", () => {
  const course = platformerCourse();
  const storybook = platformerStorybook();
  const courseEntities = course.entities ?? [];
  const entities = storybook.entities ?? [];
  assertEquals(entities.slice(0, courseEntities.length), courseEntities);
  assertEquals(
    entities.slice(courseEntities.length),
    parallaxBackdrop({ fromX: -20, toX: COURSE.endX + 20 }),
  );
  assertEquals(storybook.style, "storybook");
  assertEquals(storybook.perspective, course.perspective);
  assertEquals(String(storybook.setup), String(course.setup), "the course setup (player, cameras)");
  assertEquals(course.style, undefined, "platformerCourse keeps no style (the recordings load it)");
});

Deno.test("loaded headless, platformerStorybook has the course's Entities plus the backdrop", async () => {
  const load = async (level: LevelDefinition) => {
    const game = createGame({ headless: true, seed: 1, plugins: sandboxPlugins, level });
    await game.start();
    const names = game.world.entities.map((e) => e.name?.value ?? "");
    const style = game.style.preset.id;
    game.stop();
    return { names, style };
  };
  const course = await load(platformerCourse());
  const storybook = await load(platformerStorybook());
  const backdrop = parallaxBackdrop({ fromX: -20, toX: COURSE.endX + 20 });
  assertEquals(storybook.names.length, course.names.length + backdrop.length);
  assertEquals(storybook.names.filter((n) => !n.startsWith("backdrop-")), course.names);
  assertEquals(storybook.style, "storybook");
});

Deno.test("the backdrop has all five layers, each cutout with parallaxLayer and cutoutMotion", () => {
  const backdrop = parallaxBackdrop({ fromX: -9, toX: 9 });
  const layers = new Set(backdrop.map((e) => e.parallaxLayer?.layer));
  assertEquals([...layers].sort(), [0, 2, 3, 4, 5]);
  for (const entity of backdrop) {
    assert(entity.paperCutout !== undefined && entity.cutoutMotion !== undefined);
    const layer = BACKDROP_LAYERS.find((l) => l.layer === entity.parallaxLayer!.layer)!;
    assertEquals(entity.transform!.position!.z, layer.z);
  }
  const far = backdrop.find((e) => e.parallaxLayer?.layer === 4)!;
  assertEquals(far.paperCutout!.size, { x: 40, y: 26 });
});

Deno.test("a longer x range repeats every layer along it", () => {
  const backdrop = parallaxBackdrop({ fromX: -20, toX: COURSE.endX + 20 });
  for (const layer of BACKDROP_LAYERS) {
    const xs = backdrop
      .filter((e) => e.parallaxLayer?.layer === layer.layer)
      .map((e) => e.transform!.position!.x!);
    assert(xs.length >= 2, `layer ${layer.layer} repeats`);
    assert(xs.at(-1)! + layer.spacing > COURSE.endX + 20, `layer ${layer.layer} covers the course`);
  }
});
