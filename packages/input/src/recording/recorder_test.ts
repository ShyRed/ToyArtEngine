import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { createTestInput } from "../testing/fakes.ts";
import { INPUT_RECORDING_FORMAT, parseInputRecording } from "./input_recording.ts";
import { loadInputRecordingCode } from "./recording_loader.ts";

// The recording code loads on demand (M22 §2.3); the input Plugin load awaits it in Games.
await loadInputRecordingCode();

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

Deno.test("recording starts at the next latch and stores only changes (sparse)", () => {
  const t = createTestInput();
  t.frame(3); // before the recording
  t.input.startRecording({ level: "course", seed: 3 });
  t.frame(2); // recording Ticks 0, 1: nothing happens
  t.input.setButton("Space", true);
  t.frame(3); // Tick 2 pressed, 3..4 held
  t.input.setButton("Space", false);
  t.frame(2); // Tick 5 released, 6 idle
  const recording = t.input.stopRecording();
  assertEquals(recording.format, INPUT_RECORDING_FORMAT);
  assertEquals(recording.version, 2);
  assertEquals(recording.tickRate, 60);
  assertEquals(recording.ticks, 7);
  assertEquals(recording.meta, { level: "course", seed: 3, startTick: 3 }, "started after 3 Ticks");
  assertEquals(recording.actions.jump, [[2, 3], [5, 4]]);
  assertEquals(recording.actions.interact, []);
  assertEquals(recording.actions.dash, []);
  assertEquals(recording.axes.move, []);
  assertEquals(recording.devices, []);
  assertEquals(parseInputRecording(JSON.parse(JSON.stringify(recording))), recording);
});

Deno.test("a one-Tick tap is recorded exactly as flags 6", () => {
  const t = createTestInput();
  t.input.startRecording();
  t.input.setButton("KeyE", true);
  t.input.setButton("KeyE", false);
  t.frame(2);
  assertEquals(t.input.stopRecording().actions.interact, [[0, 6]]);
});

Deno.test("analog values are stored when they differ from the default for the held bit", () => {
  const t = createTestInput({ actions: { jump: ["Gamepad.R2"] } });
  t.input.startRecording();
  t.input.setButton("Gamepad.R2", true, 0.7);
  t.frame(2);
  t.input.setButton("Gamepad.R2", true, 0.9);
  t.frame(1);
  t.input.setButton("Gamepad.R2", true, 1);
  t.frame(1);
  t.input.setButton("Gamepad.R2", false, 0.2);
  t.frame(1);
  assertEquals(t.input.stopRecording().actions.jump, [
    [0, 3, 0.7],
    [2, 1, 0.9],
    [3, 1],
    [4, 4, 0.2],
  ]);
});

Deno.test("Axes: [tick, x, y] for 2D and [tick, v] for 1D, on change only", () => {
  const t = createTestInput();
  t.input.startRecording();
  t.input.setAxis("move", { x: 1, y: 0 }, { ticks: 3 });
  t.input.setAxis("zoom", -2, { ticks: 1 });
  t.frame(5);
  t.input.addDelta2d("Mouse.Delta", 4, -3);
  t.frame(2);
  const recording = t.input.stopRecording();
  assertEquals(recording.axes.move, [[0, 1, 0], [3, 0, 0]]);
  assertEquals(recording.axes.zoom, [[0, -2], [1, 0]]);
  assertEquals(recording.axes.look, [[5, 4, -3], [6, 0, 0]]);
});

Deno.test("tickDevice changes are recorded as sparse devices entries", () => {
  const t = createTestInput();
  t.input.startRecording();
  t.frame(1);
  t.input.noteDevice("keyboardMouse");
  t.frame(2);
  t.input.noteDevice("gamepad");
  t.frame(1);
  t.input.noteDevice("gamepad");
  t.frame(1);
  assertEquals(t.input.stopRecording().devices, [[1, "keyboardMouse"], [3, "gamepad"]]);
});

Deno.test("the returned recording is a snapshot: later input does not change it", () => {
  const t = createTestInput();
  t.input.startRecording();
  t.input.press("jump", { ticks: 1 });
  t.frame(2);
  const recording = t.input.stopRecording();
  const json = JSON.stringify(recording);
  t.input.press("jump");
  t.frame(3);
  assertEquals(JSON.stringify(recording), json);
});

Deno.test("TAE3007: start while recording, stop while not recording, replay while recording", () => {
  const t = createTestInput();
  const stop = thrown(() => t.input.stopRecording());
  assertEquals(stop.code, "TAE3007");
  t.input.startRecording();
  assertEquals(thrown(() => t.input.startRecording()).code, "TAE3007");
  const empty = { ...t.input.stopRecording() };
  t.input.startRecording();
  const replay = thrown(() => t.input.replay(empty));
  assertEquals(replay.code, "TAE3007");
  assert(replay.message.includes("recording"), replay.message);
  t.input.stopRecording();
});

Deno.test("TAE3006: startRecording with malformed meta", () => {
  const t = createTestInput();
  const error = thrown(() => t.input.startRecording({ level: 4 } as never));
  assertEquals(error.code, "TAE3006");
  assertEquals(error.problems.map((p) => p.path), ["meta.level"]);
  // Nothing was started.
  assertEquals(thrown(() => t.input.stopRecording()).code, "TAE3007");
});
