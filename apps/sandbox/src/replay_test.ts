/**
 * QA-14 (M02 contract §11.2, §15.1): each sandbox recording replays headless, from fresh Games, to
 * the same State Hash twice, to its stored hash, end position (1e-4 m) and checkpoints; and the
 * replay exercises what the recording promises (coyote, buffered, tapped and wall jumps, one-way
 * landings and a drop-through, platform rides, dashes, a wall slide, camera look, a double jump).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { type InputRecording, parseInputRecording, replayRecording } from "@toyart/engine";
import { slidingAlongLWall } from "../recordings/topdown_yard_script.ts";
import { sandboxLevels } from "./levels/levels_by_name.ts";
import { sandboxInputOptions } from "./sandbox_input.ts";
import { sandboxPlugins } from "./sandbox_plugins.ts";
import { type ReplayCoverage, replayCoverage } from "./testing/replay_coverage.ts";
import {
  COOP_YARD_APART_FROM_TICK,
  COOP_YARD_APART_TICKS,
  COOP_YARD_JOIN_TICK,
} from "../recordings/coop_yard_script.ts";
import { replaySandboxRecording, startSandboxGame } from "../recordings/make_recordings.ts";

const REGENERATE =
  "If the change that moved it was deliberate (a Rapier upgrade, a knob default), run " +
  "`deno task recordings` and review the diff of the expect blocks.";

async function loadRecording(file: string): Promise<InputRecording> {
  const url = new URL(`../recordings/${file}.input.json`, import.meta.url);
  return parseInputRecording(JSON.parse(await Deno.readTextFile(url)));
}

for (const file of ["platformer-course", "topdown-yard", "thirdperson-park"]) {
  Deno.test(`${file} replays headless to its stored State Hash and end position (QA-14)`, async () => {
    const recording = await loadRecording(file);
    const replay = () =>
      replayRecording({
        recording,
        level: sandboxLevels[recording.meta.level!],
        plugins: sandboxPlugins,
        input: sandboxInputOptions,
      });
    const first = await replay();
    const second = await replay();
    first.game.stop();
    second.game.stop();
    assertEquals(first.stateHash, second.stateHash, "two fresh replays reach the same State Hash");
    assertEquals(first.hashMatches, true, `State Hash ${first.stateHash} differs. ${REGENERATE}`);
    assertEquals(
      first.withinTolerance,
      true,
      `end position ${JSON.stringify(first.endPosition)} is off by more than 1e-4 m. ${REGENERATE}`,
    );
    assertEquals(first.checkpointFailures, [], REGENERATE);
  });
}

Deno.test("coop-yard replays two Local Players twice to the same State Hash and positions (QA-20)", async () => {
  const recording = await loadRecording("coop-yard");
  assertEquals(recording.version, 2);
  assertEquals(
    recording.localPlayers?.map((stream) => [stream.slot, stream.joinTick]),
    [[1, COOP_YARD_JOIN_TICK]],
    "Player 2 joins at Tick 60",
  );
  const first = await replaySandboxRecording(recording);
  const second = await replaySandboxRecording(recording);
  try {
    assertEquals(first.game.localPlayers.count, 2, "both Players are joined at the end");
    assertEquals(first.stateHash, second.stateHash, "two fresh replays reach the same State Hash");
    assertEquals(first.endPosition, second.endPosition, "Player 1 ends in the same place");
    assertEquals(first.entityPositions, second.entityPositions, "Player 2 ends in the same place");
    assertEquals(first.hashMatches, true, `State Hash ${first.stateHash} differs. ${REGENERATE}`);
    assertEquals(
      first.withinTolerance,
      true,
      `end positions ${JSON.stringify([first.endPosition, ...first.entityPositions])} are off ` +
        `by more than 1e-4 m. ${REGENERATE}`,
    );
    assertEquals(first.checkpointFailures, [], REGENERATE);
  } finally {
    first.game.stop();
    second.game.stop();
  }
});

Deno.test("coop-yard: push stops both Players at the limit and never respawns Player 2 (§8.5)", async () => {
  const recording = await loadRecording("coop-yard");
  const game = await startSandboxGame(recording.meta.level!);
  try {
    game.input.replay(recording);
    game.step(COOP_YARD_APART_FROM_TICK);
    const framing = game.world.resource("groupFraming");
    const characters = () => [0, 1].map((slot) => game.localPlayers.character(slot)!);
    let pushed = 0;
    for (let tick = 0; tick < COOP_YARD_APART_TICKS; tick++) {
      const before = characters().map((id) => ({ ...game.world.get(id)!.transform!.position }));
      game.step(1);
      assert(!framing.atLimit, `Tick ${game.time.tick}: both Players stay in one frame`);
      characters().forEach((id, index) => {
        const after = game.world.get(id)!.transform!.position;
        const moved = Math.hypot(after.x - before[index].x, after.z - before[index].z);
        assert(moved < 0.5, `Tick ${game.time.tick}: Player ${index + 1} was not teleported`);
      });
      // Player 1 holds the stick west the whole time; push removing it means the limit holds them.
      if (Math.abs(game.world.get(characters()[0])!.characterIntent!.move.x) < 0.1) pushed++;
    }
    assert(
      pushed > 60,
      `push held the Players at the limit for a second or more (${pushed} Ticks)`,
    );
  } finally {
    game.stop();
  }
});

function count(coverage: ReplayCoverage, kind: string): number {
  return coverage.jumps.filter((jump) => jump.kind === kind).length;
}

Deno.test("the platformer recording covers jumps, one-way caps, platform rides and wall jumps", async () => {
  const coverage = await replayCoverage(await loadRecording("platformer-course"));
  coverage.game.stop();
  assert(count(coverage, "coyote") >= 1, "a coyote jump");
  assert(count(coverage, "buffered") >= 1, "a buffered jump");
  assert(coverage.jumps.some((jump) => jump.tapped), "a tapped jump");
  assert(count(coverage, "wall") >= 1, "a wall jump");
  assert(
    coverage.landings.some((landing) =>
      landing.groundIsOneWay && landing.ground === "capLow" && landing.jumpFeetY < 1
    ),
    "a landing on a one-way cap from below",
  );
  assert(coverage.dropThroughs >= 1, "a one-way drop-through");
  assert((coverage.groundTicks.get("lift") ?? 0) >= 120, "a ride on the one-way lift");
  assert((coverage.groundTicks.get("circler") ?? 0) >= 120, "a ride on the circling platform");
  assert(
    coverage.jumps.some((jump) =>
      jump.groundBefore === "slider" && jump.platformVelocityBefore.x > 0.5
    ),
    "a jump off the moving platform (inherited momentum)",
  );
  assert(coverage.landings.some((landing) => landing.speed > 4), "a hard landing");
  assertEquals(coverage.game.world.resource("sandboxProgress").goalReached, true);
});

Deno.test("the yard recording covers two dashes and a wall slide", async () => {
  const coverage = await replayCoverage(
    await loadRecording("topdown-yard"),
    (game) => slidingAlongLWall({ player: game.world.findByName("player") as never }),
  );
  coverage.game.stop();
  assert(coverage.dashes >= 2, `two dashes, saw ${coverage.dashes}`);
  assert(coverage.predicateTicks >= 30, `a wall slide, ${coverage.predicateTicks} Ticks`);
  assertEquals(coverage.game.world.resource("sandboxProgress").goalReached, true);
});

Deno.test("the park recording covers look input, a disc ride, a double jump and a ramp", async () => {
  const coverage = await replayCoverage(await loadRecording("thirdperson-park"));
  coverage.game.stop();
  assert(coverage.maxCameraYaw >= 45, `camera look input, |yaw| ${coverage.maxCameraYaw}°`);
  assert((coverage.groundTicks.get("disc") ?? 0) >= 120, "a ride on the spinning disc");
  assert(count(coverage, "air") >= 1, "a double jump");
  assert((coverage.groundTicks.get("slide") ?? 0) >= 10, "a walk on the 45° slide");
  assertEquals(coverage.game.world.resource("sandboxProgress").goalReached, true);
});
