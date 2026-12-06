/**
 * The Menu Input (M20 contract §5): the `Input` every part of `@toyart/ui` reads. Each read is
 * forwarded, at the moment it happens, to the Input of the current **Menu Owner**: the `player`
 * of the top Screen (reported by the Screen Stack through {@link MenuInput.setOwnerSource}), or
 * slot 0 when no Screen is open. Slot Inputs come from the `localPlayers` Resource on every read,
 * so a Player who joins or leaves is seen in the same Frame and nothing is captured.
 *
 * With one Local Player the owner is always slot 0, whose Input is the `input` Resource, so every
 * read returns exactly what the `input` Resource returns (M05 behaviour unchanged).
 *
 * Reads allocate nothing (PERF-05): `localPlayers.input(slot)` is a linear scan of at most four
 * Players.
 *
 * @module
 */

import type {
  ActionName,
  AxisName,
  AxisValue,
  Binding,
  BindingContexts,
  BindingDeviceKind,
  BindingsControl,
  CaptureOptions,
  Input,
  InputDevice,
  LocalPlayer,
  LocalPlayers,
  LocalPlayerSlot,
} from "@toyart/input";

/** One joined Local Player as the Menu Input sees it (slot and Input). */
export interface MenuPlayer {
  readonly slot: LocalPlayer["slot"];
  readonly input: Input;
}

/**
 * The Input of the Menu Owner. Implements every `Input` member by forwarding to the owner's Input;
 * {@link inputOf} and {@link players} give the Screen Stack the other Local Players.
 */
export class MenuInput implements Input {
  readonly #primary: Input;
  readonly #localPlayers: LocalPlayers | null;
  readonly #alone: readonly MenuPlayer[];
  #ownerSource: (() => LocalPlayerSlot) | null = null;

  /**
   * `primary` is slot 0's Input (the `input` Resource); `localPlayers` is the World's
   * `localPlayers` Resource, or null for a World without one (slot 0 only).
   */
  constructor(primary: Input, localPlayers: LocalPlayers | null) {
    this.#primary = primary;
    this.#localPlayers = localPlayers;
    this.#alone = Object.freeze([Object.freeze({ slot: 0 as const, input: primary })]);
  }

  /** The current Menu Owner: the owner source's slot (the top Screen's `player`), else 0. */
  get owner(): LocalPlayerSlot {
    return this.#ownerSource?.() ?? 0;
  }

  /** The `localPlayers` Resource this Menu Input reads, or null (slot 0 only). */
  get localPlayers(): LocalPlayers | null {
    return this.#localPlayers;
  }

  /** The joined Local Players in slot order (slot 0 alone without a `localPlayers` Resource). */
  get players(): readonly MenuPlayer[] {
    return this.#localPlayers?.players ?? this.#alone;
  }

  /** `localPlayers.version` (0 without the Resource): changes on every join, leave and state change. */
  get playersVersion(): number {
    return this.#localPlayers?.version ?? 0;
  }

  /** The Input of `slot`, or slot 0's when that slot has not joined (or left). */
  inputOf(slot: number): Input {
    if (slot === 0) return this.#primary;
    return this.#localPlayers?.input(slot) ?? this.#primary;
  }

  /** The Input reads go to now: the Menu Owner's. */
  get current(): Input {
    return this.inputOf(this.owner);
  }

  /**
   * Sets where the Menu Owner comes from (the Screen Stack of the ui runtime). The first source
   * wins while it is set; the returned function removes it (idempotent).
   */
  setOwnerSource(source: () => LocalPlayerSlot): () => void {
    if (this.#ownerSource !== null) return () => {};
    this.#ownerSource = source;
    return () => {
      if (this.#ownerSource === source) this.#ownerSource = null;
    };
  }

  /** Forwarded to the Menu Owner's Input. */
  pressed(action: ActionName): boolean {
    return this.current.pressed(action);
  }

  /** Forwarded to the Menu Owner's Input. */
  released(action: ActionName): boolean {
    return this.current.released(action);
  }

  /** Forwarded to the Menu Owner's Input. */
  held(action: ActionName): boolean {
    return this.current.held(action);
  }

  /** Forwarded to the Menu Owner's Input. */
  value(action: ActionName): number {
    return this.current.value(action);
  }

  /** Forwarded to the Menu Owner's Input. */
  axis<K extends AxisName>(name: K): Readonly<AxisValue<K>> {
    return this.current.axis(name);
  }

  /** The Menu Owner's Active Device. */
  get device(): InputDevice {
    return this.current.device;
  }

  /** Forwarded to the Menu Owner's Input. */
  pressedWithin(action: ActionName, seconds: number): boolean {
    return this.current.pressedWithin(action, seconds);
  }

  /** Forwarded to the Menu Owner's Input. */
  heldFor(action: ActionName): number {
    return this.current.heldFor(action);
  }

  /** Forwarded to the Menu Owner's Input. */
  tapped(action: ActionName): boolean {
    return this.current.tapped(action);
  }

  /** Forwarded to the Menu Owner's Input. */
  doubleTapped(action: ActionName): boolean {
    return this.current.doubleTapped(action);
  }

  /** Forwarded to the Menu Owner's Input. */
  chordPressed(a: ActionName, b: ActionName, c?: ActionName): boolean {
    return this.current.chordPressed(a, b, c);
  }

  /** Forwarded to the Menu Owner's Input. */
  consume(action: ActionName): void {
    this.current.consume(action);
  }

  /** The Menu Owner's Tick Device. */
  get tickDevice(): InputDevice {
    return this.current.tickDevice;
  }

  /** The Menu Owner's Binding Context stack. */
  get contexts(): BindingContexts {
    return this.current.contexts;
  }

  /** The Menu Owner's Bindings. */
  get bindings(): BindingsControl {
    return this.current.bindings;
  }

  /** Forwarded to the Menu Owner's Input. */
  releaseAll(): void {
    this.current.releaseAll();
  }

  /** Forwarded to the Menu Owner's Input. */
  captureNext(options?: CaptureOptions): Promise<Binding | null> {
    return this.current.captureNext(options);
  }

  /** The Menu Owner's `deviceVersion`. */
  get deviceVersion(): number {
    return this.current.deviceVersion;
  }

  /** The Menu Owner's `defaultDevice`. */
  get defaultDevice(): BindingDeviceKind {
    return this.current.defaultDevice;
  }
}
