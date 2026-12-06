/**
 * Input Recording v2 (M20 §7.1, §7.2): version 1 migrates to version 2 without changes (fixture
 * `fixtures/recording_v1.input.json`), Local Player streams round-trip, and malformed streams fail
 * with TAE3006.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import {
  INPUT_RECORDING_FORMAT,
  type InputRecording,
  type InputRecordingStream,
  parseInputRecording,
} from "./input_recording.ts";

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

async function fixtureV1(): Promise<Record<string, unknown>> {
  const url = new URL("./fixtures/recording_v1.input.json", import.meta.url);
  return JSON.parse(await Deno.readTextFile(url));
}

function stream(overrides: Partial<InputRecordingStream> = {}): InputRecordingStream {
  return {
    slot: 1,
    joinTick: 4,
    actions: { jump: [[0, 3], [1, 1], [2, 4]] },
    axes: { move: [[0, 0, 1], [5, 0, 0]] },
    devices: [],
    ...overrides,
  };
}

function withStreams(streams: unknown): Record<string, unknown> {
  return {
    format: INPUT_RECORDING_FORMAT,
    version: 2,
    tickRate: 60,
    ticks: 10,
    meta: {},
    actions: {},
    axes: {},
    devices: [],
    localPlayers: streams,
  };
}

Deno.test("a v1 recording parses as v2 with every field unchanged and no localPlayers", async () => {
  const v1 = await fixtureV1();
  const v2 = parseInputRecording(v1);
  assertEquals(v2.version, 2);
  assertEquals(v2.localPlayers, undefined);
  assertEquals({ ...v2, version: 1 }, v1);
  // The fixture's v2 result is a valid v2 document itself (and parses to itself).
  assertEquals(parseInputRecording(JSON.parse(JSON.stringify(v2))), v2);
});

Deno.test("a v2 recording with Local Player streams round-trips through JSON", () => {
  const recording = withStreams([
    stream(),
    stream({ slot: 3, joinTick: 6, leaveTick: 9, actions: {}, axes: { move: [[2, 1, 0]] } }),
  ]) as unknown as InputRecording;
  const parsed = parseInputRecording(JSON.parse(JSON.stringify(recording)));
  assertEquals(parsed, recording);
  assertEquals(parsed.localPlayers?.map((s) => s.slot), [1, 3]);
});

Deno.test("expect.entities lists extra Player Characters by slot:<n>", () => {
  const recording = {
    ...withStreams([stream()]),
    expect: {
      entity: "player",
      position: [0, 0, 0],
      tolerance: 1e-4,
      entities: [{ entity: "slot:1", position: [1, 0, 2] }],
    },
  };
  assertEquals(parseInputRecording(recording).expect?.entities?.[0].entity, "slot:1");
  const bad = thrown(() =>
    parseInputRecording({
      ...recording,
      expect: { ...recording.expect, entities: [{ entity: 1, position: [0] }] },
    })
  );
  assertEquals(bad.problems.map((p) => p.path), [
    "expect.entities[0].entity",
    "expect.entities[0].position",
  ]);
});

Deno.test("TAE3006: version 3, localPlayers in v1, duplicate slots and bad Tick bounds", () => {
  assertEquals(
    thrown(() => parseInputRecording({ ...withStreams(undefined), version: 3 })).problems
      .map((p) => p.path),
    ["version"],
  );
  assertEquals(
    thrown(() => parseInputRecording({ ...withStreams([stream()]), version: 1 })).problems
      .map((p) => p.path),
    ["localPlayers"],
  );
  const error = thrown(() =>
    parseInputRecording(withStreams([
      stream(),
      stream({ joinTick: 1 }),
      stream({ slot: 0 as 1, joinTick: 10 }),
      stream({ slot: 2, joinTick: 5, leaveTick: 5 }),
      stream({ slot: 3, joinTick: 2, leaveTick: 11 }),
    ]))
  );
  assertEquals(error.code, "TAE3006");
  assertEquals(error.problems.map((p) => p.path), [
    "localPlayers[1].slot",
    "localPlayers[2].slot",
    "localPlayers[2].joinTick",
    "localPlayers[3].leaveTick",
    "localPlayers[4].leaveTick",
  ]);
});

Deno.test("TAE3006: stream entry Ticks count from joinTick and stay below the stream's length", () => {
  const error = thrown(() =>
    parseInputRecording(withStreams([
      stream({
        joinTick: 6,
        actions: { jump: [[3, 1], [4, 0]] },
        axes: {},
        devices: [[5, "x" as "none"]],
      }),
      stream({ slot: 2, joinTick: 0, leaveTick: 3, axes: { move: [[3, 0, 0]] } }),
      "nope",
    ]))
  );
  assertEquals(error.problems.map((p) => p.path), [
    "localPlayers[0].actions.jump[1][0]",
    "localPlayers[0].devices[0][0]",
    "localPlayers[0].devices[0][1]",
    "localPlayers[1].axes.move[0][0]",
    "localPlayers[2]",
  ]);
  assertEquals(
    thrown(() => parseInputRecording(withStreams({}))).problems.map((p) => p.path),
    ["localPlayers"],
  );
});
