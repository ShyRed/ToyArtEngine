/**
 * The meadows' Mushroom Meadow look (M22 contract §16.2, Look Target LT-1): each Level loads
 * headless without warnings in `storybook` with the `golden-backlight` Lighting Mood, the hero is
 * a Toy Figure humanoid on the platformer Character Controller, ladybugs are Toy Figure critters,
 * every ledge collider is dressed by a giant mushroom whose cap top meets it, and every colour the
 * Level names is a Palette Slot of Storybook.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertExists } from "@std/assert";
import { captureLogs, createGame } from "@toyart/engine";
import { storybookPreset } from "@toyart/style";
import { gameProject } from "../toyart.project.ts";
import { MEADOW_LEVELS } from "./meadows.ts";

const CONTENT = new URL("../content/", import.meta.url);

interface Vec3Json {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface EntityJson {
  readonly id: string;
  readonly $prefab?: string;
  readonly transform?: { readonly position: Vec3Json };
  readonly collider?: { readonly shape: { readonly size: Vec3Json } };
  readonly recipe?: {
    readonly recipe: string;
    readonly overrides?: Record<string, { readonly value: unknown }>;
  };
  readonly [component: string]: unknown;
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await Deno.readTextFile(new URL(file, CONTENT)));
}

function levelFile(level: string): string {
  return `levels/${level.replace(/^level\./, "")}.level.json`;
}

/** Every `color`/`colorSlot` string below `value`, and every `...Slot` Recipe override. */
function colorsOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => colorsOf(item, out));
  else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if ((key === "color" || key === "colorSlot") && typeof item === "string") out.add(item);
      else if (key.endsWith("Slot") && isValue(item)) out.add(String(item.value));
      else colorsOf(item, out);
    }
  }
  return out;
}

function isValue(item: unknown): item is { value: unknown } {
  return item !== null && typeof item === "object" && "value" in item;
}

for (const level of MEADOW_LEVELS) {
  Deno.test(`${level}: storybook in golden backlight, loads headless without warnings`, async () => {
    const document = await readJson<{ settings: { style: Record<string, unknown> } }>(
      levelFile(level),
    );
    assertEquals(document.settings.style.blend, { storybook: 1 });
    assertEquals((document.settings.style.overrides as { mood: string }).mood, "golden-backlight");

    const logs = captureLogs();
    try {
      const game = createGame({ headless: true, project: gameProject, level });
      await game.start();
      try {
        game.step(2);
        assertEquals(game.style.preset.mood, "golden-backlight");
        const hero = game.world.query({ with: ["playerInput"] }).entities[0];
        assertExists(hero, "the hero");
        assertEquals(hero.toyFigure?.archetype, "humanoid");
        assertEquals(hero.characterController?.movement.mode, "platformer");
        assertExists(hero.grassBender, "the hero bends the meadow grass");
        const critters = game.world.query({ with: ["patrol", "toyFigure"] }).entities;
        assert(critters.length > 0, "the ladybugs");
        for (const critter of critters) assertEquals(critter.toyFigure.archetype, "critter");
      } finally {
        game.stop();
      }
    } finally {
      logs.dispose();
    }
    const problems = logs.records.filter((entry) =>
      entry.level === "warn" || entry.level === "error"
    );
    assertEquals(problems.map((entry) => entry.message), []);
  });

  Deno.test(`${level}: every ledge carries a giant mushroom whose cap top meets it`, async () => {
    const { entities } = await readJson<{ entities: EntityJson[] }>(levelFile(level));
    const ledges = entities.filter((entity) =>
      entity.id.startsWith("ledge-") && entity.collider !== undefined
    );
    assert(ledges.length > 0, "the Level has ledges");
    for (const ledge of ledges) {
      assertEquals(ledge.$prefab, undefined, `${ledge.id} is collider-only`);
      assertEquals(ledge.mesh, undefined, `${ledge.id} draws no box`);
      const mushroom = entities.find((entity) => entity.id === `${ledge.id}-mushroom`);
      assertExists(mushroom, `${ledge.id} has its mushroom`);
      assertEquals(mushroom.recipe?.recipe, "mushroom.giant");
      const at = mushroom.transform!.position;
      const height = Number(mushroom.recipe!.overrides!.height.value);
      const radius = Number(mushroom.recipe!.overrides!.capRadius.value);
      const ledgeAt = ledge.transform!.position;
      const size = ledge.collider!.shape.size;
      assertEquals(at.x, ledgeAt.x, `${ledge.id}: the cap is centred on the ledge`);
      assertEquals(mushroom.recipe!.overrides!.stemCurve.value, 0, "a straight stem");
      // mushroom@1: the cap top stands 5 % of the cap height below `height`.
      const capHeight = Math.min(radius * 0.62, height * 0.6);
      assertAlmostEquals(at.y + height - 0.05 * capHeight, ledgeAt.y + size.y / 2, 0.01);
      assert(radius * 2 >= size.x, `${ledge.id}: the cap spans the ledge`);
      // A wider cap shows a rim with no collider under it: the hero floats over it or drops
      // through it.
      assert(radius * 2 <= size.x + 0.3, `${ledge.id}: the cap ends at the ledge`);
      assert(
        radius > Math.abs(at.z - ledgeAt.z),
        `${ledge.id}: the cap reaches the play plane`,
      );
    }
  });

  Deno.test(`${level}: every colour is a Storybook Palette Slot`, async () => {
    const document = await readJson<{ entities: EntityJson[] }>(levelFile(level));
    const slots = new Set(Object.keys(storybookPreset.palette.slots));
    for (const color of colorsOf(document.entities)) {
      assert(color.startsWith("#") || slots.has(color), `${color} is a storybook slot`);
    }
  });
}

Deno.test("the ladybug Prefab is a round Toy Figure critter", async () => {
  const prefab = await readJson<{ entities: EntityJson[] }>("prefabs/ladybug.prefab.json");
  assertEquals(prefab.entities.length, 1, "one Entity: the figure");
  const root = prefab.entities[0];
  const figure = root.toyFigure as { archetype: string; spec: { height: number } };
  assertEquals(figure.archetype, "critter");
  assertEquals(figure.spec.height, 0.6, "as tall as its Character Controller");
  assertEquals(root.mesh, undefined);
});
