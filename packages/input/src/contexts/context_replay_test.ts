import { assertEquals } from "@std/assert";
import { createTestInput } from "../testing/fakes.ts";
import { loadInputRecordingCode } from "../recording/recording_loader.ts";

// The recording code loads on demand (M22 §2.3); the input Plugin load awaits it in Games.
await loadInputRecordingCode();

type TestInput = ReturnType<typeof createTestInput>;

/** One line per Tick: the Tick-view results a gameplay System would read. */
function sample(t: TestInput, log: string[]): void {
  const { input } = t;
  const move = input.axis("move");
  log.push(
    [
      input.pressed("jump"),
      input.held("jump"),
      input.released("jump"),
      input.pressed("menuConfirm"),
      input.held("menuConfirm"),
      move.x,
      move.y,
    ].join(","),
  );
}

/** A scripted run with a pause menu opened and closed in the middle (Ticks keep running). */
function play(t: TestInput, log: string[]): void {
  const { input } = t;
  const step = () => t.frame(1, () => sample(t, log));
  input.setButton("KeyD", true);
  step();
  input.setButton("Space", true);
  step();
  const release = input.contexts.push("menu", { reason: "pause" });
  step();
  input.setButton("Space", false);
  input.setButton("Enter", true);
  step();
  release();
  input.setButton("Enter", false);
  step();
  input.setButton("Space", true);
  step();
  input.setButton("Space", false);
  input.setButton("KeyD", false);
  step();
  step();
}

Deno.test("context replay (I5): a recording made with context switches replays identically without them", () => {
  const recorded = createTestInput();
  const live: string[] = [];
  recorded.input.startRecording();
  play(recorded, live);
  const recording = recorded.input.stopRecording();

  const replayed = createTestInput();
  const replay: string[] = [];
  replayed.input.replay(recording);
  for (let i = 0; i < live.length; i++) replayed.frame(1, () => sample(replayed, replay));
  assertEquals(replay, live);
});

Deno.test("context replay (I5): replays ignore contexts pushed while they run", () => {
  const recorded = createTestInput();
  const live: string[] = [];
  recorded.input.startRecording();
  play(recorded, live);
  const recording = recorded.input.stopRecording();

  const replayed = createTestInput();
  const replay: string[] = [];
  replayed.input.replay(recording);
  let release: (() => void) | null = null;
  for (let i = 0; i < live.length; i++) {
    if (i === 1) release = replayed.input.contexts.push("menu");
    if (i === 5) release?.();
    if (i === 6) replayed.input.contexts.push("blocked");
    replayed.frame(1, () => sample(replayed, replay));
  }
  assertEquals(replay, live);
});
