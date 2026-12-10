/**
 * The browser Game's loading source (M22 §4.4, §13.3): the Screen waits for the `fonts` Work Queue
 * after a Level load, at most FONT_LOAD_WAIT_S, never for fonts alone; and it names the Level with
 * `level.<tail>` only when the active String Tables have that key.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import { FONT_LOAD_WAIT_S, type LoadingProgress } from "@toyart/ui";
import { createGameLoadingSource, levelNameKeyOf } from "./loading_source.ts";

const LOADING: Readonly<LoadingProgress> = Object.freeze({
  loadedItems: 1,
  totalItems: 4,
  loadedBytes: 10,
  totalBytes: 40,
  fraction: 0.25,
});

/** A source whose inputs the test sets by hand. */
function harness(keys: readonly string[] = []) {
  const state = {
    base: null as Readonly<LoadingProgress> | null,
    levelId: null as string | null,
    fonts: 0,
    time: 0,
    keys: new Set(keys),
    version: 0,
  };
  const read = createGameLoadingSource({
    base: () => state.base,
    levelId: () => state.levelId,
    strings: {
      has: (key) => state.keys.has(key),
      get version() {
        return state.version;
      },
    },
    fonts: { pending: () => state.fonts },
    now: () => state.time,
  });
  return { state, read };
}

Deno.test("levelNameKeyOf is level.<tail> of the Level's Asset ID", () => {
  assertEquals(levelNameKeyOf("level.meadow"), "level.meadow");
  assertEquals(levelNameKeyOf("hello"), "level.hello");
});

Deno.test("the Screen waits for the fonts after a Level load, at most FONT_LOAD_WAIT_S", () => {
  const { state, read } = harness();
  state.base = LOADING;
  state.fonts = 2;
  assertStrictEquals(read(), LOADING);
  state.base = null; // the Level and its warm-up are done; the fonts are not
  state.time = 100;
  const waiting = read();
  assertEquals(waiting?.fraction, 1);
  state.time = 100 + FONT_LOAD_WAIT_S * 1000 - 1;
  assertEquals(read() !== null, true);
  state.time = 100 + FONT_LOAD_WAIT_S * 1000;
  assertEquals(read(), null, "after the wait the fallback shows");
  state.time += 1000;
  assertEquals(read(), null, "and the Screen does not come back for the same load");
});

Deno.test("fonts that finish end the wait; fonts alone never show the Screen", () => {
  const { state, read } = harness();
  state.fonts = 1;
  assertEquals(read(), null, "no Level load: font loads do not show the Screen");
  state.base = LOADING;
  read();
  state.base = null;
  assertEquals(read() !== null, true);
  state.fonts = 0;
  assertEquals(read(), null);
});

Deno.test("levelNameKey is set only when the String Tables have level.<tail>", () => {
  const { state, read } = harness();
  state.base = LOADING;
  state.levelId = "level.meadow";
  assertStrictEquals(read(), LOADING, "no key in the tables: no name");
  state.keys.add("level.meadow");
  state.version += 1; // a table loaded
  const named = read();
  assertEquals(named?.levelNameKey, "level.meadow");
  assertEquals(named?.fraction, 0.25);
  assertStrictEquals(read(), named, "built once per progress");
  state.levelId = "level.desert";
  assertStrictEquals(read(), LOADING, "another Level without a key");
});
