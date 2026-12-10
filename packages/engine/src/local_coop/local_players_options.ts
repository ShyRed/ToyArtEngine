/**
 * Local co-op options (M20 contract §12.1): `createGame({ localPlayers })` and
 * `defineProject({ localPlayers })`, merged per field (createGame wins), checked here (TAE9030).
 * With `max` 1 (the default) local co-op is off and nothing of the co-op runtime loads.
 *
 * Eager: types and the check only.
 *
 * @module
 */

import { engineErrors } from "../engine_errors.ts";

/** What a Lost Player's Device Loss does (M20 §4.4). */
export type DeviceLostPolicy = "pausePlayer" | "pauseGame";

/** Local co-op options of `createGame` and `defineProject` (M20 §12.1). */
export interface LocalPlayersOptions {
  /** Most Local Players (1–4). Default 1: local co-op off, nothing loads. */
  readonly max?: number;
  /** Drop-in join open from the start. Default true when max > 1. */
  readonly joining?: boolean;
  /** Allow two Players on one keyboard (left and right halves). Default true. */
  readonly keyboardSplit?: boolean;
  /**
   * What a Device Loss does (§4.4): "pausePlayer" (default: neutral intent and a prompt in that
   * Player's HUD panel) or "pauseGame" (holds Ticks with a modal prompt).
   */
  readonly deviceLost?: DeviceLostPolicy;
  /** The Player Character Prefab (Asset ID) for joined slots (§9.2). */
  readonly prefab?: string;
  /** Off-screen arrows for Players outside the view (§10.3). Default true. */
  readonly arrows?: boolean;
  /** "P2" badges above each Local Player Character (§10.4). Default true. */
  readonly badges?: boolean;
}

/** {@link LocalPlayersOptions} with every default applied. */
export interface ResolvedLocalPlayersOptions {
  readonly max: number;
  readonly joining: boolean;
  readonly keyboardSplit: boolean;
  readonly deviceLost: DeviceLostPolicy;
  /** null: the Project's `multiplayer.playerPrefab`, else slot 0's Prefab (§9.2). */
  readonly prefab: string | null;
  readonly arrows: boolean;
  readonly badges: boolean;
}

/** The options of a Game without local co-op. */
export const LOCAL_CO_OP_OFF: ResolvedLocalPlayersOptions = /* @__PURE__ */ Object.freeze({
  max: 1,
  joining: false,
  keyboardSplit: true,
  deviceLost: "pausePlayer",
  prefab: null,
  arrows: true,
  badges: true,
});

const BOOLEAN_FIELDS = ["joining", "keyboardSplit", "arrows", "badges"] as const;

/**
 * Merges the Project's and the Game's options per field (`game` wins) and checks them: TAE9030
 * for `max` outside the integers 1–4, a switch that is not a boolean, an unknown `deviceLost` or
 * a `prefab` that is not a non-empty string.
 */
export function resolveLocalPlayersOptions(
  project: LocalPlayersOptions | undefined,
  game: LocalPlayersOptions | undefined,
): ResolvedLocalPlayersOptions {
  for (const options of [project, game]) {
    if (options !== undefined && (typeof options !== "object" || options === null)) {
      throw engineErrors.invalidLocalCoopOption({
        option: "(the options object)",
        value: describe(options),
        expected: "an object",
      });
    }
  }
  const merged: LocalPlayersOptions = { ...project, ...game };
  const max = merged.max ?? 1;
  if (!Number.isInteger(max) || max < 1 || max > 4) {
    throw engineErrors.invalidLocalCoopOption({
      option: "max",
      value: describe(max),
      expected: "an integer from 1 to 4",
    });
  }
  for (const key of BOOLEAN_FIELDS) {
    const value: unknown = merged[key];
    if (value !== undefined && typeof value !== "boolean") {
      throw engineErrors.invalidLocalCoopOption({
        option: key,
        value: describe(value),
        expected: "a boolean",
      });
    }
  }
  const deviceLost: unknown = merged.deviceLost ?? "pausePlayer";
  if (deviceLost !== "pausePlayer" && deviceLost !== "pauseGame") {
    throw engineErrors.invalidLocalCoopOption({
      option: "deviceLost",
      value: describe(deviceLost),
      expected: '"pausePlayer" or "pauseGame"',
    });
  }
  const prefab: unknown = merged.prefab;
  if (prefab !== undefined && (typeof prefab !== "string" || prefab === "")) {
    throw engineErrors.invalidLocalCoopOption({
      option: "prefab",
      value: describe(prefab),
      expected: "a Prefab Asset ID (a non-empty string)",
    });
  }
  return {
    max,
    joining: max > 1 && (merged.joining ?? true),
    keyboardSplit: merged.keyboardSplit ?? true,
    deviceLost,
    prefab: (prefab as string | undefined) ?? null,
    arrows: merged.arrows ?? true,
    badges: merged.badges ?? true,
  };
}

/** A short description of a bad value for the error text. */
function describe(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (value === null) return "null";
  if (typeof value === "object") return Array.isArray(value) ? "an array" : "an object";
  return String(value);
}
