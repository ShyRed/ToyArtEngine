/**
 * The lazy `game.figures` facade (M22 §2.3, §15.2): the portrait code loads on the first
 * `portrait` call only, once, and a failed load is retried by the next call.
 *
 * @module
 */

import { assertEquals, assertRejects } from "@std/assert";
import type { Entity } from "@toyart/core";
import { createLazyGameFigures, type GameFigures } from "./game_figures.ts";

const ENTITY = { id: 7 } as unknown as Entity;

Deno.test("the portrait code loads on the first portrait call, once", async () => {
  let loads = 0;
  const figures = createLazyGameFigures(() => {
    loads += 1;
    return Promise.resolve<GameFigures>({
      portrait: (entity) => Promise.resolve(`url${entity.id}`),
    });
  });
  assertEquals(loads, 0);
  assertEquals(await figures.portrait(ENTITY), "url7");
  assertEquals(await figures.portrait(ENTITY), "url7");
  assertEquals(loads, 1);
});

Deno.test("a failed load rejects that call and is retried by the next", async () => {
  let loads = 0;
  const figures = createLazyGameFigures(() => {
    loads += 1;
    if (loads === 1) return Promise.reject(new Error("offline"));
    return Promise.resolve<GameFigures>({ portrait: () => Promise.resolve("ok") });
  });
  await assertRejects(() => figures.portrait(ENTITY), Error, "offline");
  assertEquals(await figures.portrait(ENTITY), "ok");
  assertEquals(loads, 2);
});

Deno.test("dispose reaches the loaded figures, also when the load was still in flight", async () => {
  let disposed = 0;
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => (finish = resolve));
  const figures = createLazyGameFigures(() =>
    gate.then(() => ({
      portrait: (entity: Entity) => Promise.resolve(`url${entity.id}`),
      dispose: () => void (disposed += 1),
    }))
  );
  figures.dispose(); // nothing loaded yet: nothing to release
  const url = figures.portrait(ENTITY);
  figures.dispose();
  assertEquals(disposed, 0);
  finish();
  assertEquals(await url, "url7");
  await Promise.resolve();
  assertEquals(disposed, 1);
});
