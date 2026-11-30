import { assertEquals, assertThrows } from "@std/assert";
import { createLinePrefixer, timeoutWithin } from "./smoke_output.ts";

Deno.test("createLinePrefixer prefixes complete lines across chunks", () => {
  const prefixer = createLinePrefixer("[game] ");
  assertEquals(prefixer.push("info: start"), "");
  assertEquals(
    prefixer.push("ed\r\nvite: ready\nhal"),
    "[game] info: started\n[game] vite: ready\n",
  );
  assertEquals(prefixer.push("f"), "");
  assertEquals(prefixer.flush(), "[game] half\n");
  assertEquals(prefixer.flush(), "");
});

Deno.test("timeoutWithin caps each wait at the time left before the deadline", () => {
  assertEquals(timeoutWithin(10_000, 1_000, 5_000), 5_000);
  assertEquals(timeoutWithin(10_000, 8_000, 5_000), 2_000);
  assertThrows(() => timeoutWithin(10_000, 10_000, 5_000), Error, "time budget");
});
