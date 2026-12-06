/**
 * Switches (M16 contract §7): `interacted` on an Entity with `signalSwitch` flips `on` (toggle) or
 * holds it for `momentaryS` (momentary). Online, a networked switch this client does not own first
 * gets ownership with `game.room.requestOwnership` (M10) and flips once it is granted (at the next
 * evaluation, so the flip happens in a Tick); `signalSwitch` is replicated, so every client
 * evaluates the same Signal. A momentary switch turns off on its Owner.
 *
 * @module
 */

import {
  type Entity,
  type EntityId,
  getLogger,
  type TickTime,
  timer,
  type World,
} from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import { linkedGame } from "../../game_link.ts";
import { liveEntity } from "../combat/optional_events.ts";
import { isOnline, kitSimulatesHere } from "../kit_simulates_here.ts";
import type { SignalsRuntime } from "./signals_state.ts";

const log = getLogger("engine");

/** Flips switches that were used this Tick or whose ownership request was granted. */
export function updateSwitches(world: World, runtime: SignalsRuntime, time: TickTime): void {
  const used = runtime.interacted.read(world);
  for (let i = 0; i < used.length; i++) {
    const entity = liveEntity(world, used[i].entity);
    if (entity?.signalSwitch === undefined) continue;
    if (kitSimulatesHere(world, entity.id)) flip(entity, runtime, time);
    else if (isOnline(world)) requestThenFlip(world, runtime, entity.id, used[i].slot);
  }
  const granted = runtime.grantedFlips;
  for (let i = 0; i < granted.length; i++) {
    const entity = world.get(granted[i]);
    if (entity?.signalSwitch !== undefined && kitSimulatesHere(world, entity.id)) {
      flip(entity, runtime, time);
    }
  }
  granted.length = 0;
  if (runtime.momentaryEnds.size === 0) return;
  for (const [id, end] of runtime.momentaryEnds) {
    const entity = world.get(id);
    if (entity?.signalSwitch === undefined) {
      runtime.momentaryEnds.delete(id);
    } else if (timer.done(time, end)) {
      runtime.momentaryEnds.delete(id);
      if (kitSimulatesHere(world, id)) entity.signalSwitch.on = false;
    }
  }
}

/** Toggle, or on for `momentaryS`. */
function flip(entity: Entity, runtime: SignalsRuntime, time: TickTime): void {
  const data = entity.signalSwitch!;
  if (data.mode === "toggle") {
    data.on = !data.on;
    return;
  }
  data.on = true;
  runtime.momentaryEnds.set(entity.id, timer.start(time, data.momentaryS));
}

/** Asks the server for ownership of a switch another client owns; flips when granted. */
function requestThenFlip(
  world: World,
  runtime: SignalsRuntime,
  id: EntityId,
  slot: number,
): void {
  const game = linkedGame(world);
  if (game === null || runtime.requested.has(id)) return;
  runtime.requested.add(id);
  game.room.requestOwnership(id, { player: slot as LocalPlayerSlot }).then(
    (granted) => {
      runtime.requested.delete(id);
      if (granted) runtime.grantedFlips.push(id);
    },
    (error: unknown) => {
      runtime.requested.delete(id);
      log.warn(`Gameplay Kit: ownership of switch #${id} was refused: ${String(error)}`);
    },
  );
}
