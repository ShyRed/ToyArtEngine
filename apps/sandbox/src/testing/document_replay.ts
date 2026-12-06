/**
 * Replays of sandbox recordings made in Level documents (M20 §13.1, §15.1): `replayRecording` takes
 * a code Level only, so a recording whose `meta.level` names a Level document (the co-op yard,
 * `level.coop-yard`, whose Player Characters come from Prefabs) replays here instead, in a fresh
 * headless Game of the sandbox Project. It mirrors `replayRecording`: same Seed and Tick rate,
 * `game.input.replay`, chunks that stop at every checkpoint Tick, and the same end comparison
 * (State Hash, `expect.entity`, `expect.entities`, tolerance). `slot:<n>` names Local Player n's
 * Character.
 *
 * Test and recording helper only (no Game code imports it).
 *
 * @module
 */

import {
  createGame,
  type HeadlessGame,
  type InputRecording,
  localPlayerCharacter,
  type Vec3,
} from "@toyart/engine";
import { sandboxProject } from "../../toyart.project.ts";
import { sandboxDocumentLevels } from "../levels/levels_by_name.ts";

/** What {@link replayDocumentRecording} found (the fields of `ReplayResult` the tests read). */
export interface DocumentReplayResult {
  /** The headless Game after the replay, still running: the caller stops it. */
  readonly game: HeadlessGame;
  readonly stateHash: number;
  /** Position of `expect.entity`, or null. */
  readonly endPosition: Vec3 | null;
  /** End positions of `expect.entities`, in their order (null where the Entity is missing). */
  readonly entityPositions: readonly (Vec3 | null)[];
  /** Every end position within `expect.tolerance`; null without expect. */
  readonly withinTolerance: boolean | null;
  /** stateHash === expect.stateHash; null when the recording stores no hash. */
  readonly hashMatches: boolean | null;
  /** Ticks of checkpoints whose position missed by more than the tolerance. */
  readonly checkpointFailures: readonly number[];
}

/** True when `level` (a recording's `meta.level`) names a sandbox Level document. */
export function isDocumentLevel(level: string | undefined): boolean {
  return level !== undefined && Object.hasOwn(sandboxDocumentLevels, level);
}

/** A fresh headless sandbox Project Game on the Level document named `level`, started. */
export async function startDocumentLevelGame(
  level: string,
  seed: number,
  tickRate?: number,
): Promise<HeadlessGame> {
  const assetId = sandboxDocumentLevels[level];
  if (assetId === undefined) throw new Error(`no sandbox Level document named ${level}`);
  const game = createGame({
    headless: true,
    seed,
    tickRate,
    project: sandboxProject,
    level: assetId,
  });
  await game.start();
  return game;
}

/**
 * A copy of the position of `name`: Local Player n's Character for `slot:<n>`, else the first
 * Entity whose `name.value` is `name`; null when there is none.
 */
export function entityPosition(game: HeadlessGame, name: string): Vec3 | null {
  const slot = /^slot:([0-3])$/.exec(name);
  const id = slot === null ? null : localPlayerCharacter(game.world, Number(slot[1]));
  const entity = slot === null
    ? game.world.findByName(name)
    : id === null
    ? undefined
    : game.world.get(id);
  const position = entity?.transform?.position;
  return position === undefined ? null : { x: position.x, y: position.y, z: position.z };
}

function within(actual: Vec3 | null, expected: readonly number[], tolerance: number): boolean {
  return actual !== null && Math.abs(actual.x - expected[0]) <= tolerance &&
    Math.abs(actual.y - expected[1]) <= tolerance && Math.abs(actual.z - expected[2]) <= tolerance;
}

/** Replays `recording` (whose `meta.level` is a sandbox Level document) from a fresh Game. */
export async function replayDocumentRecording(
  recording: InputRecording,
): Promise<DocumentReplayResult> {
  const level = recording.meta.level;
  if (level === undefined || !isDocumentLevel(level)) {
    throw new Error(`the recording's Level ${level} is not a sandbox Level document`);
  }
  const game = await startDocumentLevelGame(level, recording.meta.seed ?? 1, recording.tickRate);
  try {
    game.input.replay(recording);
    const expect = recording.expect;
    const checkpoints = [...(expect?.checkpoints ?? [])].sort((a, b) => a.tick - b.tick);
    const checkpointFailures: number[] = [];
    let ran = 0;
    for (const checkpoint of [...checkpoints, { tick: recording.ticks, position: null }]) {
      const target = Math.min(checkpoint.tick, recording.ticks);
      if (target > ran) await game.stepAsync(target - ran);
      ran = Math.max(ran, target);
      if (checkpoint.position === null || expect === undefined) continue;
      const actual = entityPosition(game, expect.entity);
      if (!within(actual, checkpoint.position, expect.tolerance)) {
        checkpointFailures.push(checkpoint.tick);
      }
    }
    const stateHash = game.stateHash();
    if (expect === undefined) {
      return {
        game,
        stateHash,
        endPosition: null,
        entityPositions: [],
        withinTolerance: null,
        hashMatches: null,
        checkpointFailures,
      };
    }
    const endPosition = entityPosition(game, expect.entity);
    const extra = expect.entities ?? [];
    const entityPositions = extra.map((entry) => entityPosition(game, entry.entity));
    const withinTolerance = within(endPosition, expect.position, expect.tolerance) &&
      extra.every((entry, index) =>
        within(entityPositions[index], entry.position, expect.tolerance)
      );
    return {
      game,
      stateHash,
      endPosition,
      entityPositions,
      withinTolerance,
      hashMatches: expect.stateHash === undefined ? null : stateHash === expect.stateHash,
      checkpointFailures,
    };
  } catch (error) {
    game.stop();
    throw error;
  }
}
