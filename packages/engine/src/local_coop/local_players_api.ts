/**
 * `game.localPlayers` (M20 contract §12.2): the `localPlayers` Resource plus the HUD panel of a
 * slot, its Player Character and change listeners. Eager: it forwards to the Resource (slot 0
 * only while local co-op is off) and to the co-op glue.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type {
  GameInput,
  LocalPlayer,
  LocalPlayerDevice,
  LocalPlayers,
  LocalPlayerSlot,
} from "@toyart/input";
import type { LocalCoopGlue } from "./local_coop_glue.ts";
import { localPlayerCharacter } from "./local_player_characters.ts";

/** `game.localPlayers`: the Local Players of this device (§3.1) and their HUD panels and Characters. */
export interface LocalPlayersApi extends LocalPlayers {
  /**
   * The HUD panel of a slot (§10.2): `.toy-player-hud` with `data-player="<slot + 1>"`, mounted in
   * the corner Overlay Slot of that slot while two or more Players are joined (detached before).
   * Append the Game's own widgets to it. Throws a RangeError for a slot outside 0–3 and a TypeError
   * in a Game without a ui document (headless). Takes a plain number, so `playerInput.slot` fits.
   */
  hud(slot: number): HTMLElement;
  /**
   * The Player Character of a slot (the lowest-id Entity with that `playerInput.slot`), or null
   * (also for a number outside 0–3).
   */
  character(slot: number): EntityId | null;
  /**
   * Leave (pause menu). Takes a plain number, so `playerInput.slot` fits; slot 0, a slot outside
   * 0–3 and a slot that has not joined fail with TAE3020. Frame phases only.
   */
  leave(slot: number): void;
  /** Calls `listener` after every join, leave or state change (Frame phases); returns the removal. */
  onChange(listener: (players: readonly LocalPlayer[]) => void): () => void;
}

/** The `game.localPlayers` of one Game. */
export class LocalPlayersFacade implements LocalPlayersApi {
  readonly #world: World;
  readonly #glue: LocalCoopGlue;

  constructor(world: World, glue: LocalCoopGlue) {
    this.#world = world;
    this.#glue = glue;
  }

  get #resource(): LocalPlayers {
    return this.#world.resource("localPlayers");
  }

  get max(): number {
    return this.#resource.max;
  }

  get players(): readonly LocalPlayer[] {
    return this.#resource.players;
  }

  get count(): number {
    return this.#resource.count;
  }

  player(slot: number): LocalPlayer | null {
    return this.#resource.player(slot);
  }

  input(slot: number): GameInput | null {
    return this.#resource.input(slot);
  }

  get joining(): boolean {
    return this.#resource.joining;
  }

  set joining(value: boolean) {
    this.#resource.joining = value;
  }

  join(device: LocalPlayerDevice, slot?: LocalPlayerSlot): LocalPlayer {
    return this.#resource.join(device, slot);
  }

  leave(slot: number): void {
    // The driver refuses slot 0 and every slot that has not joined (TAE3020), 4 and up included.
    this.#resource.leave(slot as LocalPlayerSlot);
  }

  get version(): number {
    return this.#resource.version;
  }

  hud(slot: number): HTMLElement {
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
      throw new RangeError(
        `game.localPlayers.hud(${String(slot)}): the slot must be 0, 1, 2 or 3.`,
      );
    }
    const element = this.#glue.hud(slot as LocalPlayerSlot);
    if (element === null) {
      throw new TypeError(
        "game.localPlayers.hud() needs a ui document: HUD panels exist in browser Games (and headless Games given ui.document).",
      );
    }
    return element as unknown as HTMLElement;
  }

  character(slot: number): EntityId | null {
    return localPlayerCharacter(this.#world, slot);
  }

  onChange(listener: (players: readonly LocalPlayer[]) => void): () => void {
    return this.#glue.onChange(listener);
  }
}
