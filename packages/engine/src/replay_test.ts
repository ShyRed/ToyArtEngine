/**
 * `replayRecording` (QA-14; M02 contract §10.5, §15.0): a recording made in one Game replays from a
 * fresh Game to the same State Hash and end position, whatever `ticksPerStep` is; checkpoints are
 * compared; a recording made in another Level throws TAE9008, one started after Tick 0 throws
 * TAE9009; style, style overrides and the Perspective reach the replay Game.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  createGame,
  defineLevel,
  type InputRecording,
  isToyArtError,
  replayRecording,
} from "../mod.ts";
import { GROUND, platformerPlayer } from "./testing/test_levels.ts";

const course = defineLevel({
  name: "replayCourse",
  perspective: "sideScroller",
  entities: [
    GROUND,
    platformerPlayer(),
    {
      name: { value: "crate" },
      transform: { position: { x: 3, y: 0.25, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 0.5, y: 0.5, z: 0.5 } }, layer: "prop" },
      rigidBody: {},
    },
  ],
});

const TICKS = 150;
const CHECKPOINT_TICKS = [40, 97];

/** Record a scripted run (walk right, jump, walk back) with expectations, like `deno task recordings`. */
async function makeRecording(): Promise<{ recording: InputRecording; hash: number }> {
  const game = createGame({ headless: true, level: course });
  await game.start();
  await game.loadAutomation();
  try {
    game.input.startRecording({ level: course.name, seed: 1, note: "engine replay test" });
    const checkpoints: { tick: number; position: [number, number, number] }[] = [];
    const player = game.world.get(game.automation!.find({ name: "player" })[0] as never)!;
    const position = (): [number, number, number] => {
      const p = player.transform!.position;
      return [p.x, p.y, p.z];
    };
    for (let tick = 0; tick < TICKS; tick++) {
      if (tick === 0) game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 70 });
      if (tick === 20) game.input.press("jump", { ticks: 12 });
      if (tick === 90) game.input.setAxis("move", { x: -1, y: 0 }, { ticks: 40 });
      if (tick === 100) game.input.press("jump", { ticks: 1 });
      game.step(1);
      if (CHECKPOINT_TICKS.includes(tick + 1)) {
        checkpoints.push({ tick: tick + 1, position: position() });
      }
    }
    const recorded = game.input.stopRecording();
    const hash = game.stateHash();
    const recording: InputRecording = {
      ...recorded,
      expect: {
        entity: "player",
        position: position(),
        tolerance: 1e-4,
        stateHash: hash,
        checkpoints,
      },
    };
    return { recording, hash };
  } finally {
    game.stop();
  }
}

Deno.test("a recording replays from a fresh Game to the same hash, for ticksPerStep 1, 7 and all", async () => {
  const { recording, hash } = await makeRecording();
  assertEquals(recording.ticks, TICKS);
  const hashes: number[] = [];
  for (const ticksPerStep of [1, 7, undefined]) {
    const result = await replayRecording({ recording, level: course, ticksPerStep });
    try {
      assertEquals(result.game.time.tick, TICKS);
      assertEquals(result.hashMatches, true);
      assertEquals(result.withinTolerance, true);
      assertEquals(result.checkpointFailures, []);
      assertEquals(result.endPosition, {
        x: recording.expect!.position[0],
        y: recording.expect!.position[1],
        z: recording.expect!.position[2],
      });
      hashes.push(result.stateHash);
    } finally {
      result.game.stop();
    }
  }
  assertEquals(hashes, [hash, hash, hash]);
  assert(recording.expect!.position[0] > 1, "the scripted run moved the player");
});

Deno.test("missed checkpoints and a different hash are reported, not thrown", async () => {
  const { recording } = await makeRecording();
  const tampered: InputRecording = {
    ...recording,
    expect: {
      ...recording.expect!,
      stateHash: (recording.expect!.stateHash! + 1) >>> 0,
      checkpoints: [{ tick: 40, position: [100, 0, 0] }],
    },
  };
  const result = await replayRecording({ recording: tampered, level: course, ticks: 60 });
  try {
    assertEquals(result.game.time.tick, 60);
    assertEquals(result.hashMatches, false);
    assertEquals(result.withinTolerance, false, "stopped at Tick 60, far from the end position");
    assertEquals(result.checkpointFailures.length, 1);
    assertEquals(result.checkpointFailures[0].tick, 40);
    assertEquals(result.checkpointFailures[0].expected, [100, 0, 0]);
  } finally {
    result.game.stop();
  }
});

Deno.test("a recording without expectations reports nulls", async () => {
  const { recording } = await makeRecording();
  const { expect: _expect, ...bare } = recording;
  const result = await replayRecording({ recording: bare, level: course });
  try {
    assertEquals(result.endPosition, null);
    assertEquals(result.withinTolerance, null);
    assertEquals(result.hashMatches, null);
    assertEquals(result.checkpointFailures, []);
  } finally {
    result.game.stop();
  }
});

Deno.test("a recording made in another Level throws TAE9008", async () => {
  const { recording } = await makeRecording();
  const other = defineLevel({ name: "otherCourse", entities: [] });
  const error = await assertRejects(() => replayRecording({ recording, level: other }));
  assert(isToyArtError(error, "TAE9008"));
  assertEquals(error.details.recorded, "replayCourse");
  assertEquals(error.details.given, "otherCourse");
  const invalid = await assertRejects(() =>
    replayRecording({ recording, level: course, ticksPerStep: 0 })
  );
  assert(isToyArtError(invalid, "TAE1104"));
});

Deno.test("a recording started after Tick 0 records meta.startTick and throws TAE9009 on replay", async () => {
  const game = createGame({ headless: true, level: course });
  await game.start();
  await game.loadAutomation();
  let recording: InputRecording;
  try {
    game.step(37);
    game.input.startRecording({ level: course.name });
    game.input.press("jump", { ticks: 3 });
    game.step(20);
    recording = game.input.stopRecording();
  } finally {
    game.stop();
  }
  assertEquals(recording.meta.startTick, 37);
  const error = await assertRejects(() => replayRecording({ recording, level: course }));
  assert(isToyArtError(error, "TAE9009"));
  assertEquals(error.details.startTick, 37);
});

Deno.test("style, styleOverrides and the Perspective (default meta.perspective) reach the replay Game", async () => {
  const flat = defineLevel({ name: "flatCourse", entities: [GROUND, platformerPlayer()] });
  const recording: InputRecording = {
    format: "toyart-input-recording",
    version: 2,
    tickRate: 60,
    ticks: 2,
    meta: { level: flat.name, perspective: "topDown" },
    actions: {},
    axes: {},
    devices: [],
  };
  const fromMeta = await replayRecording({
    recording,
    level: flat,
    styleOverrides: [{ camera: { yawDeg: 45 } }],
  });
  try {
    assertEquals(fromMeta.game.world.resource("perspective").current, "topDown");
    assertEquals(fromMeta.game.world.resource("style").preset.camera.yawDeg, 45);
  } finally {
    fromMeta.game.stop();
  }
  const given = await replayRecording({ recording, level: flat, perspective: "sideScroller" });
  try {
    assertEquals(given.game.world.resource("perspective").current, "sideScroller");
  } finally {
    given.game.stop();
  }
});
