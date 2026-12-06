/**
 * `window.__toyart.localPlayers` (M20 contract §12.4; dev and e2e builds): joins, leaves and
 * injection per Local Player, and the Group Camera's Tick framing, with JSON in and out. Every
 * method forwards to `game.localPlayers` (errors such as TAE3020 surface unchanged and land in
 * `__toyart.errors()`).
 *
 * @module
 */

import type { LocalPlayerDevice, LocalPlayerSlot } from "@toyart/input";
import type { AutomationHost } from "../automation.ts";

/** A device name of {@link LocalPlayersAutomation.join}. */
export type LocalPlayerAutomationDevice =
  | "keyboard"
  | "keyboardRight"
  | "none"
  | { readonly gamepad: number };

/** One joined Local Player as JSON. */
export interface LocalPlayerAutomationEntry {
  slot: number;
  /** "any", "gamepad:<pad>", "keyboard", "keyboard:<preset>", "touch" or "none". */
  device: string;
  /** "active" or "deviceLost". */
  state: string;
  joinTick: number;
  /** The Player Character's Entity id as a string, or null. */
  character: string | null;
}

/** `__toyart.localPlayers`. */
export interface LocalPlayersAutomation {
  /** `localPlayers.max`. */
  readonly max: number;
  /** The joined Local Players in slot order. */
  players(): readonly LocalPlayerAutomationEntry[];
  /**
   * Joins a Local Player (`localPlayers.join`): "keyboard" (whole keyboard), "keyboardRight" (the
   * right-hand half), "none" (injection only) or `{ gamepad: index }`. Returns its slot.
   */
  join(device: LocalPlayerAutomationDevice, slot?: number): number;
  /** `localPlayers.leave(slot)`. */
  leave(slot: number): void;
  /** Injects into a slot's Input like `__toyart.input.press` does for slot 0. */
  press(slot: number, action: string, ticks?: number): void;
  /** Sets a slot's Axis like `__toyart.input.setAxis` (1D: `x` only; 2D: `{ x, y }`). */
  setAxis(slot: number, axis: string, x: number, y?: number, ticks?: number): void;
  /** The published Tick framing, or null while none is published. */
  framing(): { centre: [number, number, number]; distance: number; atLimit: boolean } | null;
}

/** The `localPlayers` member of `__toyart`. */
export interface LocalPlayersAutomationMember {
  readonly localPlayers: LocalPlayersAutomation;
}

/** Builds `__toyart.localPlayers` over the host's Game. */
export function createLocalPlayersAutomation(
  host: AutomationHost,
  guard: <T>(method: string, fn: () => T) => T,
): LocalPlayersAutomationMember {
  const game = host.game;
  const inputOf = (site: string, slot: number) => {
    const input = game.localPlayers.input(slot);
    if (input === null) throw new RangeError(`${site}: Local Player slot ${slot} has not joined`);
    return input;
  };
  const localPlayers: LocalPlayersAutomation = {
    get max() {
      return game.localPlayers.max;
    },
    players: () =>
      guard("localPlayers.players", () =>
        game.localPlayers.players.map((player) => {
          const character = game.localPlayers.character(player.slot);
          return {
            slot: player.slot,
            device: describeDevice(player.device),
            state: player.state,
            joinTick: player.joinTick,
            character: character === null ? null : String(character),
          };
        })),
    join: (device, slot) =>
      guard(
        "localPlayers.join",
        () => game.localPlayers.join(toDevice(device), slot as LocalPlayerSlot | undefined).slot,
      ),
    leave: (slot) =>
      guard("localPlayers.leave", () => game.localPlayers.leave(slot as LocalPlayerSlot)),
    press: (slot, action, ticks) =>
      guard("localPlayers.press", () => {
        const input = inputOf("__toyart.localPlayers.press()", slot);
        input.press(action as never, ticks === undefined ? undefined : { ticks });
      }),
    setAxis: (slot, axis, x, y, ticks) =>
      guard("localPlayers.setAxis", () => {
        const input = inputOf("__toyart.localPlayers.setAxis()", slot);
        const value = y === undefined ? x : { x, y };
        input.setAxis(axis as never, value as never, ticks === undefined ? undefined : { ticks });
      }),
    framing: () =>
      guard("localPlayers.framing", () => {
        const framing = game.world.resource("groupFraming");
        if (framing.tick === null) return null;
        const { centre } = framing;
        return {
          centre: [centre.x, centre.y, centre.z],
          distance: framing.distance,
          atLimit: framing.atLimit,
        };
      }),
  };
  return { localPlayers };
}

/** The `localPlayers.join` device of an automation device name. */
function toDevice(device: LocalPlayerAutomationDevice): LocalPlayerDevice {
  if (device === "keyboard") return { kind: "keyboard" };
  if (device === "keyboardRight") return { kind: "keyboard", preset: "keyboardRightHand" };
  if (device === "none") return { kind: "none" };
  if (typeof device === "object" && device !== null && Number.isInteger(device.gamepad)) {
    return { kind: "gamepad", pad: device.gamepad };
  }
  throw new TypeError(
    `__toyart.localPlayers.join(): unknown device ${
      JSON.stringify(device)
    }; use "keyboard", "keyboardRight", "none" or { gamepad: n }`,
  );
}

/** A Local Player device as one string. */
export function describeDevice(device: LocalPlayerDevice): string {
  switch (device.kind) {
    case "gamepad":
      return `gamepad:${device.pad}`;
    case "keyboard":
      return device.preset === undefined ? "keyboard" : `keyboard:${device.preset}`;
    default:
      return device.kind;
  }
}
