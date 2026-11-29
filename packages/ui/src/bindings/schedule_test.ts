/**
 * The read/write schedule (M05 contract §3.5, I3): inside a flush every read callback runs before
 * the first write callback (watchers included); a write queued by a read runs in the same flush;
 * callbacks queued during the write pass run in the next flush; each callback runs once.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createUiSchedule } from "./schedule.ts";
import { flushFrame, type UiFramePart } from "./flush.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";

const FRAME = { realDelta: 0, alpha: 1 };

Deno.test("reads run before writes: part reads, schedule reads, then part writes and schedule writes", () => {
  const schedule = createUiSchedule();
  const order: string[] = [];
  const part: UiFramePart = {
    evaluate: () => order.push("evaluate"),
    read: () => order.push("part read"),
    write: () => order.push("part write"),
  };
  schedule.write(() => order.push("write"));
  schedule.read(() => order.push("read"));
  flushFrame([part], schedule, FRAME);
  assertEquals(order, ["evaluate", "read", "part read", "part write", "write"]);
});

Deno.test("a write queued by a read runs in the same flush; one queued by a write runs in the next", () => {
  const schedule = createUiSchedule();
  const order: string[] = [];
  schedule.read(() => {
    order.push("measure");
    schedule.write(() => {
      order.push("apply");
      schedule.write(() => order.push("next frame"));
      schedule.read(() => order.push("next read"));
    });
  });
  flushFrame([], schedule, FRAME);
  assertEquals(order, ["measure", "apply"]);
  flushFrame([], schedule, FRAME);
  assertEquals(order, ["measure", "apply", "next read", "next frame"]);
  flushFrame([], schedule, FRAME);
  assertEquals(order.length, 4, "each callback runs once");
});

Deno.test("clear drops queued callbacks", () => {
  const schedule = createUiSchedule();
  let ran = 0;
  schedule.read(() => ran++);
  schedule.write(() => ran++);
  schedule.clear();
  flushFrame([], schedule, FRAME);
  assertEquals(ran, 0);
});

Deno.test("ui.schedule: every read of a flush runs before every watcher and write of it (I3)", () => {
  const { game, ui } = createTestUi();
  try {
    const order: string[] = [];
    const cell = ui.cell(0);
    ui.bind(() => cell.value).watch(() => {
      order.push("watcher");
      ui.schedule.read(() => order.push("read from watcher (next flush)"));
    });
    ui.schedule.read(() => order.push("read"));
    ui.schedule.write(() => order.push("write"));
    cell.set(1);
    uiRuntimeInternal(ui).flushFrame();
    assertEquals(order, ["read", "watcher", "write"]);
    uiRuntimeInternal(ui).flushFrame();
    assertEquals(order.at(-1), "read from watcher (next flush)");
  } finally {
    game.stop();
  }
});
