/**
 * The glade's Forest Glade look (M22 contract §16.2, Look Target LT-2): the meadow loads headless
 * in `diorama` with the `misty-morning` Lighting Mood and the follow camera, the hero is a Toy
 * Figure humanoid on the third-person Character Controller, the camp's plants stand on the deck,
 * the Level Recipe keeps its critical terrain and dresses the land with Nature Recipes v2, and
 * every colour the Level names is a Palette Slot of Diorama.
 *
 * Offline only the home Chunk exists, so the engine's two notes about the missing Room (TAE9021,
 * TAE9025) are expected; nothing else may warn.
 *
 * @module
 */

import { assert, assertEquals, assertExists } from "@std/assert";
import { captureLogs, createGame } from "@toyart/engine";
import { dioramaPreset } from "@toyart/style";
import { gameProject } from "../toyart.project.ts";

const CONTENT = new URL("../content/", import.meta.url);

/** The engine's notes about playing an Open World without its Room. */
const OFFLINE_NOTES = ["TAE9021", "TAE9025"];

interface Step {
  readonly id: string;
  readonly side: string;
  readonly params: Record<string, unknown>;
  readonly place: readonly { readonly recipe: string }[];
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await Deno.readTextFile(new URL(file, CONTENT)));
}

/** Every `color`/`colorSlot` string below `value`. */
function colorsOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => colorsOf(item, out));
  else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if ((key === "color" || key === "colorSlot") && typeof item === "string") out.add(item);
      else colorsOf(item, out);
    }
  }
  return out;
}

Deno.test("the glade is diorama in misty morning and loads headless with a Toy Figure hero", async () => {
  const document = await readJson<{ settings: Record<string, unknown> }>(
    "levels/meadow.level.json",
  );
  assertEquals(document.settings.style, {
    blend: { diorama: 1 },
    overrides: { mood: "misty-morning" },
  });
  assertEquals(document.settings.cameraRig, "follow");

  const logs = captureLogs();
  try {
    const game = createGame({ headless: true, project: gameProject });
    await game.start();
    try {
      game.step(2);
      assertEquals(game.style.preset.mood, "misty-morning");
      const hero = game.world.query({ with: ["playerInput"] }).entities[0];
      assertExists(hero, "the hero");
      assertEquals(hero.toyFigure?.archetype, "humanoid");
      assertEquals(hero.characterController?.movement.mode, "thirdPerson");
      assertExists(hero.grassBender, "the hero bends the glade's grass");
    } finally {
      game.stop();
    }
  } finally {
    logs.dispose();
  }
  const problems = logs.records.filter((entry) =>
    (entry.level === "warn" || entry.level === "error") &&
    !OFFLINE_NOTES.some((code) => entry.message.includes(code))
  );
  assertEquals(problems.map((entry) => entry.message), []);
});

Deno.test("the camp's plants stand on the deck", async () => {
  const { entities } = await readJson<{
    entities: {
      id: string;
      recipe?: unknown;
      collider?: { shape: { size: { x: number; y: number; z: number } } };
      transform?: { position: { x: number; y: number; z: number } };
    }[];
  }>("levels/meadow.level.json");
  const deck = entities.find((entity) => entity.id === "deck")!;
  const size = deck.collider!.shape.size;
  const centre = deck.transform!.position;
  const plants = entities.filter((entity) => entity.id.startsWith("camp-"));
  assert(plants.length >= 4, "plants at the deck's edges");
  for (const plant of plants) {
    const at = plant.transform!.position;
    assertEquals(at.y, centre.y + size.y / 2, `${plant.id} stands on the deck top`);
    assert(Math.abs(at.x - centre.x) < size.x / 2, `${plant.id} is over the deck`);
    assert(Math.abs(at.z - centre.z) < size.z / 2, `${plant.id} is over the deck`);
  }
});

Deno.test("the Level Recipe keeps its critical terrain and dresses with Nature Recipes v2", async () => {
  const recipe = await readJson<{ steps: Step[] }>("recipes/openworld.meadow.recipe.json");
  const terrain = recipe.steps.find((step) => step.id === "terrain")!;
  assertEquals(terrain.side, "critical");
  assertEquals(terrain.params, {
    amplitude: 8,
    baseHeight: -1.5,
    featureSize: 128,
    octaves: 3,
    sandBelow: 0.5,
  });
  const objects = recipe.steps.find((step) => step.id === "objects")!;
  const kinds = objects.params.objects as { type: string; recipe: string; count: number[] }[];
  assertEquals(kinds.map((kind) => [kind.type, kind.recipe, kind.count]), [
    ["tree", "tree.layered-oak", [6, 12]],
    ["rock", "rock.stack", [3, 6]],
  ]);
  const understory = recipe.steps.find((step) => step.id === "understory")!;
  assertEquals(understory.side, "cosmetic");
  assertEquals(understory.place.map((place) => place.recipe), [
    "openworld.fern",
    "openworld.flower",
    "openworld.bush",
    "mushroom.small-cluster",
  ]);
});

Deno.test("the understory's fern and bush are decor: faded, cell-culled, left out of far Chunks", async () => {
  // M23 §6.3: the meadow's own fern and bush extend the shipped ones and add the `decor` tag, so
  // the open world's understory stays within the frame budget like its flowers and mushrooms.
  for (const [file, base] of [["openworld.fern", "fern.clump"], ["openworld.bush", "bush.clump"]]) {
    const recipe = await readJson<{ extends: string; tags: string[]; params: object }>(
      `recipes/${file}.recipe.json`,
    );
    assertEquals(recipe.extends, base);
    assert(recipe.tags.includes("decor"), `${file} is decor`);
    assertEquals(recipe.params, {}, `${file} keeps the shape of ${base}`);
  }
});

Deno.test("the understory's flower is one decor daisy of flower.cluster", async () => {
  // M23 §6.6: three daisies of 80-triangle petals per cluster were the understory's largest
  // triangle cost; from the Open World camera a cluster reads as one speck, so one daisy stays.
  const recipe = await readJson<{ extends: string; tags: string[]; params: object }>(
    "recipes/openworld.flower.recipe.json",
  );
  assertEquals(recipe.extends, "flower.cluster");
  assert(recipe.tags.includes("decor"), "openworld.flower is decor");
  assertEquals(recipe.params, { clusterCount: 1 });
});

Deno.test("every colour the glade names is a Diorama Palette Slot", async () => {
  const document = await readJson<{ entities: unknown[] }>("levels/meadow.level.json");
  const slots = new Set(Object.keys(dioramaPreset.palette.slots));
  for (const color of colorsOf(document.entities)) {
    assert(color.startsWith("#") || slots.has(color), `${color} is a diorama slot`);
  }
});
