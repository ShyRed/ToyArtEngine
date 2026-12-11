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

Deno.test("the capture waits for ready (the figures being generated) before renderer.portrait", async () => {
  const order: string[] = [];
  let release!: () => void;
  const ready = new Promise<void>((resolve) => (release = resolve));
  const renderer = {
    portrait(entity: { id: number }, size: number) {
      order.push(`capture ${entity.id} ${size}`);
      return Promise.resolve(DATA_URL);
    },
  };
  const capture = portraitCaptureOf(renderer, () => ready.then(() => void order.push("ready")))!;
  const result = capture({ id: 4 } as never, PORTRAIT_SIZE_PX);
  await Promise.resolve();
  assertEquals(order, []);
  release();
  assertEquals(await result, DATA_URL);
  assertEquals(order, ["ready", `capture 4 ${PORTRAIT_SIZE_PX}`]);
});

Deno.test("a failed or empty capture is not kept: the next call captures again", async () => {
  const game = createGame({ headless: true });
  try {
    const failed = Promise.reject(new Error("not generated"));
    failed.catch(() => {});
    const results: (string | Promise<string>)[] = [failed, "", DATA_URL];
    let calls = 0;
    const figures = createGameFigures(
      game.world,
      () => Promise.resolve(results[calls++]),
      { cache: await createMemoryGenerationCache(), urlOf: () => "blob:portrait" },
    );
    const figure = game.world.spawn({ transform: {}, toyFigure: { seed: 5 } });
    await assertRejects(() => figures.portrait(figure));
    assertEquals(await figures.portrait(figure), "");
    assertEquals(await figures.portrait(figure), "blob:portrait");
    assertEquals(await figures.portrait(figure), "blob:portrait");
    assertEquals(calls, 3);
  } finally {
    game.stop();
  }
});

Deno.test("dispose revokes every portrait URL, a pending one when it resolves", async () => {
  const game = createGame({ headless: true });
  try {
    let finish!: (dataUrl: string) => void;
    const pending = new Promise<string>((resolve) => (finish = resolve));
    let calls = 0;
    const revoked: string[] = [];
    const figures = createGameFigures(
      game.world,
      () => (calls++ === 0 ? Promise.resolve(DATA_URL) : pending),
      {
        cache: await createMemoryGenerationCache(),
        urlOf: () => `blob:portrait-${calls}`,
        revoke: (url) => void revoked.push(url),
      },
    );
    const done = game.world.spawn({ transform: {}, toyFigure: { seed: 1 } });
    const rendering = game.world.spawn({ transform: {}, toyFigure: { seed: 2 } });
    assertEquals(await figures.portrait(done), "blob:portrait-1");
    const late = figures.portrait(rendering);
    figures.dispose();
    figures.dispose(); // idempotent
    await Promise.resolve();
    assertEquals(revoked, ["blob:portrait-1"]);
    finish(DATA_URL);
    assertEquals(await late, "blob:portrait-2");
    await Promise.resolve();
    assertEquals(revoked, ["blob:portrait-1", "blob:portrait-2"]);
    assertEquals(await figures.portrait(done), "", "a stopped Game hands out no new URL");
  } finally {
    game.stop();
  }
});
