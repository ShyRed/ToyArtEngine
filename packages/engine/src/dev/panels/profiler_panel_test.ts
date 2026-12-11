/**
 * The profiler panel (M22 §12.2) on the fake document: it writes every row when it mounts, with
 * the M01 value selectors (`data-toyart-overlay-<key>`) and the panel marker; a refresh changes
 * only values that changed; Studio CSS classes and no inline style; the cleanup removes it and
 * stops its refreshes.
 */

import { assert, assertEquals } from "@std/assert";
import { FakeUiDocument, type FakeUiElement } from "../../../../ui/src/testing/fake_dom.ts";
import type { OverlaySource } from "../profiler_rows.ts";
import { type ProfilerFeed, renderProfilerPanel } from "./profiler_panel.ts";

/** A source with just enough for the rows (no physics, style, room or profiler). */
function fakeSource(stats: { fps: number }): OverlaySource {
  return {
    world: { size: 3 },
    time: { tick: 0, droppedTicks: 0 },
    renderer: {
      backend: "webgl2",
      quality: "high",
      autoQuality: false,
      qualitySwitching: false,
      stats: {
        get fps() {
          return stats.fps;
        },
        frameMs: 16.7,
        drawCalls: 5,
        triangles: 120,
        programs: 2,
        passes: { passes: {}, shadowMaps: [] },
      },
    },
    work: { list: () => [] },
  } as unknown as OverlaySource;
}

Deno.test("the profiler panel writes its rows on mount and changed values on refresh", () => {
  const document = new FakeUiDocument();
  const host = document.createElement("div");
  document.body.append(host);
  const stats = { fps: 60 };
  let refresh: () => void = () => {};
  let stopped = false;
  const feed: ProfilerFeed = {
    source: fakeSource(stats),
    ticksLastFrame: 2,
    onRefresh(listener) {
      refresh = listener;
      return () => void (stopped = true);
    },
  };
  const cleanup = renderProfilerPanel(host as unknown as HTMLElement, feed, (key) => `[${key}]`);
  const panel = host.querySelector('[data-toyart-dev-panel="profiler"]') as FakeUiElement;
  assert(panel !== null, "the panel marker");
  assertEquals(panel.getAttribute("aria-label"), "[engine.dev.profiler]");
  assertEquals(host.querySelector("[data-toyart-overlay-backend]")!.textContent, "WebGL2");
  assertEquals(host.querySelector("[data-toyart-overlay-fps]")!.textContent, "60");
  assertEquals(host.querySelector("[data-toyart-overlay-ticks]")!.textContent, "2");
  assertEquals(host.querySelector("[data-toyart-overlay-work]")!.textContent, "idle");
  assertEquals(host.querySelectorAll(".tae-row").length > 10, true, "Studio rows");
  assert(panel.querySelector("style") !== null, "the panels' CSS comes with the panel");
  assertEquals(host.querySelectorAll("[style]").length, 0, "no inline style");

  const backend = host.querySelector("[data-toyart-overlay-backend]") as FakeUiElement;
  const fps = host.querySelector("[data-toyart-overlay-fps]") as FakeUiElement;
  const backendWrites = backend.writes.text;
  stats.fps = 30;
  refresh();
  assertEquals(fps.textContent, "30");
  assertEquals(backend.writes.text, backendWrites, "an unchanged value is not written again");

  cleanup();
  assertEquals(stopped, true);
  assertEquals(host.querySelector('[data-toyart-dev-panel="profiler"]'), null);
});
