/**
 * Replaying a co-op Input Recording v2 (M20 contract §7.4, §15.1): a recording made with two pads
 * carries Player 2's stream; `replayRecording` installs the Local Player driver with `max` raised
 * to the highest slot + 1 and joins closed, joins the stream's slot at its `joinTick` and ends with
 * both Characters where the recording left them (`expect.entities` with `slot:<n>`).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, type InputRecording, replayRecording, setLogLevel } from "../../mod.ts";
import {
  coopLevel,
  type FakePad,
  fakePad,
  slotCharacter,
  SOUTH,
  tap,
} from "./local_coop_test_kit.ts";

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
