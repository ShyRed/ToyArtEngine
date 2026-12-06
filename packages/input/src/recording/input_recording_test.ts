import { assert, assertEquals, assertStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import {
  INPUT_RECORDING_FORMAT,
  type InputRecording,
  parseInputRecording,
} from "./input_recording.ts";

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

function validRecording(): InputRecording {
  return {
    format: INPUT_RECORDING_FORMAT,
    version: 2,
    tickRate: 60,
    ticks: 10,
    meta: { level: "course", seed: 7, perspective: "sideScroller", note: "test" },
    actions: { jump: [[0, 3], [1, 1], [2, 4]], dash: [[5, 6], [6, 1, 0.5]] },
    axes: { move: [[0, 1, 0], [9, 0, 0]], zoom: [[3, -1]] },
    devices: [[0, "keyboardMouse"], [4, "gamepad"]],
    expect: {
      entity: "player",
      position: [1, 2, 0],
      tolerance: 1e-4,
      stateHash: 123456,
      checkpoints: [{ tick: 5, position: [0.5, 1, 0] }],
    },
  };
}

Deno.test("parseInputRecording accepts a valid v2 recording and its JSON round trip", () => {
  const recording = validRecording();
  assertStrictEquals(parseInputRecording(recording), recording);
  const fromJson = parseInputRecording(JSON.parse(JSON.stringify(recording)));
  assertEquals(fromJson, recording);
  const minimal = { ...recording, meta: {}, actions: {}, axes: {}, devices: [] };
  delete (minimal as { expect?: unknown }).expect;
  assertEquals(parseInputRecording(minimal), minimal);
});

Deno.test("TAE3006: every problem of a malformed recording in one error", () => {
  const error = thrown(() =>
    parseInputRecording({
      format: "other",
      version: 3,
      tickRate: 0,
      ticks: 4,
      meta: { level: 3 },
      actions: { jump: [[1, 1], [1, 0], [2, 8], [3, 1, 2], [4, 0]] },
      axes: { move: [[0, 1, 0], [1, 1]], zoom: [[0, Number.NaN]] },
      devices: [[0, "mouse"], [0, "gamepad"]],
      expect: { entity: 1, position: [0, 0], tolerance: -1 },
    })
  );
  assertEquals(error.code, "TAE3006");
  assertEquals(error.problems.map((p) => p.path), [
    "format",
    "version",
    "tickRate",
    "meta.level",
    "actions.jump[1][0]",
    "actions.jump[2][1]",
    "actions.jump[3][2]",
    "actions.jump[4][0]",
    "axes.move[1]",
    "axes.zoom[0][1]",
    "devices[0][1]",
    "devices[1][0]",
    "expect.entity",
    "expect.position",
    "expect.tolerance",
  ]);
  assert(error.message.includes("parseInputRecording()"), error.message);
  assert(error.problems[10].message.includes('"touch"'), error.problems[10].message);
});

Deno.test("TAE3006: wrong top-level shapes", () => {
  assertEquals(thrown(() => parseInputRecording(null)).problems.map((p) => p.path), [""]);
  assertEquals(thrown(() => parseInputRecording([])).code, "TAE3006");
  const recording = validRecording();
  const shapes = thrown(() =>
    parseInputRecording({
      ...recording,
      ticks: -1,
      meta: undefined,
      actions: [],
      axes: { move: "x" },
      devices: {},
    })
  );
  assertEquals(shapes.problems.map((p) => p.path), [
    "ticks",
    "meta",
    "actions",
    "axes.move",
    "devices",
  ]);
});

Deno.test("TAE3006: entries with the wrong length or a Tick at or after ticks", () => {
  const recording = validRecording();
  const error = thrown(() =>
    parseInputRecording({
      ...recording,
      actions: { jump: [[0], [10, 1]] },
      axes: { move: [[0, 1, 2, 3]] },
      devices: [[12, "touch"], ["x", "touch"]],
    })
  );
  assertEquals(error.problems.map((p) => p.path), [
    "actions.jump[0]",
    "actions.jump[1][0]",
    "axes.move[0]",
    "devices[0][0]",
    "devices[1][0]",
  ]);
});
