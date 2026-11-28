import { assertEquals } from "@std/assert";
import { AUTO_QUALITY_WARMUP_FRAMES, AutoQualityMonitor } from "./auto_quality.ts";

/** Feeds `count` Frames of `ms`; returns the first step requested (or null). */
function feed(monitor: AutoQualityMonitor, count: number, ms: number, active = true) {
  for (let index = 0; index < count; index++) {
    const step = monitor.frame(ms, active);
    if (step !== null) return step;
  }
  return null;
}

Deno.test("auto quality: the warm-up Frames are ignored", () => {
  const monitor = new AutoQualityMonitor("high");
  // 120 slow Frames (3 s worth would need 120 × 25 ms = 3 s) only warm up.
  assertEquals(feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 25), null);
});

Deno.test("auto quality: a mean above 20 ms over 3 s steps down one level", () => {
  const monitor = new AutoQualityMonitor("high");
  feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 16);
  // 2.9 s of 25 ms Frames: not yet a full window.
  assertEquals(feed(monitor, 116, 25), null);
  assertEquals(feed(monitor, 10, 25), "medium");
  assertEquals(monitor.lastMeanMs > 20, true);
});

Deno.test("auto quality: a mean at or below 20 ms never steps", () => {
  const monitor = new AutoQualityMonitor("high");
  feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 16);
  assertEquals(feed(monitor, 2000, 19.9), null);
  // Short spikes inside a fast window do not trigger.
  for (let index = 0; index < 50; index++) {
    assertEquals(feed(monitor, 9, 10), null);
    assertEquals(feed(monitor, 1, 60), null);
  }
});

Deno.test("auto quality: never steps up and at most once per level", () => {
  const monitor = new AutoQualityMonitor("high");
  feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 16);
  assertEquals(feed(monitor, 200, 30), "medium");
  monitor.restart("medium");
  feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 30);
  assertEquals(feed(monitor, 200, 30), "low");
  monitor.restart("low");
  feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 30);
  assertEquals(feed(monitor, 2000, 30), null); // nothing below low
  // A manual switch back to high: high was already stepped from once in this Game.
  monitor.restart("high");
  feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 30);
  assertEquals(feed(monitor, 2000, 30), null);
  // Fast Frames never step up.
  assertEquals(feed(monitor, 2000, 2), null);
});

Deno.test("auto quality: inactive Frames (autoQuality off, page hidden) are ignored", () => {
  const monitor = new AutoQualityMonitor("high");
  assertEquals(feed(monitor, 5000, 50, false), null);
  // The warm-up still has to pass once it becomes active.
  assertEquals(feed(monitor, AUTO_QUALITY_WARMUP_FRAMES, 50), null);
  assertEquals(feed(monitor, 100, 50), "medium");
});
