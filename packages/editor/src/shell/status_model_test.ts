/**
 * The status bar text (M22 §8.2) and tooltip text (§8.1): selection, snap, Quality and its
 * preview, fps over one second, connection with RTT, unsaved changes and the jobs summary.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { EditorStatusSource } from "../host.ts";
import { tooltipText } from "../ui/tooltip.tsx";
import { FPS_WINDOW_MS, FpsAverage, NO_STATUS, statusText } from "./status_model.ts";

const INPUT = {
  selected: 0,
  snap: false,
  snapScale: 1,
  qualityPreview: null,
  sinceSave: 0,
  fps: 59.6,
};

Deno.test("the status text of an idle, offline editor", () => {
  assertEquals(statusText(NO_STATUS, INPUT), {
    selection: "Nothing selected",
    snap: "Snap off",
    quality: "Quality unknown",
    fps: "60 fps",
    connection: "Offline",
    unsaved: "Saved",
    jobs: "No background jobs",
    jobsDetail: "",
  });
});

Deno.test("the status text of a busy, online editor with a Quality preview", () => {
  const source: EditorStatusSource = {
    fps: () => 30,
    quality: () => "high",
    connection: () => ({ state: "online", rttMs: 41.6 }),
    jobs: () => [
      { name: "generation", pending: 3 },
      { name: "assets", pending: 0 },
      { name: "bakes", pending: 1 },
    ],
  };
  const text = statusText(source, {
    ...INPUT,
    selected: 2,
    snap: true,
    snapScale: 2,
    qualityPreview: "low",
    sinceSave: 4,
  });
  assertEquals(text.selection, "2 Entities selected");
  assertEquals(text.snap, "Snap 2×");
  assertEquals(text.quality, "Quality low (preview)");
  assertEquals(text.connection, "Online · 42 ms");
  assertEquals(text.unsaved, "Unsaved changes (4)");
  assertEquals(text.jobs, "4 background jobs");
  assertEquals(text.jobsDetail, "generation: 3\nbakes: 1");
  const connecting = { ...source, connection: () => ({ state: "connecting" as const }) };
  assertEquals(statusText(connecting, INPUT).connection, "Connecting…");
});

Deno.test("fps is the mean over the last second", () => {
  const average = new FpsAverage();
  assertEquals(average.add(60, 0), 60);
  assertEquals(average.add(30, 500), 45);
  assertEquals(average.add(Number.NaN, 600), 45);
  assertEquals(average.add(20, FPS_WINDOW_MS + 501), 20);
});

Deno.test("a tooltip shows the binding after the label", () => {
  assertEquals(tooltipText("Undo Move Entity", "Ctrl+Z"), "Undo Move Entity (Ctrl+Z)");
  assertEquals(tooltipText("Play", undefined), "Play");
  assertEquals(tooltipText("Play", ""), "Play");
});
