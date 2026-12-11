/**
 * Step 4b of `rooms.e2e.ts` (M09 contract §11.5): the Shift+F2 Network panel drives the realtime client.
 * The simulator inputs set `simulation.settings`, the JSON toggle switches the encoding both ways,
 * the traffic table has rows, and Drop connection reconnects. Not a test file (no `_test`/`.e2e`
 * suffix).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";

/** `game.room.realtime.simulation.settings` of the page's Game (the sandbox exposes `game`). */
function simulationSettings(page: Page): Promise<unknown> {
  return page.evaluate(() =>
    (globalThis as unknown as {
      game: { room: { realtime: { simulation: { settings: unknown } } | null } };
    }).game.room.realtime?.simulation.settings ?? null
  );
}

/** Waits until `__toyart.room.state()` reports `status` and `encoding`. */
async function waitForConnection(page: Page, encoding: string, timeout = 60_000): Promise<void> {
  await page.waitForFunction(
    (wanted) => {
      // deno-lint-ignore no-window
      const state = window.__toyart!.room.state();
      return state.status === "connected" && state.encoding === wanted;
    },
    encoding,
    { timeout },
  );
}

/** Opens the panel with Shift+F2 (M22 §12.3), uses every control, then resets the simulator and closes it. */
export async function checkNetworkPanel(page: Page): Promise<void> {
  await page.keyboard.press("Shift+F2");
  const panel = page.locator('[data-toyart-dev-panel="network"]');
  await panel.waitFor({ timeout: 60_000 });

  // The simulator inputs call simulation.set as values are typed.
  const values = { latencyMs: 120, jitterMs: 15, lossPercent: 2 };
  for (const [key, value] of Object.entries(values)) {
    const input = panel.locator(`[data-toyart-net-sim="${key}"]`);
    await input.fill(String(value));
    await input.blur();
  }
  assertEquals(await simulationSettings(page), values);
  for (const key of Object.keys(values)) {
    const input = panel.locator(`[data-toyart-net-sim="${key}"]`);
    await input.fill("0");
    await input.blur();
  }
  assertEquals(await simulationSettings(page), { latencyMs: 0, jitterMs: 0, lossPercent: 0 });

  // The JSON toggle switches the encoding live, and back.
  const json = panel.locator("[data-toyart-net-json]");
  await json.click();
  await waitForConnection(page, "json");
  assert(await json.isChecked(), "the toggle shows JSON");
  await json.click();
  await waitForConnection(page, "msgpack");

  // The traffic table lists message types.
  const rows = panel.locator("[data-toyart-net-traffic] tbody tr");
  await rows.first().waitFor({ timeout: 60_000 });
  assert(await rows.count() >= 1, "traffic rows");

  // Drop connection takes the reconnect path and comes back.
  await panel.locator("[data-toyart-net-drop]").click();
  await waitForConnection(page, "msgpack");

  await page.keyboard.press("Shift+F2");
  await panel.waitFor({ state: "hidden", timeout: 60_000 });
}
