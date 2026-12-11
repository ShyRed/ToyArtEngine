/**
 * Input Recordings v2 with Local Players (M20 §7.3, §7.4): slot 0's recording carries one stream
 * per extra Player with its joinTick and leaveTick; replaying it joins each slot with `none` at its
 * joinTick, drives it from the stream, leaves at leaveTick, and reproduces every Tick view. Streams
 * that cannot replay fail with TAE3007.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type Vec2 } from "@toyart/core";
import type { InputRecording } from "../recording/input_recording.ts";
import { parseInputRecording } from "../recording/input_recording.ts";
import { createLocalPlayersHarness } from "../testing/local_players_harness.ts";
import { loadInputRecordingCode } from "../recording/recording_loader.ts";

// The recording code loads on demand (M22 §2.3); the input Plugin load awaits it in Games.
await loadInputRecordingCode();

type Harness = ReturnType<typeof createLocalPlayersHarness>;

/** Per Tick: slot 0 jump, slot 1 jump and move.x, slot 2 jump (null when not joined). */
function traceTicks(t: Harness, out: string[]): void {
  t.everyTick((world) => {
    const tick = world.resource("time").tick;
    const parts = [0, 1, 2].map((slot) => {
      const input = t.local.input(slot);
      if (input === null) return "-";
      return `${input.held("jump") ? "J" : "."}${(input.axis("move") as Vec2).x}`;
    });
    out.push(`${tick}:${parts.join(" ")}`);
  });
}

/** Records 30 Ticks: Player 2 joins at Tick 5, Player 3 joins at 10 and leaves at 20. */
function recordTwoExtraPlayers(): { recording: InputRecording; trace: string[] } {
  const t = createLocalPlayersHarness({ max: 3, joining: false });
  const trace: string[] = [];
  traceTicks(t, trace);
  t.input.startRecording({ note: "coop" });
  t.input.press("jump", { ticks: 3 });
  t.step(5);
  const p2 = t.local.join({ kind: "none" });
  p2.input.setAxis("move", { x: 1, y: 0 }, { ticks: 8 });
  t.step(5);
  const p3 = t.local.join({ kind: "none" });
  p3.input.press("jump", { ticks: 4 });
  t.step(10);
  t.local.leave(2);
  p2.input.press("jump", { ticks: 2 });
  t.step(10);
  t.everyTick(null);
  return { recording: t.input.stopRecording(), trace };
}

Deno.test("stopRecording returns one v2 document with a stream per extra Player", () => {
  const { recording } = recordTwoExtraPlayers();
  assertEquals(recording.version, 2);
  assertEquals(recording.ticks, 30);
  assertEquals(
    recording.localPlayers?.map((s) => [s.slot, s.joinTick, s.leaveTick]),
    [[1, 5, undefined], [2, 10, 20]],
  );
  // Stream entry Ticks count from the stream's joinTick.
  assertEquals(recording.localPlayers?.[0].axes.move?.[0], [0, 1, 0]);
  assertEquals(recording.localPlayers?.[1].actions.jump?.[0], [0, 3]);
  // The document is valid and survives JSON.
  assertEquals(parseInputRecording(JSON.parse(JSON.stringify(recording))), recording);
});

Deno.test("a recording with Local Player streams replays every Tick view the same", () => {
  const { recording, trace } = recordTwoExtraPlayers();
  const t = createLocalPlayersHarness({ max: 3, joining: false });
  const replayed: string[] = [];
  traceTicks(t, replayed);
  t.input.replay(parseInputRecording(JSON.parse(JSON.stringify(recording))));
  t.step(30);
  t.everyTick(null);
  assertEquals(trace.length, 30);
  assertEquals([trace[0], trace[5], trace[10], trace[20]], [
    "0:J0 - -",
    "5:.0 .1 -",
    "10:.0 .1 J0",
    "20:.0 J0 -",
  ]);
  assertEquals(replayed, trace);
  assertEquals(t.local.player(1)?.device, { kind: "none" });
  assertEquals(t.local.player(1)?.joinTick, 5);
  assertEquals(t.local.player(2), null);
  assertEquals(t.events.joined.read().map((e) => e.slot), [1, 2]);
  assertEquals(t.events.left.read(), [{ slot: 2 }]);
});

Deno.test("TAE3007: streams without a driver, a slot taken live, a slot above max", () => {
  const { recording } = recordTwoExtraPlayers();
  const code = (fn: () => unknown) => {
    const error = assertThrows(fn);
    return isToyArtError(error) ? error.code : String(error);
  };
  const off = createLocalPlayersHarness({ driver: false });
  assertEquals(code(() => off.input.replay(recording)), "TAE3007");
  assertEquals(off.input.replaying, false);
  const taken = createLocalPlayersHarness({ max: 3 });
  taken.local.join({ kind: "none" });
  assertEquals(code(() => taken.input.replay(recording)), "TAE3007");
  const small = createLocalPlayersHarness({ max: 2 });
  assertEquals(code(() => small.input.replay(recording)), "TAE3007");
  // A running replay reserves its slots: join() skips them.
  const reserved = createLocalPlayersHarness({ max: 4 });
  reserved.input.replay(recording);
  assertEquals(reserved.local.join({ kind: "none" }).slot, 3);
});

Deno.test("stopReplay stops the streams; the replayed Players stay joined", () => {
  const { recording } = recordTwoExtraPlayers();
  const t = createLocalPlayersHarness({ max: 3 });
  t.input.replay(recording);
  t.step(12);
  assertEquals(t.local.count, 3);
  t.input.stopReplay();
  assertEquals(t.local.input(1)?.replaying, false);
  t.step(20);
  assertEquals(t.local.count, 3);
});
