/**
 * The Local Player driver (M20 §3, §4.1–§4.3, §7.3, §7.4): composes the device assignment, one
 * {@link SlotRuntime} per extra Player, the join watcher, device loss, the keyboard split and the
 * recording streams behind the {@link LocalPlayerDriver} seam of the eager `localPlayers` Resource.
 *
 * Per `input.poll` (after slot 0's poll): lost pads → poll the extra Inputs in slot order → join
 * buttons on unowned pads (restore a lost Player, else join a new one) → join keys. Per
 * `input.latch` (after slot 0's latch): replay joins and leaves → latch the extra Inputs in slot
 * order → stamp recording streams → drop the runtimes of Players who left.
 *
 * Steady-state polls and latches allocate nothing; joins, leaves, losses and restores may.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { GamepadLike } from "../devices/device_targets.ts";
import { GAMEPAD_BUTTONS } from "../devices/gamepad.ts";
import { inputErrors } from "../input_errors.ts";
import type { InputRuntime } from "../input_runtime.ts";
import type { InputRecording, InputRecordingStream } from "../recording/input_recording.ts";
import type { RecordingStreamHost } from "../recording/stream_host.ts";
import { ANY_DEVICE, DeviceAssignment, KEYBOARD_RIGHT_PRESET } from "./device_assignment.ts";
import { nextLostSlot, restoreSlotFor } from "./device_loss.ts";
import { JoinWatcher } from "./join_watcher.ts";
import { KeyboardSplit } from "./keyboard_split.ts";
import {
  LOCAL_PLAYER_MAX,
  type LocalPlayer,
  type LocalPlayerDevice,
  type LocalPlayerDriver,
  type LocalPlayerDriverOptions,
  type LocalPlayerSlot,
} from "./local_player_types.ts";
import type { LocalPlayersResource, Slot0DeviceGate } from "./local_players_resource.ts";
import { freezeDevice, joinKeyDevice } from "./local_player_devices.ts";
import { SlotRuntime, suppressButton } from "./slot_runtime.ts";
import { StreamRecorder } from "./stream_recorder.ts";
import { StreamReplayer, type StreamReplayHost } from "./stream_replayer.ts";

const NO_PADS: readonly (GamepadLike | null)[] = /* @__PURE__ */ Object.freeze([]);

/** The driver `installLocalPlayerDriver` installs (internal: use the `localPlayers` Resource). */
export class LocalPlayerDriverRuntime
  implements LocalPlayerDriver, RecordingStreamHost, StreamReplayHost, Slot0DeviceGate {
  /** Most Players at once (2–4). */
  readonly max: number;
  readonly #world: World;
  readonly #resource: LocalPlayersResource;
  readonly #slot0: InputRuntime;
  readonly #options: LocalPlayerDriverOptions;
  readonly #assignment = new DeviceAssignment();
  readonly #slots: (SlotRuntime | null)[] = new Array(LOCAL_PLAYER_MAX).fill(null);
  readonly #joinTicks: number[] = new Array(LOCAL_PLAYER_MAX).fill(0);
  readonly #watcher: JoinWatcher;
  readonly #split = new KeyboardSplit();
  readonly #recorder = new StreamRecorder();
  readonly #replayer: StreamReplayer;
  #leftRuntimes: SlotRuntime[] = [];
  #players: readonly LocalPlayer[] = [];
  #polling = false;

  /** Internal: `installLocalPlayerDriver` builds it and installs it into the Resource. */
  constructor(
    world: World,
    resource: LocalPlayersResource,
    slot0: InputRuntime,
    options: LocalPlayerDriverOptions,
  ) {
    this.max = options.max;
    this.#world = world;
    this.#resource = resource;
    this.#slot0 = slot0;
    this.#options = options;
    this.#watcher = new JoinWatcher(options.devices.keyboard, options.devices.keyboardScope);
    this.#replayer = new StreamReplayer(this);
    this.#rebuildPlayers();
  }

  /** Joined Players in slot order (slot 0 included). */
  get players(): readonly LocalPlayer[] {
    return this.#players;
  }

  // ------------------------------------------------------------------ Systems

  /** `input.poll`, after slot 0's poll: loss, the extra Inputs, joins and restores. */
  pollFrame(): void {
    const pads = this.#options.devices.getGamepads?.() ?? NO_PADS;
    for (let slot = nextLostSlot(this.#assignment, pads); slot >= 0;) {
      this.#lose(slot as LocalPlayerSlot);
      slot = nextLostSlot(this.#assignment, pads);
    }
    for (let slot = 1; slot < LOCAL_PLAYER_MAX; slot++) this.#slots[slot]?.input.pollFrame();
    const watcher = this.#watcher;
    watcher.update(pads);
    this.#polling = true;
    try {
      for (let pad = 0; pad < watcher.padCount; pad++) {
        const button = watcher.risingButton(pad);
        if (button >= 0) this.#onJoinButton(pad, button);
      }
      for (let i = 0; i < watcher.keyCount; i++) this.#onJoinKey(watcher.key(i));
    } finally {
      this.#polling = false;
      watcher.clearKeys();
    }
  }

  /** `input.latch`, after slot 0's latch: replay joins/leaves, the extra Inputs, streams. */
  latchTick(): void {
    this.#replayer.beforeLatch();
    for (let slot = 1; slot < LOCAL_PLAYER_MAX; slot++) this.#slots[slot]?.input.latchTick();
    this.#recorder.afterLatch();
    if (this.#leftRuntimes.length > 0) this.#leftRuntimes = [];
  }

  // ------------------------------------------------------------------ join and leave

  /** Joins a Player (see `LocalPlayers.join`); TAE3020 when refused. */
  join(device: LocalPlayerDevice, slot?: LocalPlayerSlot): LocalPlayer {
    const target = this.#pickSlot(slot);
    const reason = this.#assignment.refusal(
      device,
      target,
      this.#slot0DeviceAfterJoin(),
      this.#options.keyboardSplit,
    );
    if (reason !== null) refuse("localPlayers.join()", reason);
    this.#joinNow(freezeDevice(device), target as LocalPlayerSlot, -1);
    return this.#resource.player(target)!;
  }

  /** Removes a Player (see `LocalPlayers.leave`); TAE3020 for slot 0 or an unjoined slot. */
  leave(slot: LocalPlayerSlot): void {
    if (slot === 0) refuse("localPlayers.leave()", "Player 1 (slot 0) cannot leave");
    if (this.#slots[slot] === null || this.#slots[slot] === undefined) {
      refuse("localPlayers.leave()", `slot ${String(slot)} has not joined`);
    }
    this.#leaveNow(slot);
  }

  /** Detaches every adapter, drops the extra Inputs and uninstalls from the Resource. */
  dispose(): void {
    for (let slot = 1; slot < LOCAL_PLAYER_MAX; slot++) this.#slots[slot]?.detach();
    this.#slots.fill(null);
    this.#watcher.dispose();
    this.#slot0.setStreamHost(null);
    this.#resource.uninstallDriver(this);
  }

  // ------------------------------------------------------------------ Slot0DeviceGate (§3.3)

  /** Whether slot 0's gamepad adapter reads the pad at `index`. */
  acceptPad(index: number): boolean {
    const device = this.#assignment.device(0);
    if (device === null) return false;
    if (device.kind === "gamepad") return device.pad === index && !this.#assignment.isLost(0);
    if (device.kind !== "any") return false;
    // Alone with joins closed: every pad (M01–M15). With joins open: only slot 0's own pad, so
    // a press on another pad joins a Player instead of driving slot 0 (§4.1 rule 1).
    if (!this.#joinOpen()) return true;
    return this.#assignment.slot0ClaimsPad(index, this.#slot0.device, this.#resource.slot0LastPad);
  }

  /** Whether slot 0's keyboard adapter reads key downs. */
  acceptKeyboard(): boolean {
    const kind = this.#assignment.device(0)?.kind;
    if (kind === "keyboard") return true;
    if (kind !== "any") return false;
    // Like pads: with joins open, the keyboard is slot 0's only while it plays on it (or has
    // used nothing yet); otherwise a menuConfirm key joins a keyboard Player (§4.1 rule 2).
    return !this.#joinOpen() || this.#assignment.slot0ClaimsKeyboard(this.#slot0.device);
  }

  /** Whether slot 0's mouse adapter reads the mouse. */
  acceptMouse(): boolean {
    const device = this.#assignment.device(0);
    return device?.kind === "any" || (device?.kind === "keyboard" && device.preset === undefined);
  }

  // ------------------------------------------------------------------ RecordingStreamHost (§7.3)

  /** Slot 0 started recording: one stream per extra Player. */
  startRecording(): void {
    const joined: { slot: LocalPlayerSlot; input: InputRuntime }[] = [];
    for (let slot = 1; slot < LOCAL_PLAYER_MAX; slot++) {
      const runtime = this.#slots[slot];
      if (runtime !== null) joined.push({ slot: runtime.slot, input: runtime.input });
    }
    this.#recorder.start(joined);
  }

  /** Slot 0 stopped recording: the streams in join order. */
  stopRecording(): readonly InputRecordingStream[] {
    return this.#recorder.stop();
  }

  /** TAE3007/TAE3006 when the recording's streams cannot replay here. */
  checkReplay(recording: InputRecording): void {
    this.#replayer.check(recording, this.#slot0);
  }

  /** Slot 0 started replaying: play the streams from the next latch. */
  startReplay(recording: InputRecording): void {
    this.#replayer.start(recording);
  }

  /** Slot 0's replay stopped early. */
  stopReplay(): void {
    this.#replayer.stop((slot) => this.#slots[slot]?.input ?? null);
  }

  // ------------------------------------------------------------------ StreamReplayHost (§7.4)

  /** True when `slot` has joined. */
  isJoined(slot: LocalPlayerSlot): boolean {
    return this.#assignment.device(slot) !== null;
  }

  /** Joins `slot` with `{ kind: "none" }` inside `input.latch`. */
  joinForReplay(slot: LocalPlayerSlot): InputRuntime {
    this.#joinNow(Object.freeze({ kind: "none" }), slot, -1);
    return this.#slots[slot]!.input;
  }

  /** Removes `slot` inside `input.latch`. */
  leaveForReplay(slot: LocalPlayerSlot): void {
    this.#leaveNow(slot);
  }

  // ------------------------------------------------------------------ internals

  /** Joins are open: `joining`, a free slot and no lost Player. */
  #joinOpen(): boolean {
    return this.#resource.joining && this.#assignment.count < this.max &&
      this.#assignment.lowestLostSlot() < 0 && this.#lowestFreeSlot() >= 0;
  }

  /** The lowest unjoined slot below `max` that no replay reserves, or -1. */
  #lowestFreeSlot(): number {
    for (let slot = 1; slot < this.max; slot++) {
      if (this.#slots[slot] === null && !this.#replayer.reserves(slot)) return slot;
    }
    return -1;
  }

  /** The slot a `join()` takes; TAE3020 when it is not free. */
  #pickSlot(slot: LocalPlayerSlot | undefined): number {
    if (slot === undefined) {
      const free = this.#lowestFreeSlot();
      if (free < 0) refuse("localPlayers.join()", `every slot is taken (max ${this.max})`);
      return free;
    }
    if (slot === 0) refuse("localPlayers.join()", "Player 1 (slot 0) is always joined");
    if (!Number.isInteger(slot) || slot < 1 || slot >= this.max) {
      refuse("localPlayers.join()", `slot ${String(slot)} is not between 1 and ${this.max - 1}`);
    }
    if (this.#slots[slot] !== null) refuse("localPlayers.join()", `slot ${slot} is taken`);
    if (this.#replayer.reserves(slot)) {
      refuse("localPlayers.join()", `slot ${slot} is reserved by a running replay`);
    }
    return slot;
  }

  /** What slot 0 holds once another Player joins: its device, or its pinned device when `any`. */
  #slot0DeviceAfterJoin(): LocalPlayerDevice {
    const device = this.#assignment.device(0) ?? ANY_DEVICE;
    if (device.kind !== "any") return device;
    return DeviceAssignment.pinnedDevice(this.#slot0.device, this.#resource.slot0LastPad);
  }

  /** A join button went down on the pad at `pad` (§4.1 rule 1, §4.3 restore). */
  #onJoinButton(pad: number, button: number): void {
    const assignment = this.#assignment;
    const lost = restoreSlotFor(assignment, pad);
    if (lost >= 0) {
      this.#restore(lost as LocalPlayerSlot, pad, button);
      return;
    }
    if (assignment.padOwner(pad) >= 0) return;
    if (assignment.slot0ClaimsPad(pad, this.#slot0.device, this.#resource.slot0LastPad)) return;
    if (!this.#joinOpen()) return;
    this.#joinNow(freezeDevice({ kind: "gamepad", pad }), this.#lowestFreeSlot(), button);
  }

  /** A key went down (§4.1 rules 2 and 3). */
  #onJoinKey(code: string): void {
    if (!this.#joinOpen()) return;
    const device = joinKeyDevice(code, {
      assignment: this.#assignment,
      slot0: this.#slot0,
      keyboardSplit: this.#options.keyboardSplit,
    });
    if (device !== null) this.#joinNow(device, this.#lowestFreeSlot(), -1);
  }

  /** Adds a Player (checked): pins slot 0, halves the keyboard holder, attaches, emits. */
  #joinNow(device: LocalPlayerDevice, slot: number, joinButton: number): void {
    const target = slot as LocalPlayerSlot;
    const assignment = this.#assignment;
    if (assignment.device(0)?.kind === "any") assignment.set(0, this.#slot0DeviceAfterJoin());
    if (device.kind === "keyboard" && device.preset === KEYBOARD_RIGHT_PRESET) {
      this.#halveKeyboardHolder();
    }
    const runtime = new SlotRuntime(this.#world, target, this.#slot0, assignment, {
      ...this.#options.devices,
    });
    assignment.set(target, device);
    this.#slots[target] = runtime;
    this.#joinTicks[target] = this.#world.resource("time").tick;
    runtime.attach(device);
    if (joinButton >= 0) runtime.suppressJoinButton(joinButton);
    this.#recorder.join(target, runtime.input);
    this.#changed();
    this.#world.events.emit("localPlayerJoined", { slot: target, device });
    if (this.#polling) runtime.input.pollFrame();
  }

  /** The whole-keyboard holder gets the left half (keyboard split). */
  #halveKeyboardHolder(): void {
    const holder = this.#assignment.wholeKeyboardSlot();
    if (holder < 0) return;
    const half = freezeDevice({ kind: "keyboard", preset: "keyboardLeftHand" });
    this.#split.halve(holder, this.#inputOf(holder)!);
    this.#assignment.set(holder as LocalPlayerSlot, half);
    this.#slots[holder]?.attach(half);
  }

  /** Removes a Player: releases, detaches, frees devices, restores the split, unpins slot 0. */
  #leaveNow(slot: LocalPlayerSlot): void {
    const runtime = this.#slots[slot]!;
    const assignment = this.#assignment;
    this.#recorder.leave(slot);
    if (runtime.input.routingChangeAllowed()) runtime.input.releaseAll();
    runtime.detach();
    assignment.clear(slot);
    this.#slots[slot] = null;
    this.#leftRuntimes.push(runtime);
    if (this.#split.holder === slot) {
      this.#split.forget();
    } else if (this.#split.holder >= 0 && assignment.keyboardHolderCount() === 1) {
      const holder = this.#split.holder as LocalPlayerSlot;
      this.#split.restore();
      const whole = freezeDevice({ kind: "keyboard" });
      assignment.set(holder, whole);
      this.#slots[holder]?.attach(whole);
    }
    if (assignment.count === 1) assignment.set(0, ANY_DEVICE);
    this.#changed();
    this.#world.events.emit("localPlayerLeft", { slot });
  }

  /** A Player's pad disappeared (§4.3). */
  #lose(slot: LocalPlayerSlot): void {
    this.#assignment.setLost(slot);
    const input = this.#inputOf(slot)!;
    if (input.routingChangeAllowed()) input.releaseAll();
    this.#changed();
    this.#world.events.emit("localPlayerDeviceLost", { slot });
  }

  /** A lost Player got a pad again (§4.3); the press that restored it is suppressed. */
  #restore(slot: LocalPlayerSlot, pad: number, button: number): void {
    const device = freezeDevice({ kind: "gamepad", pad });
    this.#assignment.set(slot, device);
    this.#slots[slot]?.attach(device);
    suppressButton(this.#inputOf(slot)!, GAMEPAD_BUTTONS[button]);
    this.#changed();
    this.#world.events.emit("localPlayerDeviceRestored", { slot, device });
  }

  #inputOf(slot: number): InputRuntime | null {
    return slot === 0 ? this.#slot0 : this.#slots[slot]?.input ?? null;
  }

  /** Rebuilds the Player views and bumps the Resource's version. */
  #changed(): void {
    this.#rebuildPlayers();
    this.#resource.markChanged();
  }

  #rebuildPlayers(): void {
    const players: LocalPlayer[] = [];
    for (let slot = 0; slot < LOCAL_PLAYER_MAX; slot++) {
      const device = this.#assignment.device(slot);
      if (device === null) continue;
      players.push(Object.freeze({
        slot: slot as LocalPlayerSlot,
        input: this.#inputOf(slot)!,
        device,
        state: this.#assignment.isLost(slot) ? "deviceLost" : "active",
        joinTick: slot === 0 ? 0 : this.#joinTicks[slot],
      }));
    }
    this.#players = Object.freeze(players);
  }
}

/** Throws TAE3020 for `operation` with `reason`. */
function refuse(operation: string, reason: string): never {
  throw inputErrors.localPlayerJoinRefused({ operation, reason });
}
