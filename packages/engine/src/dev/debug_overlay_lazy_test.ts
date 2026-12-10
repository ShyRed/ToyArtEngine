/**
 * The debug overlay loads its rows the first time it shows (M24 §5, PERF-21): a hidden overlay
 * keeps an empty, hidden panel element; showing it loads `debug_overlay_panel.ts`, then writes the
 * rows; `update()` counts Ticks before the rows exist.
 */

import { assert, assertEquals } from "@std/assert";
import { FakeUiDocument, type FakeUiElement } from "../../../ui/src/testing/fake_dom.ts";
import { createDebugOverlay, type OverlaySource } from "./debug_overlay.ts";

/** A source with just enough for the rows (no physics, style, room or profiler). */
function fakeSource(time: { tick: number }): OverlaySource {
  return {
    world: { size: 3 },
    time: {
      get tick() {
        return time.tick;
      },
      droppedTicks: 0,
    },
    renderer: {
      backend: "webgl2",
      quality: "high",
      autoQuality: false,
      qualitySwitching: false,
      stats: {
        fps: 60,
        frameMs: 16.7,
        drawCalls: 5,
        triangles: 120,
        programs: 2,
        passes: { passes: {}, shadowMaps: [] },
      },
    },
  } as unknown as OverlaySource;
}

/** Waits until the dynamic import of the rows resolved (a few tasks). */
async function rowsLoaded(panel: FakeUiElement): Promise<void> {
  for (let i = 0; i < 100 && panel.querySelector("[data-toyart-overlay-fps]") === null; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

Deno.test("a hidden debug overlay has an empty hidden panel until it shows", async () => {
  const document = new FakeUiDocument();
  const time = { tick: 0 };
  const overlay = createDebugOverlay(
    document.body as unknown as HTMLElement,
    fakeSource(time),
    { visible: false, bindDebugKeys: false },
  );
  const panel = document.querySelectorAll("[data-toyart-debug-overlay]")[0];
  assert(panel !== null, "the panel element exists from the start");
  assertEquals((panel as unknown as { hidden: boolean }).hidden, true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(panel.querySelector("[data-toyart-overlay-fps]"), null, "no rows while hidden");

  time.tick = 4;
  overlay.update(); // counts Ticks without rows
  overlay.visible = true;
  await rowsLoaded(panel);
  assertEquals((panel as unknown as { hidden: boolean }).hidden, false);
  assertEquals(panel.querySelector("[data-toyart-overlay-fps]")!.textContent, "60");
  assertEquals(panel.querySelector("[data-toyart-overlay-ticks]")!.textContent, "4");

  overlay.visible = false;
  assertEquals((panel as unknown as { hidden: boolean }).hidden, true);
  overlay.dispose();
  assertEquals(document.querySelectorAll("[data-toyart-debug-overlay]")[0] ?? null, null);
});

Deno.test("an overlay disposed while its rows load writes nothing", async () => {
  const document = new FakeUiDocument();
  const overlay = createDebugOverlay(
    document.body as unknown as HTMLElement,
    fakeSource({ tick: 0 }),
    { visible: true, bindDebugKeys: false },
  );
  const panel = document.querySelectorAll("[data-toyart-debug-overlay]")[0];
  overlay.dispose();
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(panel.querySelector("[data-toyart-overlay-fps]"), null);
});
