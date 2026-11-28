import { assertEquals } from "@std/assert";
import { FRAME_TIMES_CAPACITY, FrameTimes } from "./frame_times.ts";

Deno.test("FrameTimes: oldest first, a copy each call", () => {
  const times = new FrameTimes();
  assertEquals(times.toArray(), []);
  assertEquals(times.last, 0);
  times.record(16);
  times.record(17);
  times.record(Number.NaN);
  times.record(-1);
  const copy = times.toArray();
  assertEquals(copy, [16, 17]);
  copy[0] = 99;
  assertEquals(times.toArray(), [16, 17]);
  assertEquals(times.last, 17);
});

Deno.test("FrameTimes: keeps the last 600 Frames", () => {
  const times = new FrameTimes();
  for (let index = 0; index < FRAME_TIMES_CAPACITY + 25; index++) times.record(index);
  const all = times.toArray();
  assertEquals(all.length, FRAME_TIMES_CAPACITY);
  assertEquals(all[0], 25);
  assertEquals(all[FRAME_TIMES_CAPACITY - 1], FRAME_TIMES_CAPACITY + 24);
});
