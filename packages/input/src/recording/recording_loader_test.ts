import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createInputPlugin } from "../input_plugin.ts";
import { getGameInput } from "../input_state.ts";
import { loadedInputRecordingCode, loadInputRecordingCode } from "./recording_loader.ts";
import { parseInputRecording } from "./input_recording.ts";

Deno.test("M22 §2.3: after the input Plugin load, recording and replay run synchronously as before", async () => {
  const simulation = createSimulation({ plugins: [createInputPlugin({ devices: "none" })] });
  await simulation.load();
  assert(loadedInputRecordingCode() !== null, "the Plugin load awaits the recording code");
  const input = getGameInput(simulation.world);
  input.startRecording({ note: "seam" });
  input.press("jump", { ticks: 2 });
  input.setAxis("move", { x: 1, y: 0 }, { ticks: 3 });
  simulation.step(4);
  const recording = parseInputRecording(input.stopRecording());
  assertEquals(recording.ticks, 4);
  assertEquals(recording.meta.note, "seam");
  assertEquals(recording.actions.jump, [[0, 3], [2, 4]]);
  assertEquals(recording.axes.move, [[0, 1, 0], [3, 0, 0]]);

  input.replay(recording);
  assert(input.replaying);
  simulation.step(4);
  assertEquals(input.replaying, false);
  simulation.dispose();
});

Deno.test("M22 §2.3: the Input Recording code loads once; every caller shares the module", async () => {
  const first = await loadInputRecordingCode();
  const second = await loadInputRecordingCode();
  assertStrictEquals(first, second);
  assertStrictEquals(loadedInputRecordingCode(), first);
  assertEquals(typeof first.InputRecorder, "function");
  assertEquals(typeof first.createReplayer, "function");
  assertEquals(typeof first.findMetaProblems, "function");
});
