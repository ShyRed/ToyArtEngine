import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import {
  LOSS_RETRANSMIT_MS,
  NetworkSimulator,
  type SimulatedDelay,
  SIMULATION_SEED,
} from "./network_simulation.ts";

/** The due times of `count` messages sent at the given times. */
function dues(simulator: NetworkSimulator, sendTimes: readonly number[]): SimulatedDelay[] {
  let previous = Number.NEGATIVE_INFINITY;
  return sendTimes.map((now) => {
    const delay = simulator.delay(now, previous, { due: 0, lost: false });
    previous = delay.due;
    return { ...delay };
  });
}

Deno.test("without settings nothing is delayed and the simulator is disabled", () => {
  const simulator = new NetworkSimulator();
  assertEquals(simulator.enabled, false);
  assertEquals(dues(simulator, [0, 5, 10]).map((d) => d.due), [0, 5, 10]);
});

Deno.test("latency delays every message one way", () => {
  const simulator = new NetworkSimulator({ latencyMs: 75 });
  assertEquals(simulator.enabled, true);
  assertEquals(dues(simulator, [0, 10]).map((d) => d.due), [75, 85]);
});

Deno.test("jitter never reorders messages", () => {
  const simulator = new NetworkSimulator({ latencyMs: 20, jitterMs: 200 });
  const result = dues(simulator, Array.from({ length: 200 }, (_, i) => i)).map((d) => d.due);
  for (let i = 1; i < result.length; i++) assert(result[i] >= result[i - 1]);
  assert(result.some((due, i) => due > i + 20), "some jitter was added");
});

Deno.test("a lost message arrives LOSS_RETRANSMIT_MS late and holds back the next ones", () => {
  const simulator = new NetworkSimulator({ lossPercent: 50 });
  const result = dues(simulator, Array.from({ length: 100 }, (_, i) => i * 10));
  const lost = result.findIndex((d) => d.lost);
  assert(lost >= 0);
  assertEquals(result[lost].due, lost * 10 + LOSS_RETRANSMIT_MS);
  assert(result[lost + 1].due >= result[lost].due, "order kept");
  const lostCount = result.filter((d) => d.lost).length;
  assert(lostCount > 30 && lostCount < 70, `${lostCount} of 100 lost`);
});

Deno.test("the random sequence is seeded: two simulators and reset() repeat it", () => {
  const settings = { latencyMs: 10, jitterMs: 30, lossPercent: 20 };
  const times = Array.from({ length: 50 }, (_, i) => i * 7);
  const a = new NetworkSimulator(settings);
  const first = dues(a, times);
  assertEquals(dues(new NetworkSimulator(settings), times), first);
  a.reset();
  assertEquals(a.enabled, false);
  a.set(settings);
  assertEquals(dues(a, times), first);
});

Deno.test("M24 §6.1: the seed is SIMULATION_SEED by default and another seed draws otherwise", () => {
  const settings = { latencyMs: 10, jitterMs: 30, lossPercent: 20 };
  const times = Array.from({ length: 50 }, (_, i) => i * 7);
  assertEquals(new NetworkSimulator().seed, SIMULATION_SEED);
  const fixed = dues(new NetworkSimulator(settings), times);
  assertEquals(dues(new NetworkSimulator(settings, SIMULATION_SEED), times), fixed);
  const seeded = new NetworkSimulator(settings, 42);
  assertEquals(seeded.seed, 42);
  const other = dues(seeded, times);
  assertNotEquals(other, fixed);
  assertEquals(dues(new NetworkSimulator(settings, 42), times), other, "one seed repeats");
  seeded.reset();
  seeded.set(settings);
  assertEquals(dues(seeded, times), other, "reset() restarts the same seed");
});

Deno.test("M24 §6.1: a realtime client's simulationSeed seeds its simulator", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = rig.client({ simulationSeed: 99 });
  assertEquals((realtime.simulation as NetworkSimulator).seed, 99);
  assertEquals((rig.client().simulation as NetworkSimulator).seed, SIMULATION_SEED);
  await rig.clock.advance(0);
});

Deno.test("settings are clamped; non-finite values count as 0", () => {
  const simulator = new NetworkSimulator();
  simulator.set({ latencyMs: -5, jitterMs: Number.NaN, lossPercent: 250 });
  assertEquals(simulator.settings, { latencyMs: 0, jitterMs: 0, lossPercent: 100 });
  simulator.set({ lossPercent: 2 });
  assertEquals(simulator.settings.lossPercent, 2);
});

Deno.test("the client delays outgoing and incoming messages by the latency", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected({ simulation: {} });
  await rig.clock.advance(1000); // startup Pings done
  realtime.simulation.set({ latencyMs: 75 });
  const pings = rig.server.receivedOf("Ping").length;
  const samples = realtime.clock.samples;
  await rig.clock.advance(4800); // the next heartbeat Ping (800 + 5000 ms) leaves now…
  assertEquals(rig.server.receivedOf("Ping").length, pings);
  await rig.clock.advance(75); // …and arrives 75 ms later
  assertEquals(rig.server.receivedOf("Ping").length, pings + 1);
  await rig.clock.advance(74);
  assertEquals(realtime.clock.samples, samples);
  await rig.clock.advance(1);
  assertEquals(realtime.clock.samples, samples + 1);
  assertEquals(realtime.clock.rttMs > 0, true);
  realtime.close();
});

Deno.test("simulated loss shows in stats.lossPercent", async () => {
  const rig = createFakeRealtimeRig();
  const realtime = await rig.connected();
  realtime.simulation.set({ lossPercent: 100 });
  await rig.clock.advance(1000); // startup Pings and their Pongs
  assertEquals(realtime.stats.lossPercent, 100);
  realtime.simulation.reset();
  assertEquals(realtime.simulation.enabled, false);
  realtime.close();
});
