/**
 * `deno task recordings`: regenerate the sandbox Input Recordings and their expectations (QA-14,
 * M02 contract §11.2).
 *
 * For each script in `input_scripts.ts`:
 *
 * 1. play it headless in a fresh sandbox Game (`sandboxPlugins`, `sandboxInputOptions`, Seed 1)
 *    while recording the latched input;
 * 2. replay the recording in another fresh Game and store `expect`: the end position of the Entity
 *    named `player` (tolerance 1e-4 m), the State Hash after the last Tick, and a position
 *    checkpoint every 120 Ticks; a co-op script's `expectEntities` (M20 §13.1) name Local Players
 *    as `slot:<n>` and add the extra ones to `expect.entities`;
 * 3. check the stored expectations with `replayRecording` (Level documents such as the co-op yard:
 *    `replayDocumentRecording`, in a sandbox Project Game) and write
 *    `apps/sandbox/recordings/<file>.input.json` (format version 2, M20 §7).
 *
 * Run it after a deliberate change that moves an end position or a hash (a Rapier upgrade, a knob
 * default), then review the diff of the `expect` blocks. The JSON layout is the one `deno fmt`
 * keeps, so the task needs no formatting step.
 *
 * @module
 */

import {
  createGame,
  type HeadlessGame,
  type InputRecording,
  replayRecording,
} from "@toyart/engine";
import { sandboxLevels } from "../src/levels/levels_by_name.ts";
import {
  entityPosition,
  isDocumentLevel,
  replayDocumentRecording,
  startDocumentLevelGame,
} from "../src/testing/document_replay.ts";
import { sandboxInputOptions } from "../src/sandbox_input.ts";
import { sandboxPlugins } from "../src/sandbox_plugins.ts";
import type { InputScript } from "./run_input_script.ts";
import { runInputScript } from "./run_input_script.ts";
import { inputScripts } from "./input_scripts.ts";
import { formatRecordingJson } from "./recording_json.ts";

/** Seed of every recording Game. */
export const RECORDING_SEED = 1;
/** Ticks between position checkpoints. */
export const CHECKPOINT_TICKS = 120;
/** QA-14 end-position tolerance, meters. */
export const POSITION_TOLERANCE = 1e-4;

/**
 * A fresh headless sandbox Game on the script's Level, started: code Levels with the sandbox
 * Plugins and input options, Level documents in a sandbox Project Game.
 */
export async function startSandboxGame(level: string): Promise<HeadlessGame> {
  if (isDocumentLevel(level)) return await startDocumentLevelGame(level, RECORDING_SEED);
  const definition = sandboxLevels[level];
  if (definition === undefined) throw new Error(`no sandbox Level named ${level}`);
  const game = createGame({
    headless: true,
    seed: RECORDING_SEED,
    plugins: sandboxPlugins,
    input: sandboxInputOptions,
    level: definition,
  });
  await game.start();
  return game;
}

function positionOf(game: HeadlessGame, name: string): [number, number, number] {
  const position = entityPosition(game, name);
  if (position === null) throw new Error(`the replayed Level has no Entity ${name}`);
  return [position.x, position.y, position.z];
}

/** Steps 1 and 2: the recording of `script` with its `expect` block. */
export async function makeRecording(script: InputScript): Promise<InputRecording> {
  const game = await startSandboxGame(script.level);
  game.input.startRecording({
    level: script.level,
    seed: RECORDING_SEED,
    perspective: game.world.resource("perspective").current,
    note: script.note,
  });
  runInputScript(game, script);
  const recording = game.input.stopRecording();
  game.stop();

  const [entity, ...others] = script.expectEntities ?? ["player"];
  const replay = await startSandboxGame(script.level);
  replay.input.replay(recording);
  const checkpoints: { tick: number; position: [number, number, number] }[] = [];
  while (replay.time.tick < recording.ticks) {
    const next = Math.min(recording.ticks, replay.time.tick + CHECKPOINT_TICKS);
    replay.step(next - replay.time.tick);
    if (next < recording.ticks) {
      checkpoints.push({ tick: next, position: positionOf(replay, entity) });
    }
  }
  const expect = {
    entity,
    position: positionOf(replay, entity),
    tolerance: POSITION_TOLERANCE,
    stateHash: replay.stateHash(),
    checkpoints,
    ...(others.length === 0 ? {} : {
      entities: others.map((name) => ({ entity: name, position: positionOf(replay, name) })),
    }),
  };
  replay.stop();
  return { ...recording, expect };
}

/** Step 3: replays `recording` with `replayRecording` and throws when an expectation fails. */
export async function verifyRecording(recording: InputRecording): Promise<void> {
  const result = isDocumentLevel(recording.meta.level)
    ? await replayDocumentRecording(recording)
    : await replayRecording({
      recording,
      level: sandboxLevels[recording.meta.level ?? ""],
      plugins: sandboxPlugins,
      input: sandboxInputOptions,
    });
  result.game.stop();
  if (!result.hashMatches || !result.withinTolerance || result.checkpointFailures.length > 0) {
    throw new Error(
      `the recording of ${recording.meta.level} does not replay to its own expectations: ` +
        JSON.stringify({
          hashMatches: result.hashMatches,
          withinTolerance: result.withinTolerance,
          checkpointFailures: result.checkpointFailures,
        }),
    );
  }
}

async function main(): Promise<void> {
  for (const script of inputScripts) {
    const recording = await makeRecording(script);
    await verifyRecording(recording);
    const file = new URL(`./${script.file}.input.json`, import.meta.url);
    await Deno.writeTextFile(file, formatRecordingJson(recording));
    const expect = recording.expect!;
    console.log(
      `${script.file}.input.json: ${recording.ticks} Ticks, end (${
        expect.position.map((value) => value.toFixed(4)).join(", ")
      }), stateHash ${expect.stateHash}`,
    );
  }
}

if (import.meta.main) await main();
