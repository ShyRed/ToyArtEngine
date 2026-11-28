/**
 * Headless tests of the demo's look (M03 contract §13.5, M04 §14.7): each Level document brings its
 * Style Preset, every color is a shared palette slot (so both Levels render under either preset and
 * every blend without TAE4002), the toy Material Families sit on the pieces the contract names, and
 * the gameplay pieces carry their Readability Roles and feel Components.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { type HeadlessGame, MATERIAL_FAMILIES, SHARED_PALETTE_SLOTS } from "@toyart/engine";
import { type DemoLevelId, entityByUid, playerOf, startDemo } from "./testing/demo_test_kit.ts";

const DEMO_LEVELS: readonly DemoLevelId[] = ["level.tabletop", "level.shelf-one"];

/** Every color a renderable Component of the World names. */
function colorsOf(game: HeadlessGame): string[] {
  const colors: string[] = [];
  for (const entity of game.world.entities) {
    if (entity.mesh !== undefined) colors.push(entity.mesh.color);
    if (entity.model?.color !== undefined) colors.push(entity.model.color);
    if (entity.paperCutout !== undefined) colors.push(entity.paperCutout.color);
    if (entity.feltTufts !== undefined) colors.push(entity.feltTufts.color);
  }
  return colors;
}

/** The Material Family of the mesh of the Entity with the Stable ID `uid`. */
function familyOf(game: HeadlessGame, uid: string): string | undefined {
  return entityByUid(game, uid)?.mesh?.family;
}

/** Number of meshes in each Material Family. */
function familyCounts(game: HeadlessGame): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entity of game.world.entities) {
    if (entity.mesh === undefined) continue;
    counts[entity.mesh.family] = (counts[entity.mesh.family] ?? 0) + 1;
  }
  return counts;
}

Deno.test("each Level loads with its Style Preset: the Tabletop Diorama, Shelf 1 Storybook", async () => {
  const game = await startDemo("level.tabletop");
  assertEquals(game.style.base.blend, { diorama: 1 });
  await game.loadLevel("level.shelf-one"); // what the portal requests
  assertEquals(game.world.resource("level").current, "shelfOne");
  assertEquals(game.style.base.blend, { storybook: 1 });
  assertEquals(game.style.transitioning, false, "instant: the Level load hides the cut");
  await game.loadLevel("level.tabletop");
  assertEquals(game.style.base.blend, { diorama: 1 });
  game.stop();
});

Deno.test("every color in every demo Level is a shared palette slot", async () => {
  for (const level of DEMO_LEVELS) {
    const game = await startDemo(level);
    const colors = colorsOf(game);
    assert(colors.length > 20, `${level} has renderables`);
    const foreign = colors.filter((color) => !SHARED_PALETTE_SLOTS.includes(color));
    assertEquals(foreign, [], `${level}: colors outside SHARED_PALETTE_SLOTS`);
    game.stop();
  }
});

Deno.test("toy materials: lacquered wood, felt, painted metal, paper and fabric books, vinyl", async () => {
  const table = await startDemo("level.tabletop");
  assertEquals(familyOf(table, "table"), "wood");
  assertEquals(familyOf(table, "book-stack"), "fabric");
  assertEquals(familyOf(table, "lane-a1"), "paper");
  // The Player is the imported toy: its materials (vinyl body) come from the model, not a mesh.
  assertEquals(playerOf(table).model?.family, undefined, "the model keeps its imported families");
  const tableFamilies = familyCounts(table);
  for (const family of ["wood", "felt", "paintedMetal", "paper", "fabric", "glossyPlastic"]) {
    assert((tableFamilies[family] ?? 0) > 0, `the Tabletop uses ${family}`);
  }
  assert(table.world.query({ with: ["feltTufts"] }).entities.length > 0, "the rug has felt tufts");
  table.stop();

  const shelf = await startDemo("level.shelf-one");
  assertEquals(familyOf(shelf, "drawer-slide"), "wood");
  assertEquals(entityByUid(shelf, "drawer-slide")?.mesh?.color, "dark-wood");
  const shelfFamilies = familyCounts(shelf);
  for (const family of ["wood", "paper", "fabric", "collectible", "emissive", "vinyl"]) {
    assert((shelfFamilies[family] ?? 0) > 0, `Shelf 1 uses ${family}`);
  }
  for (const family of Object.keys(shelfFamilies)) {
    assert(MATERIAL_FAMILIES.includes(family as never));
  }
  shelf.stop();
});

Deno.test("roles and feel: the player squashes and leans, the clips walk; gears spin; mice are hazards", async () => {
  for (const level of DEMO_LEVELS) {
    const game = await startDemo(level);
    const player = playerOf(game);
    assertEquals(player.readability?.role, "player");
    assert(player.squash !== undefined && player.lean !== undefined, "squash and lean");
    assertEquals(player.toyLocomotion, undefined, "no hop: the walk clip animates the steps");
    assert(player.styleAnchor !== undefined, "the player drives Style Zones");
    const gears = game.world.query({ with: ["gear"] }).entities;
    assert(gears.length > 0);
    for (const gear of gears) {
      assertEquals(gear.readability?.role, "collectible");
      assertEquals([gear.idleMotion?.spin, gear.idleMotion?.bob], [true, true]);
      assertEquals(gear.mesh?.family, "collectible");
    }
    for (const portal of game.world.query({ with: ["levelPortal"] }).entities) {
      assertEquals(portal.readability?.role, "interactive");
    }
    const mice = game.world.query({ with: ["windupMouse"] }).entities;
    assert(mice.length > 0, `${level} has wind-up mice`);
    for (const mouse of mice) assertEquals(mouse.readability?.role, "hazard");
    game.stop();
  }
});

Deno.test("Shelf 1 has a parallax paper backdrop: L2 stars and clouds, L3 hills and sky", async () => {
  const game = await startDemo("level.shelf-one");
  const cutouts = game.world.query({ with: ["paperCutout", "parallaxLayer"] }).entities;
  const byLayer = (layer: number) =>
    cutouts.filter((cutout) => cutout.parallaxLayer.layer === layer)
      .map((cutout) => `${cutout.paperCutout.shape}:${cutout.paperCutout.color}`);
  const wall = new Set(byLayer(2));
  assertEquals([...wall].sort(), ["cloud:cream", "star:sunflower"]);
  const view = new Set(byLayer(3));
  assertEquals([...view].sort(), ["hill:felt-grass", "rect:sky-blue"]);
  game.stop();
});
