/**
 * The browser font wiring (M22 contract §4.4): it registers the `fonts` Work Queue on `game.work`,
 * starts the display and body roles, `ready()` waits for them at most `waitS`, and `detach()`
 * unregisters the queue (a restarted Game registers it again without TAE1201).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FontRole, UiFonts } from "@toyart/ui";
import { createTestUi } from "../../../ui/src/testing/ui_test_kit.ts";
import { attachFontWiring, START_FONT_ROLES } from "./font_wiring.ts";

Deno.test("the wiring registers the fonts Work Queue, loads display and body, detach unregisters", async () => {
  const { game, ui } = createTestUi({ document: null });
  const wiring = attachFontWiring({ ui, work: game.work });
  assert(game.work.list().some((queue) => queue.name === "fonts"));
  await wiring.ready();
  assertEquals(game.work.pendingWork().queues["fonts"], { pending: 0, completed: 1 });
  wiring.detach();
  assert(!game.work.list().some((queue) => queue.name === "fonts"));
  const again = attachFontWiring({ ui, work: game.work });
  again.detach();
  assertEquals([...START_FONT_ROLES], ["display", "body"]);
  game.stop();
});

Deno.test("ready() gives up after the wait while the fonts are still loading", async () => {
  const { game, ui } = createTestUi({ document: null });
  const requested: FontRole[][] = [];
  const stalled: UiFonts = {
    load: (roles) => {
      requested.push([...roles]);
      return new Promise<void>(() => {}); // never settles
    },
    check: () => false,
    failed: [],
  };
  const slowUi = new Proxy(ui, {
    get: (target, key) => key === "fonts" ? stalled : Reflect.get(target, key, target),
  });
  const wiring = attachFontWiring({ ui: slowUi, work: game.work, waitS: 0.01 });
  const started = performance.now();
  await wiring.ready();
  assert(performance.now() - started < 2000);
  assertEquals(requested, [["display", "body"]]);
  wiring.detach();
  game.stop();
});
