/**
 * The lazy `ui.speech` facade (M22 §2.3): the bubble code loads with the first bubble, once;
 * bubbles shown meanwhile open in order with their kept `skip`, a dismissed one never opens,
 * options are checked at the call site, and a failed load closes the waiting bubbles and is
 * retried.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { captureLogs, type Entity } from "@toyart/core";
import { createTestUi, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import { createLazySpeechBubbles, type SpeechBubblesLoader } from "./lazy_speech.ts";
import type { SpeechHandle, SpeechOptions, UiSpeechBubbles } from "./speech.ts";

/** Fake bubble code that records what it opens and skips. */
function fakeBubbles() {
  const log: string[] = [];
  const create = (): UiSpeechBubbles => ({
    show(_entity: Entity, options: SpeechOptions): SpeechHandle {
      const text = options.text ?? "";
      log.push(`show ${text}`);
      let revealed = false;
      return {
        get revealed() {
          return revealed;
        },
        skip: () => {
          revealed = true;
          log.push(`skip ${text}`);
        },
        dismiss: () => log.push(`dismiss ${text}`),
        closed: Promise.resolve(),
      };
    },
    evaluate: () => {},
    write: () => {},
    dispose: () => {},
  });
  return { log, create };
}

/** A loader the test completes by hand. */
function manualLoader(create: () => UiSpeechBubbles) {
  let loads = 0;
  let finish!: (ok: boolean) => void;
  const loader: SpeechBubblesLoader = () => {
    loads += 1;
    return new Promise((resolve, reject) => {
      finish = (ok) => ok ? resolve(() => create()) : reject(new Error("offline"));
    });
  };
  return { loader, loads: () => loads, finish: (ok = true) => finish(ok) };
}

const DEPS = {
  modules: { track: <T>(loading: Promise<T>) => loading },
} as unknown as UiPartDeps;
const TOY = { id: 1 } as Entity;

Deno.test("nothing loads before the first bubble; waiting bubbles open in order with skip kept", async () => {
  const fake = fakeBubbles();
  const manual = manualLoader(fake.create);
  const bubbles = createLazySpeechBubbles(DEPS, manual.loader);
  assertEquals(manual.loads(), 0);
  const one = bubbles.show(TOY, { text: "one" });
  const two = bubbles.show(TOY, { text: "two" });
  const three = bubbles.show(TOY, { text: "three" });
  one.skip();
  two.dismiss();
  await two.closed;
  assertEquals([manual.loads(), one.revealed], [1, false]);
  manual.finish();
  await Promise.resolve();
  await Promise.resolve();
  assertEquals(fake.log, ["show one", "skip one", "show three"]);
  assertEquals(one.revealed, true);
  three.dismiss();
  bubbles.show(TOY, { text: "four" });
  assertEquals(fake.log.slice(-2), ["dismiss three", "show four"]);
  assertEquals(manual.loads(), 1);
});

Deno.test("options are checked at the call site (TAE9405) before the code loads", () => {
  const manual = manualLoader(fakeBubbles().create);
  const bubbles = createLazySpeechBubbles(DEPS, manual.loader);
  assertThrows(() => bubbles.show(TOY, {}), Error, "TAE9405");
  assertEquals(manual.loads(), 0);
});

Deno.test("a failed load warns, closes the waiting bubbles, and the next show retries", async () => {
  const manual = manualLoader(fakeBubbles().create);
  const bubbles = createLazySpeechBubbles(DEPS, manual.loader);
  const first = bubbles.show(TOY, { text: "a" });
  const logs = captureLogs();
  manual.finish(false);
  await first.closed;
  await Promise.resolve();
  logs.dispose();
  assertEquals(logs.records.length, 1);
  bubbles.show(TOY, { text: "b" });
  assertEquals(manual.loads(), 2);
});

Deno.test("ui.speech loads the real bubble code through ui-modules", async () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const { uiRuntimeInternal } = await import("../ui_runtime.ts");
    const queue = uiRuntimeInternal(ui).modulesQueue;
    await uiModulesLoaded(ui);
    const handle = ui.speech(game.world.spawn({ transform: {} }), { text: "Hi", holdSeconds: 0 });
    assertEquals(queue.pending(), 1);
    await uiModulesLoaded(ui);
    assertEquals(queue.pending(), 0);
    handle.dismiss();
  } finally {
    game.stop();
  }
});
