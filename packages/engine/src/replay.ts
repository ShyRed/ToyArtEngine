/**
 * Replay helper (QA-14; M02 contract §10.5, ADR 0031): replays an Input Recording from a fresh
 * headless Game and compares the State Hash and the end position with the recording's
 * expectations.
 *
 * Checkpoint Ticks count replayed Ticks: a checkpoint `{ tick: 120 }` is compared after 120 Ticks of
 * the replay ran (`game.time.tick === 120`, the fresh Game starts at Tick 0).
 *
 * @module
 */

import {
  coreErrors,
  type Perspective,
  type Plugin,
  type Seed,
  type Vec3,
  type World,
} from "@toyart/core";
import type { AssetOptions } from "@toyart/assets";
import type { InputOptions, InputRecording } from "@toyart/input";
import type { PhysicsOptions } from "@toyart/physics";
import type { StyleOverride, StylePreset, StylePresetId } from "@toyart/style";
import { createGame } from "./create_game.ts";
import { engineErrors } from "./engine_errors.ts";
import type { HeadlessGame } from "./game.ts";
import type { LevelSource } from "@toyart/world";
import type { ProjectDefinition } from "./project.ts";
import type { LocalPlayersOptions } from "./local_coop/local_players_options.ts";
import { localPlayerCharacter } from "./local_coop/local_player_characters.ts";

/** Options of {@link replayRecording}. */
export interface ReplayOptions {
  readonly recording: InputRecording;
  /**
   * The Level the recording starts in: a code Level, a Level document or a Level document's Asset
   * ID (as `createGame({ level })` takes it; Asset IDs load through `project`'s content or
   * `assets`). When recording.meta.level is set it must equal the Level's name, or its Asset ID
   * (TAE9008).
   */
  readonly level: LevelSource;
  /**
   * The recording Game's Project Definition (M20 §7.4): its Plugins, input, content and
   * `multiplayer.playerPrefab` (joined slots' Characters), so a co-op recording made in one of the
   * Project's Level documents replays as it ran.
   */
  readonly project?: ProjectDefinition;
  /** Asset registry options, as `createGame({ assets })` takes them (fields win over the Project's). */
  readonly assets?: AssetOptions;
  readonly plugins?: readonly Plugin[];
  /** Default recording.meta.seed ?? 1. */
  readonly seed?: Seed;
  /** Must declare the same Actions and Axes as the recording Game (else TAE3006 from replay). */
  readonly input?: InputOptions;
  readonly physics?: PhysicsOptions;
  /**
   * The recording Game's style options: the Style Preset's camera yaw and pitch feed gameplay
   * (`characterIntent.moveYawDeg`, the threeQuarter pitch clamp), so they must match. Default: the
   * createGame defaults.
   */
  readonly style?: StylePresetId | StylePreset;
  readonly styleOverrides?: readonly StyleOverride[];
  /**
   * The createGame Perspective (axis locks and camera rig of Levels without `perspective`).
   * Default recording.meta.perspective, else the createGame default.
   */
  readonly perspective?: Perspective;
  /** Ticks to run. Default recording.ticks. */
  readonly ticks?: number;
  /** Ticks per step() call; default all at once. The result does not depend on it (tested). */
  readonly ticksPerStep?: number;
  /**
   * The recording Game's local co-op options (M20 §7.4, §12.1), such as the Player Character
   * `prefab` of joined slots. A recording with Local Player streams always gets the Local Player
   * driver: `max` is raised to `max(slot) + 1` when lower, and `joining` is false (the replayer
   * joins each stream's slot at its `joinTick`).
   */
  readonly localPlayers?: LocalPlayersOptions;
}

/** One checkpoint whose position missed by more than the tolerance. */
export interface ReplayCheckpointFailure {
  readonly tick: number;
  readonly expected: readonly [number, number, number];
  /** NaN on every axis when the expected Entity does not exist at that Tick. */
  readonly actual: readonly [number, number, number];
}

/** What {@link replayRecording} found. */
export interface ReplayResult {
  /** The headless Game after the replay, still running: the caller stops it. */
  readonly game: HeadlessGame;
  /** game.stateHash() after the last Tick. */
  readonly stateHash: number;
  /** Position of the Entity named recording.expect.entity, or null without expect (or when no such Entity exists). */
  readonly endPosition: Readonly<Vec3> | null;
  /**
   * |endPosition − expect.position| <= expect.tolerance on every axis, and the same for every
   * `expect.entities` entry (M20 §7.1); null without expect.
   */
  readonly withinTolerance: boolean | null;
  /**
   * The end positions of `expect.entities` (M20 §7.1: `slot:<n>` names Local Player n's Character,
   * any other string an Entity's `name.value`), in their order; null where no such Entity exists.
   */
  readonly entityPositions: readonly (Readonly<Vec3> | null)[];
  /** stateHash === expect.stateHash, or null when the recording stores no hash. */
  readonly hashMatches: boolean | null;
  /** Checkpoints whose position missed by more than the tolerance (empty = all passed). */
  readonly checkpointFailures: readonly ReplayCheckpointFailure[];
}

/**
 * Replays from a FRESH headless Game: createGame({ headless: true, seed, tickRate: recording.tickRate,
 * project, assets, plugins, input, physics, style, styleOverrides, perspective, level, localPlayers }), await
 * start(),
 * game.input.replay(recording), then step until
 * `ticks` Ticks ran (chunks of ticksPerStep, split so that every checkpoint Tick is a chunk boundary).
 * Chunks run through `game.stepAsync`, so a recording that crosses a portal into a Level loaded by
 * Asset ID awaits the load at the held Tick boundary and stays deterministic (M04 §6.6).
 *
 * Throws TAE9008 when `recording.meta.level` names another Level (before any Game is created, or
 * right after start() for a Level given by Asset ID, whose name is known only once it loaded) and
 * TAE9009 when the recording did not start at Tick 0 (`recording.meta.startTick`; before any Game),
 * TAE1104 for a `ticks` or `ticksPerStep` that is not a safe integer (`ticksPerStep` must be at least
 * 1), and whatever start() or replay() throw (TAE3006 for a recording the input options do not
 * match); the Game is stopped before such an error is rethrown.
 */
export async function replayRecording(options: ReplayOptions): Promise<ReplayResult> {
  const { recording, level } = options;
  const recordedLevel = recording.meta.level;
  if (recordedLevel !== undefined && typeof level !== "string" && recordedLevel !== level.name) {
    throw engineErrors.replayLevelMismatch({ recorded: recordedLevel, given: level.name });
  }
  const startTick = recording.meta.startTick ?? 0;
  if (startTick !== 0) throw engineErrors.replayStartsAfterTickZero({ startTick });
  const ticks = options.ticks ?? recording.ticks;
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw coreErrors.invalidStepCount({ ticks });
  const ticksPerStep = options.ticksPerStep ?? Math.max(1, ticks);
  if (!Number.isSafeInteger(ticksPerStep) || ticksPerStep < 1) {
    throw coreErrors.invalidStepCount({ ticks: ticksPerStep });
  }

  const game = createGame({
    headless: true,
    seed: options.seed ?? recording.meta.seed ?? 1,
    tickRate: recording.tickRate,
    ...(options.project === undefined ? {} : { project: options.project }),
    ...(options.assets === undefined ? {} : { assets: options.assets }),
    plugins: options.plugins,
    input: options.input,
    physics: options.physics,
    style: options.style,
    styleOverrides: options.styleOverrides,
    perspective: options.perspective ?? (recording.meta.perspective as Perspective | undefined),
    level,
    localPlayers: replayLocalPlayers(
      recording,
      options.localPlayers ?? options.project?.localPlayers,
    ),
  });
  try {
    await game.start();
    if (typeof level === "string") checkLoadedLevel(game, recordedLevel, level);
    game.input.replay(recording);
    const checkpointFailures = await runReplay(game, recording, ticks, ticksPerStep);
    return { game, ...compareEnd(game, recording), checkpointFailures };
  } catch (error) {
    if (game.state !== "stopped") game.stop();
    throw error;
  }
}

/** TAE9008 for an Asset ID Level whose loaded name and ID both differ from `recorded`. */
function checkLoadedLevel(game: HeadlessGame, recorded: string | undefined, assetId: string): void {
  const control = game.world.resource("level");
  if (recorded === undefined || recorded === control.current || recorded === assetId) return;
  throw engineErrors.replayLevelMismatch({ recorded, given: control.current ?? assetId });
}

/**
 * M20 §7.4: the local co-op options of a replay. Without Local Player streams: the given options
 * (local co-op off by default). With streams: `max` at least `max(slot) + 1` and joins closed, so
 * the driver is installed before the first Frame and only the replayer joins.
 */
function replayLocalPlayers(
  recording: InputRecording,
  given: LocalPlayersOptions | undefined,
): LocalPlayersOptions | undefined {
  const streams = recording.localPlayers ?? [];
  if (streams.length === 0) return given;
  const needed = Math.max(...streams.map((stream) => stream.slot)) + 1;
  return { ...given, max: Math.max(given?.max ?? 1, needed), joining: false };
}

/** Step `ticks` Ticks in chunks, stopping at every checkpoint Tick to compare it. */
async function runReplay(
  game: HeadlessGame,
  recording: InputRecording,
  ticks: number,
  ticksPerStep: number,
): Promise<ReplayCheckpointFailure[]> {
  const expect = recording.expect;
  const checkpoints = [...(expect?.checkpoints ?? [])]
    .filter((checkpoint) => checkpoint.tick <= ticks)
    .sort((a, b) => a.tick - b.tick);
  const failures: ReplayCheckpointFailure[] = [];
  let ran = 0;
  let next = 0;
  const compareCheckpointsAt = (tick: number) => {
    while (next < checkpoints.length && checkpoints[next].tick === tick) {
      const checkpoint = checkpoints[next++];
      const actual = positionOf(game.world, expect!.entity);
      if (actual === null || !within(actual, checkpoint.position, expect!.tolerance)) {
        failures.push({
          tick: checkpoint.tick,
          expected: [...checkpoint.position] as [number, number, number],
          actual: actual === null ? [NaN, NaN, NaN] : [actual.x, actual.y, actual.z],
        });
      }
    }
  };
  compareCheckpointsAt(0);
  while (ran < ticks) {
    const nextCheckpoint = next < checkpoints.length ? checkpoints[next].tick : ticks;
    const chunk = Math.min(ticksPerStep, ticks - ran, nextCheckpoint - ran);
    await game.stepAsync(chunk);
    ran += chunk;
    compareCheckpointsAt(ran);
  }
  return failures;
}

/** The end-of-replay comparison: hash and the expected Entity's position. */
function compareEnd(
  game: HeadlessGame,
  recording: InputRecording,
): Pick<
  ReplayResult,
  "stateHash" | "endPosition" | "withinTolerance" | "hashMatches" | "entityPositions"
> {
  const stateHash = game.stateHash();
  const expect = recording.expect;
  if (expect === undefined) {
    return {
      stateHash,
      endPosition: null,
      withinTolerance: null,
      hashMatches: null,
      entityPositions: [],
    };
  }
  const endPosition = positionOf(game.world, expect.entity);
  const extra = expect.entities ?? [];
  const entityPositions = extra.map((entry) => positionOf(game.world, entry.entity));
  const extraWithin = extra.every((entry, index) => {
    const position = entityPositions[index];
    return position !== null && within(position, entry.position, expect.tolerance);
  });
  return {
    stateHash,
    endPosition,
    withinTolerance: endPosition !== null &&
      within(endPosition, expect.position, expect.tolerance) && extraWithin,
    hashMatches: expect.stateHash === undefined ? null : stateHash === expect.stateHash,
    entityPositions,
  };
}

/**
 * A copy of the position of the first Entity (ascending id) whose `name.value` is `name`, or of
 * Local Player n's Character for `slot:<n>` (M20 §7.1); null when there is none.
 */
function positionOf(world: World, name: string): Vec3 | null {
  const slot = /^slot:([0-3])$/.exec(name);
  if (slot !== null) {
    const id = localPlayerCharacter(world, Number(slot[1]));
    const position = id === null ? undefined : world.get(id)?.transform?.position;
    return position === undefined ? null : { x: position.x, y: position.y, z: position.z };
  }
  let found: { id: number; position: Readonly<Vec3> } | null = null;
  for (const entity of world.entities) {
    if (entity.name?.value !== name || entity.transform === undefined) continue;
    if (found === null || entity.id < found.id) {
      found = { id: entity.id, position: entity.transform.position };
    }
  }
  return found === null ? null : { x: found.position.x, y: found.position.y, z: found.position.z };
}

/** |actual − expected| <= tolerance on every axis. */
function within(
  actual: Readonly<Vec3>,
  expected: readonly [number, number, number],
  tolerance: number,
): boolean {
  return Math.abs(actual.x - expected[0]) <= tolerance &&
    Math.abs(actual.y - expected[1]) <= tolerance &&
    Math.abs(actual.z - expected[2]) <= tolerance;
}
