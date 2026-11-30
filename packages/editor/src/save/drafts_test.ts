/**
 * Drafts (M08 §12.4): keys, storage failures, the offer rule, the 30 s interval and pagehide.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  createDraftStore,
  DRAFT_INTERVAL_MS,
  draftIsStale,
  draftKey,
  type DraftScheduler,
  type DraftStorage,
  draftToOffer,
  startDraftAutosave,
} from "./drafts.ts";

/** Map-backed storage. */
function mapStorage(): DraftStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

/** A scheduler whose interval and pagehide fire on demand. */
function manualScheduler() {
  let tick: (() => void) | null = null;
  let hide: (() => void) | null = null;
  let now = 1000;
  let interval = 0;
  const scheduler: DraftScheduler = {
    setInterval(callback, ms) {
      tick = callback;
      interval = ms;
      return 1;
    },
    clearInterval: () => void (tick = null),
    onPageHide(callback) {
      hide = callback;
      return () => void (hide = null);
    },
    now: () => now,
  };
  return {
    scheduler,
    interval: () => interval,
    fireInterval: () => tick?.(),
    firePageHide: () => hide?.(),
    advance: (ms: number) => void (now += ms),
    stopped: () => tick === null && hide === null,
  };
}

Deno.test("Drafts are stored under toyart.editor.draft.<project>.<document>", () => {
  const storage = mapStorage();
  const store = createDraftStore("my-game", storage);
  store.write({ id: "level.yard", baseRevision: "r3", savedAt: 5, text: "{}" });
  assertEquals([...storage.map.keys()], [draftKey("my-game", "level.yard")]);
  assertEquals(draftKey("my-game", "level.yard"), "toyart.editor.draft.my-game.level.yard");
  assertEquals(store.read("level.yard"), {
    id: "level.yard",
    baseRevision: "r3",
    savedAt: 5,
    text: "{}",
  });
  store.delete("level.yard");
  assertEquals(store.read("level.yard"), null);
});

Deno.test("storage that throws or holds garbage disables Drafts instead of failing", () => {
  const throwing: DraftStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  const store = createDraftStore("p", throwing);
  store.write({ id: "level.a", baseRevision: null, savedAt: 1, text: "" });
  store.delete("level.a");
  assertEquals(store.read("level.a"), null);
  const storage = mapStorage();
  storage.setItem(draftKey("p", "level.a"), "not json");
  assertEquals(createDraftStore("p", storage).read("level.a"), null);
  assertEquals(createDraftStore("p", null).read("level.a"), null);
});

Deno.test("a stored Draft is offered after a reload; one equal to the loaded text is dropped", () => {
  const store = createDraftStore("p", mapStorage());
  // Written before the reload: older than any fetch after it, offered all the same.
  store.write({ id: "level.a", baseRevision: "r1", savedAt: 500, text: '{"edited":1}' });
  const offered = draftToOffer(store, "level.a", "{}");
  assertEquals(offered?.savedAt, 500);
  assertEquals(draftIsStale(offered!, "r1"), false);
  assertEquals(draftIsStale(offered!, "r2"), true, "the server moved on since the Draft");
  assertEquals(draftToOffer(store, "level.a", '{"edited":1}'), null, "nothing new in it");
  assertEquals(store.read("level.a"), null);
  assertEquals(draftToOffer(store, "level.b"), null);
});

Deno.test("autosave stores every 30 s while dirty and on pagehide, and stops cleanly", () => {
  const store = createDraftStore("p", mapStorage());
  const clock = manualScheduler();
  let dirty = false;
  let text = '{ "v": 1 }';
  const stop = startDraftAutosave(store, {
    isDirty: () => dirty,
    snapshot: () => ({ id: "level.a", baseRevision: "r1", text }),
  }, clock.scheduler);
  assertEquals(clock.interval(), DRAFT_INTERVAL_MS);
  clock.fireInterval();
  assertEquals(store.read("level.a"), null, "nothing stored while clean");
  dirty = true;
  clock.advance(30_000);
  clock.fireInterval();
  assertEquals(store.read("level.a")?.savedAt, 31_000);
  text = '{ "v": 2 }';
  clock.firePageHide();
  assertEquals(store.read("level.a")?.text, '{ "v": 2 }');
  stop();
  assertEquals(clock.stopped(), true);
});
