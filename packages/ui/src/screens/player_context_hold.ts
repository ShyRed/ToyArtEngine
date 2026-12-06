/**
 * The Binding Contexts one open Screen holds across Local Players (M20 contract §5): its context
 * on the Menu Owner's Input and, when that context's `below` is `"block"`, `blocked` on every
 * other joined Player's Input, so a menu answers only to its owner and nobody else's Character
 * moves underneath it. Players who join while the hold is active get `blocked` too ({@link sync},
 * driven by `localPlayers.version`); a Player who leaves is forgotten without touching the Input
 * the driver disposed. When the Menu Owner leaves, the hold hands the Screen to slot 0: slot 0's
 * `blocked` push is released and the context is pushed on slot 0's Input, so the Screen can still
 * be navigated and closed.
 *
 * With one Local Player nobody else is joined, so a hold is exactly one push on slot 0's Input,
 * as in M05.
 *
 * @module
 */

import type { BindingContexts, Input, LocalPlayerSlot } from "@toyart/input";
import type { MenuInput } from "./menu_input.ts";

/** The context pushed on every non-owner Input while a blocking Screen is open. */
export const BLOCKED_CONTEXT = "blocked";

/**
 * The `below` of a Binding Context: read from the input runtime's resolved definition when it
 * exposes one, else `"block"` (the default of every context definition).
 */
export function contextBelow(contexts: BindingContexts, name: string): "block" | "pass" {
  const runtime = contexts as BindingContexts & {
    definition?(name: string): { readonly below: "block" | "pass" } | undefined;
  };
  return runtime.definition?.(name)?.below ?? "block";
}

/** One push this hold made on one Input. */
interface HeldPush {
  readonly input: Input;
  readonly release: () => void;
}

/** The context pushes of one Screen (or the loading screen) across Local Players. */
export class PlayerContextHold {
  readonly #menu: MenuInput;
  readonly #reason: string;
  readonly #context: string | null;
  readonly #blockOthers: boolean;
  #owner: LocalPlayerSlot;
  /** The owner's Input when the hold was made (to notice that the owner left). */
  #ownerInput: Input;
  #ownerPush: HeldPush | null;
  readonly #blocked: HeldPush[] = [];
  #seenVersion: number;
  #released = false;

  /**
   * Pushes `context` (null: none) on `owner`'s Input; with `blockOthers`, also `blocked` on every
   * other joined Input. `reason` shows in automation and logs.
   */
  constructor(
    menu: MenuInput,
    owner: LocalPlayerSlot,
    context: string | null,
    reason: string,
    blockOthers: boolean,
  ) {
    this.#menu = menu;
    this.#reason = reason;
    this.#context = context;
    this.#blockOthers = blockOthers;
    const input = menu.inputOf(owner);
    // A slot that has not joined reads slot 0's Input: slot 0 owns the Screen then.
    this.#owner = owner !== 0 && input === menu.inputOf(0) ? 0 : owner;
    this.#ownerInput = input;
    this.#ownerPush = this.#pushContext(input);
    this.#seenVersion = menu.playersVersion;
    this.#blockJoined();
  }

  /** The Menu Owner of this hold (slot 0 after the original owner left). */
  get owner(): LocalPlayerSlot {
    return this.#owner;
  }

  /** How many other Players' Inputs this hold blocks right now. */
  get blockedCount(): number {
    return this.#blocked.length;
  }

  /**
   * Applies Player changes since the last call (cheap when `localPlayers.version` is unchanged):
   * blocks newly joined Inputs, forgets the Inputs of Players who left, and hands the hold to
   * slot 0 when the Menu Owner left. Frame phases only.
   */
  sync(): void {
    const version = this.#menu.playersVersion;
    if (this.#released || version === this.#seenVersion) return;
    this.#seenVersion = version;
    const blocked = this.#blocked;
    for (let i = blocked.length - 1; i >= 0; i--) {
      if (!this.#joined(blocked[i].input)) blocked.splice(i, 1);
    }
    if (this.#owner !== 0 && this.#menu.inputOf(this.#owner) !== this.#ownerInput) {
      this.#handToSlotZero();
    }
    this.#blockJoined();
  }

  /** Releases every push (idempotent); Inputs of Players who left are not touched. */
  release(): void {
    if (this.#released) return;
    this.#released = true;
    const owner = this.#ownerPush;
    if (owner !== null && this.#joined(owner.input)) owner.release();
    for (const push of this.#blocked.splice(0)) {
      if (this.#joined(push.input)) push.release();
    }
  }

  /** The owner left (its Input is disposed): slot 0 takes the Screen and its context. */
  #handToSlotZero(): void {
    const primary = this.#menu.inputOf(0);
    const blocked = this.#blocked;
    for (let i = 0; i < blocked.length; i++) {
      if (blocked[i].input !== primary) continue;
      blocked[i].release();
      blocked.splice(i, 1);
      break;
    }
    this.#owner = 0;
    this.#ownerInput = primary;
    this.#ownerPush = this.#pushContext(primary);
  }

  /** Pushes the hold's context on `input` (null when the hold has no context). */
  #pushContext(input: Input): HeldPush | null {
    const context = this.#context;
    if (context === null) return null;
    return { input, release: input.contexts.push(context, { reason: this.#reason }) };
  }

  /** Pushes `blocked` on every joined non-owner Input that this hold does not block yet. */
  #blockJoined(): void {
    if (!this.#blockOthers) return;
    const ownerInput = this.#menu.inputOf(this.#owner);
    const players = this.#menu.players;
    for (let i = 0; i < players.length; i++) {
      const input = players[i].input;
      if (input === ownerInput || this.#blocks(input)) continue;
      const release = input.contexts.push(BLOCKED_CONTEXT, { reason: this.#reason });
      this.#blocked.push({ input, release });
    }
  }

  #blocks(input: Input): boolean {
    for (const push of this.#blocked) if (push.input === input) return true;
    return false;
  }

  /** True while `input` belongs to a joined Player (slot 0's always does). */
  #joined(input: Input): boolean {
    const players = this.#menu.players;
    for (let i = 0; i < players.length; i++) if (players[i].input === input) return true;
    return false;
  }
}
