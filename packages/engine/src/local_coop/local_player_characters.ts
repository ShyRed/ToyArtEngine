/**
 * Which Entity is a Local Player's Player Character (M20 contract §9.1): the live Entity with
 * `playerInput.slot === slot` and the lowest id. Engine glue uses these helpers instead of ad-hoc
 * `playerInput` queries (the dev console's Player pick, the realtime glue's Character, the co-op
 * runtime). Code that meant "the Player" keeps working with slot 0.
 *
 * Eager and allocation-free for {@link localPlayerCharacter} (one cached Query per World).
 *
 * @module
 */

import type { EntityId, Query, World } from "@toyart/core";
import "../player_input.ts";

/** One cached `playerInput` Query per World. */
const queries = new WeakMap<World, Query<"playerInput">>();

/** The World's `playerInput` Query (created on first use). */
function playerQuery(world: World): Query<"playerInput"> {
  let query = queries.get(world);
  if (query === undefined) {
    query = world.query({ with: ["playerInput"] });
    queries.set(world, query);
  }
  return query;
}

/**
 * The Player Character of Local Player `slot`: the live Entity with `playerInput.slot === slot`
 * and the lowest id, or null. Works whether or not that slot has joined (a Character authored for
 * an unjoined slot is inert). Allocation-free.
 */
export function localPlayerCharacter(world: World, slot: number): EntityId | null {
  const entities = playerQuery(world).entities;
  let found: EntityId | null = null;
  for (let index = 0; index < entities.length; index++) {
    const entity = entities[index];
    if (entity.playerInput.slot !== slot) continue;
    if (found === null || entity.id < found) found = entity.id;
  }
  return found;
}

/**
 * The Player Characters of every joined Local Player, in slot order (one per slot, see
 * {@link localPlayerCharacter}); a joined slot without a Character is skipped. Allocates the
 * returned array.
 */
export function localPlayerCharacters(world: World): readonly EntityId[] {
  const characters: EntityId[] = [];
  const players = world.resource("localPlayers").players;
  for (let index = 0; index < players.length; index++) {
    const id = localPlayerCharacter(world, players[index].slot);
    if (id !== null) characters.push(id);
  }
  return characters;
}
