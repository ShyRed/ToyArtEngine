import { assertEquals } from "@std/assert";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { NetStatsRecorder } from "./net_stats.ts";

Deno.test("bytes and messages are counted per type and direction over a 2 s window", () => {
  let now = 0;
  const stats = new NetStatsRecorder(() => now);
  stats.record("in", "Snapshot", 300);
  stats.record("in", "Snapshot", 100);
  stats.record("out", "OwnedUpdate", 50);
  assertEquals(stats.inBytesPerSecond, 200);
  assertEquals(stats.outBytesPerSecond, 25);
  assertEquals(stats.snapshotsPerSecond, 1);
  assertEquals(stats.byType(), [
    {
      type: "Snapshot",
      direction: "in",
      messagesPerSecond: 1,
      bytesPerSecond: 200,
      totalBytes: 400,
      lastBytes: 100,
    },
    {
      type: "OwnedUpdate",
      direction: "out",
      messagesPerSecond: 0.5,
      bytesPerSecond: 25,
      totalBytes: 50,
      lastBytes: 50,
    },
  ]);
  now = 2100; // the window moved past the samples; totals stay
  assertEquals(stats.inBytesPerSecond, 0);
  assertEquals(stats.snapshotsPerSecond, 0);
  assertEquals(stats.byType()[0].totalBytes, 400);
});

Deno.test("byType lists incoming types first, each direction by message id", () => {
  const stats = new NetStatsRecorder(() => 0);
  stats.record("out", "OwnedUpdate", 1);
  stats.record("in", "Snapshot", 1);
  stats.record("out", "Ping", 1);
  stats.record("in", "Pong", 1);
  assertEquals(stats.byType().map((entry) => `${entry.direction} ${entry.type}`), [
    "in Pong",
    "in Snapshot",
    "out Ping",
    "out OwnedUpdate",
  ]);
});

Deno.test("lossPercent covers the last 10 s and is 0 without simulated messages", () => {
  let now = 0;
  const stats = new NetStatsRecorder(() => now);
  assertEquals(stats.lossPercent, 0);
  stats.recordSimulated(true);
  stats.recordSimulated(false);
  stats.recordSimulated(false);
  stats.recordSimulated(false);
  assertEquals(stats.lossPercent, 25);
  now = 10_500;
  assertEquals(stats.lossPercent, 0);
});

Deno.test("the client counts its traffic in both directions with the encoded sizes", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  const outHello = realtime.stats.byType().find((e) => e.type === "Hello" && e.direction === "out");
  const helloFrame = rig.server.sockets[0].sent[0] as Uint8Array;
  assertEquals(outHello?.totalBytes, helloFrame.byteLength);
  const inWelcome = realtime.stats.byType().find((e) => e.type === "Welcome");
  assertEquals(inWelcome?.direction, "in");
  assertEquals((inWelcome?.totalBytes ?? 0) > 50, true);
  realtime.close();
});
