/**
 * Replaying a co-op Input Recording v2 (M20 contract §7.4, §15.1): a recording made with two pads
 * carries Player 2's stream; `replayRecording` installs the Local Player driver with `max` raised
 * to the highest slot + 1 and joins closed, joins the stream's slot at its `joinTick` and ends with
 * both Characters where the recording left them (`expect.entities` with `slot:<n>`).
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createGame, type InputRecording, replayRecording, setLogLevel } from "../../mod.ts";
import {
  coopLevel,
  type FakePad,
  fakePad,
  slotCharacter,
  SOUTH,
  tap,
} from "./local_coop_test_kit.ts";
import { memoryContent } from "../testing/memory_content.ts";

setLogLevel("physics", "error");

const level = coopLevel("coopReplay", [slotCharacter(0, -2), slotCharacter(1, 2)]);

/** Records pad 0 walking left, pad 1 joining and walking right. */
async function record(): Promise<{ recording: InputRecording; p1: number[]; p2: number[] }> {
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level,
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  try {
    game.input.startRecording({ level: level.name, seed: 1, note: "co-op replay test" });
    pads[0].stick(-1, 0);
    game.step(10);
    pads[0].stick(0, 0);
    tap(game, pads[1], SOUTH);
    pads[1].stick(1, 0);
    game.step(20);
    pads[1].stick(0, 0);
    game.step(5);
    const recording = game.input.stopRecording();
    const at = (slot: 0 | 1) => {
      const p = game.world.get(game.localPlayers.character(slot)!)!.transform!.position;
      return [p.x, p.y, p.z];
    };
    return { recording, p1: at(0), p2: at(1) };
  } finally {
    game.stop();
  }
}

Deno.test("a v2 recording with Player 2's stream replays both Characters", async () => {
  const { recording, p1, p2 } = await record();
  assertEquals(recording.localPlayers?.length, 1);
  assertEquals(recording.localPlayers?.[0].slot, 1);
  const withExpect: InputRecording = {
    ...recording,
    expect: {
      entity: "p1",
      position: p1 as [number, number, number],
      tolerance: 1e-4,
      entities: [{ entity: "slot:1", position: p2 as [number, number, number] }],
    },
  };
  const result = await replayRecording({ recording: withExpect, level });
  try {
    assertEquals(result.game.localPlayers.max, 2, "max raised to the highest slot + 1");
    assertEquals(result.game.localPlayers.joining, false, "only the replayer joins");
    assertEquals(result.game.localPlayers.count, 2);
    assert(result.entityPositions[0] !== null);
    assertEquals(
      result.withinTolerance,
      true,
      JSON.stringify({ p1, p2, result: result.entityPositions }),
    );
  } finally {
    result.game.stop();
  }
});

Deno.test("a lost pad does not change the simulation: live and replay agree (invariant 5)", async () => {
  // catchUp with a tight limit: Tick framing must treat the lost Player as live does on replay.
  const lostLevel = coopLevel("coopReplayLost", [
    slotCharacter(0, -17),
    slotCharacter(1, 17),
    {
      name: { value: "camera" },
      transform: {},
      camera: { rig: "threeQuarter" },
      groupCamera: { maxDistance: 1, keepInFrame: "catchUp", catchUpSeconds: 0.5 },
    },
  ]);
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level: lostLevel,
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  let recording: InputRecording;
  let live: { hash: number; p2: [number, number, number] };
  try {
    game.input.startRecording({ level: lostLevel.name, seed: 1, note: "lost pad" });
    pads[0].stick(0.9, 0);
    game.step(1);
    pads[0].stick(0, 0);
    tap(game, pads[1], SOUTH);
    pads[1].stick(1, 0);
    game.step(3);
    pads[1].connected = false; // the stick stays held on the unplugged pad
    game.step(60);
    assertEquals(game.localPlayers.player(1)?.state, "deviceLost");
    recording = game.input.stopRecording();
    const p = game.world.get(game.localPlayers.character(1)!)!.transform!.position;
    live = { hash: game.stateHash(), p2: [p.x, p.y, p.z] };
  } finally {
    game.stop();
  }
  const result = await replayRecording({
    recording: {
      ...recording,
      expect: {
        entity: "slot:1",
        position: live.p2,
        tolerance: 1e-4,
        stateHash: live.hash,
      },
    },
    level: lostLevel,
  });
  try {
    assertEquals(result.endPosition && [...Object.values(result.endPosition)], live.p2);
    assertEquals(result.withinTolerance, true, JSON.stringify({ live, end: result.endPosition }));
    assertEquals(result.hashMatches, true, "the State Hash of the replay matches the live run");
  } finally {
    result.game.stop();
  }
});

Deno.test("replayRecording replays a co-op recording made in a Level document (by Asset ID)", async () => {
  const version = (name: string) =>
    createGame({ headless: true }).world.registry.component(name)?.version ?? 1;
  const documentLevel = {
    type: "level",
    formatVersion: 4,
    id: "level.coop-doc",
    name: "coopDoc",
    settings: { perspective: "full3d" },
    componentVersions: Object.fromEntries(
      ["characterController", "collider", "name", "playerInput", "transform"]
        .map((name) => [name, version(name)]),
    ),
    entities: [0, 1].map((slot) => ({
      id: `p${slot + 1}`,
      name: { value: `p${slot + 1}` },
      transform: { position: { x: slot === 0 ? -2 : 2, y: 0.5, z: 0 } },
      characterController: { movement: { mode: "topDown" } },
      playerInput: { slot },
    })).concat([{
      id: "ground",
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 40, y: 1, z: 40 } } },
    } as never]),
  };
  const content = await memoryContent([documentLevel]);
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    assets: content.assets,
    level: "level.coop-doc",
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  let recording: InputRecording;
  try {
    game.input.startRecording({ level: "coopDoc", seed: 1, note: "document Level" });
    pads[0].stick(-1, 0);
    game.step(10);
    pads[0].stick(0, 0);
    tap(game, pads[1], SOUTH);
    pads[1].stick(1, 0);
    game.step(20);
    const stopped = game.input.stopRecording();
    const at = (slot: 0 | 1) => {
      const p = game.world.get(game.localPlayers.character(slot)!)!.transform!.position;
      return [p.x, p.y, p.z] as [number, number, number];
    };
    recording = {
      ...stopped,
      expect: {
        entity: "slot:0",
        position: at(0),
        tolerance: 1e-4,
        stateHash: game.stateHash(),
        entities: [{ entity: "slot:1", position: at(1) }],
      },
    };
  } finally {
    game.stop();
  }
  const result = await replayRecording({
    recording,
    level: "level.coop-doc",
    assets: content.assets,
  });
  try {
    assertEquals(result.withinTolerance, true, JSON.stringify(result.entityPositions));
    assertEquals(result.hashMatches, true);
  } finally {
    result.game.stop();
  }
  await assertRejects(
    () =>
      replayRecording({
        recording: { ...recording, meta: { ...recording.meta, level: "elsewhere" } },
        level: "level.coop-doc",
        assets: content.assets,
      }),
    Error,
    "TAE9008",
  );
});
