/**
 * Local Player types (M20 contract §3.1, §3.4, §4.5, §6, §7.1): slots, devices, the `localPlayers`
 * Resource, the lazy driver seam, the join/leave/device events, per-Player haptics options and the
 * Input Recording v2 types (re-exported from `recording/input_recording.ts`). Types only (plus {@link LOCAL_PLAYER_MAX}); the eager Resource is
 * `local_players_resource.ts`, the driver is in the lazy `@toyart/input/local`.
 *
 * @module
 */

import type { DeviceTargets } from "../devices/device_targets.ts";
import type { GameInput } from "../input_state.ts";

/** A Local Player's slot: 0 is the primary Player (the `input` Resource). */
export type LocalPlayerSlot = 0 | 1 | 2 | 3;

/** Most Local Players on one device. */
export const LOCAL_PLAYER_MAX = 4;

/** The devices a Local Player reads. */
export type LocalPlayerDevice =
  /** Slot 0 while it is the only Player: every device, exactly as M01–M15. */
  | { readonly kind: "any" }
  /** One gamepad, by its index in `navigator.getGamepads()`. */
  | { readonly kind: "gamepad"; readonly pad: number }
  /** The keyboard (and the mouse when `preset` is undefined); `preset` names a keyboard-half Binding Preset. */
  | { readonly kind: "keyboard"; readonly preset?: string }
  /** Touch controls (slot 0 only). */
  | { readonly kind: "touch" }
  /** Replay or injection only: no device adapter (recordings, tests, agents). */
  | { readonly kind: "none" };

/** Whether a Local Player's devices are present. */
export type LocalPlayerState = "active" | "deviceLost";

/** One joined Local Player (read-only view; replaced, not mutated, when it changes). */
export interface LocalPlayer {
  /** The Player's slot (0–3). */
  readonly slot: LocalPlayerSlot;
  /** This Player's Input: Actions, Axes, contexts, Bindings, Active Device, modifiers. Slot 0's is `world.resource("input")`. */
  readonly input: GameInput;
  /** The devices this Player reads. */
  readonly device: LocalPlayerDevice;
  /** Whether those devices are present. */
  readonly state: LocalPlayerState;
  /** The Tick of this Player's first latch (0 for slot 0). */
  readonly joinTick: number;
}

/** The `localPlayers` Resource. */
export interface LocalPlayers {
  /** Most Players allowed at once (1–4; `createGame({ localPlayers: { max } })`). */
  readonly max: number;
  /** Joined Players in slot order. Always contains slot 0. */
  readonly players: readonly LocalPlayer[];
  /** `players.length`. */
  readonly count: number;
  /** The joined Player in `slot`, or null. */
  player(slot: number): LocalPlayer | null;
  /** The Input of `slot`, or null when that slot has not joined. Tick code may call it. */
  input(slot: number): GameInput | null;
  /** Drop-in join is open (default true when max > 1). Frame phases only (TAE3019 inside a Tick). */
  joining: boolean;
  /** Join a Player now (menus, tests, agents). Lowest free slot unless `slot` is given. Fails with TAE3020 when full, the slot is taken or the device is owned. */
  join(device: LocalPlayerDevice, slot?: LocalPlayerSlot): LocalPlayer;
  /** Leave (pause menu). Slot 0 cannot leave (TAE3020). Frame phases only. */
  leave(slot: LocalPlayerSlot): void;
  /** Increments on every join, leave, device change and state change. */
  readonly version: number;
}

/** Implemented by the lazy driver; the eager Resource forwards to it once installed. */
export interface LocalPlayerDriver {
  /** Joined Players in slot order (slot 0 included). */
  readonly players: readonly LocalPlayer[];
  /** Called by `input.poll` after slot 0's pollFrame. */
  pollFrame(): void;
  /** Called by `input.latch` after slot 0's latchTick. */
  latchTick(): void;
  /** Joins a Player (see {@link LocalPlayers.join}). */
  join(device: LocalPlayerDevice, slot?: LocalPlayerSlot): LocalPlayer;
  /** Removes a Player (see {@link LocalPlayers.leave}). */
  leave(slot: LocalPlayerSlot): void;
  /** Detaches every adapter and disposes the slot runtimes of slots 1–3. */
  dispose(): void;
}

/** Options of `installLocalPlayerDriver` (`@toyart/input/local`). */
export interface LocalPlayerDriverOptions {
  /** Most Players at once (2–4). */
  readonly max: number;
  /** Whether drop-in join starts open. */
  readonly joining: boolean;
  /** Whether a right-hand keyboard Player may join (keyboard-half presets). */
  readonly keyboardSplit: boolean;
  /** Device sources; omitted members attach nothing (headless). */
  readonly devices: Partial<
    Pick<DeviceTargets, "keyboard" | "pointer" | "getGamepads" | "keyboardScope">
  >;
}

/** Payload of the `localPlayerJoined` event (Frame phases). */
export interface LocalPlayerJoinedEvent {
  /** The new Player's slot. */
  readonly slot: LocalPlayerSlot;
  /** The devices it reads. */
  readonly device: LocalPlayerDevice;
}

/** Payload of the `localPlayerLeft` event (Frame phases). */
export interface LocalPlayerLeftEvent {
  /** The slot that left. */
  readonly slot: LocalPlayerSlot;
}

/** Payload of the `localPlayerDeviceLost` event (Frame phases). */
export interface LocalPlayerDeviceLostEvent {
  /** The slot whose gamepad disappeared. */
  readonly slot: LocalPlayerSlot;
}

/** Payload of the `localPlayerDeviceRestored` event (Frame phases). */
export interface LocalPlayerDeviceRestoredEvent {
  /** The restored slot. */
  readonly slot: LocalPlayerSlot;
  /** The devices it reads now. */
  readonly device: LocalPlayerDevice;
}

/** Options of `haptics.play` (M20 §6). */
export interface HapticPlayOptions {
  /**
   * Rumble this Local Player's gamepad (0–3, so `playerInput.slot` fits as it is; TAE3008 for any
   * other value); nothing happens when that Player has no gamepad.
   */
  readonly slot?: number;
}

/** The Input Recording v2 types (M20 §7.1) live with the format in `recording/input_recording.ts`. */
export type {
  InputRecording,
  InputRecordingExpect,
  InputRecordingMeta,
  InputRecordingStream,
  RecordedActions,
  RecordedAxes,
  RecordedDevices,
} from "../recording/input_recording.ts";
