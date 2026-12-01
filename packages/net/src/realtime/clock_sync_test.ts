import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { ClockEstimator } from "./clock_sync.ts";

/** An estimator over hand-moved clocks. */
function estimator() {
  const time = { now: 0, wall: 1_000_000 };
  const clock = new ClockEstimator({ now: () => time.now, wallClock: () => time.wall });
  return { clock, time };
}

Deno.test("before the first Pong the RTT is NaN and the offset 0", () => {
  const { clock, time } = estimator();
  assert(Number.isNaN(clock.rttMs));
  assertEquals(clock.samples, 0);
  assertEquals(clock.serverNow(), time.wall);
});

Deno.test("RTT and jitter are EWMAs (1/8 and 1/4)", () => {
  const { clock } = estimator();
  clock.addSample(100, 0, 0);
  assertEquals(clock.rttMs, 100);
  assertEquals(clock.jitterMs, 0);
  clock.addSample(180, 0, 0);
  assertEquals(clock.jitterMs, 80 / 4);
  assertEquals(clock.rttMs, 100 + 80 / 8);
  assertEquals(clock.samples, 2);
});

Deno.test("the offset is the median of the three lowest-RTT of the last eight samples", () => {
  const { clock } = estimator();
  // offset = serverTimeMs − (wallAtSend + rtt / 2)
  clock.addSample(400, 10_000 + 200 + 900, 10_000); // slow sample, offset 900
  clock.addSample(20, 10_000 + 10 + 50, 10_000); // offset 50
  clock.addSample(30, 10_000 + 15 + 70, 10_000); // offset 70
  clock.addSample(10, 10_000 + 5 + 60, 10_000); // offset 60
  assertEquals(clock.offsetMs, 60);
  // Eight more slow samples push the fast ones out of the window.
  for (let i = 0; i < 8; i++) clock.addSample(500, 10_000 + 250 + 300, 10_000);
  assertEquals(clock.offsetMs, 300);
});

Deno.test("a client ahead of the server takes the seeded offset at the first serverNow", () => {
  const { clock, time } = estimator();
  clock.seed(time.wall - 5000, time.wall, 0);
  assertEquals(clock.serverNow(), time.wall - 5000);
  time.now += 10;
  time.wall += 10;
  assertEquals(clock.serverNow(), time.wall - 5000);
});

Deno.test("a negative first sample offset applies at once without a seed", () => {
  const { clock, time } = estimator();
  clock.addSample(0, time.wall - 750, time.wall); // offset -750
  assertEquals(clock.serverNow(), time.wall - 750);
});

Deno.test("serverNow never decreases: a lower offset is slewed at 10 % of elapsed time", () => {
  const { clock, time } = estimator();
  clock.addSample(0, time.wall + 1000, time.wall); // offset +1000
  assertEquals(clock.serverNow(), time.wall + 1000);
  for (let i = 0; i < 8; i++) clock.addSample(0, time.wall, time.wall); // offset drops to 0
  assertEquals(clock.offsetMs, 0);
  const before = clock.serverNow();
  assertEquals(before, time.wall + 1000, "no jump back");
  time.now += 100;
  time.wall += 100;
  assertEquals(clock.serverNow(), before + 100 - 10, "slews 10 ms in 100 ms");
  time.now += 100_000;
  time.wall += 100_000;
  assertEquals(clock.serverNow(), time.wall, "reaches the new offset");
  time.wall -= 5000; // the wall clock steps back
  const held = clock.serverNow();
  assertEquals(held, time.wall + 5000);
});

Deno.test("five Pings 200 ms apart at connect, then one per heartbeat; Pongs feed the clock", async () => {
  const rig = createFakeRealtimeRig({ heartbeatMs: 5000 });
  const realtime = await rig.connected();
  await rig.clock.advance(800);
  assertEquals(rig.server.receivedOf("Ping").length, 5);
  await rig.clock.advance(4999);
  assertEquals(rig.server.receivedOf("Ping").length, 5);
  await rig.clock.advance(1);
  assertEquals(rig.server.receivedOf("Ping").length, 6);
  assertEquals(realtime.clock.samples, 6);
  assertEquals(realtime.clock.rttMs, 0, "fake sockets have no delay");
  realtime.close();
});

Deno.test("the offset estimate follows a skewed client wall clock", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected({ wallClock: () => rig.clock.wallClock() - 3000 });
  await rig.clock.advance(1000);
  assertAlmostEquals(realtime.clock.offsetMs, 3000, 1);
  assertAlmostEquals(realtime.clock.serverNow(), rig.clock.wallClock(), 1);
  realtime.close();
});

Deno.test("the Welcome seeds the offset before the first Pong", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.intercept = (_connection, message) => message.type === "Ping";
  const realtime = await rig.connected({ wallClock: () => rig.clock.wallClock() + 500 });
  assertEquals(realtime.clock.samples, 0);
  assertEquals(realtime.clock.offsetMs, -500);
  realtime.close();
});

Deno.test("no message for timeoutMs closes with 4001 and reconnects", async () => {
  const rig = createFakeRealtimeRig({ timeoutMs: 15_000 });
  const realtime = await rig.connected();
  rig.server.intercept = (_connection, message) => message.type === "Ping"; // silent server
  const logs = captureLogs();
  await rig.clock.advance(14_999);
  assertEquals(realtime.status, "connected");
  await rig.clock.advance(1);
  logs.dispose();
  assertEquals(realtime.status, "reconnecting");
  assertEquals(rig.server.sockets[0].closeEvent?.code, 4001);
  realtime.close();
});

Deno.test("Snapshots keep the connection alive without Pongs", async () => {
  const rig = createFakeRealtimeRig({ timeoutMs: 15_000 });
  const realtime = await rig.connected();
  const joining = realtime.quickJoin("level.tabletop");
  await rig.clock.advance(0);
  await joining;
  rig.server.intercept = (_connection, message) => message.type === "Ping";
  for (let i = 0; i < 20; i++) {
    rig.server.tick();
    await rig.clock.advance(1000);
  }
  assertEquals(realtime.status, "connected");
  realtime.close();
});
