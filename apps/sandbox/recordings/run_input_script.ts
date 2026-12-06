/**
 * Scripted input for the sandbox recordings (M02 contract §11.2): a script is a list of readable
 * steps ("run right until airborne", "hold jump for 14 Ticks", "walk to the lift"), and
 * {@link runInputScript} plays one in a headless Game through `game.input` injections, one Tick at
 * a time.
 *
 * A step holds the `move` (and `look`) Axis every Tick it runs, presses `jump` / `dash` in its first
 * Tick, and ends after `ticks` Ticks or as soon as `until` holds (checked after each Tick). Steps
 * can react to the Level (wait for a platform, stop at a ledge), so a script stays readable while
 * the recording it produces is exact: the recording stores the latched input of every Tick, not the
 * script.
 *
 * Co-op scripts (M20 §13.1) join Local Player 2 on device `none` before a step (`joinPlayer2`) and
 * hold its `move` Axis with `movePlayer2`, injected into `localPlayers.input(1)`. The Player of a
 * Level document has no `name`, so a script finds Player 1 by name `player` or, failing that, as
 * Local Player 0's Character.
 *
 * @module
 */

import {
  clamp,
  type Entity,
  type EntityWith,
  type HeadlessGame,
  localPlayerCharacter,
  usedCameraYawDeg,
  type Vec2,
} from "@toyart/engine";

/** The Player Entity a script drives (named "player" in every sandbox physics Level). */
export type ScriptPlayer = EntityWith<"transform" | "characterState" | "characterIntent">;

/** What step callbacks see after each Tick. */
export interface ScriptView {
  readonly game: HeadlessGame;
  readonly player: ScriptPlayer;
  /** Local Player 2's Character (co-op scripts; a thrown error while it has none). */
  readonly player2: ScriptPlayer;
  /** Ticks this step has run so far (1 after its first Tick). */
  readonly stepTicks: number;
  /** The live Entity named `name` (platforms, caps), or a thrown error naming it. */
  entity(name: string): Entity;
}

/** One readable step of an input script. */
export interface ScriptStep {
  /** What the step does, in words (shown when it fails). */
  readonly note: string;
  /** The move Axis for every Tick of the step: fixed, or computed before each Tick. Default 0, 0. */
  readonly move?: Vec2 | ((view: ScriptView) => Vec2);
  /** The look Axis for every Tick of the step (pixels per Tick, like a mouse). Default none. */
  readonly look?: Vec2;
  /** Press jump in the step's first Tick and hold it this many Ticks (1 = a tap). */
  readonly jump?: number;
  /** Press dash in the step's first Tick. */
  readonly dash?: boolean;
  /** Join Local Player 2 on device `none` before the step's first Tick (co-op scripts). */
  readonly joinPlayer2?: boolean;
  /** Local Player 2's move Axis for every Tick of the step (fixed or computed). Default none. */
  readonly movePlayer2?: Vec2 | ((view: ScriptView) => Vec2);
  /** End the step as soon as this holds after a Tick. */
  readonly until?: (view: ScriptView) => boolean;
  /** Without `until`: the step's length. With `until`: the most Ticks it may take (default 600). */
  readonly ticks?: number;
}

/** A named script for one Level. */
export interface InputScript {
  /** Level name (the recording's `meta.level`). */
  readonly level: string;
  /** Recording file stem under `apps/sandbox/recordings/` (`<file>.input.json`). */
  readonly file: string;
  /** One line for the recording's `meta.note`. */
  readonly note: string;
  /**
   * The Entities whose end positions the recording's `expect` holds: the first is `expect.entity`
   * (and its checkpoints), the rest go to `expect.entities`. `slot:<n>` names Local Player n's
   * Character. Default `["player"]`.
   */
  readonly expectEntities?: readonly string[];
  readonly steps: readonly ScriptStep[];
}

/** One step's Tick span, for logs and coverage checks. */
export interface StepSpan {
  readonly note: string;
  readonly fromTick: number;
  readonly toTick: number;
}

/** Called after every Tick the script runs, with the index of the step that ran it. */
export type TickObserver = (game: HeadlessGame, player: ScriptPlayer, stepIndex: number) => void;

const ZERO: Vec2 = { x: 0, y: 0 };

/** Player 1 (named `player`, else Local Player 0's Character) or, for `slot` 1, Player 2. */
function findPlayer(game: HeadlessGame, slot: 0 | 1 = 0): ScriptPlayer {
  const named = slot === 0 ? game.world.findByName("player") : undefined;
  const id = named === undefined ? localPlayerCharacter(game.world, slot) : named.id;
  const player = id === null ? undefined : game.world.get(id);
  if (
    player === undefined || player.transform === undefined ||
    player.characterState === undefined || player.characterIntent === undefined
  ) {
    throw new Error(`input script: the Level has no Character Controller for Player ${slot + 1}`);
  }
  return player as ScriptPlayer;
}

function describe(player: ScriptPlayer): string {
  const p = player.transform.position;
  const s = player.characterState;
  return `player at (${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)}), mode ${s.mode}, ` +
    `grounded ${s.grounded}, velocity (${s.velocity.x.toFixed(2)}, ${s.velocity.y.toFixed(2)}, ` +
    `${s.velocity.z.toFixed(2)})`;
}

/**
 * Plays `script` in `game` (started, with the script's Level loaded) from the current Tick. Throws
 * when a step's `until` does not hold within its `ticks`, naming the step and the Player's state.
 * Returns the Tick span of every step.
 */
export function runInputScript(
  game: HeadlessGame,
  script: InputScript,
  observe?: TickObserver,
): StepSpan[] {
  const spans: StepSpan[] = [];
  // Injected presses still held: pressing again while held would not be a new press.
  let jumpHeldUntil = -1;
  for (const [stepIndex, step] of script.steps.entries()) {
    const fromTick = game.time.tick;
    const limit = step.ticks ?? (step.until === undefined ? 1 : 600);
    let stepTicks = 0;
    const view: ScriptView = {
      game,
      get player() {
        return findPlayer(game);
      },
      get player2() {
        return findPlayer(game, 1);
      },
      get stepTicks() {
        return stepTicks;
      },
      entity(name) {
        const found = game.world.findByName(name);
        if (found === undefined) throw new Error(`input script: no Entity named ${name}`);
        return found;
      },
    };
    let done = false;
    while (!done) {
      if (stepTicks === 0) {
        if (step.joinPlayer2 === true) game.localPlayers.join({ kind: "none" }, 1);
        if (step.jump !== undefined) {
          if (game.time.tick < jumpHeldUntil) {
            throw new Error(
              `input script ${script.file}: step "${step.note}" presses jump while an earlier step ` +
                `still holds it (until Tick ${jumpHeldUntil}); shorten that hold`,
            );
          }
          game.input.press("jump", { ticks: step.jump });
          jumpHeldUntil = game.time.tick + step.jump;
        }
        if (step.dash === true) game.input.press("dash", { ticks: 1 });
      }
      const move = typeof step.move === "function" ? step.move(view) : step.move ?? ZERO;
      game.input.setAxis("move", { x: move.x, y: move.y }, { ticks: 1 });
      if (step.look !== undefined) game.input.setAxis("look", { ...step.look }, { ticks: 1 });
      if (step.movePlayer2 !== undefined) {
        const move2 = typeof step.movePlayer2 === "function"
          ? step.movePlayer2(view)
          : step.movePlayer2;
        const input2 = game.localPlayers.input(1);
        if (input2 === null) {
          throw new Error(
            `input script ${script.file}: step "${step.note}" moves Player 2 before it joined`,
          );
        }
        input2.setAxis("move", { x: move2.x, y: move2.y }, { ticks: 1 });
      }
      game.step(1);
      stepTicks += 1;
      observe?.(game, view.player, stepIndex);
      if (step.until !== undefined && step.until(view)) done = true;
      else if (stepTicks >= limit) {
        if (step.until !== undefined) {
          throw new Error(
            `input script ${script.file}: step "${step.note}" did not finish within ${limit} Ticks ` +
              `(Tick ${game.time.tick}); ${describe(view.player)}`,
          );
        }
        done = true;
      }
    }
    spans.push({ note: step.note, fromTick, toTick: game.time.tick });
  }
  return spans;
}

/**
 * A move Axis toward World Position `x` along the platformer's X axis that slows down within
 * `brake` meters, so the Player stops on the spot.
 */
export function walkToX(x: number, brake = 0.5): (view: ScriptView) => Vec2 {
  return ({ player }) => ({ x: clamp((x - player.transform.position.x) / brake, -1, 1), y: 0 });
}

/**
 * A move Axis toward World Position (`x`, `z`) on the ground plane, in the frame of the used
 * camera (planar modes: `characterIntent.moveYawDeg` is the camera yaw), slowing down within
 * `brake` meters.
 */
export function walkTo(x: number, z: number, brake = 0.6): (view: ScriptView) => Vec2 {
  return ({ game, player }) => {
    const dx = x - player.transform.position.x;
    const dz = z - player.transform.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-6) return ZERO;
    const speed = Math.min(1, distance / brake);
    const wx = (dx / distance) * speed;
    const wz = (dz / distance) * speed;
    // Inverse of the controller's wish rotation: right = (cos, -sin), forward = (-sin, -cos).
    const yaw = (usedCameraYawDeg(game.world) * Math.PI) / 180;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    return { x: cos * wx - sin * wz, y: -sin * wx - cos * wz };
  };
}

/** True when the Player is within `radius` meters of (`x`, `z`) on the ground plane and nearly still. */
export function arrivedAt(x: number, z: number, radius = 0.15): (view: ScriptView) => boolean {
  return ({ player }) => {
    const p = player.transform.position;
    const v = player.characterState.velocity;
    return Math.hypot(p.x - x, p.z - z) < radius && Math.hypot(v.x, v.z) < 0.5;
  };
}

/** True when the Player stands on the Entity named `name`. */
export function standingOn(name: string): (view: ScriptView) => boolean {
  return (view) => {
    const state = view.player.characterState;
    return state.grounded && state.ground === view.entity(name).id;
  };
}
