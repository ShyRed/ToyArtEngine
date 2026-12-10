import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  createSimulation,
  definePlugin,
  defineSystem,
  isToyArtError,
  type ToyArtError,
} from "@toyart/core";
import { createInputPlugin } from "../input_plugin.ts";
import { getGameInput, type InputRuntime } from "../input_state.ts";
import { createTestInput } from "../testing/fakes.ts";
import { INPUT_RECORDING_FORMAT, type InputRecording } from "./input_recording.ts";
import { loadInputRecordingCode } from "./recording_loader.ts";

// The recording code loads on demand (M22 §2.3); the input Plugin load awaits it in Games.
await loadInputRecordingCode();

type TestInput = ReturnType<typeof createTestInput>;

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

/** Everything a Tick System can read, as one comparable value. */
function snapshot(input: InputRuntime) {
  const action = (name: "jump" | "interact" | "dash") => [
    input.pressed(name),
    input.released(name),
    input.held(name),
    input.value(name),
    input.pressedWithin(name, 0.12),
    input.heldFor(name),
    input.tapped(name),
    input.doubleTapped(name),
  ];
  const move = input.axis("move");
  const look = input.axis("look");
  return {
    jump: action("jump"),
    interact: action("interact"),
    dash: action("dash"),
    chord: input.chordPressed("jump", "dash"),
    move: [move.x, move.y],
    look: [look.x, look.y],
    zoom: input.axis("zoom"),
    device: input.tickDevice,
  };
}

/** A scripted session of device input: taps, holds, a chord, analog values, sticks, deltas, devices. */
function playScript(t: TestInput, log: unknown[]): void {
  const tick = (n: number) => t.frame(n, () => log.push(snapshot(t.input)));
  t.input.noteDevice("keyboardMouse");
  t.input.setButton("Space", true);
  t.input.setButton("Space", false);
  tick(3);
  t.input.setButton("Space", true);
  t.input.setButton("KeyW", true);
  tick(4);
  t.input.setButton("ShiftLeft", true);
  t.input.addDelta2d("Mouse.Delta", 12, -5);
  t.input.addDelta1d("Mouse.Wheel", 1);
  tick(2);
  t.input.setButton("Space", false);
  t.input.setButton("ShiftLeft", false);
  t.input.setButton("KeyW", false);
  t.input.noteDevice("gamepad");
  t.input.setButton("Gamepad.R1", true, 1);
  t.input.setVector("Gamepad.LeftStick", 0.25, -0.75);
  tick(1);
  t.input.setButton("Gamepad.R1", false);
  tick(1);
  t.input.setButton("Gamepad.R1", true);
  t.input.setButton("Gamepad.R1", false);
  tick(2);
  t.input.setVector("Gamepad.LeftStick", 0, 0);
  t.input.press("interact", { ticks: 2 });
  tick(4);
}

function recordScript(): { recording: InputRecording; log: unknown[] } {
  const t = createTestInput();
  const log: unknown[] = [];
  t.input.startRecording({ note: "script" });
  playScript(t, log);
  return { recording: t.input.stopRecording(), log };
}

Deno.test("round trip: a replay reproduces every latched value, modifier and tickDevice of the recorded Ticks", () => {
  const { recording, log } = recordScript();
  const replayed = createTestInput();
  const seen: unknown[] = [];
  replayed.input.replay(JSON.parse(JSON.stringify(recording)));
  assert(replayed.input.replaying);
  replayed.frame(recording.ticks, () => seen.push(snapshot(replayed.input)));
  assertEquals(seen, log);
  assert(!replayed.input.replaying, "the replay ends after recording.ticks Ticks");
});

Deno.test("a replay overrides devices and injections; afterwards input reverts to devices", () => {
  const recording: InputRecording = {
    format: INPUT_RECORDING_FORMAT,
    version: 2,
    tickRate: 60,
    ticks: 3,
    meta: {},
    actions: { jump: [[0, 3]] },
    axes: { move: [[1, 0, 1]] },
    devices: [[0, "gamepad"]],
  };
  const t = createTestInput();
  t.input.noteDevice("touch");
  t.input.setButton("KeyE", true); // interact is not in the recording: it stays live
  t.input.setAxis("move", { x: 1, y: 0 });
  t.input.setButton("KeyD", true);
  t.input.replay(recording);
  const seen: unknown[] = [];
  t.frame(4, () =>
    seen.push([
      t.input.held("jump"),
      t.input.pressed("jump"),
      t.input.released("jump"),
      t.input.held("interact"),
      t.input.axis("move").x,
      t.input.axis("move").y,
      t.input.tickDevice,
    ]));
  assertEquals(seen, [
    [true, true, false, true, 0, 0, "gamepad"],
    [true, false, false, true, 0, 1, "gamepad"],
    [true, false, false, true, 0, 1, "gamepad"],
    // Replay over: the injection and devices count again; the replayed hold is released.
    [false, false, true, true, 1, 0, "touch"],
  ]);
});

Deno.test("after a replay, a device that still holds the Action keeps it held without a new press", () => {
  const recording: InputRecording = {
    format: INPUT_RECORDING_FORMAT,
    version: 2,
    tickRate: 60,
    ticks: 1,
    meta: {},
    actions: { jump: [[0, 3]] },
    axes: {},
    devices: [],
  };
  const t = createTestInput();
  t.input.replay(recording);
  t.frame(1);
  t.input.setButton("Space", true);
  t.frame(1, () => {
    assertEquals([t.input.held("jump"), t.input.pressed("jump")], [true, false]);
  });
});

Deno.test("frame-phase reads during a replay see the replayed Tick values", () => {
  const recording: InputRecording = {
    format: INPUT_RECORDING_FORMAT,
    version: 2,
    tickRate: 60,
    ticks: 5,
    meta: {},
    actions: { jump: [[0, 3]] },
    axes: { look: [[0, 3, 4]] },
    devices: [],
  };
  const t = createTestInput();
  t.input.replay(recording);
  t.frame(1);
  t.world.phase = "render";
  assertEquals([t.input.held("jump"), t.input.axis("look").x], [true, 3]);
  t.world.phase = null;
  t.input.stopReplay();
  assert(!t.input.replaying);
  t.world.phase = "render";
  assertEquals(t.input.held("jump"), false, "Frame view again after stopReplay()");
  t.world.phase = null;
});

Deno.test("during a replay a Frame-phase read sees a press in one Frame only, even without a Tick in the next", () => {
  const recording: InputRecording = {
    format: INPUT_RECORDING_FORMAT,
    version: 2,
    tickRate: 60,
    ticks: 10,
    meta: {},
    actions: { jump: [[1, 3], [2, 1]] },
    axes: {},
    devices: [],
  };
  const t = createTestInput();
  t.input.replay(recording);
  const framesWithPress: number[] = [];
  // 144 Hz Frames at 60 Hz Ticks: some Frames latch no Tick.
  const ticksPerFrame = [1, 0, 1, 0, 0, 1, 0, 1, 0, 0];
  ticksPerFrame.forEach((ticks, frame) => {
    t.frame(ticks);
    t.world.phase = "postRender";
    if (t.input.pressed("jump")) framesWithPress.push(frame);
    assertEquals(t.input.held("jump"), frame >= 2, `held in Frame ${frame}`);
    t.world.phase = null;
  });
  assertEquals(framesWithPress, [2], "the press of Tick 1 shows in the Frame that latched it only");
});

Deno.test("TAE3006 from replay: unknown names, an Axis of the other dimension and a tick rate mismatch", () => {
  const recording = {
    format: INPUT_RECORDING_FORMAT,
    version: 2,
    tickRate: 30,
    ticks: 2,
    meta: {},
    actions: { jump: [], crouch: [[0, 3]] },
    axes: { zoom: [[0, 1, 1]], aim: [] },
    devices: [],
  } as InputRecording;
  const t = createTestInput();
  const error = thrown(() => t.input.replay(recording));
  assertEquals(error.code, "TAE3006");
  assertEquals(error.problems.map((p) => p.path), [
    "tickRate",
    "actions.crouch",
    "axes.zoom",
    "axes.aim",
  ]);
  assert(error.message.includes("input.replay()"), error.message);
  assert(!t.input.replaying);
  const malformed = thrown(() => t.input.replay({ format: "x" } as never));
  assertEquals(malformed.code, "TAE3006");
});

Deno.test("TAE3007: startRecording and replay while replaying; stopRecording names the replay", () => {
  const { recording } = recordScript();
  const t = createTestInput();
  t.input.replay(recording);
  assertEquals(thrown(() => t.input.startRecording()).code, "TAE3007");
  assertEquals(thrown(() => t.input.replay(recording)).code, "TAE3007");
  assert(thrown(() => t.input.stopRecording()).message.includes("replaying"));
  t.input.stopReplay();
  t.input.startRecording();
});

/** A Simulation with the input Plugin and a tick System logging the jump/move state and tickDevice. */
function simulation() {
  const log: string[] = [];
  const logger = definePlugin({
    name: "logger",
    systems: {
      log: defineSystem({
        phase: "tick",
        run(world, ctx) {
          const input = world.resource("input");
          const move = input.axis("move");
          log.push(
            `${ctx.time.tick} ${input.pressed("jump")} ${input.held("jump")} ${
              input.tapped("jump")
            } ${move.x} ${move.y} ${input.tickDevice}`,
          );
        },
      }),
    },
  });
  const sim = createSimulation({ plugins: [createInputPlugin({ devices: "none" }), logger] });
  return { sim, input: getGameInput(sim.world), log };
}

Deno.test("recordings are Tick-aligned: a replay gives the same Ticks whatever the step(n) chunking", () => {
  const source = simulation();
  source.sim.step(4);
  source.input.startRecording();
  source.input.press("jump", { ticks: 1 });
  source.input.setAxis("move", { x: -1, y: 0 }, { ticks: 5 });
  source.sim.step(3);
  source.input.press("jump", { ticks: 10 });
  source.sim.step(12);
  const recording = source.input.stopRecording();
  const expected = source.log.slice(4).map((line) => line.slice(line.indexOf(" ")));
  for (const chunk of [1, 7, recording.ticks]) {
    const target = simulation();
    target.sim.step(2);
    target.input.replay(recording);
    for (let ran = 0; ran < recording.ticks; ran += chunk) {
      target.sim.step(Math.min(chunk, recording.ticks - ran));
    }
    const replayed = target.log.slice(2).map((line) => line.slice(line.indexOf(" ")));
    assertEquals(replayed, expected, `chunk ${chunk}`);
    target.sim.dispose();
  }
  source.sim.dispose();
});
