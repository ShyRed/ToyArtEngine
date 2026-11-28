/**
 * The console globals (DEV-09, M04 §14.3): `window.toyart` is the same object as `window.__toyart`,
 * installed and removed together, and removal leaves globals that another Game installed alone. The
 * production gating is checked on the bundle by `check:bundle` (no `window.toyart =` install).
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import { createGame, type ToyArtAutomation } from "../mod.ts";
import {
  type AutomationGlobals,
  installToyartGlobals,
  removeToyartGlobals,
} from "./toyart_global.ts";

/** The automation object of a fresh headless Game (stopped again by the caller). */
function automationOf() {
  const game = createGame({ headless: true });
  return { game, automation: game.automation };
}

Deno.test("window.toyart and window.__toyart are the same object, installed and removed together", () => {
  const { game, automation } = automationOf();
  try {
    const view: AutomationGlobals = {};
    installToyartGlobals(view, automation);
    assertStrictEquals(view.toyart, automation);
    assertStrictEquals(view.__toyart, view.toyart);
    removeToyartGlobals(view, automation);
    assertEquals(Object.keys(view), []);
  } finally {
    game.stop();
  }
});

Deno.test("removal leaves globals another Game owns", () => {
  const first = automationOf();
  const second = automationOf();
  try {
    const view: AutomationGlobals = {};
    installToyartGlobals(view, first.automation);
    installToyartGlobals(view, second.automation);
    removeToyartGlobals(view, first.automation);
    assertStrictEquals(view.toyart, second.automation as ToyArtAutomation);
    assertStrictEquals(view.__toyart, second.automation as ToyArtAutomation);
  } finally {
    first.game.stop();
    second.game.stop();
  }
});
