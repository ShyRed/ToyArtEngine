/**
 * Player badges (M20 contract §10.4; lazy): a small "P<n>" chip (`.toy-player-badge`) in the
 * Player Colour, anchored above each Local Player Character with `ui.anchor` while two or more
 * Players are joined (`localPlayers.badges: false` turns them off). A badge follows its Character
 * and is rebuilt when the slot's Character changes (a join spawn, a Level load).
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import { type Anchor, localPlayerColorVariable } from "@toyart/ui";
import { localPlayerCharacter } from "./local_player_characters.ts";

/** Anchor offset (m): 0.4 m above the ui's default head height of 1.2 m. TUNED. */
export const BADGE_OFFSET: Readonly<Vec3> = /* @__PURE__ */ Object.freeze({ x: 0, y: 1.6, z: 0 });

/** One slot's badge. */
interface Badge {
  readonly entity: EntityId;
  readonly anchor: Anchor;
}

/** The Player badges of one World. */
export class PlayerBadges {
  readonly #world: World;
  readonly #badges: (Badge | null)[] = [null, null, null, null];

  constructor(world: World) {
    this.#world = world;
  }

  /** The anchored Character of each slot's badge, or null (tests and automation). */
  entityOf(slot: number): EntityId | null {
    return this.#badges[slot]?.entity ?? null;
  }

  /** Creates, moves or removes badges for this Frame (`enabled` false removes all). */
  frame(enabled: boolean): void {
    const world = this.#world;
    const localPlayers = world.resource("localPlayers");
    const on = enabled && localPlayers.count >= 2 && world.resource("ui").document !== null;
    for (let slot = 0; slot < 4; slot++) {
      const badge = this.#badges[slot];
      const id = on && localPlayers.player(slot) !== null
        ? localPlayerCharacter(world, slot)
        : null;
      if (badge !== null && badge.entity === id) continue;
      badge?.anchor.dispose();
      this.#badges[slot] = id === null ? null : this.#create(slot, id);
    }
  }

  /** Removes every badge (dispose). */
  dispose(): void {
    for (let slot = 0; slot < 4; slot++) {
      this.#badges[slot]?.anchor.dispose();
      this.#badges[slot] = null;
    }
  }

  #create(slot: number, id: EntityId): Badge | null {
    const ui = this.#world.resource("ui");
    const entity = this.#world.get(id);
    if (ui.document === null || entity === undefined) return null;
    const chip = ui.document.createElement("span");
    chip.classList.add("toy-player-badge");
    chip.setAttribute("data-player", String(slot + 1));
    chip.style.setProperty("background", `var(${localPlayerColorVariable(slot)})`);
    chip.textContent = ui.localization.t("coop.playerNumber", { n: slot + 1 });
    return { entity: id, anchor: ui.anchor(chip, { entity, offset: BADGE_OFFSET }) };
  }
}
