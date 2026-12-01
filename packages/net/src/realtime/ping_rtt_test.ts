/** M10 contract §12.2: `Ping.rttMs` is the clock's RTT estimate rounded into 0..60000, 0 before a sample. */

import { assertEquals } from "@std/assert";
import { pingRttMs } from "./heartbeat.ts";

Deno.test("Ping.rttMs rounds the estimate and is 0 before the first sample", () => {
  assertEquals(pingRttMs(Number.NaN), 0);
  assertEquals(pingRttMs(42.6), 43);
  assertEquals(pingRttMs(-3), 0);
  assertEquals(pingRttMs(1e9), 60000);
});
