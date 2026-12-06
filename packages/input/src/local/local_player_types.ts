/**
 * Local Player types (M20 contract §3.1, §3.4, §4.5, §6, §7.1): slots, devices, the `localPlayers`
 * Resource, the lazy driver seam, the join/leave/device events, per-Player haptics options and the
 * Input Recording v2 document. Types only (plus {@link LOCAL_PLAYER_MAX}); the eager Resource is
 * `local_players_resource.ts`, the driver is in the lazy `@toyart/input/local`.
 *
 * @module
 */

import type { DeviceTargets } from "../devices/device_targets.ts";
import type { GameInput } from "../input_state.ts";
import type { InputRecording } from "../recording/input_recording.ts";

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
  /** Rumble this Local Player's gamepad; nothing happens when that Player has no gamepad. */
  readonly slot?: LocalPlayerSlot;
}

/** The `meta` block of an Input Recording (unchanged from v1). */
export type InputRecordingMeta = InputRecording["meta"];
/** Per Action: entries [tick, flags] or [tick, flags, value] (v1 encoding). */
export type RecordedActions = InputRecording["actions"];
/** Per Axis: entries [tick, x, y] (2D) or [tick, v] (1D) (v1 encoding). */
export type RecordedAxes = InputRecording["axes"];
/** `Input.tickDevice` changes: entries [tick, device] (v1 encoding). */
export type RecordedDevices = InputRecording["devices"];

/** Regression expectations of a v2 recording: v1's plus the extra Player Characters. */
export type InputRecordingExpect = NonNullable<InputRecording["expect"]> & {
  /** Extra Player Characters, by `slot:<n>` in place of a Stable ID. */
  readonly entities?: readonly {
    readonly entity: string;
    readonly position: readonly [number, number, number];
  }[];
};

/** One extra Local Player's stream in an Input Recording v2. */
export interface InputRecordingStream {
  /** The extra Player's slot. */
  readonly slot: 1 | 2 | 3;
  /** The Tick of this Player's first latch. */
  readonly joinTick: number;
  /** The Tick after its last latch; omitted when it stayed to the end. */
  readonly leaveTick?: number;
  /** This slot's Actions. */
  readonly actions: RecordedActions;
  /** This slot's Axes. */
  readonly axes: RecordedAxes;
  /** This slot's Tick device changes. */
  readonly devices: RecordedDevices;
}

/**
 * Input Recording format version 2 (M20 §7.1): the top-level streams are slot 0, `localPlayers`
 * adds one stream per extra slot. Named `InputRecordingV2` until the recording stream makes
 * `parseInputRecording` return version 2 and takes over the `InputRecording` name.
 */
export interface InputRecordingV2 {
  /** Always "toyart-input-recording". */
  readonly format: "toyart-input-recording";
  /** Format version 2 (version 1 migrates without changes). */
  readonly version: 2;
  /** Ticks per second the recording was made at. */
  readonly tickRate: number;
  /** Number of Ticks recorded. */
  readonly ticks: number;
  /** Context for replay harnesses. */
  readonly meta: InputRecordingMeta;
  /** Slot 0's stream (unchanged from v1). */
  readonly actions: RecordedActions;
  /** Slot 0's Axes. */
  readonly axes: RecordedAxes;
  /** Slot 0's Tick device changes. */
  readonly devices: RecordedDevices;
  /** One stream per extra Local Player, in join order. Omitted when there are none. */
  readonly localPlayers?: readonly InputRecordingStream[];
  /** Optional regression expectations, written by `deno task recordings`. */
  readonly expect?: InputRecordingExpect;
}
