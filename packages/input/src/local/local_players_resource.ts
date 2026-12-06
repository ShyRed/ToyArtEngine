/**
 * The eager `localPlayers` Resource (M20 contract §3.1, §3.4): slot 0 is the `input` Resource and
 * every other slot is null until the lazy driver of `@toyart/input/local` is installed. Without a
 * driver (`localPlayers.max` 1) `join` and `leave` fail with TAE3020 and nothing else changes.
 *
 * @module
 */

import { defineResource, type World } from "@toyart/core";
import { isTickPhase } from "../contexts/input_routing.ts";
import { inputErrors } from "../input_errors.ts";
import type { GameInput, PhaseSource } from "../input_state.ts";
import type {
  LocalPlayer,
  LocalPlayerDevice,
  LocalPlayerDriver,
  LocalPlayers,
  LocalPlayerSlot,
} from "./local_player_types.ts";

/**
 * Which devices slot 0's adapters (attached by `attachDevices`) read while the driver runs
 * (M20 §3.3). Every member is called on hot paths and allocates nothing.
 */
export interface Slot0DeviceGate {
  /** Whether slot 0 reads the pad at this `getGamepads()` index. */
  acceptPad(index: number): boolean;
  /** Whether slot 0 reads key downs. */
  acceptKeyboard(): boolean;
  /** Whether slot 0 reads the mouse. */
  acceptMouse(): boolean;
}

/** Why `join` and `leave` fail while no driver is installed. */
const CO_OP_OFF = "local co-op is off: set `localPlayers.max`";

/**
 * The value of the `localPlayers` Resource. Forwards to the driver once one is installed; until
 * then it reports slot 0 only (device `any`, state `active`, joinTick 0).
 */
export class LocalPlayersResource implements LocalPlayers {
  readonly #world: PhaseSource;
  readonly #slot0: readonly LocalPlayer[];
  #driver: LocalPlayerDriver | null = null;
  #max = 1;
  #joining = false;
  #version = 0;
  #slot0LastPad = -1;
  #gate: Slot0DeviceGate | null = null;

  /** `slot0Input` is the `input` Resource. */
  constructor(world: PhaseSource, slot0Input: GameInput) {
    this.#world = world;
    this.#slot0 = Object.freeze([
      Object.freeze(
        {
          slot: 0,
          input: slot0Input,
          device: Object.freeze({ kind: "any" }),
          state: "active",
          joinTick: 0,
        } satisfies LocalPlayer,
      ),
    ]);
  }

  /** Most Players allowed at once (1 until a driver is installed). */
  get max(): number {
    return this.#max;
  }

  /** Joined Players in slot order. Always contains slot 0. */
  get players(): readonly LocalPlayer[] {
    return this.#driver === null ? this.#slot0 : this.#driver.players;
  }

  /** `players.length`. */
  get count(): number {
    return this.players.length;
  }

  /** The joined Player in `slot`, or null (no allocation). */
  player(slot: number): LocalPlayer | null {
    const players = this.players;
    for (let i = 0; i < players.length; i++) {
      if (players[i].slot === slot) return players[i];
    }
    return null;
  }

  /** The Input of `slot`, or null when that slot has not joined. */
  input(slot: number): GameInput | null {
    return this.player(slot)?.input ?? null;
  }

  /** Drop-in join is open. TAE3019 when set inside a Tick phase. */
  get joining(): boolean {
    return this.#joining;
  }

  set joining(value: boolean) {
    this.#assertFramePhase("localPlayers.joining =");
    this.#joining = value;
  }

  /** Joins a Player through the driver; TAE3020 while local co-op is off. */
  join(device: LocalPlayerDevice, slot?: LocalPlayerSlot): LocalPlayer {
    this.#assertFramePhase("localPlayers.join()");
    if (this.#driver === null) {
      throw inputErrors.localPlayerJoinRefused({
        operation: "localPlayers.join()",
        reason: CO_OP_OFF,
      });
    }
    return this.#driver.join(device, slot);
  }

  /** Removes a Player through the driver; TAE3020 while local co-op is off. */
  leave(slot: LocalPlayerSlot): void {
    this.#assertFramePhase("localPlayers.leave()");
    if (this.#driver === null) {
      throw inputErrors.localPlayerJoinRefused({
        operation: "localPlayers.leave()",
        reason: CO_OP_OFF,
      });
    }
    this.#driver.leave(slot);
  }

  /** Increments on every join, leave, device change and state change. */
  get version(): number {
    return this.#version;
  }

  /** The installed driver, or null (`localPlayers.max` 1). Internal: input Systems and the engine. */
  get driver(): LocalPlayerDriver | null {
    return this.#driver;
  }

  /**
   * Installs the lazy driver (internal: `installLocalPlayerDriver`). `max` and `joining` come from
   * the driver options; the version increments.
   */
  installDriver(driver: LocalPlayerDriver, options: { max: number; joining: boolean }): void {
    this.#driver = driver;
    this.#max = options.max;
    this.#joining = options.joining;
    this.#version++;
  }

  /** Records a change of the Player list or a Player's device or state (internal: the driver). */
  markChanged(): void {
    this.#version++;
  }

  /** Removes the driver (internal: `LocalPlayerDriver.dispose`); back to slot 0 alone. */
  uninstallDriver(driver: LocalPlayerDriver): void {
    if (this.#driver !== driver) return;
    this.#driver = null;
    this.#gate = null;
    this.#max = 1;
    this.#joining = false;
    this.#version++;
  }

  // ------------------------------------------------------------ slot 0's devices (M20 §3.3)

  /**
   * The gamepad index slot 0 used last (`attachDevices` reports it), or -1. While slot 0 is `any`
   * it is the pad haptics and the join watcher treat as slot 0's.
   */
  get slot0LastPad(): number {
    return this.#slot0LastPad;
  }

  /** Records the pad slot 0 started using (internal: slot 0's gamepad adapter). */
  noteSlot0Pad(index: number): void {
    this.#slot0LastPad = index;
  }

  /** Installs the driver's gate on slot 0's adapters, or null (every device). Internal. */
  setSlot0Gate(gate: Slot0DeviceGate | null): void {
    this.#gate = gate;
  }

  /** Whether slot 0's gamepad adapter reads the pad at `index` (allocation-free). */
  slot0AcceptsPad(index: number): boolean {
    return this.#gate === null || this.#gate.acceptPad(index);
  }

  /** Whether slot 0's keyboard adapter reads key downs. */
  slot0AcceptsKeyboard(): boolean {
    return this.#gate === null || this.#gate.acceptKeyboard();
  }

  /** Whether slot 0's mouse adapter reads buttons, motion and the wheel. */
  slot0AcceptsMouse(): boolean {
    return this.#gate === null || this.#gate.acceptMouse();
  }

  /**
   * The `getGamepads()` index of `slot`'s gamepad for haptics (M20 §6), or -1 when that Player
   * has no gamepad. Slot 0 while `any` rumbles its last pad when its Active Device is a gamepad.
   */
  padOf(slot: number): number {
    const player = this.player(slot);
    if (player === null || player.state !== "active") return -1;
    const device = player.device;
    if (device.kind === "gamepad") return device.pad;
    if (device.kind === "any" && player.input.device === "gamepad") return this.#slot0LastPad;
    return -1;
  }

  #assertFramePhase(operation: string): void {
    const phase = this.#world.phase;
    if (isTickPhase(phase)) {
      throw inputErrors.localPlayerChangeInsideTick({ operation, phase: phase! });
    }
  }
}

/** The runtime behind the World's `localPlayers` Resource (internal: input Systems, the driver). */
export function localPlayersRuntime(world: World): LocalPlayersResource {
  return world.resource("localPlayers") as LocalPlayersResource;
}

/** Resource "localPlayers"; registered after "input", whose value is slot 0's Input. */
export const LocalPlayersResourceDefinition = defineResource("localPlayers", {
  doc:
    "The Local Players of this device: slot 0 is the input Resource, slots 1–3 join with local co-op.",
  create: (world: World) => new LocalPlayersResource(world, world.resource("input") as GameInput),
});

declare module "@toyart/core" {
  interface ResourceTypes {
    localPlayers: LocalPlayers;
  }
}
