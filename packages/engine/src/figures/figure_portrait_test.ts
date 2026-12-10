/**
 * `game.figures.portrait` (M22 §15.2): headless it resolves to `""`, an Entity without a
 * `toyFigure` rejects with TAE9053, and with a capture the PNG is rendered once per figure spec,
 * stored in the Generation Cache under `portrait` and shared by Entities with the same figure.
 *
 * @module
 */

import { assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createMemoryGenerationCache } from "@toyart/procgen";
import { createGame } from "../create_game.ts";
import {
  createGameFigures,
  pngBytesOf,
  PORTRAIT_SIZE_PX,
  portraitCaptureOf,
  portraitKey,
} from "./figure_portrait.ts";

/** A 4-byte "PNG" as a data URL. */
const DATA_URL = `data:image/png;base64,${btoa(String.fromCharCode(137, 80, 78, 71))}`;

Deno.test("headless, game.figures.portrait resolves to an empty string", async () => {
  const game = createGame({ headless: true });
  try {
    const figure = game.world.spawn({ transform: {}, toyFigure: { seed: 3 } });
    assertEquals(await game.figures.portrait(figure), "");
  } finally {
    game.stop();
  }
});

Deno.test("an Entity without a toyFigure rejects with TAE9053", async () => {
  const game = createGame({ headless: true });
  try {
    const crate = game.world.spawn({ transform: {} });
    const error = await assertRejects(() => game.figures.portrait(crate));
    assertEquals(isToyArtError(error, "TAE9053"), true, String(error));
  } finally {
    game.stop();
  }
});

Deno.test("a portrait renders once per figure spec, is cached and shared", async () => {
  const game = createGame({ headless: true });
  try {
    const captures: { entity: number; size: number }[] = [];
    const urls: Uint8Array[] = [];
    const cache = await createMemoryGenerationCache();
    const figures = createGameFigures(
      game.world,
      (entity, size) => {
        captures.push({ entity: entity.id, size });
        return Promise.resolve(DATA_URL);
      },
      {
        cache,
        urlOf: (png) => {
          urls.push(png);
          return `blob:portrait-${urls.length}`;
        },
      },
    );
    const first = game.world.spawn({ transform: {}, toyFigure: { seed: 7 } });
    const twin = game.world.spawn({ transform: {}, toyFigure: { seed: 7 } });
    const other = game.world.spawn({ transform: {}, toyFigure: { seed: 8 } });
    const [a, b] = await Promise.all([figures.portrait(first), figures.portrait(first)]);
    assertEquals(a, "blob:portrait-1");
    assertEquals(b, a, "concurrent calls share one capture");
    assertEquals(await figures.portrait(twin), a, "the same figure shares the portrait");
    assertEquals(captures, [{ entity: first.id, size: PORTRAIT_SIZE_PX }]);
    assertEquals(urls[0], new Uint8Array([137, 80, 78, 71]));
    const key = portraitKey(first.toyFigure!);
    const stored = await cache.get("portrait", key);
    assertEquals(stored, new Uint8Array([137, 80, 78, 71]), "stored under kind portrait");
    assertEquals(await figures.portrait(other), "blob:portrait-2");
    assertEquals(captures.length, 2);
  } finally {
    game.stop();
  }
});

Deno.test("portraitCaptureOf finds renderer.portrait and nothing else", () => {
  assertEquals(portraitCaptureOf(undefined), null);
  assertEquals(portraitCaptureOf({ thumbnail: () => Promise.resolve("") }), null);
  const renderer = { portrait: () => Promise.resolve(DATA_URL) };
  assertEquals(typeof portraitCaptureOf(renderer), "function");
  assertEquals(pngBytesOf(DATA_URL), new Uint8Array([137, 80, 78, 71]));
});
