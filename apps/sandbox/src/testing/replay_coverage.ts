/**
 * What a replayed recording exercised (M02 contract §11.2 coverage): replays a recording in a fresh
 * sandbox Game one Tick at a time and collects the jumps, landings, rides, dashes, drop-throughs and
 * camera turns it sees, from the physics events and the Player's `characterState`.
 *
 * Test helper only (no Game code imports it).
 *
 * @module
 */

import type { EntityId, HeadlessGame, InputRecording, Vec3 } from "@toyart/engine";
import { startSandboxGame } from "../../recordings/make_recordings.ts";

/** One `characterJumped` with what the Player stood on in the Tick before. */
export interface JumpRecord {
  readonly tick: number;
  readonly kind: "ground" | "coyote" | "buffered" | "air" | "wall";
  /** Name of the ground before the jump (null in the air). */
  readonly groundBefore: string | null;
  /** characterState.platformVelocity before the jump. */
  readonly platformVelocityBefore: Readonly<Vec3>;
  /** Feet height when the jump started. */
  readonly feetY: number;
  /** True when jump was no longer held in the next Tick while still rising (a tapped jump). */
  tapped: boolean;
}

/** One `characterLanded`. */
export interface LandingRecord {
  readonly tick: number;
  readonly ground: string | null;
  readonly groundIsOneWay: boolean;
  readonly speed: number;
  /** Feet height at the start of the last jump before this landing (NaN without one). */
  readonly jumpFeetY: number;
}

/** Everything {@link replayCoverage} saw. */
export interface ReplayCoverage {
  readonly jumps: JumpRecord[];
  readonly landings: LandingRecord[];
  /** Grounded Ticks per ground Entity name. */
  readonly groundTicks: Map<string, number>;
  /** Times characterState.dropThroughEndTick moved forward (down + jump on a one-way collider). */
  dropThroughs: number;
  /** Times characterState.dashConsumedTick moved forward. */
  dashes: number;
  /** Largest |camera.yawDeg| of the camera named "camera". */
  maxCameraYaw: number;
  /** Ticks for which `tickPredicate` held (Level-specific, e.g. sliding along a wall). */
  predicateTicks: number;
  /** The Game after the replay (still running: stop it). */
  readonly game: HeadlessGame;
}

/** Replays `recording` from a fresh sandbox Game, one Tick at a time, and collects what it did. */
export async function replayCoverage(
  recording: InputRecording,
  tickPredicate: (game: HeadlessGame) => boolean = () => false,
): Promise<ReplayCoverage> {
  const game = await startSandboxGame(recording.meta.level ?? "");
  const player = game.world.findByName("player");
  if (player?.characterState === undefined || player.transform === undefined) {
    throw new Error("the recording's Level has no Character Controller named player");
  }
  const state = player.characterState;
  const name = (id: EntityId | null) =>
    id === null ? null : game.world.get(id)?.name?.value ?? `#${id}`;
  const oneWay = (id: EntityId | null) =>
    id !== null && game.world.get(id)?.collider?.oneWay === true;
  const jumped = game.events.reader("characterJumped");
  const landed = game.events.reader("characterLanded");
  const coverage: ReplayCoverage = {
    jumps: [],
    landings: [],
    groundTicks: new Map(),
    dropThroughs: 0,
    dashes: 0,
    maxCameraYaw: 0,
    predicateTicks: 0,
    game,
  };
  let lastJumpFeetY = Number.NaN;
  game.input.replay(recording);
  while (game.time.tick < recording.ticks) {
    const groundBefore = state.grounded ? name(state.ground) : null;
    const platformVelocityBefore = { ...state.platformVelocity };
    const dropThroughBefore = state.dropThroughEndTick;
    const dashBefore = state.dashConsumedTick;
    const previousJump = coverage.jumps.at(-1);
    game.step(1);
    const tick = game.time.tick - 1;
    if (previousJump?.tick === tick - 1 && !player.characterIntent!.jump && state.velocity.y > 0) {
      previousJump.tapped = true;
    }
    for (const event of jumped.read()) {
      lastJumpFeetY = player.transform.position.y - player.characterController!.height / 2;
      coverage.jumps.push({
        tick,
        kind: event.kind,
        groundBefore,
        platformVelocityBefore,
        feetY: lastJumpFeetY,
        tapped: false,
      });
    }
    for (const event of landed.read()) {
      coverage.landings.push({
        tick,
        ground: name(event.ground),
        groundIsOneWay: oneWay(event.ground),
        speed: event.speed,
        jumpFeetY: lastJumpFeetY,
      });
    }
    if (state.grounded) {
      const ground = name(state.ground) ?? "(none)";
      coverage.groundTicks.set(ground, (coverage.groundTicks.get(ground) ?? 0) + 1);
    }
    if (state.dropThroughEndTick > dropThroughBefore) coverage.dropThroughs += 1;
    if (state.dashConsumedTick > dashBefore) coverage.dashes += 1;
    const yaw = Math.abs(game.world.findByName("camera")?.camera?.yawDeg ?? 0);
    coverage.maxCameraYaw = Math.max(coverage.maxCameraYaw, yaw);
    if (tickPredicate(game)) coverage.predicateTicks += 1;
  }
  return coverage;
}
